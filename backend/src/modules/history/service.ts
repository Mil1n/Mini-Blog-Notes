import type { Note, NoteVersion, Prisma } from '@prisma/client';
import { prisma } from '../../db.js';
import { toNoteDto } from '../notes/mapper.js';
import { parseTags } from '../notes/tags.js';

// Snapshots are append-only and capture editable fields, not account metadata.
// Called by the notes service inside the same transaction as the update.
export type SnapshotFields = Pick<Note, 'title'|'content'|'tags'|'category'|'pinned'|'favorite'|'draft'|'folderId'>;
export const snapshotFields = (note: SnapshotFields): SnapshotFields => ({
  title: note.title, content: note.content, tags: note.tags, category: note.category,
  pinned: note.pinned, favorite: note.favorite, draft: note.draft, folderId: note.folderId,
});
export const saveVersion = (tx: Prisma.TransactionClient, note: Note) =>
  tx.noteVersion.create({ data: { noteId: note.id, ...snapshotFields(note) } });

const MAX_PAGE = 50;
export const pageSize = (input?: number) => Number.isSafeInteger(input) ? Math.min(MAX_PAGE, Math.max(1, input!)) : 20;
const versionDto = (v: NoteVersion) => ({...v, tags:parseTags(v.tags)});
const page = <T extends {id:string}>(records:T[],limit:number)=>({items:records.slice(0,limit),nextCursor:records.length>limit?records[limit-1].id:null});
const conflict = {status:'conflict'} as const;
const missing = {status:'missing'} as const;
const badCursor = {status:'badCursor'} as const;
const active = (authorId:string,id:string)=>({authorId,id,deletedAt:null});
const inTrash = (authorId:string,id:string)=>({authorId,id,deletedAt:{not:null}});
export const matchesExpected = (note:{updatedAt:Date},expected:string)=>note.updatedAt.toISOString()===expected;

// Read a bounded page in a consistent transaction; validate incoming cursor
// against the same note/account. Cursor values cannot expose another user's data.
export async function listVersions(authorId:string,noteId:string,limit?:number,cursor?:string){
  return prisma.$transaction(async tx=>{
    const note=await tx.note.findFirst({where:active(authorId,noteId),select:{updatedAt:true}});
    if(!note)return missing;
    const take=pageSize(limit);
    const scoped={noteId,note:{authorId,deletedAt:null}};
    const after=cursor?await tx.noteVersion.findFirst({where:{...scoped,id:cursor},select:{id:true,createdAt:true}}):null;
    if(cursor&&!after)return badCursor;
    const records=await tx.noteVersion.findMany({where:{...scoped,...(after?{OR:[{createdAt:{lt:after.createdAt}},{createdAt:after.createdAt,id:{lt:after.id}}]}:{})},orderBy:[{createdAt:'desc'},{id:'desc'}],take:take+1});
    const data=page(records,take);
    return {status:'ok' as const,noteUpdatedAt:note.updatedAt.toISOString(),items:data.items.map(versionDto),nextCursor:data.nextCursor};
  });
}

// If the old folder no longer belongs to the account (e.g. deleted), restore
// to the unfiled root rather than referencing someone else's folder.
export async function restoreFolder(tx: Prisma.TransactionClient,authorId:string,folderId:string|null){
  if(!folderId)return null;
  return (await tx.folder.findFirst({where:{id:folderId,authorId},select:{id:true}}))?.id??null;
}

export async function restoreVersion(authorId:string,noteId:string,versionId:string,expectedUpdatedAt:string){
  try {
    return await prisma.$transaction(async tx=>{
      const note=await tx.note.findFirst({where:active(authorId,noteId)});
      if(!note)return missing;
      const version=await tx.noteVersion.findFirst({where:{id:versionId,noteId,note:{authorId,deletedAt:null}}});
      if(!version)return missing;
      if(!matchesExpected(note,expectedUpdatedAt))return conflict;
      const folderId=await restoreFolder(tx,authorId,version.folderId);
      // CAS with owner, active state and the observed revision in the same transaction.
      // Snapshot the previous state even when a restore happens repeatedly.
      await saveVersion(tx,note);
      const updated=await tx.note.update({where:{...active(authorId,noteId),updatedAt:note.updatedAt},data:{...snapshotFields(version),folderId}});
      return {status:'ok' as const,note:toNoteDto(updated),folderFallback:version.folderId!==null&&folderId===null};
    });
  }catch(error){if(isRevisionConflict(error))return conflict;throw error;}
}

export async function listTrash(authorId:string,limit?:number,cursor?:string){
  return prisma.$transaction(async tx=>{
    const take=pageSize(limit),scoped={authorId,deletedAt:{not:null}};
    const after=cursor?await tx.note.findFirst({where:{...scoped,id:cursor},select:{id:true,deletedAt:true}}):null;
    if(cursor&&!after?.deletedAt)return badCursor;
    const entries=await tx.note.findMany({where:{...scoped,...(after?.deletedAt?{OR:[{deletedAt:{lt:after.deletedAt}},{deletedAt:after.deletedAt,id:{lt:after.id}}]}:{})},orderBy:[{deletedAt:'desc'},{id:'desc'}],take:take+1});
    const data=page(entries,take);
    return {status:'ok' as const,items:data.items.map(toNoteDto),nextCursor:data.nextCursor};
  });
}
export async function restoreDeleted(authorId:string,noteId:string,expectedUpdatedAt:string){
  try {
    return await prisma.$transaction(async tx=>{
      const note=await tx.note.findFirst({where:inTrash(authorId,noteId)});
      if(!note)return missing;
      if(!matchesExpected(note,expectedUpdatedAt))return conflict;
      const folderId=await restoreFolder(tx,authorId,note.folderId);
      const updated=await tx.note.update({where:{...inTrash(authorId,noteId),updatedAt:note.updatedAt},data:{deletedAt:null,folderId}});
      return {status:'ok' as const,note:toNoteDto(updated),folderFallback:note.folderId!==null&&folderId===null};
    });
  }catch(error){if(isRevisionConflict(error))return conflict;throw error;}
}

// Prisma's failed conditional update/transaction (including conflict retry) is
// deliberately not retried automatically: the user must review before restore.
function isRevisionConflict(error:unknown){
  const code=(error as {code?:unknown}|null)?.code;
  return code==='P2025'||code==='P2034';
}
