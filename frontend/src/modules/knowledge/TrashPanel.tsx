import { useEffect,useRef,useState } from 'react';
import type { Note } from '../../app/store/notesStore';
import { request } from '../../shared/api/client';

type Deleted = Note & {deletedAt:string;updatedAt:string};
type Restored = Note & {folderFallback?:boolean};
type TrashResponse = {items:Deleted[];nextCursor:string|null};
const stamp=(value:string)=>{const date=new Date(value);return Number.isNaN(date.getTime())?'Unknown date':date.toLocaleString();};
const buttonClass='rounded-lg border border-current px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50';
export function TrashPanel({onRestored}:{onRestored:(note:Note)=>void}){
  const [data,setData]=useState<TrashResponse|null>(null);
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState<string|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [revision,setRevision]=useState(0);const current=useRef<AbortController|null>(null);
  useEffect(()=>{
    const controller=new AbortController();current.current=controller;setData(null);setLoading(true);setSaving(null);setError('');
    request<TrashResponse>('/history/trash',{signal:controller.signal}).then(result=>{if(!controller.signal.aborted)setData(result);}).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Could not load trash.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>{controller.abort();current.current?.abort();};
  },[revision]);
  async function more(){
    if(!data?.nextCursor||loading||saving)return;setLoading(true);setError('');const controller=new AbortController();current.current=controller;
    try{const result=await request<TrashResponse>('/history/trash?cursor='+encodeURIComponent(data.nextCursor),{signal:controller.signal});if(!controller.signal.aborted)setData(old=>old?{...result,items:[...old.items,...result.items.filter(v=>!old.items.some(x=>x.id===v.id))]}:result);}
    catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Could not load more notes. Refresh the list.');}finally{if(!controller.signal.aborted)setLoading(false);}
  }
  async function restore(note:Deleted){
    if(saving||loading||!window.confirm('Return this deleted note to your active notes?'))return;
    setSaving(note.id);setError('');setNotice('');const controller=new AbortController();current.current=controller;
    try{const restored=await request<Restored>(`/history/trash/${encodeURIComponent(note.id)}/restore`,{method:'POST',body:JSON.stringify({expectedUpdatedAt:note.updatedAt}),signal:controller.signal});if(controller.signal.aborted)return;
      onRestored(restored);setNotice(restored.folderFallback?'Note restored without its unavailable folder.':'Note restored to your active notes.');setRevision(r=>r+1);
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Restore failed. Please refresh the trash.');}finally{if(!controller.signal.aborted)setSaving(null);}
  }
  return <section className="space-y-4 rounded-xl border border-slate-400/40 p-4" aria-label="Trash">
    <header className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Trash</h2><button className={buttonClass} type="button" disabled={loading||!!saving} onClick={()=>{setNotice('');setRevision(r=>r+1);}}>Refresh</button></header>
    <p className="text-sm opacity-80">Deleted notes are kept here and can be restored. Nothing is permanently deleted from this panel.</p>
    {notice&&<p role="status" className="text-sm break-words">{notice}</p>}{error&&<p role="alert" className="text-sm break-words">{error}</p>}{loading&&<p role="status">Loading trash…</p>}
    {!loading&&data?.items.length===0&&<p>Your trash is empty.</p>}
    <div className="space-y-3">{data?.items.map(note=><article key={note.id} className="min-w-0 rounded-lg border border-slate-400/30 p-3"><h3 className="break-words font-semibold">{note.title}</h3><p className="text-xs opacity-80">Deleted <time dateTime={note.deletedAt}>{stamp(note.deletedAt)}</time></p><details className="my-2"><summary className="cursor-pointer text-sm">Preview note</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-500/10 p-2 text-sm">{note.content}</pre></details><button className={buttonClass} type="button" disabled={loading||!!saving} onClick={()=>void restore(note)}>{saving===note.id?'Restoring…':'Restore note'}</button></article>)}</div>
    {data?.nextCursor&&<button className={buttonClass} type="button" disabled={loading||!!saving} onClick={()=>void more()}>Load more deleted notes</button>}
  </section>;
}
