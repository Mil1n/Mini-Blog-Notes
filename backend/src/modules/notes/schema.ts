import { z } from 'zod';

export const noteSchema = z.object({
  title: z.string().trim().min(1).max(120),
  content: z.string().trim().min(1).max(100000),
  tags: z.array(z.string().max(120)).max(100).default([]),
  category: z.string().trim().min(1).max(120).default('general'),
  pinned: z.boolean().default(false),
  favorite: z.boolean().default(false),
  draft: z.boolean().default(false),
  folderId: z.string().min(1).max(100).nullable().optional(),
});
export const notePatchSchema = noteSchema.partial().extend({expectedUpdatedAt:z.string().datetime().optional()});
export type NoteInput = z.infer<typeof noteSchema>;
export type NotePatch = z.infer<typeof notePatchSchema>;
