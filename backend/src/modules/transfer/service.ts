import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../db.js';
import { parseTags, serializeTags } from '../notes/tags.js';
import { MAX_FOLDER_COUNT, MAX_FOLDER_DEPTH } from '../folders/schema.js';
import { BACKUP_FORMAT, BACKUP_VERSION, MAX_TRANSFER_BYTES, MAX_TRANSFER_NOTES, MAX_NOTE_CONTENT,
  backupSchema, backupNoteSchema, importSchema, sizeOf, type BackupNote,type NotesBackup,type ImportInput } from './schema.js';

export class TransferError extends Error {
  constructor(public status:number,message:string) { super(message); }
}
const limit = (message='Объём заметок превышает лимит переноса. Экспорт или импорт не выполнен.') => new TransferError(413,message);
const invalidBackup = () => new TransferError(422,'Заметки или структура папок не подходят для резервной копии. Ничего не экспортировано.');
function checked<T>(value:T):T {
  if(sizeOf(value)>MAX_TRANSFER_BYTES)throw limit();
  return value;
}
type Folder = {id:string;name:string;parentId:string|null};
export function getFolderPath(id:string|null, folders:Map<string,Folder>):string[] {
  const path:string[]=[];const seen=new Set<string>();
  while(id!==null) {
    if(seen.has(id)||path.length>=MAX_FOLDER_DEPTH)throw invalidBackup();
    seen.add(id);
    const folder=folders.get(id);
    if(!folder)throw invalidBackup();
    path.unshift(folder.name);id=folder.parentId;
  }
  return path;
}
export async function exportBackup(authorId:string):Promise<NotesBackup> {
  // Read a consistent owner-only snapshot in bounded batches; never return
  // a truncated backup. Trash/version history and account fields are excluded.
  return prisma.$transaction(async tx=>{
    const folderRows=await tx.folder.findMany({where:{authorId},select:{id:true,name:true,parentId:true},take:MAX_FOLDER_COUNT+1});
    if(folderRows.length>MAX_FOLDER_COUNT)throw limit('Слишком много папок для резервной копии.');
    const folders=new Map(folderRows.map(folder=>[folder.id,folder]));
    const notes:BackupNote[]=[];
    let cursor:string|undefined,bytes=0;
    while(true){
      const batch = await tx.note.findMany({
        where:{authorId,deletedAt:null},orderBy:{id:'asc'},take:20,
        ...(cursor?{cursor:{id:cursor},skip:1}:{}),
        select:{id:true,title:true,content:true,tags:true,category:true,pinned:true,favorite:true,draft:true,folderId:true},
      });
      if(!batch.length)break;
      for(const row of batch){
        if(notes.length>=MAX_TRANSFER_NOTES)throw limit('Более 1000 активных заметок. Полная копия превышает лимит.');
        const parsed=backupNoteSchema.safeParse({id:row.id,title:row.title,content:row.content,tags:parseTags(row.tags),
          category:row.category,pinned:row.pinned,favorite:row.favorite,draft:row.draft,folderPath:getFolderPath(row.folderId,folders)});
        if(!parsed.success)throw invalidBackup();
        bytes+=sizeOf(parsed.data)+1;
        if(bytes>MAX_TRANSFER_BYTES)throw limit();
        notes.push(parsed.data);
      }
      if(batch.length<20)break;
      cursor=batch[batch.length-1].id;
    }
    const result=backupSchema.safeParse({format:BACKUP_FORMAT,version:BACKUP_VERSION,notes});
    if(!result.success)throw invalidBackup();
    checked({format:'json',backup:result.data});
    return result.data;
  },{timeout:15000});
}
const inline = (value:string)=>value.replace(/[\r\n]/g,' ').replace(/([\\`*_{}\[\]<>#])/g,'\\$1');
export function backupMarkdown(backup:NotesBackup):string {
  const text=['# MIL1N Notes — заметки\n','Экспорт активных заметок для чтения. Для восстановления связей и метаданных используйте JSON.\n'];
  for(const note of backup.notes){
    text.push('## '+inline(note.title)+'\n',
      '- Категория: '+inline(note.category),
      '- Теги: '+(note.tags.map(inline).join(', ')||'—'),
      '- Папка: '+(note.folderPath?.map(inline).join(' / ')||'—'),
      '- Флаги: '+[note.pinned?'закреплена':'',note.favorite?'избранное':'',note.draft?'черновик':''].filter(Boolean).join(', '),
      '\n'+note.content+'\n','---\n');
  }
  const markdown=text.join('\n');
  return checked({markdown}).markdown;
}
export async function exportMarkdown(authorId:string) {
  return {markdown:backupMarkdown(await exportBackup(authorId))};
}
const keyOf=(s:string)=>s.normalize('NFC').toLowerCase();
const pathKey=(p:string[])=>JSON.stringify(p);
export function remapLinks(content:string,ids:Map<string,string>,missing:Map<string,string>) {
  // Only stable wiki links are rewritten. Never query any account's existing
  // notes for an import; unknown targets deliberately remain unresolved.
  return content.replace(/\[\[([^\[\]\r\n]{1,260})\]\]/g,(whole,raw:string)=>{
    const separator=raw.indexOf('|');
    if(separator<0)return whole;
    const id=raw.slice(0,separator).trim(),title=raw.slice(separator+1).trim();
    // Exactly the same stable-link grammar as the graph resolver.
    if(!/^[A-Za-z0-9_-]{1,128}$/.test(id)||!title||title.length>120)return whole;
    const target=ids.get(id);
    if(target)return '[['+target+'|'+title+']]';
    let marker=missing.get(id);
    if(!marker){marker='unresolved-'+randomUUID();missing.set(id,marker);}
    return '[['+marker+'|'+title+']]';
  });
}
export function markdownTitle(filename:string,content:string):string {
  const heading=content.match(/^\s{0,3}#\s+([^\r\n]{1,500})/m)?.[1]?.replace(/\s+#+\s*$/,'').trim();
  const base=filename.replace(/\\/g,'/').split('/').pop()?.replace(/\.(md|markdown|txt)$/i,'').trim()||'';
  return (heading||base||'Импорт Markdown').replace(/[\p{Cc}\p{Cf}]/gu,' ').trim().slice(0,120)||'Импорт Markdown';
}
function rootName(name:string,occupied:Set<string>) {
  if(!occupied.has(keyOf(name))){occupied.add(keyOf(name));return name;}
  for(let n=0;n<10;n++){
    const suffix=' (импорт '+randomUUID().slice(0,8)+')';
    const candidate=name.slice(0,80-suffix.length)+suffix;
    if(!occupied.has(keyOf(candidate))){occupied.add(keyOf(candidate));return candidate;}
  }
  throw new TransferError(409,'Не удалось выбрать уникальные имена папок.');
}
export type ImportPlan = { notes: Prisma.NoteCreateManyInput[]; folders: Prisma.FolderCreateManyInput[] };
export function buildImportPlan(authorId:string,input:ImportInput,existingFolders:Folder[]):ImportPlan {
  checked(input);
  const validated=importSchema.parse(input);
  const source:BackupNote[]=validated.format==='json'?validated.backup.notes:[{
    id:'markdown-source',title:markdownTitle(validated.filename,validated.content),content:validated.content,
    tags:[],category:'general',pinned:false,favorite:false,draft:false,folderPath:[]
  }];
  if(!source.length)throw new TransferError(400,'В файле нет заметок для импорта.');
  const ids=new Map(source.map(note=>[note.id,randomUUID()]));
  const missing=new Map<string,string>();
  const occupied=new Set(existingFolders.filter(f=>f.parentId===null).map(f=>keyOf(f.name)));
  const folders:Prisma.FolderCreateManyInput[]=[];
  const folderIds=new Map<string,string>();
  const notes:Prisma.NoteCreateManyInput[]=source.map(note=>{
    let parentId:string|null=null;
    const path=note.folderPath??[];
    for(let i=1;i<=path.length;i++){
      const key=pathKey(path.slice(0,i));
      let folderId=folderIds.get(key);
      if(!folderId){
        folderId=randomUUID();folderIds.set(key,folderId);
        const name=i===1?rootName(path[0],occupied):path[i-1];
        folders.push({id:folderId,authorId,parentId,name});
      }
      parentId=folderId;
    }
    const content=remapLinks(note.content,validated.format==='json'?ids:new Map(),missing);
    if(content.length>MAX_NOTE_CONTENT)throw limit('Связи увеличили размер заметки выше лимита.');
    return {id:ids.get(note.id)!,authorId,folderId:parentId,title:note.title,content,tags:serializeTags(note.tags),
      category:note.category,pinned:note.pinned,favorite:note.favorite,draft:note.draft};
  });
  if(existingFolders.length+folders.length>MAX_FOLDER_COUNT)throw limit('Импорт превысит лимит папок. Ничего не добавлено.');
  return checked({folders,notes});
}
export async function importNotes(authorId:string,raw:unknown) {
  // Complete schema and transfer size validation BEFORE any database writes.
  checked(raw);
  const input=importSchema.parse(raw);
  return prisma.$transaction(async tx=>{
    const existingFolders=await tx.folder.findMany({where:{authorId},select:{id:true,parentId:true,name:true},take:MAX_FOLDER_COUNT+1});
    const plan=buildImportPlan(authorId,input,existingFolders);
    // All IDs are freshly generated; any collision aborts the transaction.
    // Folders are topologically ordered, no existing folder is changed.
    for(const folder of plan.folders)await tx.folder.create({data:folder});
    const created=await tx.note.createMany({data:plan.notes});
    if(created.count!==plan.notes.length)throw new TransferError(409,'Импорт не завершён: изменения отменены.');
    return {imported:created.count};
  },{timeout:15000});
}
