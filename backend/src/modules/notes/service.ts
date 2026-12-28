import { prisma } from '../../db.js';
import { toNoteDto } from './mapper.js';
import type { Note, Prisma } from '@prisma/client';
import { parseTags, serializeTags } from './tags.js';
import type { NoteInput, NotePatch } from './schema.js';
import { saveVersion } from '../history/service.js';

export class NoteError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
type ListParams = {
  authorId: string; query?: string; category?: string; favorite?: boolean;
  draft?: boolean; pinned?: boolean; limit?: number; cursor?: string; folderId?: string;
};
const normalize = (value: string) => value.normalize('NFKC').toLowerCase().trim();
const matchesQuery = (note: Note, query: string) =>
  normalize([note.title,note.content,note.category,parseTags(note.tags).join(' ')].join(' ')).includes(query);
const validateFolder = async (tx: Prisma.TransactionClient, authorId: string, folderId: string|null|undefined) => {
  if (folderId && !(await tx.folder.findFirst({where:{id:folderId,authorId},select:{id:true}}))) {
    throw new NoteError(404,'Folder not found');
  }
};
export const listNotes = async ({ authorId, query = '', category, favorite, draft, pinned, limit = 50, cursor, folderId }: ListParams) => {
  const take = Number.isSafeInteger(limit) ? Math.min(Math.max(limit, 1), 100) : 50;
  if (query.length > 240) throw new NoteError(400,'Search query is too long');
  if (folderId && folderId !== 'unfiled') await validateFolder(prisma,authorId,folderId);
  const q = normalize(query);
  const filters: Prisma.NoteWhereInput = { authorId, deletedAt:null,
    ...(category ? { category } : {}), ...(favorite ? { favorite: true } : {}),
    ...(draft ? { draft: true } : {}), ...(pinned ? { pinned: true } : {}),
    ...(folderId ? {folderId: folderId==='unfiled'?null:folderId} : {}) };
  if (cursor && !(await prisma.note.findFirst({where:{...filters,id:cursor},select:{id:true}}))) {
    throw new NoteError(400,'Invalid or stale cursor; refresh the list');
  }
  const orderBy: Prisma.NoteOrderByWithRelationInput[] = [{ pinned: 'desc' }, { updatedAt: 'desc' }, { id: 'asc' }];
  const matches: Note[] = [];
  let after = cursor;
  const batchSize = q ? 100 : take + 1;
  while (matches.length <= take) {
    const batch = await prisma.note.findMany({ where: filters, orderBy, take: batchSize, ...(after ? { cursor: { id: after }, skip: 1 } : {}) });
    for (const note of batch) {
      if (!q || matchesQuery(note,q)) matches.push(note);
      if (matches.length > take) break;
    }
    if (batch.length < batchSize || matches.length > take || batch.length === 0 || batch[batch.length - 1].id === after) break;
    after = batch[batch.length - 1].id;
  }
  const page = matches.slice(0, take);
  return { items: page.map(toNoteDto), nextCursor: matches.length > take ? page[page.length - 1].id : null };
};
export const getNote = async (authorId:string,id:string) => {
  const note=await prisma.note.findFirst({where:{id,authorId,deletedAt:null}});
  return note?toNoteDto(note):null;
};
export const createNote = async (authorId: string, input: NoteInput) => prisma.$transaction(async tx => {
  await validateFolder(tx,authorId,input.folderId);
  return toNoteDto(await tx.note.create({ data:{ ...input,tags:serializeTags(input.tags),authorId } }));
});
export const updateNote = async (authorId: string, id: string, input: NotePatch) => prisma.$transaction(async tx => {
  const existing = await tx.note.findFirst({ where: { id, authorId, deletedAt:null } });
  if (!existing) return null;
  const {expectedUpdatedAt,...patch}=input;
  if(expectedUpdatedAt && existing.updatedAt.toISOString()!==expectedUpdatedAt) throw new NoteError(409,'This note changed. Reload before editing again.');
  await validateFolder(tx,authorId,patch.folderId);
  const data={...patch,tags:patch.tags!==undefined?serializeTags(patch.tags):undefined};
  const changed=Object.entries(data).some(([key,value])=>value!==undefined&&existing[key as keyof Note]!==value);
  if(!changed)return toNoteDto(existing);
  await saveVersion(tx,existing);
  return toNoteDto(await tx.note.update({where:{id:existing.id,authorId,deletedAt:null},data}));
});
export const deleteNote = async (authorId: string, id: string) => {
  const result=await prisma.note.updateMany({where:{id,authorId,deletedAt:null},data:{deletedAt:new Date()}});
  return result.count===1;
};
