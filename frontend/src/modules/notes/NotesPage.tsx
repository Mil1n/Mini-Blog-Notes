import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { useAuthStore } from '../../app/store/authStore';
import { useNotesStore, type Note } from '../../app/store/notesStore';
import { api, request, type NotesQuery } from '../../shared/api/client';
import { wikiRelations } from '../../shared/utils/wiki';
import { FolderPanel, type FolderDto } from '../knowledge/FolderPanel';
import { KnowledgeGraph } from '../knowledge/KnowledgeGraph';
import { HistoryPanel } from '../knowledge/HistoryPanel';
import { TrashPanel } from '../knowledge/TrashPanel';
import { TransferPanel } from '../knowledge/TransferPanel';
import { TemplatesPanel } from '../knowledge/TemplatesPanel';
import { emptyDraft, readDraft, writeDraft, clearDraft, type DraftForm } from '../knowledge/draftStorage';

type Tab='notes'|'graph'|'trash'|'transfer';
type Filter='all'|'pinned'|'favorite'|'draft';
const message=(err:unknown)=>err instanceof Error?err.message:'Operation failed';
const fresh=():DraftForm=>({...emptyDraft});
const formFrom=(note:Note):DraftForm=>({title:note.title,content:note.content,tags:note.tags.join(', '),category:note.category,folderId:note.folderId??null});
const hasText=(draft:DraftForm)=>!!(draft.title.trim()||draft.content.trim()||draft.tags.trim());
const tabNames:Record<Tab,string>={notes:'Notes',graph:'Knowledge graph',trash:'Trash',transfer:'Import / export'};
const tagList=(value:string)=>[...new Set(value.split(',').map(tag=>tag.trim().toLowerCase()).filter(Boolean))];

