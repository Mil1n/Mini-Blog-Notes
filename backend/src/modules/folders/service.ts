import { prisma } from '../../db.js';
import { folderSchema, folderPatchSchema, folderIdSchema, MAX_FOLDER_COUNT, MAX_FOLDER_DEPTH, type FolderInput, type FolderPatch } from './schema.js';

export type FolderDto = { id: string; name: string; parentId: string | null };
const select = { id: true, name: true, parentId: true } as const;

export class FolderError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
    this.name = 'FolderError';
  }
}
const missing = () => new FolderError(404, 'folder_not_found', 'Папка не найдена.');
const conflict = (code: string, message: string) => new FolderError(409, code, message);
const nameKey = (name: string) => name.normalize('NFC').toLowerCase();

function ensureFolderLimit(items: FolderDto[]) {
  if (items.length > MAX_FOLDER_COUNT) throw conflict('folder_limit', 'Превышен лимит папок.');
  return items;
}

/**
 * Validate against a complete, author-scoped folder snapshot within the same
 * transaction as the write. A root folder is depth 1. Moving a folder validates
 * the height of its entire subtree, not merely the proposed parent.
 */
export function validatePlacement(items: FolderDto[], id: string | null, name: string, parentId: string | null) {
  ensureFolderLimit(items);
  const known = new Map(items.map(item => [item.id, item]));
  if (id !== null && !known.has(id)) throw missing();
  if (parentId !== null && !known.has(parentId)) throw missing();
  if (items.some(item => item.id !== id && item.parentId === parentId && nameKey(item.name) === nameKey(name))) {
    throw conflict('duplicate_folder', 'В этом разделе уже есть папка с таким названием.');
  }

  let parentDepth = 0;
  let ancestor = parentId;
  const ancestors = new Set<string>();
  while (ancestor !== null) {
    if (ancestor === id || ancestors.has(ancestor)) throw conflict('folder_cycle', 'Нельзя переместить папку в себя или в её вложенную папку.');
    ancestors.add(ancestor);
    parentDepth++;
    const node = known.get(ancestor);
    if (!node) throw missing();
    ancestor = node.parentId;
  }

  let subtreeHeight = 1;
  if (id !== null) {
    const children = new Map<string, string[]>();
    for (const item of items) {
      if (item.parentId !== null) children.set(item.parentId, [...(children.get(item.parentId) || []), item.id]);
    }
    const seen = new Set<string>();
    const stack: Array<{id: string; depth: number}> = [{id,depth:1}];
    while (stack.length) {
      const current = stack.pop()!;
      if (seen.has(current.id)) throw conflict('folder_cycle', 'Обнаружена циклическая структура папок.');
      seen.add(current.id);
      subtreeHeight = Math.max(subtreeHeight, current.depth);
      for (const child of children.get(current.id) || []) stack.push({id:child,depth:current.depth+1});
    }
  }
  if (parentDepth + subtreeHeight > MAX_FOLDER_DEPTH) throw conflict('folder_depth', 'Допустимо не более восьми уровней вложенности.');
}

export async function listFolders(authorId: string): Promise<FolderDto[]> {
  return ensureFolderLimit(await prisma.folder.findMany({
    where: { authorId },
    select,
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    take: MAX_FOLDER_COUNT + 1,
  }));
}

export async function createFolder(authorId: string, input: FolderInput): Promise<FolderDto> {
  const clean = folderSchema.parse(input);
  const parentId = clean.parentId ?? null;
  return prisma.$transaction(async tx => {
    const existing = ensureFolderLimit(await tx.folder.findMany({ where: { authorId }, select, take: MAX_FOLDER_COUNT + 1 }));
    if (existing.length >= MAX_FOLDER_COUNT) throw conflict('folder_limit', 'Допустимо не более 500 папок.');
    validatePlacement(existing, null, clean.name, parentId);
    return tx.folder.create({data:{authorId,name:clean.name,parentId},select});
  });
}

export async function updateFolder(authorId: string, id: string, input: FolderPatch): Promise<FolderDto> {
  folderIdSchema.parse(id);
  const clean = folderPatchSchema.parse(input);
  return prisma.$transaction(async tx => {
    const existing = ensureFolderLimit(await tx.folder.findMany({where:{authorId},select,take:MAX_FOLDER_COUNT+1}));
    const folder = existing.find(item => item.id === id);
    if (!folder) throw missing();
    const name = clean.name ?? folder.name;
    const parentId = clean.parentId === undefined ? folder.parentId : clean.parentId;
    validatePlacement(existing,id,name,parentId);
    return tx.folder.update({where:{id,authorId},data:{name,parentId},select});
  });
}

export async function deleteFolder(authorId: string,id: string): Promise<void> {
  folderIdSchema.parse(id);
  // A single conditional deletion protects children and all notes, including
  // soft-deleted/trash notes. No recursive deletion, cascade or reassignment.
  return prisma.$transaction(async tx => {
    const existing = await tx.folder.findFirst({where:{id,authorId},select:{id:true}});
    if (!existing) throw missing();
    const result = await tx.folder.deleteMany({
      where:{id,authorId,children:{none:{}},notes:{none:{}}}
    });
    if (result.count !== 1) throw conflict('folder_not_empty','Папка не пуста. Сначала переместите вложенные папки и все заметки, включая корзину.');
  });
}
