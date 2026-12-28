import { useMemo, useState, type FormEvent } from 'react';
import { request } from '../../shared/api/client';

export type FolderDto = { id: string; name: string; parentId: string | null };
export type FolderSelection = string | null;
type TreeRow = FolderDto & { depth: number; path: string };

export function flattenFolders(folders: FolderDto[]): TreeRow[] {
  const unique = new Map<string, FolderDto>();
  for (const folder of folders) if (!unique.has(folder.id)) unique.set(folder.id, folder);
  const children = new Map<string | null, FolderDto[]>();
  for (const folder of unique.values()) {
    const parent = folder.parentId === null || unique.has(folder.parentId) ? folder.parentId : null;
    const siblings = children.get(parent) ?? [];
    siblings.push(folder);
    children.set(parent, siblings);
  }
  for (const siblings of children.values()) siblings.sort((a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const result: TreeRow[] = [], seen = new Set<string>();
  const walk = (item: FolderDto, depth: number, prefix: string) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    const path = prefix ? prefix + ' / ' + item.name : item.name;
    result.push({...item, depth, path});
    for (const child of children.get(item.id) ?? []) walk(child, depth + 1, path);
  };
  for (const folder of children.get(null) ?? []) walk(folder,0,'');
  // Defensive display if a corrupted or incomplete server tree ever arrives.
  for (const folder of unique.values()) if (!seen.has(folder.id)) walk(folder,0,'');
  return result;
}
export function descendantIds(folders: FolderDto[], id: string): Set<string> {
  const found = new Set([id]), stack = [id];
  const children = new Map<string, string[]>();
  for (const folder of folders) if (folder.parentId !== null) {
    const list = children.get(folder.parentId) ?? [];
    list.push(folder.id);children.set(folder.parentId,list);
  }
  while (stack.length) for (const child of children.get(stack.pop()!) ?? []) {
    if (!found.has(child)) { found.add(child);stack.push(child); }
  }
  return found;
}

type Props = {
  folders: FolderDto[];
  selectedId: FolderSelection;
  onSelect: (id: FolderSelection) => void;
  onRefresh: () => void | Promise<void>;
};
const ui = {
  button: 'rounded border border-slate-300 px-3 py-2 text-sm disabled:opacity-50 dark:border-slate-700',
  input: 'min-w-0 w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950',
  primary: 'rounded bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-50 dark:bg-slate-200 dark:text-slate-900',
};
const messageOf = (error: unknown) => error instanceof Error ? error.message : 'Не удалось выполнить действие.';

function ParentOptions({ rows, exclude = new Set<string>() }: { rows: TreeRow[]; exclude?: Set<string> }) {
  return <>
    <option value="">Верхний уровень</option>
    {rows.filter(row => !exclude.has(row.id)).map(row => <option key={row.id} value={row.id}>{row.path}</option>)}
  </>;
}

function FolderEditor({folder,rows,folders,busy,onUpdate,onDelete}:{
  folder: FolderDto;
  rows: TreeRow[];
  folders: FolderDto[];
  busy: boolean;
  onUpdate: (name:string,parentId:string|null)=>Promise<void>;
  onDelete: ()=>Promise<void>;
}) {
  const [name,setName] = useState(folder.name);
  const [parent,setParent] = useState(folder.parentId ?? '');
  const exclude = useMemo(()=>descendantIds(folders,folder.id),[folders,folder.id]);
  const changed = name.trim() !== folder.name || (parent || null) !== folder.parentId;
  return <form className="space-y-2 rounded-lg border p-3 dark:border-slate-700" onSubmit={(event:FormEvent)=>{
    event.preventDefault();
    if (!busy && changed && name.trim()) void onUpdate(name.trim(),parent || null);
  }}>
    <h3 className="text-sm font-semibold">Настройки выбранной папки</h3>
    <label className="block text-xs font-medium">Название
      <input aria-label="Новое название папки" className={ui.input} value={name} onChange={event=>setName(event.target.value)} required maxLength={80}/>
    </label>
    <label className="block text-xs font-medium">Переместить в
      <select aria-label="Переместить папку в" className={ui.input} value={parent} onChange={event=>setParent(event.target.value)}>
        <ParentOptions rows={rows} exclude={exclude}/>
      </select>
    </label>
    <div className="flex flex-wrap gap-2">
      <button className={ui.primary} type="submit" disabled={busy || !changed || !name.trim()}>Сохранить</button>
      <button className={ui.button+' text-red-700 dark:text-red-300'} type="button" disabled={busy}
        onClick={()=>{if(window.confirm('Удалить выбранную папку? Только пустые папки можно удалить; заметки и вложенные папки сохраняются.')) void onDelete();}}>Удалить папку</button>
    </div>
    <p className="text-xs text-slate-500">Удаление возможно только для пустой папки, без вложенных папок или заметок, включая корзину.</p>
  </form>;
}

export function FolderPanel({folders,selectedId,onSelect,onRefresh}:Props) {
  const rows = useMemo(()=>flattenFolders(folders),[folders]);
  const selected = folders.find(folder=>folder.id===selectedId);
  const [createName,setCreateName] = useState('');
  const [createParent,setCreateParent] = useState('');
  const [busy,setBusy] = useState(false);
  const [feedback,setFeedback] = useState<{text:string;error:boolean}|null>(null);
  const choose=(id:FolderSelection)=>{onSelect(id);setCreateParent(id && id!=='unfiled' && folders.some(f=>f.id===id)?id:'');setFeedback(null);};
  async function mutate<T>(action:()=>Promise<T>, done:(value:T)=>void, success:string) {
    if(busy)return;
    setBusy(true);setFeedback(null);
    try {
      const result=await action();
      try { await onRefresh(); }
      catch { setFeedback({text:'Изменение сохранено, но список папок не удалось обновить. Повторите загрузку.',error:true});return; }
      done(result);
      setFeedback({text:success,error:false});
    } catch (error) {setFeedback({text:messageOf(error),error:true});}
    finally {setBusy(false);}
  }
  const availableParent = rows.some(row=>row.id===createParent) ? createParent : '';
  return <aside aria-label="Папки и проекты" className="min-w-0 space-y-3 rounded-xl border bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Папки и проекты</h2>
      <span className="text-xs text-slate-500">{folders.length} / 500</span>
    </div>
    <nav aria-label="Папки заметок" className="space-y-1">
      {[{id:null,label:'Все заметки'},{id:'unfiled',label:'Без папки'}].map(item=>
        <button key={item.label} type="button" aria-pressed={selectedId===item.id}
          className={'block w-full rounded px-2 py-2 text-left text-sm '+(selectedId===item.id?'bg-slate-200 font-semibold dark:bg-slate-700':'hover:bg-slate-100 dark:hover:bg-slate-800')}
          onClick={()=>choose(item.id)}>{item.label}</button>
      )}
      <ul className="space-y-1 max-h-80 overflow-y-auto" aria-label="Иерархия папок">
        {rows.map(folder=><li key={folder.id} className="min-w-0" style={{paddingInlineStart:Math.min(7,folder.depth)*12}}>
          <button type="button" aria-pressed={selectedId===folder.id} title={folder.path}
            className={'block w-full break-words rounded px-2 py-2 text-left text-sm '+(selectedId===folder.id?'bg-slate-200 font-semibold dark:bg-slate-700':'hover:bg-slate-100 dark:hover:bg-slate-800')}
            onClick={()=>choose(folder.id)}><span aria-hidden="true">▸ </span>{folder.name}</button>
        </li>)}
      </ul>
      {!rows.length && <p className="text-xs text-slate-500">Создайте первую папку — заметки можно распределять по проектам.</p>}
    </nav>
    <form className="space-y-2 border-t pt-3 dark:border-slate-700" onSubmit={event=>{
      event.preventDefault();if(!createName.trim()||busy)return;
      void mutate(
        ()=>request<FolderDto>('/folders',{method:'POST',body:JSON.stringify({name:createName.trim(),parentId:availableParent||null})}),
        created=>{setCreateName('');setCreateParent(created.id);onSelect(created.id);},'Папка создана.',
      );
    }}>
      <h3 className="text-sm font-semibold">Новая папка</h3>
      <label className="block text-xs font-medium">Название
        <input aria-label="Название новой папки" className={ui.input} required maxLength={80} value={createName} onChange={event=>setCreateName(event.target.value)} placeholder="Например, Учёба"/>
      </label>
      <label className="block text-xs font-medium">Родительская папка
        <select aria-label="Родительская папка" className={ui.input} value={availableParent} onChange={event=>setCreateParent(event.target.value)}>
          <ParentOptions rows={rows}/>
        </select>
      </label>
      <button className={ui.primary} type="submit" disabled={busy||!createName.trim()||folders.length>=500}>Создать</button>
    </form>
    {selected&&<FolderEditor key={JSON.stringify([selected.id,selected.name,selected.parentId])}
      folder={selected} rows={rows} folders={folders} busy={busy}
      onUpdate={(name,parentId)=>mutate(
        ()=>request<FolderDto>('/folders/'+encodeURIComponent(selected.id),{method:'PATCH',body:JSON.stringify({name,parentId})}),
        ()=>{},'Папка обновлена.',
      )}
      onDelete={()=>mutate(
        ()=>request<void>('/folders/'+encodeURIComponent(selected.id),{method:'DELETE'}),
        ()=>{onSelect(null);setCreateParent('');},'Папка удалена.',
      )}/>}
    {feedback&&<p role={feedback.error?'alert':'status'} className={'break-words rounded p-2 text-xs '+(feedback.error?'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200':'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200')}>{feedback.text}</p>}
  </aside>;
}
