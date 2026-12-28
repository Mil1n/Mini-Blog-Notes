import type { Note } from '../../app/store/notesStore';
const key=(value:string)=>value.normalize('NFKC').trim().toLowerCase();
export function wikiTitles(content:string):string[] {
  return [...new Set([...content.matchAll(/\[\[([^\[\]\r\n]{1,120})\]\]/g)].map(m=>m[1].trim()).filter(Boolean))];
}
export function wikiRelations(note:Note,notes:Note[]) {
  const title=key(note.title);
  const links=wikiTitles(note.content).map(label=>({label,targets:notes.filter(n=>key(n.title)===key(label)&&n.id!==note.id)}));
  const backlinks=notes.filter(n=>n.id!==note.id&&wikiTitles(n.content).some(t=>key(t)===title));
  return {links,backlinks};
}
