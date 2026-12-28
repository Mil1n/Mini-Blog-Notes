import { useRef, useState } from 'react';
import { request } from '../../shared/api/client';

const MAX_FILE_BYTES = 1_500_000;
const MAX_NOTES = 1000;
const MAX_CONTENT = 100_000;
type Item = {id:string;title:string;content:string;tags:string[];category:string;pinned:boolean;favorite:boolean;draft:boolean;folderPath?:string[]};
type Backup = {format:'mil1n-notes-backup';version:1;notes:Item[]};
type ImportData = {format:'json';backup:Backup}|{format:'markdown';filename:string;content:string};

const record = (value:unknown):value is Record<string,unknown> => !!value&&typeof value==='object'&&!Array.isArray(value);
const bounded=(value:unknown,max:number):value is string=>typeof value==='string'&&value.length<=max&&!!value.trim();
export function previewTransfer(text:string,filename:string):{payload:ImportData;count:number;titles:string[]} {
  if(new TextEncoder().encode(text).length>MAX_FILE_BYTES)throw Error('Файл превышает лимит 1,5 МБ.');
  const raw=text.replace(/^\uFEFF/,'');
  if(/\.json$/i.test(filename)){
    let parsed:unknown;
    try{parsed=JSON.parse(raw);}catch{throw Error('Некорректный JSON.');}
    if(!record(parsed)||parsed.format!=='mil1n-notes-backup'||parsed.version!==1||!Array.isArray(parsed.notes)||!parsed.notes.length||parsed.notes.length>MAX_NOTES)throw Error('Нужна резервная копия MIL1N Notes версии 1 с 1–1000 заметками.');
    if(Object.keys(parsed).some(k=>!['format','version','notes'].includes(k)))throw Error('В резервной копии есть неизвестные поля.');
    const ids=new Set<string>(),paths=new Map<string,string>();
    for(const [index,note] of parsed.notes.entries()){
      const invalid=()=>{throw Error('Некорректная заметка № '+(index+1)+'.');};
      if(!record(note)||Object.keys(note).some(k=>!['id','title','content','tags','category','pinned','favorite','draft','folderPath'].includes(k)))invalid();
      // Runtime validation before network transfer; server independently validates all fields.
      const n=note as Record<string,unknown>;
      if(typeof n.id!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(n.id)||ids.has(n.id)||!bounded(n.title,120)||!bounded(n.content,MAX_CONTENT)||!bounded(n.category,120)||
        !Array.isArray(n.tags)||n.tags.length>100||n.tags.some(tag=>typeof tag!=='string'||tag.length>120)||
        ['pinned','favorite','draft'].some(key=>typeof n[key]!=='boolean'))invalid();
      ids.add(n.id as string);
      if(n.folderPath!==undefined){
        if(!Array.isArray(n.folderPath)||n.folderPath.length>8||n.folderPath.some(name=>!bounded(name,80)||/[\p{Cc}\p{Cf}]/u.test(name)))invalid();
        const path=(n.folderPath as string[]).map(name=>name.trim());
        for(let i=1;i<=path.length;i++){
          const part=path.slice(0,i),key=JSON.stringify(part.map(name=>name.normalize('NFC').toLowerCase())),exact=JSON.stringify(part),previous=paths.get(key);
          if(previous&&previous!==exact)invalid();
          paths.set(key,exact);
        }
      }
    }
    const backup=parsed as unknown as Backup;
    const payload={format:'json' as const,backup};
    if(new TextEncoder().encode(JSON.stringify(payload)).length>MAX_FILE_BYTES)throw Error('Резервная копия превышает лимит импорта.');
    return {payload,count:backup.notes.length,titles:backup.notes.slice(0,8).map(note=>note.title)};
  }
  if(!/\.(md|markdown|txt)$/i.test(filename))throw Error('Поддерживаются только файлы .json и .md/.markdown/.txt.');
  if(!raw.trim()||raw.length>MAX_CONTENT)throw Error('Markdown должен содержать от 1 до 100 000 символов.');
  const safeName=filename.split(/[\\/]/).pop()!.replace(/[\p{Cc}\p{Cf}]/gu,' ').slice(0,250)||'notes.md';
  const heading=raw.match(/^\s{0,3}#\s+([^\r\n]{1,500})/m)?.[1]?.replace(/\s+#+\s*$/,'').trim();
  const title=(heading||safeName.replace(/\.(md|markdown|txt)$/i,'')||'Импорт Markdown').replace(/[\p{Cc}\p{Cf}]/gu,' ').trim().slice(0,120)||'Импорт Markdown';
  return {payload:{format:'markdown',filename:safeName,content:raw},count:1,titles:[title]};
}
function download(name:string,data:string,type:string) {
  const blob=new Blob([data],{type});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}

export function TransferPanel({onImported}:{onImported:()=>void}) {
  const [preview,setPreview]=useState<ReturnType<typeof previewTransfer>|null>(null);
  const [filename,setFilename]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [reading,setReading]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const generation=useRef(0);
  function reset(){
    generation.current++;setReading(false);setPreview(null);setFilename('');setConfirmed(false);setNotice('');setError('');
  }
  async function choose(file:File|null) {
    reset();if(!file)return;
    const rev=generation.current;
    setFilename(file.name);setReading(true);
    try {
      if(file.size>MAX_FILE_BYTES)throw Error('Файл превышает лимит 1,5 МБ.');
      const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      const checked=previewTransfer(text,file.name);
      if(rev===generation.current)setPreview(checked);
    }catch(e){if(rev===generation.current)setError(e instanceof Error?e.message:'Не удалось прочитать файл UTF-8.');}
    finally{if(rev===generation.current)setReading(false);}
  }
  async function exportFile(format:'json'|'markdown'){
    if(busy)return;
    setBusy(true);setError('');setNotice('');
    try{
      const day=new Date().toISOString().slice(0,10);
      if(format==='json'){
        const backup=await request<Backup>('/transfer/backup');
        download('mil1n-notes-'+day+'.json',JSON.stringify(backup)+'\n','application/json;charset=utf-8');
      }else{
        const {markdown}=await request<{markdown:string}>('/transfer/markdown');
        download('mil1n-notes-'+day+'.md',markdown,'text/markdown;charset=utf-8');
      }
      setNotice('Файл подготовлен. Храните резервную копию как личные данные.');
    }catch(e){setError(e instanceof Error?e.message:'Не удалось экспортировать заметки.');}
    finally{setBusy(false);}
  }
  async function runImport(){
    if(!preview||!confirmed||busy||reading)return;
    setBusy(true);setError('');setNotice('');
    try{
      const result=await request<{imported:number}>('/transfer/import',{method:'POST',body:JSON.stringify(preview.payload)});
      // Clear staged content only after server confirms a completed transaction.
      reset();setNotice('Импортировано новых заметок: '+result.imported+'. Исходные записи не изменены.');
      try{onImported();}catch{setNotice('Заметки импортированы. Обновите список, чтобы увидеть их.');}
    }catch(e){setError(e instanceof Error?e.message:'Не удалось импортировать. Перед повтором обновите список заметок.');}
    finally{setBusy(false);}
  }
  return <section className="knowledge-transfer space-y-4 rounded-2xl border border-slate-700 p-4" aria-label="Перенос заметок">
    <h3 className="text-xl font-semibold">Перенос заметок</h3>
    <p className="text-sm text-slate-400">Экспорт всех активных заметок вашего аккаунта без корзины, истории версий и данных учётной записи. До 1000 заметок, 100 000 символов в заметке и 1,5 МБ. При превышении лимита файл не формируется частично.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="rounded-lg border border-slate-600 px-3 py-2" onClick={()=>exportFile('json')} disabled={busy}>Резервная копия JSON</button>
      <button type="button" className="rounded-lg border border-slate-600 px-3 py-2" onClick={()=>exportFile('markdown')} disabled={busy}>Все заметки Markdown</button>
    </div>
    <p className="text-sm text-slate-400">JSON сохраняет содержание, теги, категории, флаги, пути папок с заметками и связи между включёнными заметками. Пустые папки, удалённые заметки, исходные даты создания и история версий не переносятся; ссылки только по названию могут стать неоднозначными после импорта. Markdown предназначен для чтения; импорт .md создаёт одну новую заметку.</p>
    <label className="block space-y-1">
      <span>Выберите JSON или Markdown для импорта</span>
      <input type="file" className="block w-full text-sm" accept=".json,.md,.markdown,.txt,application/json,text/markdown,text/plain" disabled={busy} onChange={event=>{
        const file=event.target.files?.[0]??null;event.target.value='';void choose(file);
      }}/>
    </label>
    {filename&&<p className="break-all text-sm">Файл: {filename}</p>}
    {reading&&<p role="status">Проверяем файл локально…</p>}
    {preview&&<div className="space-y-2 rounded-lg bg-slate-800/50 p-3">
      <p>Новых копий: {preview.count}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm">{preview.titles.map((title,i)=><li className="break-words" key={i}>{title}</li>)}</ul>
      {preview.count>preview.titles.length&&<p className="text-sm">Ещё {preview.count-preview.titles.length}</p>}
      <p className="text-sm text-slate-400">Только после подтверждения выбранный файл будет отправлен в API вашего аккаунта. Существующие заметки и папки не перезаписываются. При конфликте имени корневой папки создаётся копия с новым именем. Повторный импорт создаст новые копии.</p>
      <label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} disabled={busy} onChange={event=>setConfirmed(event.target.checked)}/><span>Импортировать как новые заметки в мой текущий аккаунт</span></label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="rounded-lg bg-blue-600 px-3 py-2 text-white disabled:opacity-50" onClick={()=>void runImport()} disabled={!confirmed||busy||reading}>Импортировать</button>
        <button type="button" className="rounded-lg border border-slate-600 px-3 py-2" disabled={busy} onClick={reset}>Отмена</button>
      </div>
    </div>}
    {busy&&<p role="status">Обработка…</p>}
    {notice&&<p role="status" className="text-sm">{notice}</p>}
    {error&&<p role="alert" className="break-words text-sm text-red-400">{error}</p>}
  </section>;
}
