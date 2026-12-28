import { z } from 'zod';
import { folderNameSchema, MAX_FOLDER_DEPTH } from '../folders/schema.js';

export const BACKUP_FORMAT = 'mil1n-notes-backup';
export const BACKUP_VERSION = 1;
export const MAX_TRANSFER_NOTES = 1000;
// Leave space below the application's 2 MiB JSON request body limit.
export const MAX_TRANSFER_BYTES = 1_500_000;
export const MAX_NOTE_CONTENT = 100_000;
export const sourceIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
export const backupNoteSchema = z.object({
  id: sourceIdSchema,
  title: z.string().min(1).max(120).refine(v => !!v.trim(), 'Note title is blank'),
  content: z.string().min(1).max(MAX_NOTE_CONTENT).refine(v => !!v.trim(), 'Note content is blank'),
  tags: z.array(z.string().max(120)).max(100),
  category: z.string().min(1).max(120).refine(v=>!!v.trim(),'Note category is blank'),
  pinned: z.boolean(),
  favorite: z.boolean(),
  draft: z.boolean(),
  folderPath: z.array(folderNameSchema).max(MAX_FOLDER_DEPTH).optional(),
}).strict();
export const backupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  notes: z.array(backupNoteSchema).max(MAX_TRANSFER_NOTES),
}).strict().superRefine((backup,ctx)=>{
  const ids=new Set<string>();
  const folders=new Map<string,string>();
  for (const [index,note] of backup.notes.entries()) {
    if(ids.has(note.id))ctx.addIssue({code:z.ZodIssueCode.custom,path:['notes',index,'id'],message:'Duplicate source note ID'});
    ids.add(note.id);
    // Folder names are unique case-insensitively at each level. Reject
    // ambiguous paths rather than silently merging incompatible hierarchies.
    const path=note.folderPath??[];
    for(let i=1;i<=path.length;i++){
      const part=path.slice(0,i);
      const key=JSON.stringify(part.map(name=>name.normalize('NFC').toLowerCase()));
      const exact=JSON.stringify(part);
      const previous=folders.get(key);
      if(previous&&previous!==exact)ctx.addIssue({code:z.ZodIssueCode.custom,path:['notes',index,'folderPath'],message:'Ambiguous folder name'});
      else folders.set(key,exact);
    }
  }
});
export const importSchema = z.discriminatedUnion('format', [
  z.object({format:z.literal('json'),backup:backupSchema}).strict(),
  z.object({format:z.literal('markdown'),filename:z.string().min(1).max(250),content:z.string().min(1).max(MAX_NOTE_CONTENT).refine(v=>!!v.trim(),'Markdown is blank')}).strict(),
]);
export type BackupNote = z.infer<typeof backupNoteSchema>;
export type NotesBackup = z.infer<typeof backupSchema>;
export type ImportInput = z.infer<typeof importSchema>;
export const sizeOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8');
