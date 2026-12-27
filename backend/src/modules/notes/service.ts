import { prisma } from '../../db.js';
import { toNoteDto } from './mapper.js';
import type { Note, Prisma } from '@prisma/client';
import { parseTags, serializeTags } from './tags.js';
import type { NoteInput, NotePatch } from './schema.js';

type ListParams = {
  authorId: string;
  query?: string;
  category?: string;
  favorite?: boolean;
  draft?: boolean;
  pinned?: boolean;
  limit?: number;
  cursor?: string;
};

export const listNotes = async ({ authorId, query = '', category, favorite, draft, pinned, limit = 50, cursor }: ListParams) => {
  const take = Number.isSafeInteger(limit) ? Math.min(Math.max(limit, 1), 100) : 50;
  const q = query.toLowerCase().trim();
  const filters = { authorId, ...(category ? { category } : {}), ...(favorite ? { favorite: true } : {}), ...(draft ? { draft: true } : {}), ...(pinned ? { pinned: true } : {}) };
  const orderBy: Prisma.NoteOrderByWithRelationInput[] = [{ pinned: 'desc' }, { updatedAt: 'desc' }, { id: 'asc' }];
  const matches: Note[] = [];
  let after = cursor;
  // Preserve case-insensitive Unicode matching across the whole result set.
  // Read bounded batches and stop as soon as the requested page is full.
  const batchSize = q ? 100 : take + 1;
  while (matches.length <= take) {
    const batch = await prisma.note.findMany({ where: filters, orderBy, take: batchSize, ...(after ? { cursor: { id: after }, skip: 1 } : {}) });
    for (const note of batch) {
      if (!q || [note.title, note.content, note.category, parseTags(note.tags).join(' ')].join(' ').toLowerCase().includes(q)) matches.push(note);
      if (matches.length > take) break;
    }
    if (batch.length < batchSize || matches.length > take || batch.length === 0 || batch[batch.length - 1].id === after) break;
    after = batch[batch.length - 1].id;
  }
  const page = matches.slice(0, take);
  return { items: page.map(toNoteDto), nextCursor: matches.length > take ? page[page.length - 1].id : null };
};

export const createNote = async (authorId: string, input: NoteInput) =>
  toNoteDto(await prisma.note.create({ data: { ...input, tags: serializeTags(input.tags), authorId } }));

export const updateNote = async (authorId: string, id: string, input: NotePatch) => {
  const existing = await prisma.note.findFirst({ where: { id, authorId } });
  if (!existing) return null;
  return toNoteDto(await prisma.note.update({ where: { id: existing.id }, data: { ...input, tags: input.tags ? serializeTags(input.tags) : undefined } }));
};

export const deleteNote = async (authorId: string, id: string) => {
  const existing = await prisma.note.findFirst({ where: { id, authorId } });
  if (!existing) return false;
  await prisma.note.delete({ where: { id: existing.id } });
  return true;
};
