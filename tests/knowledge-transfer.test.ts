import { describe,it,expect } from 'vitest';
import { previewTransfer } from '../frontend/src/modules/knowledge/TransferPanel';
const note=(override:Record<string,unknown>={})=>({id:'alpha',title:'Fixture',content:'Body',tags:['tag'],category:'general',pinned:false,favorite:false,draft:false,...override});
const file=(notes:unknown[])=>JSON.stringify({format:'mil1n-notes-backup',version:1,notes});
describe('local transfer preview',()=>{
  it('previews valid JSON without transforming note IDs or sending data',()=>{
    const p=previewTransfer(file([note(),note({id:'beta',title:'Second',folderPath:['Folder']})]),'backup.json');
    expect(p.count).toBe(2);expect(p.titles).toEqual(['Fixture','Second']);
    expect(p.payload.format).toBe('json');
  });
  it('rejects malformed, duplicate, account fields and oversized JSON notes before upload',()=>{
    for(const raw of ['{',file([note(),note()]),file([note({authorId:'private'})]),file([note({content:'x'.repeat(100001)})]),file([note({folderPath:['Folder']}),note({id:'beta',folderPath:['folder']})])])expect(()=>previewTransfer(raw,'bad.json')).toThrow();
    expect(()=>previewTransfer('x'.repeat(1500001),'too-large.md')).toThrow();
  });
  it('Markdown chooses one note, rejects blank or unrelated extension',()=>{
    const p=previewTransfer('# Imported heading\nText','notes.md');
    expect(p.count).toBe(1);expect(p.titles).toEqual(['Imported heading']);
    expect(p.payload).toEqual({format:'markdown',filename:'notes.md',content:'# Imported heading\nText'});
    expect(()=>previewTransfer('   ','notes.md')).toThrow();
    expect(()=>previewTransfer('text','notes.html')).toThrow();
  });
});
