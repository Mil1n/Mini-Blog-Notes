import {describe,it,expect} from 'vitest';
import {wikiTitles,wikiRelations} from '../frontend/src/shared/utils/wiki';
import type {Note} from '../frontend/src/app/store/notesStore';
const note=(id:string,title:string,content:string):Note=>({id,title,content,tags:[],category:'general',draft:false,pinned:false,favorite:false});
describe('wiki',()=>{
 it('extracts unique title links and resolves Unicode backlinks',()=>{
  const a=note('a','План','[[Задачи]] [[Задачи]] [[Нет]]'),b=note('b','задачи','[[ПЛАН]]'),c=note('c','Задачи','');
  expect(wikiTitles(a.content)).toEqual(['Задачи','Нет']);
  const r=wikiRelations(a,[a,b,c]);
  expect(r.links[0].targets.map(n=>n.id)).toEqual(['b','c']);expect(r.links[1].targets).toEqual([]);expect(r.backlinks.map(n=>n.id)).toEqual(['b']);
 });
});

 it('stable links keep working after a rename, including a label with a pipe',()=>{
 const a=note('a','Source','[[ b |Old title|alias]]'),b=note('b','New title','');
 expect(wikiRelations(a,[a,b]).links[0].targets.map(n=>n.id)).toEqual(['b']);
 expect(wikiRelations(b,[a,b]).backlinks.map(n=>n.id)).toEqual(['a']);
});
