"use client";
import {useEffect,useState} from "react";
function fitTable(t: HTMLTableElement){
   if(!t.rows.length || !t.closest('.openui-shell-thread-message-assistant'))return;
   const cols=Array.from(t.rows[0].cells);
   if(!cols.length||cols.some(c=>c.colSpan!==1))return;
   const weights=cols.map(()=>5);
   for(let r=0;r<Math.min(t.rows.length,40);r++){
     const cells=t.rows[r].cells;
     for(let i=0;i<cols.length;i++){
       const value=(cells[i]?.textContent||'').trim().slice(0,90);
       const units=value.replace(/[^\x00-\xff]/g,'xx').length;
       weights[i]=Math.max(weights[i],Math.min(units,64));
     }
   }
   const sum=weights.reduce((a,b)=>a+b,0);
   const room=cols.length===2 ? .26 : .48;
   cols.forEach((c,i)=>c.style.width=(100*(room/cols.length+(1-room)*weights[i]/sum)).toFixed(3)+'%');
   t.style.setProperty('--qw-min',cols.length>4?'min(320px, '+cols.length*54+'px)':'0px');

}
function watchTables(){
 const tables=new Set<HTMLTableElement>();
 let frame=0;
 function queue(n:Node){
   const el=n instanceof Element?n:n.parentElement;
   if(!el)return;
   const table=el.closest<HTMLTableElement>('table.openui-table');
   if(table)tables.add(table);
   if(n instanceof Element)n.querySelectorAll<HTMLTableElement>('table.openui-table').forEach(t=>tables.add(t));
   if(tables.size&&!frame)frame=requestAnimationFrame(()=>{
    frame=0;
    for(const t of tables)if(t.isConnected)fitTable(t);
    tables.clear();
   });
 }
 const observer=new MutationObserver(records=>{
   for(const r of records){
     if(r.type==='characterData')queue(r.target);
     else r.addedNodes.forEach(queue);
   }
 });
 observer.observe(document.body,{subtree:true,childList:true,characterData:true});
 queue(document.body);
 return ()=>{observer.disconnect();cancelAnimationFrame(frame);tables.clear()};
}
type Mode="off"|"on"|"turbo";
type Entry={path:string;delete:boolean};
type Rules={mode:Mode;roots:Entry[];revision:string};
const modes=[
 ["off","Manual","Use AGY permission settings"],
 ["on","Auto","Run common commands automatically in Accept edits mode"],
 ["turbo","Turbo","Run commands in approved folders. Scripts run without further prompts."]
] as const;
export function WebBar(){
 useEffect(watchTables,[]);
 const [rules,setRules]=useState<Rules|null>(null);
 const [ready,setReady]=useState(false),[busy,setBusy]=useState(false);
 const [input,setInput]=useState(""),[error,setError]=useState("");
 const [choices,setChoices]=useState<string[]>([]);
 useEffect(()=>{
   let events:EventSource;
   function connect(){
    events?.close();events=new EventSource('/web/live');
    events.onmessage=e=>{setRules(JSON.parse(e.data));setReady(true)};
    events.onerror=()=>setReady(false);
   }
   connect();
   const close=()=>events.close();
   const show=(event:PageTransitionEvent)=>{if(event.persisted)connect()};
   window.addEventListener('pagehide',close);window.addEventListener('pageshow',show);
   return ()=>{close();window.removeEventListener('pagehide',close);window.removeEventListener('pageshow',show)};
 },[]);
 function open(){
    setError(""); setInput("");
    try{
     const settings=JSON.parse(localStorage.getItem('agy-openui:workspace-prefs')||"{}");
     setChoices((settings.folders||[]).map((f:{cwd:string})=>f.cwd).filter((s:string)=>s&&!rules?.roots.some(x=>x.path.toLowerCase()===s.toLowerCase())));
    }catch{setChoices([])}
    (document.getElementById('q-permissions') as HTMLDialogElement).showModal();
 }
 async function save(change:object){
   if(!rules||!ready||busy)return;
   setBusy(true);setError("");
   try{
     const r=await fetch('/web/commands',{method:'POST',headers:{'Content-Type':'application/json','X-Quartz-Commands':'update'},body:JSON.stringify({revision:rules.revision,...change})});
     const data=await r.json();
     if(!r.ok){if(data.rules)setRules(data.rules);setError(data.message||"Could not save. Try again.");return}
     setRules(data);if("add" in change)setInput("");
   }catch{setError("Connection lost. Try again.")}finally{setBusy(false)}
 }
 const locked=!ready||busy||!rules;
 return <header className="q-top">
  <style>{'.q-top{display:flex;align-items:center;height:36px;gap:10px;padding:0 12px;border-bottom:1px solid #8883;background:Canvas;color:CanvasText;font:12px system-ui,sans-serif;white-space:nowrap}.q-top strong{display:flex;gap:6px;align-items:center;font-weight:600}.q-top button{cursor:pointer;border-radius:6px;padding:4px 9px;line-height:18px}.q-top button:disabled{opacity:.55;cursor:default}.q-top button:hover:not(:disabled){background:#8882}.q-top [role=group]{display:flex;align-items:center;gap:2px;background:#8882;padding:2px;border-radius:8px;margin-left:auto}.q-top [aria-pressed]{padding:2px 10px;font-weight:500;color:inherit}.q-top [aria-pressed=true]:is(button,button:hover){background:Canvas;color:CanvasText;box-shadow:0 1px 3px #0003}.q-top #q-turbo[aria-pressed=true]:is(button,button:hover){background:#f8bf4f;color:#261703}.q-top dialog{color:CanvasText;background:Canvas;margin:auto;padding:18px;width:min(490px,94vw);border:1px solid #8885;border-radius:15px;white-space:normal;box-shadow:0 12px 52px #0004;font-size:13px}.q-top dialog::backdrop{background:#0006}.q-top dialog h2{font-weight:600;font-size:16px}.q-top dialog p{opacity:.72;line-height:1.55;margin:10px 0}.q-top dialog button{background:#8882}.q-top dialog input[type=text]{padding:6px 9px;border:1px solid #8886;border-radius:6px;flex:1;min-width:0}.q-top .q-line{display:flex;align-items:center;gap:9px}.q-top .q-row{padding:12px 0;border-top:1px solid #8883}.q-top .q-path{overflow-wrap:anywhere;flex:1;min-width:0;font-family:Consolas,monospace}.q-top label{display:flex;align-items:center;gap:5px;white-space:nowrap}.q-top input[type=checkbox]{accent-color:#b65e13}.q-top .q-add{margin:16px 0}.q-top [role=alert]{color:#dc6728}.q-top .q-manage{display:flex;align-items:center;gap:5px}.q-top dialog button{white-space:nowrap}@media(max-width:440px){.q-top{gap:5px;padding:0 6px}.q-top [aria-pressed]{padding-inline:7px}.q-top strong span,.q-top .q-manage span{display:none}}'}</style>
  <strong><img src="/icon.svg" width="18" height="18" alt=""/><span>Quartz AGY</span></strong>
  {!ready?<span aria-live="polite">Connecting…</span>:error?<span role="alert">Save failed</span>:null}
  <div role="group" aria-label="Command permissions">
   {modes.map(([mode,name,title])=><button type="button" key={mode} id={'q-'+mode} disabled={locked} aria-pressed={rules?.mode===mode} title={title} onClick={()=>{if(mode!==rules?.mode)void save({mode})}}>{name}</button>)}
  </div>
  <button type="button" id="q-folders" className="q-manage" aria-label="Folder permissions" title="Folder permissions" onClick={open}>
   <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path strokeLinejoin="round" d="M3 5a1 1 0 0 1 1-1h5l2 3h9a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg><span>Folders</span>
  </button>
  <dialog id="q-permissions" aria-labelledby="q-title" onClose={()=>setError("")}>
   <div className="q-line"><h2 id="q-title" style={{flex:1}}>Folder permissions</h2><form method="dialog"><button>Done</button></form></div>
   <p>Auto and Turbo apply to these folders and their subfolders. Removing a folder keeps its files.</p>
   <form className="q-line q-add" onSubmit={e=>{e.preventDefault();void save({add:input.trim()})}}>
    <input type="text" list="q-paths" aria-label="Folder path" placeholder="Paste a folder path or select a workspace" value={input} onChange={e=>setInput(e.target.value)}/>
    <datalist id="q-paths">{choices.map(c=><option key={c} value={c}/>)}</datalist>
    <button disabled={locked||!input.trim()}>Add</button>
   </form>
   {error&&<p role="alert">{error}</p>}
   {rules?.roots.map(r=><div className="q-row q-line" key={r.path}>
     <span className="q-path">{r.path}</span>
     <label><input disabled={locked} type="checkbox" checked={r.delete} onChange={e=>void save({path:r.path,allowDelete:e.target.checked})}/>Allow deletion</label>
     <button disabled={locked} onClick={()=>void save({remove:r.path})}>Remove</button>
   </div>)}
   {!rules?.roots.length&&<p>No folders approved.</p>}
   <p>Allow deletion lets Turbo delete files in that folder. Scripts can still delete files without asking.</p>
  </dialog>
 </header>
}
