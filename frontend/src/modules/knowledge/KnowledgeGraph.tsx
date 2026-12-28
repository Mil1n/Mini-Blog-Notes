import { useEffect, useId, useMemo, useState } from 'react';
import { useAuthStore } from '../../app/store/authStore';
import { request } from '../../shared/api/client';
import { graphLayout, type GraphResponse, type GraphIssue, type Position } from './graph-layout';

type Props = { onOpen:(id:string)=>void; revision?:number };
type Result = { author:string; data:GraphResponse|null; loading:boolean; error:string };
const empty:Result={author:'',data:null,loading:false,error:''};
const issueText:Record<GraphIssue['kind'],string>={
  missing:'Target not found among your active notes',
  ambiguous:'Several notes have this title — use a stable ID link',
  partial:'Target cannot be confirmed in the bounded graph',
  invalid:'Unsupported or malformed link',
};
const truncationText:Record<string,string>={
  notes:'Only the most recently updated notes fit the graph. Title links are not guessed when unseen notes could share the title.',
  content:'Some note text was outside the scanning limit.',
  references:'Some notes exceeded the per-note link limit.',
  edges:'Some resolved edges could not be displayed.',
  issues:'Some unresolved link details could not be displayed.',
};
function color(category:string) {
  let hash=0;for(const letter of category)hash=(Math.imul(hash,31)+letter.charCodeAt(0))|0;
  return ['#0f766e','#2563eb','#7c3aed','#c2410c','#be185d','#4d7c0f','#0369a1'][Math.abs(hash)%7];
}
function route(a:Position,b:Position,r:number,self:boolean) {
  if(self)return `M ${a.x-r*.65} ${a.y-r*.65} C ${a.x-30} ${a.y-37}, ${a.x+30} ${a.y-37}, ${a.x+r*.65} ${a.y-r*.65}`;
  const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1;
  return `M ${a.x+dx/len*r} ${a.y+dy/len*r} L ${b.x-dx/len*(r+3)} ${b.y-dy/len*(r+3)}`;
}

