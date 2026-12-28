import { z } from 'zod';

export const MAX_FOLDER_COUNT = 500;
export const MAX_FOLDER_DEPTH = 8;
export const folderIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
export const folderNameSchema = z.string().trim().min(1).max(80)
  .refine(value => !/[\p{Cc}\p{Cf}]/u.test(value), 'Folder name contains control characters');
export const folderSchema = z.object({
  name: folderNameSchema,
  parentId: folderIdSchema.nullable().optional(),
}).strict();
export const folderPatchSchema = folderSchema.partial()
  .refine(value => value.name !== undefined || value.parentId !== undefined, 'Empty folder update');

export type FolderInput = z.infer<typeof folderSchema>;
export type FolderPatch = z.infer<typeof folderPatchSchema>;
