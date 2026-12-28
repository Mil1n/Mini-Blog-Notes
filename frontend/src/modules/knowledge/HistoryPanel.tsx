import { useEffect, useRef, useState } from 'react';
import type { Note } from '../../app/store/notesStore';
import { request } from '../../shared/api/client';

type Version = {id:string;title:string;content:string;tags:string[];category:string;pinned:boolean;favorite:boolean;draft:boolean;folderId:string|null;createdAt:string};
type HistoryResponse = {items:Version[];nextCursor:string|null;noteUpdatedAt:string};
type Restored = Note & {folderFallback?:boolean};
type Props = {noteId:string;onClose:()=>void;onRestored:(note:Note)=>void};
const stamp=(value:string)=>{const date=new Date(value);return Number.isNaN(date.getTime())?'Unknown date':date.toLocaleString();};
const buttonClass='rounded-lg border border-current px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50';
const path=(noteId:string)=>`/history/${encodeURIComponent(noteId)}`;

export function HistoryPanel({noteId,onClose,onRestored}:Props){
  const [data,setData]=useState<HistoryResponse|null>(null);
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState<string|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [revision,setRevision]=useState(0);
  const current=useRef<AbortController|null>(null);
  useEffect(()=>{
    const controller=new AbortController();current.current=controller;setLoading(true);setSaving(null);setData(null);setError('');
    request<HistoryResponse>(path(noteId),{signal:controller.signal}).then(result=>{if(!controller.signal.aborted)setData(result);}).catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Could not load history.');}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>{controller.abort();current.current?.abort();};
  },[noteId,revision]);
  async function more(){
    if(!data?.nextCursor||loading||saving)return;
    setLoading(true);setError('');const controller=new AbortController();current.current=controller;
    try{const result=await request<HistoryResponse>(path(noteId)+'?cursor='+encodeURIComponent(data.nextCursor),{signal:controller.signal});if(controller.signal.aborted)return;
      if(result.noteUpdatedAt!==data.noteUpdatedAt){setData(null);setNotice('This note changed while you were browsing. Refresh its history before restoring.');return;}
      setData(old=>old?{...result,items:[...old.items,...result.items.filter(v=>!old.items.some(x=>x.id===v.id))]}:result);
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Could not load versions.');}finally{if(!controller.signal.aborted)setLoading(false);}
  }
  async function restore(version:Version){
    if(!data||saving||loading||!window.confirm('Replace the current note with this earlier version? The current note will be saved as a new version first.'))return;
    setSaving(version.id);setError('');setNotice('');const controller=new AbortController();current.current=controller;
    try{const restored=await request<Restored>(path(noteId)+'/'+encodeURIComponent(version.id)+'/restore',{method:'POST',body:JSON.stringify({expectedUpdatedAt:data.noteUpdatedAt}),signal:controller.signal});if(controller.signal.aborted)return;
      onRestored(restored);setNotice(restored.folderFallback?'Version restored. Its original folder is no longer available, so the note is unfiled.':'Version restored. The previous note was preserved in history.');setRevision(n=>n+1);
    }catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'Restore failed. Refresh history and try again.');}finally{if(!controller.signal.aborted)setSaving(null);}
  }
  return <section className="space-y-4 rounded-xl border border-slate-400/40 p-4" aria-label="Version history">
    <header className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Version history</h2><div className="flex flex-wrap gap-2"><button className={buttonClass} type="button" disabled={loading||!!saving} onClick={()=>{setNotice('');setRevision(n=>n+1);}}>Refresh</button><button type="button" className={buttonClass} disabled={!!saving} onClick={onClose}>Close</button></div></header>
    <p className="text-sm opacity-80">Earlier snapshots. Restoring replaces the editable fields and preserves the current note as another version. History is loaded in pages.</p>
    {notice&&<p role="status" className="text-sm break-words">{notice}</p>}{error&&<p role="alert" className="text-sm break-words">{error}</p>}{loading&&<p role="status">Loading history…</p>}
    {!loading&&data?.items.length===0&&<p>No earlier versions yet. Edit the note to start its history.</p>}
    <div className="space-y-3">{data?.items.map(version=><article key={version.id} className="min-w-0 rounded-lg border border-slate-400/30 p-3">
      <h3 className="break-words font-semibold">{version.title}</h3><time dateTime={version.createdAt} className="text-xs opacity-80">{stamp(version.createdAt)}</time>
      <p className="break-words text-sm opacity-80">{version.category}{version.tags.length?' · '+version.tags.join(', '):''}{version.pinned?' · Pinned':''}{version.favorite?' · Favorite':''}{version.draft?' · Draft':''}</p>
      <details className="my-2"><summary className="cursor-pointer text-sm">Preview snapshot</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-500/10 p-2 text-sm">{version.content}</pre></details>
      <button className={buttonClass} type="button" disabled={loading||!!saving} onClick={()=>void restore(version)}>{saving===version.id?'Restoring…':'Restore version'}</button>
    </article>)}</div>
    {data?.nextCursor&&<button className={buttonClass} type="button" disabled={loading||!!saving} onClick={()=>void more()}>Load older versions</button>}
  </section>;
}
