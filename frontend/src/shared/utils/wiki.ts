import type { Note } from '../../app/store/notesStore';
const key=(value:string)=>value.normalize('NFKC').trim().toLowerCase();
type WikiLink={label:string,id?:string};
export function wikiLinks(content:string):WikiLink[] {
  const links=new Map<string,WikiLink>();
  for(const match of content.matchAll(/\[\[([^\[\]\r\n]{1,260})\]\]/g)){
    const value=match[1].trim();if(!value)continue;
    const separator=value.indexOf('|');
    const id=separator<0?'':value.slice(0,separator).trim();
    const label=separator<0?value:value.slice(separator+1).trim();
    if(separator>=0&&(!/^[A-Za-z0-9_-]{1,128}$/.test(id)||!label))continue;
    const link=id?{id,label}:{label};
    if(link.label&&link.label.length<=120)links.set(link.id?'id:'+link.id:'name:'+key(link.label),link);
  }
  return [...links.values()];
}
export function wikiTitles(content:string):string[] {return [...new Set(wikiLinks(content).map(link=>link.label))];}
export function wikiRelations(note:Note,notes:Note[]) {
  const points=(link:WikiLink,target:Note)=>link.id?link.id===target.id:key(link.label)===key(target.title);
  const links=wikiLinks(note.content).map(link=>({label:link.label,id:link.id,targets:notes.filter(n=>points(link,n)&&n.id!==note.id)}));
  const backlinks=notes.filter(n=>n.id!==note.id&&wikiLinks(n.content).some(link=>points(link,note)));
  return {links,backlinks};
}
