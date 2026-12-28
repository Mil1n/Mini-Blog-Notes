import { afterAll,beforeAll,describe,expect,it,vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// Always use a new temporary database. The test mock never imports the
// application's configured real database URL or touches real notes.
const fixture=vi.hoisted(()=>({dir:'',url:''}));
vi.mock('../../db.js',async()=>{
  const {PrismaClient}=await import('@prisma/client');
  const {mkdtempSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
  fixture.dir=mkdtempSync(join(tmpdir(),'kh-history-test-'));fixture.url='file:'+join(fixture.dir,'test.db');
  return {prisma:new PrismaClient({datasourceUrl:fixture.url})};
});
import {prisma} from '../../db.js';
import { listTrash,listVersions,matchesExpected,pageSize,restoreDeleted,restoreVersion,saveVersion,snapshotFields } from './service.js';
const schema=fileURLToPath(new URL('../../../prisma/schema.prisma',import.meta.url));
const cli=createRequire(import.meta.url).resolve('prisma/build/index.js');
let alice:string,bob:string,folder:string;
const newNote=(authorId:string,title:string,folderId:string|null=null)=>prisma.note.create({data:{authorId,title,content:'Initial text',tags:'["tag"]',category:'general',folderId}});
beforeAll(async()=>{
  execFileSync(process.execPath,[cli,'db','push','--schema',schema,'--skip-generate'],{env:{...process.env,DATABASE_URL:fixture.url},stdio:'pipe'});
  alice=(await prisma.user.create({data:{email:'alice@example.invalid',username:'fixture-alice',password:'fixture-only'}})).id;
  bob=(await prisma.user.create({data:{email:'bob@example.invalid',username:'fixture-bob',password:'fixture-only'}})).id;
  folder=(await prisma.folder.create({data:{authorId:alice,name:'Fixture folder'}})).id;
},30000);
afterAll(async()=>{await prisma.$disconnect();if(fixture.dir)rmSync(fixture.dir,{recursive:true,force:true});});

describe('history and trash on isolated SQLite',()=>{
 it('snapshots exactly editable fields, supports bounded history pages and owner-scoped cursors',async()=>{
  const a=await newNote(alice,'Original',folder),b=await newNote(bob,'Foreign');
  const v=await prisma.$transaction(tx=>saveVersion(tx,a));const foreign=await prisma.$transaction(tx=>saveVersion(tx,b));
  expect(Object.keys(snapshotFields(a)).sort()).toEqual(['category','content','draft','favorite','folderId','pinned','tags','title']);
  for(let i=0;i<3;i++)await prisma.$transaction(tx=>saveVersion(tx,a));
  expect(await listVersions(bob,a.id)).toEqual({status:'missing'});
  expect(await listVersions(alice,a.id,2,foreign.id)).toEqual({status:'badCursor'});
  const first=await listVersions(alice,a.id,2);expect(first.status).toBe('ok');if(first.status!=='ok')throw Error('missing');expect(first.items).toHaveLength(2);expect(first.nextCursor).toBeTruthy();expect(first.noteUpdatedAt).toBe(a.updatedAt.toISOString());
  const second=await listVersions(alice,a.id,2,first.nextCursor!);expect(second.status).toBe('ok');if(second.status!=='ok')throw Error('missing');expect(second.items).toHaveLength(2);expect(second.nextCursor).toBeNull();expect(new Set([...first.items,...second.items].map(x=>x.id)).size).toBe(4);expect([...first.items,...second.items].find(x=>x.id===v.id)?.tags).toEqual(['tag']);
 });
 it('restore requires current revision and owned version, preserves current state, and falls back to root for unavailable folder',async()=>{
  const f=await prisma.folder.create({data:{authorId:alice,name:'Temporary folder'}}),note=await newNote(alice,'Before',f.id);
  const before=await prisma.$transaction(tx=>saveVersion(tx,note));await prisma.folder.delete({where:{id:f.id}});
  const updated=await prisma.note.update({where:{id:note.id},data:{title:'After',content:'Edited',favorite:true,updatedAt:new Date(note.updatedAt.getTime()+1000)}});
  expect(await restoreVersion(bob,note.id,before.id,updated.updatedAt.toISOString())).toEqual({status:'missing'});
  expect(await restoreVersion(alice,note.id,before.id,note.updatedAt.toISOString())).toEqual({status:'conflict'});
  expect(await restoreVersion(alice,note.id,'notfound',updated.updatedAt.toISOString())).toEqual({status:'missing'});
  expect(await prisma.noteVersion.count({where:{noteId:note.id}})).toBe(1);
  const result=await restoreVersion(alice,note.id,before.id,updated.updatedAt.toISOString());expect(result.status).toBe('ok');if(result.status!=='ok')throw Error('missing');expect(result.note.title).toBe('Before');expect(result.note.content).toBe('Initial text');expect(result.note.favorite).toBe(false);expect(result.note.folderId).toBeNull();expect(result.folderFallback).toBe(true);
  expect(await prisma.noteVersion.count({where:{noteId:note.id,title:'After',content:'Edited',favorite:true}})).toBe(1);
 });
 it('trash only includes deleted owned notes, restores with revision guard, preserves versions and never permanently deletes',async()=>{
  const a=await newNote(alice,'Deleted',folder),b=await newNote(bob,'Foreign'),c=await newNote(alice,'Another');
  await prisma.$transaction(tx=>saveVersion(tx,a));
  const deleted=await prisma.note.update({where:{id:a.id},data:{deletedAt:new Date(),updatedAt:new Date(a.updatedAt.getTime()+1000)}});
  await prisma.note.update({where:{id:b.id},data:{deletedAt:new Date()}});await prisma.note.update({where:{id:c.id},data:{deletedAt:new Date()}});
  expect(await listVersions(alice,a.id)).toEqual({status:'missing'});
  expect(await listTrash(alice,10,b.id)).toEqual({status:'badCursor'});
  const first=await listTrash(alice,1);expect(first.status).toBe('ok');if(first.status!=='ok')throw Error('missing');expect(first.items).toHaveLength(1);expect(first.nextCursor).toBeTruthy();const second=await listTrash(alice,1,first.nextCursor!);if(second.status!=='ok')throw Error('missing');expect([...first.items,...second.items].map(x=>x.id).sort()).toEqual([a.id,c.id].sort());
  expect(await restoreDeleted(bob,a.id,deleted.updatedAt.toISOString())).toEqual({status:'missing'});expect(await restoreDeleted(alice,a.id,a.updatedAt.toISOString())).toEqual({status:'conflict'});
  const restored=await restoreDeleted(alice,a.id,deleted.updatedAt.toISOString());if(restored.status!=='ok')throw Error('missing');expect(restored.note.deletedAt).toBeNull();expect(restored.note.folderId).toBe(folder);expect(await prisma.noteVersion.count({where:{noteId:a.id}})).toBe(1);expect(await restoreDeleted(alice,a.id,deleted.updatedAt.toISOString())).toEqual({status:'missing'});
 });
 it('normalizes page sizes and validates exact revision strings',()=>{
  expect(pageSize()).toBe(20);expect(pageSize(0)).toBe(1);expect(pageSize(900)).toBe(50);expect(pageSize(NaN)).toBe(20);const updatedAt=new Date('2026-01-01T00:00:00.000Z');expect(matchesExpected({updatedAt},updatedAt.toISOString())).toBe(true);expect(matchesExpected({updatedAt},'2026-01-01T00:00:00Z')).toBe(false);
 });
});