export function KnowledgeGraph({onOpen,revision=0}:Props) {
  const author=useAuthStore(state=>state.user?.id||'');
  const [result,setResult]=useState<Result>(empty);
  const [selected,setSelected]=useState('');
  const [query,setQuery]=useState('');
  const [scope,setScope]=useState<'all'|'nearby'>('all');
  const [refresh,setRefresh]=useState(0);
  const markerId='knowledge-arrow-'+useId().replace(/:/g,'');
  useEffect(()=>{
    if(!author){setResult(empty);setSelected('');return;}
    const controller=new AbortController();
    setResult({author,data:null,loading:true,error:''});
    request<GraphResponse>('/graph',{signal:controller.signal,cache:'no-store'})
      .then(data=>{
        if(controller.signal.aborted)return;
        setResult({author,data,loading:false,error:''});
        setSelected(current=>data.nodes.some(node=>node.id===current)?current:data.nodes[0]?.id||'');
        if(data.nodes.length>120)setScope('nearby');
      })
      .catch(error=>{if(!controller.signal.aborted)setResult({author,data:null,loading:false,error:error instanceof Error?error.message:'Could not load graph.'});});
    return ()=>controller.abort();
  },[author,revision,refresh]);
  // Never render another author's last response while a new account is loading.
  const data=result.author===author&&author?result.data:null;
  const chosen=data?.nodes.find(node=>node.id===selected);
  const visibleId=chosen?.id||data?.nodes[0]?.id||'';
  const active=data?.nodes.find(node=>node.id===visibleId);
  const map=useMemo(()=>data?graphLayout(data.nodes,data.edges,visibleId,scope):null,[data,visibleId,scope]);
  const byId=useMemo(()=>new Map(data?.nodes.map(node=>[node.id,node])||[]),[data]);
  const filtered=useMemo(()=>{
    const key=query.trim().toLowerCase();
    return data?.nodes.filter(node=>!key||`${node.title} ${node.category}`.toLowerCase().includes(key))||[];
  },[data,query]);
  const outgoing=data?.edges.filter(edge=>edge.source===visibleId)||[];
  const incoming=data?.edges.filter(edge=>edge.target===visibleId)||[];
  const issues=data?.issues.filter(issue=>issue.source===visibleId)||[];
  const listButton=(id:string,label:string)=>(
    <button key={id} type="button" className="rounded border px-2 py-1 text-left break-all hover:bg-slate-100 dark:hover:bg-slate-800" onClick={()=>setSelected(id)}>{label}</button>
  );
  const edgeList=(edges:typeof outgoing,other:(edge:typeof outgoing[number])=>string)=>(
    edges.length?<ul className="space-y-1">{edges.map(edge=>{
      const id=other(edge),node=byId.get(id);
      return <li key={JSON.stringify([edge.source,edge.target])}>{listButton(id,`${node?.title||'Note'} · ${edge.count} link${edge.count===1?'':'s'}`)}</li>;
    })}</ul>:<p className="text-sm text-slate-500">None in this graph.</p>
  );
  return <section className="grid gap-3 rounded-xl border bg-white p-4 dark:bg-slate-900" aria-label="Knowledge graph">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="font-semibold">Knowledge graph</h2><p className="text-sm text-slate-500">Links across your active library, not just the notes currently loaded in the list.</p></div>
      <button type="button" className="rounded border px-3 py-2" onClick={()=>setRefresh(value=>value+1)} disabled={!author||result.loading}>Refresh graph</button>
    </div>
    {!author&&<p className="text-sm text-slate-500">Log in to view your own graph.</p>}
    {author&&(result.author!==author||result.loading)&&<p role="status" className="text-sm text-slate-500">Loading graph…</p>}
    {result.author===author&&result.error&&<p role="alert" className="rounded bg-red-50 p-2 text-red-700 dark:bg-red-950 dark:text-red-200">{result.error}</p>}
    {data&&<>
      <div className="flex flex-wrap gap-2 text-sm">
        <span className="rounded border px-2 py-1">{data.nodes.length} / {data.totalNotes} active notes</span>
        <span className="rounded border px-2 py-1">{data.edges.length} directed edges</span>
        <span className="rounded border px-2 py-1">{data.stats.issueReferences} unresolved references scanned</span>
      </div>
      {data.truncated&&<div role="status" className="rounded border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
        <strong>Partial graph — bounded scan</strong>
        <ul className="list-disc pl-5">{data.truncation.map(reason=><li key={reason}>{truncationText[reason]||'Some graph data was omitted.'}</li>)}</ul>
        <p>Up to {data.limits.nodes} notes, {data.limits.referencesPerNote} links per note and {data.limits.contentTotal.toLocaleString()} text characters in total. Counts describe scanned data only.</p>
      </div>}
      {!data.nodes.length?<p className="text-sm text-slate-500">No active notes yet. Create a note to begin.</p>:map&&active&&<>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="rounded border px-3 py-2 aria-pressed:bg-slate-200 dark:aria-pressed:bg-slate-700" aria-pressed={scope==='all'} onClick={()=>setScope('all')}>Overview</button>
          <button type="button" className="rounded border px-3 py-2 aria-pressed:bg-slate-200 dark:aria-pressed:bg-slate-700" aria-pressed={scope==='nearby'} onClick={()=>setScope('nearby')}>Selected neighborhood</button>
          <small className="text-slate-500">Arrows point from the linking note to its target.</small>
        </div>
        <div className="rounded border bg-slate-50 p-1 dark:bg-slate-950">
          <svg viewBox={`0 0 ${map.width} ${map.height}`} role="group" aria-label="Interactive note graph. Select a note in the graphic or keyboard-accessible list." className="block h-auto w-full" style={{maxHeight:560}}>
            <defs><marker id={markerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="#64748b"/></marker></defs>
            {map.edges.map(edge=>{
              const a=map.positions.get(edge.source)!,b=map.positions.get(edge.target)!;
              const selectedEdge=edge.source===visibleId||edge.target===visibleId;
              return <path key={JSON.stringify([edge.source,edge.target])} d={route(a,b,scope==='nearby'?13:8,edge.source===edge.target)} fill="none" stroke={selectedEdge?'#0284c7':'#64748b'} strokeWidth={selectedEdge?2.5:1.2} opacity={selectedEdge ? .9 : .35} markerEnd={`url(#${markerId})`}>
                <title>{byId.get(edge.source)?.title} → {byId.get(edge.target)?.title} ({edge.count})</title>
              </path>;
            })}
            {map.nodes.map(node=>{
              const pos=map.positions.get(node.id)!,selectedNode=node.id===visibleId;
              const radius=selectedNode?14:scope==='nearby'?11:7;
              const label=node.title.length>25?node.title.slice(0,23)+'…':node.title;
              return <g key={node.id} role="button" aria-label={`Select ${node.title}, ${node.category}`} aria-pressed={selectedNode}
                tabIndex={map.nodes.length<=49||selectedNode?0:-1} className="cursor-pointer focus:outline focus:outline-2 focus:outline-sky-500"
                onClick={()=>setSelected(node.id)}
                onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();setSelected(node.id);}}}>
                <title>{node.title} · {node.category}</title>
                <circle cx={pos.x} cy={pos.y} r={Math.max(radius+4,13)} fill="transparent"/>
                <circle cx={pos.x} cy={pos.y} r={radius} fill={color(node.category)} stroke={selectedNode?'#f59e0b':'#f8fafc'} strokeWidth={selectedNode?4:1.5}/>
                {(selectedNode||map.nodes.length<=15)&&<text x={pos.x} y={pos.y-radius-8} textAnchor="middle" fill="currentColor" fontSize="13" paintOrder="stroke" strokeWidth="2" stroke="none">{label}</text>}
              </g>;
            })}
          </svg>
          {map.hiddenNeighbors>0&&<p className="p-2 text-sm text-slate-500">Showing 48 of {map.neighborCount} neighbors. All retained links are listed below.</p>}
        </div>
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="min-w-0 rounded border p-3">
            <label className="grid gap-1 text-sm font-medium">Find a note<input className="min-w-0 rounded border p-2" type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Title or category"/></label>
            <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto">
              {filtered.map(node=><li key={node.id}><button type="button" className="block w-full rounded border px-2 py-2 text-left aria-pressed:bg-sky-100 dark:aria-pressed:bg-sky-900" aria-pressed={visibleId===node.id} onClick={()=>setSelected(node.id)}>
                <span className="block break-words font-medium">{node.title}</span><small className="text-slate-500">{node.category}{node.draft?' · Draft':''} · {node.id.slice(-6)}</small>
              </button></li>)}
            </ul>
            {!filtered.length&&<p className="text-sm text-slate-500">No matching notes.</p>}
          </div>
          <aside className="min-w-0 space-y-3 rounded border p-3" aria-label="Selected note connections">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="break-all font-semibold">{active.title}</h3>
              <button type="button" className="rounded bg-slate-900 px-3 py-2 text-white dark:bg-slate-700" onClick={()=>onOpen(active.id)}>Open note</button>
            </div>
            <div><h4 className="text-sm font-semibold">Outgoing links ({outgoing.length})</h4>{edgeList(outgoing,edge=>edge.target)}</div>
            <div><h4 className="text-sm font-semibold">Backlinks ({incoming.length})</h4>{edgeList(incoming,edge=>edge.source)}</div>
            <div><h4 className="text-sm font-semibold">Unresolved links ({issues.reduce((n,issue)=>n+issue.count,0)})</h4>
              {issues.length?<ul className="max-h-64 space-y-2 overflow-auto text-sm">{issues.map((issue,index)=><li className="rounded border p-2" key={index}>
                <strong className="block break-all">[[{issue.label}]]{issue.count>1?` ×${issue.count}`:''}</strong>
                <p className="text-slate-500">{issueText[issue.kind]}</p>
                {issue.candidates?.length? <div className="mt-1 flex flex-wrap gap-1">{issue.candidates.map(id=>listButton(id,byId.get(id)?.title||'Candidate'))}</div>:null}
              </li>)}</ul>:<p className="text-sm text-slate-500">None found in scanned text.</p>}
            </div>
          </aside>
        </div>
        <p className="text-xs text-slate-500">Use [[Title]] for a unique note title, or [[id|Title]] to point to a specific note even if its title changes. Missing links do not reveal another account’s notes.</p>
      </>}
    </>}
  </section>;
}