const Markdown=({content}:{content:string})=><div className="kh-markdown prose prose-slate max-w-none dark:prose-invert"><ReactMarkdown components={{
  img:({alt,src})=><span className="kh-image-placeholder">{alt||'Image'}{src&&/^https?:\/\//i.test(src)?<> · <a href={src} target="_blank" rel="noreferrer noopener">Open image</a></>:null}</span>,
  a:({children,href})=><a href={href} target="_blank" rel="noreferrer noopener">{children}</a>
}}>{content}</ReactMarkdown></div>;

export const NotesPage=()=>{
  const user=useAuthStore(state=>state.user);
  const owner=user?.id??null; // RootLayout only renders this view with verified identity or guest.
  const shareNotes=useNotesStore(state=>state.setNotes);
  const [tab,setTab]=useState<Tab>('notes');
  const [notes,setNotes]=useState<Note[]>([]);
  const [folders,setFolders]=useState<FolderDto[]>([]);
  const [folder,setFolder]=useState<string|null>(null);
  const [draft,setDraft]=useState<DraftForm>(()=>readDraft(owner));
  const [editing,setEditing]=useState<Note|null>(null);
  const [queryInput,setQueryInput]=useState('');
  const [query,setQuery]=useState('');
  const [filter,setFilter]=useState<Filter>('all');
  const [revision,setRevision]=useState(0);
  const [cursor,setCursor]=useState<string|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const [formError,setFormError]=useState('');
  const [notice,setNotice]=useState('');
  const [saving,setSaving]=useState(false);
  const [busy,setBusy]=useState<string|null>(null);
  const [localOk,setLocalOk]=useState(true);
  const [historyId,setHistoryId]=useState<string|null>(null);
  const [focused,setFocused]=useState<Note|null>(null);
  const [templateOpen,setTemplateOpen]=useState(false);
  const [folderOpen,setFolderOpen]=useState(false);
  const [linkQuery,setLinkQuery]=useState('');
  const [linkOptions,setLinkOptions]=useState<Note[]>([]);
  const [linkTarget,setLinkTarget]=useState('');
  const [linkError,setLinkError]=useState('');
  const generation=useRef(0);
  const openGeneration=useRef(0);
  const options=useMemo<NotesQuery>(()=>({q:query,folderId:folder||undefined,pinned:filter==='pinned',favorite:filter==='favorite',draft:filter==='draft',limit:50}),[query,folder,filter]);

  useEffect(()=>{
    if(!editing)setLocalOk(writeDraft(owner,draft));
  },[draft,editing,owner]);
  useEffect(()=>{
    const timer=setTimeout(()=>setQuery(queryInput.trim()),250);
    return()=>clearTimeout(timer);
  },[queryInput]);
  useEffect(()=>{
    const id=++generation.current;
    setNotes([]);setCursor(null);setError('');shareNotes([]);
    if(!owner){setLoading(false);return;}
    setLoading(true);
    api.listNotes(options).then(result=>{
      if(id!==generation.current)return;
      setNotes(result.items);shareNotes(result.items);setCursor(result.nextCursor);setLoading(false);
    }).catch(err=>{
      if(id!==generation.current)return;
      setError(message(err));setLoading(false);
    });
    return()=>{generation.current++;};
  },[owner,options,revision,shareNotes]);
  useEffect(()=>{
    if(!owner){setFolders([]);return;}
    let current=true;
    request<FolderDto[]>('/folders').then(result=>{
      if(!current)return;setFolders(result);
      // A folder deleted elsewhere is no longer a valid filter.
      setFolder(old=>old&&old!=='unfiled'&&!result.some(f=>f.id===old)?null:old);
    }).catch(err=>{if(current)setError(message(err));});
    return()=>{current=false;};
  },[owner,revision]);
  useEffect(()=>{
    if(!owner){setLinkOptions([]);return;}
    const currentQuery=linkQuery.trim();
    let current=true;
    const timer=setTimeout(()=>{
      api.listNotes({q:currentQuery,limit:30}).then(result=>{
        if(current){setLinkOptions(result.items.filter(note=>note.id!==editing?.id));setLinkError('');}
      }).catch(err=>{if(current)setLinkError(message(err));});
    },250);
    return()=>{current=false;clearTimeout(timer);};
  },[linkQuery,editing?.id,owner,revision]);
  const reload=()=>setRevision(v=>v+1);
  const updatedFolder=()=>{reload();};
  const notify=(text:string)=>{setNotice(text);setFormError('');};
  const folderName=(id:string|null|undefined)=>folders.find(f=>f.id===id)?.name||'Unfiled';
  const resetFocus=()=>{openGeneration.current++;setFocused(null);};
  const filterFolder=(id:string|null)=>{setFolder(id);setTab('notes');resetFocus();if(!editing)setDraft(old=>hasText(old)?old:{...old,folderId:id&&id!=='unfiled'?id:null});};

  const loadMore=async()=>{
    if(!cursor||loading||!owner)return;
    const id=generation.current;setLoading(true);setError('');
    try{
      const data=await api.listNotes({...options,cursor});
      if(id!==generation.current)return;
      const ids=new Set(notes.map(n=>n.id));const next=[...notes,...data.items.filter(n=>!ids.has(n.id))];setNotes(next);shareNotes(next);
      setCursor(data.nextCursor);
    }catch(err){if(id===generation.current)setError(message(err));}
    finally{if(id===generation.current)setLoading(false);}
  };
  const submit=async(asDraft:boolean)=>{
    if(!owner){setFormError('Please log in to save or publish a private note.');return;}
    if(saving)return;
    const title=draft.title.trim(),content=draft.content.trim();
    if(!title||!content){setFormError('Title and content are required.');return;}
    const tags=tagList(draft.tags);
    if(tags.length>100||tags.some(tag=>tag.length>120)||draft.category.length>120||content.length>100000){setFormError('Check note limits: 100,000 content characters, 120 category characters, and at most 100 tags of 120 characters.');return;}
    if(draft.folderId&&!folders.some(f=>f.id===draft.folderId)){setFormError('The selected folder is no longer available. Choose another folder or Unfiled.');return;}
    setSaving(true);setFormError('');setNotice('');
    const payload={title,content,tags,category:draft.category.trim()||'general',folderId:draft.folderId??null,draft:asDraft,pinned:editing?.pinned??false,favorite:editing?.favorite??false};
    try{
      const note=editing?await api.updateNote(editing.id,{...payload,expectedUpdatedAt:editing.updatedAt}):await api.createNote(payload);
      if(focused?.id===note.id)setFocused(note);
      if(editing){setDraft(readDraft(owner));}else{clearDraft(owner);setDraft(fresh());}
      setEditing(null);
      notify(asDraft?'Draft saved to your private library.':'Note saved to your private library.');
      reload();
    }catch(err){setFormError(message(err));}
    finally{setSaving(false);}
  };
  const beginEdit=(note:Note)=>{
    if(hasText(draft)&&editing?.id!==note.id&&!confirm('Open this note in the editor? Unsaved edits to another saved note will be discarded; your new-note draft is kept separately.'))return;
    if(editing?.id===note.id)return;
    setEditing(note);setDraft(formFrom(note));setFormError('');setTab('notes');setTemplateOpen(false);
    requestAnimationFrame(()=>document.getElementById('note-editor')?.scrollIntoView({block:'start',behavior:'smooth'}));
  };
  const discard=()=>{
    if(hasText(draft)&&!confirm(editing?'Discard unsaved changes to this note?':'Clear this local draft?'))return;
    if(editing){setDraft(readDraft(owner));setEditing(null);}else{clearDraft(owner);setDraft(fresh());}
    setFormError('');
  };
  const chooseTemplate=(template:DraftForm)=>{
    if(hasText(draft)&&!confirm('Replace the current editor contents with this template?'))return;
    setEditing(null);setDraft({...template,folderId:folder&&folder!=='unfiled'?folder:null});setTemplateOpen(false);setFormError('');
  };
  const patch=async(note:Note,data:{pinned?:boolean;favorite?:boolean})=>{
    if(busy||saving)return;
    setBusy(note.id);setError('');
    try{
      const result=await api.updateNote(note.id,{...data,expectedUpdatedAt:note.updatedAt});
      if(focused?.id===note.id)setFocused(result);
      if(editing?.id===note.id)setEditing(result);
      reload();
    }catch(err){setError(message(err));}
    finally{setBusy(null);}
  };
  const moveToTrash=async(note:Note)=>{
    if(saving||busy||!confirm(editing?.id===note.id?'Move this note to Trash and discard unsaved edits? The saved note can be restored.':'Move this note to Trash? You can restore it later.'))return;
    setBusy(note.id);setError('');
    try{
      await api.deleteNote(note.id);
      if(editing?.id===note.id){setEditing(null);setDraft(readDraft(owner));}
      if(focused?.id===note.id)resetFocus();
      if(historyId===note.id)setHistoryId(null);
      notify('Moved to Trash.');reload();
    }catch(err){setError(message(err));}finally{setBusy(null);}
  };
  const downloadMarkdown=(note:Note)=>{
    const url=URL.createObjectURL(new Blob(['# '+note.title+'\n\n'+note.content],{type:'text/markdown;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=(note.title.replace(/[^\p{L}\p{N} _-]/gu,'_').slice(0,100)||'note')+'.md';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  const openNote=async(id:string)=>{
    const seq=++openGeneration.current;
    setError('');
    try{
      const note=await api.getNote(id);if(seq!==openGeneration.current)return;
      setFocused(note);setTab('notes');
      requestAnimationFrame(()=>document.getElementById('focused-note')?.scrollIntoView({behavior:'smooth',block:'start'}));
    }catch(err){if(seq===openGeneration.current)setError(message(err));}
  };
  const appendWikiLink=()=>{
    const target=linkOptions.find(n=>n.id===linkTarget);
    if(!target)return;
    const label=target.title.replace(/[\[\]\r\n|]/g,' ').slice(0,120).trim()||'Note';
    const value='[['+target.id+'|'+label+']]';
    if(draft.content.length+value.length+1>100000){setFormError('Note content is too long.');return;}
    setDraft(old=>({...old,content:old.content+(old.content?'\n':'')+value}));setLinkTarget('');
  };
  const afterRestore=(note:Note)=>{
    setHistoryId(null);if(focused?.id===note.id)setFocused(note);
    notify(editing?.id===note.id?'Note restored. Your unsaved editor text is preserved; reopen the note before saving.':'Note restored.');reload();
  };
  const renderCard=(note:Note,full=false)=>{
    const related=wikiRelations(note,[...notes,...(focused&&!notes.some(n=>n.id===focused.id)?[focused]:[])]);
    return <article id={full?'focused-note':'note-'+note.id} className="kh-note kh-panel p-4" key={note.id}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0 flex-1"><div className="flex flex-wrap gap-2 text-xs">
          <span className="kh-chip">{folderName(note.folderId)}</span><span className="kh-chip">{note.category}</span>
          {note.draft&&<span className="kh-chip kh-amber">Draft</span>}{note.pinned&&<span className="kh-chip">Pinned</span>}
        </div><h2 className="mt-2 text-xl font-bold break-words">{note.title}</h2><p className="mt-1 text-xs text-slate-500 break-words">{note.tags.join(', ')||'No tags'}{note.updatedAt?' · '+new Date(note.updatedAt).toLocaleDateString():''}</p></div>
        {full&&<button className="kh-small" onClick={resetFocus}>Close note</button>}
      </div>
      <Markdown content={full||note.content.length<=1600?note.content:note.content.slice(0,1600)+'…'}/>
      {!full&&note.content.length>1600&&<button className="kh-small" onClick={()=>openNote(note.id)}>Read full note</button>}
      <div className="kh-note-actions flex flex-wrap gap-2">
        <button className="kh-small" disabled={saving} onClick={()=>beginEdit(note)}>Edit</button>
        <button className="kh-small" onClick={()=>{setHistoryId(note.id);}}>History</button>
        <button className="kh-small" onClick={()=>downloadMarkdown(note)}>Export .md</button>
        <button className="kh-small" disabled={busy===note.id||saving} aria-pressed={note.pinned} onClick={()=>patch(note,{pinned:!note.pinned})}>{note.pinned?'Unpin':'Pin'}</button>
        <button className="kh-small" disabled={busy===note.id||saving} aria-pressed={note.favorite} onClick={()=>patch(note,{favorite:!note.favorite})}>{note.favorite?'★ Favorite':'☆ Favorite'}</button>
        <button className="kh-small kh-danger" disabled={busy===note.id||saving} onClick={()=>moveToTrash(note)}>Move to Trash</button>
      </div>
      {(related.links.length>0||related.backlinks.length>0)&&<details className="mt-3 kh-relations"><summary className="cursor-pointer">Wiki links · {related.links.length} outgoing · {related.backlinks.length} loaded backlinks</summary>
        {related.links.map((link,index)=><div key={index} className="mt-2 break-words">↗ {link.label}: {link.id?<button className="underline" onClick={()=>openNote(link.id!)}>Open linked note</button>:link.targets.length?link.targets.map(n=><button className="ml-2 underline" key={n.id} onClick={()=>openNote(n.id)}>{n.title}</button>):<span className="text-slate-500">See full graph</span>}</div>)}
        {related.backlinks.map(n=><div key={n.id} className="mt-2">↙ <button className="underline" onClick={()=>openNote(n.id)}>{n.title}</button></div>)}
        <button className="mt-2 underline" onClick={()=>setTab('graph')}>Open full knowledge graph</button>
      </details>}
    </article>;
  };
  return <section className="kh-workspace space-y-4">
    <div className="kh-hero">
      <div><p className="kh-eyebrow">PERSONAL KNOWLEDGE WORKSPACE</p><h1>Knowledge Hub</h1><p>Capture ideas. Connect knowledge. Find anything.</p></div>
      <div className="kh-hero-status"><span aria-hidden="true">●</span>{owner?'Private account · server sync':'Guest · local draft only'}</div>
    </div>
    <nav className="kh-tabs" aria-label="Workspace sections">
      {(Object.keys(tabNames) as Tab[]).map(t=><button key={t} aria-pressed={tab===t} onClick={()=>{setTab(t);setHistoryId(null);}} disabled={!owner&&t!=='notes'}>{tabNames[t]}</button>)}
    </nav>
    {!owner&&<div className="kh-panel p-3 flex flex-wrap items-center justify-between gap-3"><p>Write without signing in. Your guest draft is separate from all account drafts.</p><Link className="kh-primary" to="/auth">Log in or register</Link></div>}
    {error&&<div className="kh-error" role="alert">{error} <button className="underline" onClick={reload}>Refresh</button></div>}
    {notice&&<p className="kh-notice" role="status">{notice}</p>}
    {tab==='graph'&&owner&&<KnowledgeGraph revision={revision} onOpen={openNote}/>}
    {tab==='trash'&&owner&&<TrashPanel onRestored={afterRestore}/>}
    {tab==='transfer'&&owner&&<TransferPanel onImported={()=>{notify('Import completed. Your previous notes are unchanged.');reload();}}/>}
    {tab==='notes'&&<div className="kh-grid">
      {owner&&<aside className="kh-panel kh-sidebar p-3">
        <div className="flex items-center justify-between gap-2"><h2 className="font-bold">Library</h2><button className="kh-small kh-sidebar-toggle" aria-expanded={folderOpen} onClick={()=>setFolderOpen(x=>!x)}>{folderOpen?'Hide folders':'Show folders'}</button></div>
        <div className={folderOpen?'kh-folders kh-folders-open':'kh-folders'}><FolderPanel folders={folders} selectedId={folder} onSelect={filterFolder} onRefresh={updatedFolder}/></div>
      </aside>}
      <div className="kh-main min-w-0 space-y-4">
        {focused&&renderCard(focused,true)}
        {historyId&&<HistoryPanel noteId={historyId} onClose={()=>setHistoryId(null)} onRestored={afterRestore}/>}
        <section className="kh-panel kh-editor p-4" id="note-editor">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="kh-eyebrow text-slate-500">{editing?'EDIT SAVED NOTE':'NEW NOTE'}</p><h2 className="text-xl font-bold">{editing?editing.title:'Your next idea'}</h2></div>
            <button type="button" className="kh-small" aria-expanded={templateOpen} onClick={()=>setTemplateOpen(x=>!x)}>Templates</button>
          </div>
          {templateOpen&&<TemplatesPanel onPick={chooseTemplate}/>}
          <div className="kh-form-grid">
            <label>Title <span className="text-xs text-slate-500">{draft.title.length}/120</span><input maxLength={120} placeholder="Title" value={draft.title} onChange={e=>setDraft(p=>({...p,title:e.target.value}))}/></label>
            <label>Category<input maxLength={120} placeholder="Category" value={draft.category} onChange={e=>setDraft(p=>({...p,category:e.target.value}))}/></label>
            <label>Tags<input maxLength={4000} placeholder="Tags, comma-separated" value={draft.tags} onChange={e=>setDraft(p=>({...p,tags:e.target.value}))}/></label>
            {owner&&<label>Folder<select value={draft.folderId||''} onChange={e=>setDraft(p=>({...p,folderId:e.target.value||null}))}><option value="">Unfiled</option>{folders.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
          </div>
          <div className="kh-editor-split">
            <label>Markdown content<textarea maxLength={100000} rows={10} placeholder="Markdown content" value={draft.content} onChange={e=>setDraft(p=>({...p,content:e.target.value}))}/></label>
            <div className="kh-preview"><p className="text-xs font-medium text-slate-500">LIVE PREVIEW</p>{draft.content?<Markdown content={draft.content}/>:<p className="mt-4 text-slate-500 text-sm">Your Markdown preview appears here.</p>}</div>
          </div>
          {owner&&<div className="kh-link-tools">
            <label>Find note to link<input placeholder="Search entire library" maxLength={240} value={linkQuery} onChange={e=>{setLinkQuery(e.target.value);setLinkTarget('');}}/></label>
            <label>Linked note<select aria-label="Select note to link" value={linkTarget} onChange={e=>setLinkTarget(e.target.value)}><option value="">Link another note</option>{linkOptions.map(n=><option key={n.id} value={n.id}>{n.title} · {folderName(n.folderId)}</option>)}</select></label>
            <button className="kh-small" disabled={!linkTarget} onClick={appendWikiLink}>Insert wiki link</button>
          </div>}
          {linkError&&<p role="alert" className="text-sm text-red-600">{linkError}</p>}
          <p className="text-xs text-slate-500">{editing?'Editing a saved note; changes remain in memory until saved.':localOk?'Local draft saved in this browser for this workspace. Other accounts do not see it here.':'Local autosave unavailable; copy your text before leaving.'}</p>
          {formError&&<p className="kh-error" role="alert">{formError}</p>}
          <div className="flex flex-wrap gap-2"><button className="kh-primary" disabled={saving||!draft.title.trim()||!draft.content.trim()||!owner} onClick={()=>submit(false)}>{editing?'Save changes':'Publish privately'}</button>
            <button className="kh-small" disabled={saving||!draft.title.trim()||!draft.content.trim()||!owner} onClick={()=>submit(true)}>Save draft</button>
            <button className="kh-small" disabled={saving} onClick={discard}>{editing?'Cancel edit':'Clear draft'}</button>
          </div>
        </section>
        {owner&&<section aria-label="Notes list" className="space-y-3">
          <div className="kh-panel p-3"><label className="kh-search-label"><span>Search all notes</span><input placeholder="Search by title, tag, category or content" maxLength={240} value={queryInput} onChange={e=>{setQueryInput(e.target.value);resetFocus();}}/></label>
            <div className="flex flex-wrap gap-2 mt-3">{(['all','pinned','favorite','draft'] as Filter[]).map(f=><button key={f} className="kh-small" aria-pressed={filter===f} onClick={()=>{setFilter(f);resetFocus();}}>{f}</button>)}</div>
            <p className="text-xs text-slate-500 mt-2">{folder===null?'All folders':folder==='unfiled'?'Unfiled':folderName(folder)} · {notes.length} loaded{cursor?' · more available':''}</p>
          </div>
          {loading&&<p role="status">Loading notes…</p>}
          {notes.filter(n=>n.id!==focused?.id).map(n=>renderCard(n))}
          {cursor&&<button className="kh-small" disabled={loading} onClick={loadMore}>Load more notes</button>}
          {!loading&&!notes.length&&<p className="kh-panel p-4 text-center text-slate-500">No matching notes.</p>}
        </section>}
      </div>
    </div>}
  </section>;
};
