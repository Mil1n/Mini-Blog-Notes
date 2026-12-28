import { describe, expect, it } from 'vitest';
import { flattenFolders, descendantIds } from './FolderPanel';
const folders=[
  {id:'c',name:'Вложенная',parentId:'a'},
  {id:'a',name:'Учёба',parentId:null},
  {id:'d',name:'Задачи',parentId:'c'},
  {id:'b',name:'Работа',parentId:null}
];
describe('Folder tree presentation',()=>{
  it('flattens child paths under roots regardless of response order',()=>{
    const rows=flattenFolders(folders);
    expect(rows.map(r=>r.id)).toEqual(['b','a','c','d']);
    expect(rows.find(r=>r.id==='d')).toMatchObject({depth:2,path:'Учёба / Вложенная / Задачи'});
  });
  it('excludes self and descendants from move destination options',()=>{
    expect([...descendantIds(folders,'a')].sort()).toEqual(['a','c','d']);
    expect([...descendantIds(folders,'b')]).toEqual(['b']);
  });
  it('defensive rendering terminates malformed cycles or orphan parent IDs',()=>{
    const broken=[{id:'a',name:'a',parentId:'b'},{id:'b',name:'b',parentId:'a'},{id:'x',name:'Orphan',parentId:'unknown'}];
    expect(flattenFolders(broken)).toHaveLength(3);
    expect([...descendantIds(broken,'a')].sort()).toEqual(['a','b']);
  });
});
