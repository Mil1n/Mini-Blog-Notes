import {describe,it,expect} from 'vitest';
import { backupSchema, importSchema, MAX_NOTE_CONTENT, BACKUP_FORMAT, BACKUP_VERSION, type BackupNote, type NotesBackup } from './schema.js';
import { backupMarkdown, buildImportPlan, getFolderPath, markdownTitle, remapLinks, TransferError } from './service.js';

const note=(id:string,overrides:Partial<BackupNote>={}):BackupNote=>({
  id,title:'Synthetic '+id,content:'Fixture',tags:['fixture'],category:'general',pinned:false,favorite:true,draft:false,...overrides
});
const backup=(notes:BackupNote[]):NotesBackup=>({format:BACKUP_FORMAT,version:BACKUP_VERSION,notes});
describe('Transfer schema and import planning',()=>{
  it('rejects invalid format, version, duplicates, unknown account fields, and oversized notes before writing',()=>{
    for(const value of [
      {...backup([note('a')]),version:2},
      {...backup([note('a')]),format:'other'},
      backup([note('a'),note('a')]),
      backup([note('a',{content:'x'.repeat(MAX_NOTE_CONTENT+1)})]),
      backup([note('a',{tags:Array.from({length:101},()=> 'tag')})]),
      {...backup([note('a')]),userId:'private'},
      backup([{...note('a'),authorId:'other'} as unknown as BackupNote]),
      backup([note('a',{folderPath:Array.from({length:9},()=> 'folder')})]),
      backup([note('a',{folderPath:['Folder']}),note('b',{folderPath:['folder']})]),
    ])expect(backupSchema.safeParse(value).success).toBe(false);
    expect(importSchema.safeParse({format:'markdown',filename:'n.md',content:'   '}).success).toBe(false);
  });
  it('builds fresh owner-scoped copies, remaps only included targets and keeps unresolved markers',()=>{
    const input={format:'json' as const,backup:backup([
      note('a',{content:'[[b|B]] / [[external|Other]] / [[external|Same]]',folderPath:['Root','Child']}),
      note('b',{content:'[[a|A]]',folderPath:['Root']}),
    ])};
    const plan=buildImportPlan('owner',input,[{id:'foreign',name:'Root',parentId:null}]);
    expect(plan.notes).toHaveLength(2); expect(plan.folders).toHaveLength(2);
    expect(plan.notes.map(n=>n.authorId)).toEqual(['owner','owner']);
    expect(plan.folders.every(folder=>folder.authorId==='owner')).toBe(true);
    expect(plan.folders[0].name).toMatch(/^Root \(импорт /);
    expect(plan.folders[1].parentId).toBe(plan.folders[0].id);
    expect(plan.notes[0].folderId).toBe(plan.folders[1].id);
    expect(plan.notes[0].id).not.toBe('a');
    expect(plan.notes[0].content).toContain('[['+plan.notes[1].id+'|B]]');
    const unresolved=[...plan.notes[0].content.matchAll(/\[\[(unresolved-[\w-]+)\|/g)].map(m=>m[1]);
    expect(unresolved).toHaveLength(2);expect(unresolved[0]).toBe(unresolved[1]);
    expect(plan.notes[1].content).toContain('[['+plan.notes[0].id+'|A]]');
    expect(plan.notes[0].favorite).toBe(true);
    const second=buildImportPlan('owner',input,[]);
    expect(second.notes[0].id).not.toBe(plan.notes[0].id);
  });
  it('preserves eight-level paths without a ninth wrapper and refuses folder capacity overflow',()=>{
    const path=Array.from({length:8},(_,i)=>'Level '+i);
    const input={format:'json' as const,backup:backup([note('a',{folderPath:path})])};
    const plan=buildImportPlan('owner',input,[]);
    expect(plan.folders).toHaveLength(8);expect(plan.folders.at(-1)?.name).toBe('Level 7');
    const existing=Array.from({length:499},(_,i)=>({id:String(i),name:'Folder '+i,parentId:null}));
    expect(()=>buildImportPlan('owner',input,existing)).toThrow(TransferError);
  });
  it('imports one Markdown file, using heading or safe filename, never treating unknown links as existing IDs',()=>{
    const plan=buildImportPlan('owner',{format:'markdown',filename:'../unsafe.md',content:'# Synthetic\n[[markdown-source|Example]]'},[]);
    expect(plan.notes).toHaveLength(1);expect(plan.notes[0].title).toBe('Synthetic');
    expect(plan.notes[0].content).toMatch(/\[\[unresolved-/);
    expect(plan.notes[0].folderId).toBeNull();
    expect(markdownTitle('C:\\tmp\\note.md','Plain text')).toBe('note');
    expect(plan.folders).toHaveLength(0);
  });
  it('enforces total bytes and all-or-nothing limits',()=>{
    const many=backup(Array.from({length:16},(_,i)=>note('n'+i,{content:'x'.repeat(100000)})));
    expect(()=>buildImportPlan('owner',{format:'json',backup:many},[])).toThrow(TransferError);
    expect(()=>buildImportPlan('owner',{format:'json',backup:backup([])},[])).toThrow(TransferError);
  });
});
describe('Export representations',()=>{
  it('reconstructs trusted folder chain and refuses missing or cyclic paths without disclosure',()=>{
    const folders=new Map([['a',{id:'a',name:'A',parentId:null}],['b',{id:'b',name:'B',parentId:'a'}]]);
    expect(getFolderPath('b',folders)).toEqual(['A','B']);
    expect(()=>getFolderPath('foreign',folders)).toThrow(TransferError);
    folders.set('a',{id:'a',name:'A',parentId:'b'} as never);
    expect(()=>getFolderPath('b',folders)).toThrow(TransferError);
  });
  it('Markdown includes all note bodies and metadata, not owner credentials',()=>{
    const markdown=backupMarkdown(backup([note('a',{title:'Alpha',content:'Body one',tags:['tag'],folderPath:['Folder']}),note('b',{title:'Beta',content:'Body two',draft:true})]));
    for(const fragment of ['## Alpha','Body one','## Beta','Body two','tag','Folder','черновик'])expect(markdown).toContain(fragment);
    expect(markdown).not.toContain('authorId');
  });
  it('leaves textual links alone and only remaps stable ID links',()=>{
    expect(remapLinks('[[Text]] [[ id | Label|extra ]] [[invalid id|A]]',new Map([['id','new']]),new Map())).toBe('[[Text]] [[new|Label|extra]] [[invalid id|A]]');
  });
});
