'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto');
const env=process.env;
const stock=path.join(__dirname,'..','app');
const searchSettings=require('./search-settings.cjs');
const home=env.USERPROFILE;
const work=env.QUARTZ_WORKDIR && fs.existsSync(env.QUARTZ_WORKDIR)?env.QUARTZ_WORKDIR:home;
process.chdir(stock);
const rand=()=>crypto.randomBytes(32).toString('hex');
env.NEXT_TELEMETRY_DISABLED='1';

env.NODE_ENV='production';
env.GENUI_DATA_DIR=path.join(env.LOCALAPPDATA,'AgyDesk',env.QUARTZ_SELF_CHECK==='1'?'QuartzWebCheck':'QuartzWeb');
env.GENUI_API_TOKEN=rand();
env.QUARTZ_AGY='1';
env.QUARTZ_ORIGINAL_PATH=env.PATH;
env.PATH=path.join(__dirname,'bin')+path.delimiter+env.PATH;
const next=require(path.join(stock,'node_modules','next'));
const app=next({dev:false,hostname:'127.0.0.1',dir:stock});
let origin, code=rand();
const sid='qw_'+rand().slice(0,12)+'='+rand();
const folders=require('./folders.cjs')(home,work);
const prefs=JSON.stringify({folders,cwd:folders[0].cwd,activeFolderId:folders[0].id,hasInitializedDefaultFolder:true,preferredProvider:'antigravity',preferredMode:'default',preferredModel:'gemini-4-neon',preferredThoughtLevel:'high'}).replaceAll('<','\\u003c');
function show(){
  scheduleStop(60000);
  code=rand();
  console.log('OPEN '+origin+'/welcome#'+code);
}
// Remember confirmed ACP modes by workspace. Native AGY rules handle reads.
const validModes=new Set(['default','accept-edits','plan']);
const permissionFile=path.join(env.GENUI_DATA_DIR,'workspace-modes.json');
function workspaceKey(cwd){
  if(typeof cwd!=='string'||!path.isAbsolute(cwd))return '';
  return path.resolve(cwd).toLowerCase();
}
function readModes(){
  try {
    const data=JSON.parse(fs.readFileSync(permissionFile,'utf8'));
    if(data&&!Array.isArray(data)&&typeof data==='object')return data;
  }catch{}
  return {};
}
const rememberedModes=readModes();
function preferredMode(cwd){
  const key=workspaceKey(cwd);
  const mode=readModes()[key];
  return key&&validModes.has(mode)?mode:'default';
}
function rememberMode(snapshot,mode){
  const key=workspaceKey(snapshot.cwd);
  const current=snapshot.configOptions?.find(o=>o.id==='mode')?.currentValue??snapshot.modes?.currentModeId;
  if(!key||!validModes.has(mode)||mode!==current)return;
  const updated={...readModes(),[key]:mode};
  const tmp=permissionFile+'.'+rand()+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(updated,null,2),{flag:'wx'});
  fs.renameSync(tmp,permissionFile);
  rememberedModes[key]=mode;
}
const mainWorkspace=workspaceKey(env.QUARTZ_MAIN),extraWorkspace=workspaceKey(env.QUARTZ_EXTRA);
function applyWorkspace(body){
  if(body.provider==='quartz')return;
  body.mode=preferredMode(body.cwd);
  if(!mainWorkspace||!extraWorkspace||workspaceKey(body.cwd)!==mainWorkspace||!currentRoot(mainWorkspace)||!currentRoot(extraWorkspace))return;
  try{
    if([mainWorkspace,extraWorkspace].some(d=>workspaceKey(fs.realpathSync.native(d))!==d||!fs.statSync(d).isDirectory()))return;
    const dirs=Array.isArray(body.additionalDirectories)?body.additionalDirectories:[];
    if(!dirs.some(d=>workspaceKey(d)===extraWorkspace))body.additionalDirectories=[...dirs,extraWorkspace];
  }catch{}
}
const relayId=rand();
async function session(req,res) {
  let chunks=[],size=0;
  for await (const c of req) {
    if((size+=c.length)>4194304){res.writeHead(413);res.end();return}
    chunks.push(c);
  }
  const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const invoke=async body=>{
    const response=await fetch(origin+'/api/acp/session',{
      method:'POST',redirect:'error',headers:{origin,cookie:sid,'x-internal-session':relayId,'content-type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(120000)
    });
    return [response.status,await response.json()];
  };
  const send=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(body))};
  if(['init','loadSession','updateWorkspace'].includes(input.action))applyWorkspace(input);
  const [status,data]=await invoke(input);
  if(status===200 && data.snapshot?.provider==='antigravity' && input.action==='setConfig' && input.configId==='mode'){
    rememberMode(data.snapshot,input.value);
  }
  if(status===200 && data.snapshot && input.action==='loadSession' && input.provider!=='quartz'){
    const restoreMode=preferredMode(data.snapshot.cwd);
    for(const [configId,value] of [['mode',restoreMode],['model','gemini-4-neon'],['thought_level','high']]){
      const [s,r]=await invoke({threadId:input.threadId,action:'setConfig',configId,value});
      if(s!==200 || !r.snapshot || r.snapshot.sessionId!==input.acpSessionId)
        return send(409,{error:'Could not restore '+configId+'. Please try again.'});
      data.snapshot=r.snapshot;
    }
    const current=id=>data.snapshot.configOptions?.find(o=>o.id===id)?.currentValue;
    if(current('model')!=='gemini-4-neon' || (current('mode')??data.snapshot.modes?.currentModeId)!==restoreMode)
      return send(409,{error:'AGY could not confirm the model or permissions.'});
  }
  send(status,data);
}
// The stock chat route reads only the last user input. ACP owns the full
// session history. Compact oversized browser replays before Next clones them.
async function compactChat(req,res) {
  const fail=(status,error)=>{
    if(res.destroyed||res.writableEnded)return;
    if(res.headersSent){res.destroy();return}
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
    res.end(JSON.stringify({error}));
  };
  const maxInput=256*1024*1024;
  if(Number(req.headers['content-length'])>maxInput){
    req.resume();return fail(413,'Request exceeds 256 MiB. Message not sent.');
  }
  let raw=[],size=0;
  for await(const part of req){
    if((size+=part.length)>maxInput)return fail(413,'Request exceeds 256 MiB. Message not sent.');
    raw.push(part);
  }
  if(res.destroyed)return;
  let body;
  try {
    body=JSON.parse(Buffer.concat(raw,size).toString('utf8'));
  } catch {return fail(400,'Incomplete request. Message not sent.')}
  raw=null;
  if(!Array.isArray(body?.messages))return fail(400,'Invalid message list.');
  applyWorkspace(body);
  const latest=body.messages.findLast(m=>m?.role==='user');
  // Do not infer a new turn from messages in the AGY store or retry a run.
  body.messages=latest?[latest]:[];
  const bytes=Buffer.from(JSON.stringify(body));
  if(bytes.length>10*1024*1024)return fail(413,'Message and attachments exceed 10 MiB. Use smaller files.');
  const upstream=http.request(origin+'/api/chat',{
    method:'POST',agent:false,headers:{
      origin,cookie:sid,'x-internal-session':relayId,
      'content-type':'application/json','content-length':bytes.length,
      accept:'text/event-stream','accept-encoding':'identity'
    }
  },r=>{
    if(res.destroyed){r.destroy();return}
    res.writeHead(r.statusCode,{
      'Content-Type':r.headers['content-type']||'application/json',
      'Cache-Control':'no-cache, no-store, no-transform'
    });
    res.flushHeaders();
    r.on('error',()=>res.destroy());
    r.pipe(res);
  });
  res.once('close',()=>{if(!res.writableEnded)upstream.destroy()});
  upstream.on('error',()=>fail(502,'Connection lost. Check the conversation before resending.'));
  upstream.end(bytes);
}
const live=new Set();
let idle;
const switchPath=path.join(env.GENUI_DATA_DIR,'commands.txt');
const rulesPath=path.join(env.GENUI_DATA_DIR,'command-permissions.json');
function readRules(){
 try{
   const r=JSON.parse(fs.readFileSync(rulesPath,'utf8'));
   if(Array.isArray(r.roots)&&['off','on','turbo'].includes(r.mode)&&r.revision)return r;
 }catch{}
 return {mode:'off',roots:[],revision:'unavailable'};
}
function currentRoot(dir){
 const key=workspaceKey(dir);
 return readRules().roots.some(r=>key===workspaceKey(r.path)||key.startsWith(workspaceKey(r.path)+'\\'));
}
function saveRules(rules){
 rules.revision=rand();
 const tmp=rulesPath+'.'+rand()+'.tmp';
 fs.writeFileSync(tmp,JSON.stringify(rules),{flag:'wx'});
 fs.renameSync(tmp,rulesPath);
}
function initializeRules(){
 if(fs.existsSync(rulesPath))return;
 const mode=fs.readFileSync(switchPath,'utf8').trim()==='on'?'on':'off';
 saveRules({mode,roots:[]});
}
function validateRoot(value){
 const s=value.trim().replace(/^"(.*)"$/,'$1').replaceAll('/','\\');
 if(!/^[A-Za-z]:\\[^\\]/.test(s)||/[:*?"<>|\x00-\x1F]/.test(s.slice(2)))return;
 const p=path.normalize(s).replace(/\\+$/,'');
 if(p.length<=3||s.split('\\').some(x=>x==='..'||x==='.'||/[. ]$/.test(x)))return;
 try{
   for(let a=p;a!==path.dirname(a);a=path.dirname(a)){
     const stat=fs.lstatSync(a);
     if(stat.isSymbolicLink()||!stat.isDirectory())return;
   }
   const real=fs.realpathSync.native(p);
   if(real.toLowerCase()===p.toLowerCase())return real;
 }catch{}
}
const status=()=>JSON.stringify(readRules());
function scheduleStop(ms){
 clearTimeout(idle);
 if(!live.size)idle=setTimeout(()=>{if(!live.size)process.exit(0)},ms);
}
function subscribe(req,res){
 clearTimeout(idle);
 res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'});
 live.add(res);
 res.on('close',()=>{live.delete(res);if(!live.size)scheduleStop(4500)});
 res.write('retry: 1000\ndata: '+status()+'\n\n');
}
setInterval(()=>{for(const r of live)r.write(': ping\n\n')},12000).unref();
async function toggle(req,res){
 const send=(code,obj)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(obj))};
 if(req.headers['x-quartz-commands']!=='update')return send(400,{message:'Reopen Quartz AGY.'});
 let bytes=0,buf=[];
 for await(const chunk of req){if((bytes+=chunk.length)>16384)return send(413,{message:'Path too long.'});buf.push(chunk)}
 let q;
 try{q=JSON.parse(Buffer.concat(buf).toString())}catch{return send(400,{})}
 const r=readRules();
 if(!q||r.revision==='unavailable'||r.revision!==q.revision)return send(409,{message:'Settings changed. Try again.',rules:r});
 const invalid=message=>send(400,{message});
 if(['off','on','turbo'].includes(q.mode)){
   r.mode=q.mode;
 }else if(typeof q.add==='string'){
   const dir=validateRoot(q.add);
   if(!dir)return invalid('Choose an existing local folder. Drive roots and links are unsupported.');
   if(r.roots.some(e=>workspaceKey(e.path)===workspaceKey(dir)))return invalid('Folder already added.');
   if(r.roots.length>=128)return invalid('You can add up to 128 folders.');
   r.roots.push({path:dir,delete:false});
 }else if(typeof q.remove==='string'&&r.roots.some(e=>e.path===q.remove)){
   r.roots=r.roots.filter(e=>e.path!==q.remove);
 }else if(typeof q.allowDelete==='boolean'&&typeof q.path==='string'){
   const item=r.roots.find(e=>e.path===q.path);
   if(!item||q.allowDelete&&!validateRoot(item.path))return invalid('Folder not found.');
   item.delete=q.allowDelete;
 }else return invalid('Invalid settings.');
 saveRules(r);
 const message='data: '+JSON.stringify(r)+'\n\n';
 for(const stream of live)stream.write(message);
 send(200,r);
}

const keyFile=path.join(env.GENUI_DATA_DIR,'aihub.dat');
const legacyFile=path.join(env.LOCALAPPDATA,'AgyDesk','quartz.dat');
function credentialTool(status,body){
  return new Promise(resolve=>{
    const child=require('node:child_process').spawn(path.join(__dirname,'bin','KeyStore.exe'),status?['--status']:[],{
      windowsHide:true,stdio:['pipe',status?'pipe':'ignore','ignore'],timeout:8000
    });
    let address='';
    if(status)child.stdout.on('data',b=>{address+=b.toString('utf8')});
    child.once('error',()=>resolve(null));
    child.once('close',code=>resolve(code===0?(status?address:true):null));
    child.stdin.on('error',()=>{});
    child.stdin.end(body);
  });
}
async function webSearchSettings(req,res){
 const reply=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))};
 if(req.method!=='GET'&&(req.method!=='POST'||env.QUARTZ_SELF_CHECK==='1'||req.headers['x-quartz-search']!=='save'||req.headers['content-type']!=='application/json'))return reply(403,{});
 const address=await credentialTool(true);
 if(!address)return reply(409,{});
 if(req.method==='GET')return reply(200,{address,...searchSettings.read(address)});
 let size=0;
 const chunks=[];
 for await(const chunk of req){if((size+=chunk.length)>2048)return reply(413,{});chunks.push(chunk)}
 let data;
 try{data=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return reply(400,{})}
 if(data?.address!==address)return reply(409,{});
 const value=searchSettings.validate(data);
 if(!value)return reply(400,{});
 return reply(200,searchSettings.write(address,value));
}
async function keySettings(req,res){
  const reply=(status,obj)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(obj))};
  if(req.method==='GET'){
    const found=fs.existsSync(keyFile)||fs.existsSync(legacyFile);
    const address=found?await credentialTool(true):null;
    return reply(200,{configured:!!address,address:address||'https://aihub.top',unreadable:found&&!address});
  }
  if(req.method!=='POST'||req.headers['x-quartz-key']!=='save'||req.headers['content-type']!=='text/plain')return reply(403,{});
  if(env.QUARTZ_SELF_CHECK==='1')return reply(403,{});
  const chunks=[];
  let size=0;
  for await(const c of req){if((size+=c.length)>5120)return reply(413,{});chunks.push(c)}
  const body=Buffer.concat(chunks);
  try{
    const split=body.indexOf(10);
    if(split<9||split>512||body.length-split-1<8||body.length-split-1>4096||
       body.some((c,i)=>i!==split&&(c<33||c>126)))return reply(400,{});
    if(!await credentialTool(false,body))return reply(422,{});
    return reply(200,{configured:true});
  } finally {body.fill(0);for(const c of chunks)c.fill(0)}
}

async function main(){
 await app.prepare();
 const handle=app.getRequestHandler();
 const server=http.createServer(async(req,res)=>{
    const stop=(status=403)=>{res.writeHead(status,{'Content-Type':'application/json;charset=utf-8'}); res.end('{"error":"Please open Quartz AGY.exe."}')};
    try {
        res.setHeader('Cache-Control','no-store');
        res.setHeader('Referrer-Policy','no-referrer');
        res.setHeader('X-Frame-Options','DENY');
        res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; worker-src 'self' blob:; frame-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
        if('http://'+req.headers.host!==origin || (req.headers.origin && req.headers.origin!==origin))return stop();
        if(req.method!=='GET'&&req.method!=='HEAD'&&req.headers.origin!==origin)return stop();
        if(req.url==='/welcome'&&req.method==='GET'){
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
          res.end('<!doctype html><meta charset="utf-8"><title>Quartz AGY</title><script>const key=location.hash.slice(1);history.replaceState(null,"","/welcome"); fetch("/connect",{method:"POST",headers:{"X-Launch":key}}).then(async r=>{if(!r.ok){document.body.textContent="Reopen Quartz AGY.exe";return}const k="agy-openui:workspace-prefs";let p=await r.json();try{const old=JSON.parse(localStorage.getItem(k));if(Array.isArray(old?.folders)){const more=p.folders.filter(f=>!old.folders.some(o=>o.cwd===f.cwd));p={...old,...p,folders:old.folders.concat(more),activeFolderId:old.activeFolderId||p.activeFolderId,cwd:old.cwd||p.cwd}}}catch{}p.preferredMode=p.workspaceModes?.[p.cwd?.toLowerCase()]||"default";delete p.workspaceModes;localStorage.setItem(k,JSON.stringify(p));location.replace("/")})</script><body>Opening Quartz AGY…</body>');return;
        }
        if(req.url==='/connect' && req.method==='POST' && code && req.headers['x-launch']===code) {
          code=null;
          res.writeHead(200,{'Content-Type':'application/json','Set-Cookie':sid+'; HttpOnly; SameSite=Strict; Path=/'});
          res.end(JSON.stringify({...JSON.parse(prefs),workspaceModes:readModes()}));return
        }
        if(!(req.headers.cookie||'').split(/;\s*/).includes(sid))return stop();
        if(req.headers['sec-fetch-site']==='cross-site')return stop();
        const route=new URL(req.url,origin).pathname;
        if(route==='/web/search')return await webSearchSettings(req,res);
        if(route==='/web/key')return await keySettings(req,res);
        if(route==='/web/live'&&req.method==='GET')return subscribe(req,res);
        if(route==='/web/commands'&&req.method==='POST')return await toggle(req,res);
        if(route==='/api/thread-title'||route==='/api/shell'||route.startsWith('/_next/image'))return stop();
        if(route==='/api/acp/session' && req.method==='POST' && req.headers['x-internal-session']!==relayId)return await session(req,res);
        if(route==='/api/chat' && req.method==='POST' && req.headers['x-internal-session']!==relayId)
          return await compactChat(req,res);
        delete req.headers['x-internal-session'];
        delete req.headers['x-forwarded-host'];
        delete req.headers.cookie;
        req.headers['x-genui-token']=env.GENUI_API_TOKEN;
        await handle(req,res);
    } catch {if(!res.headersSent)stop(500);else res.end()}
 });
 fs.mkdirSync(env.GENUI_DATA_DIR,{recursive:true});
 if(!fs.existsSync(switchPath))fs.writeFileSync(switchPath,'off',{flag:'wx'});
 initializeRules();
 if(!fs.existsSync(permissionFile)){
   const initial={};
   fs.writeFileSync(permissionFile,JSON.stringify(initial,null,2),{flag:'wx'});
   Object.assign(rememberedModes,initial);
 }
 const portFile=path.join(env.GENUI_DATA_DIR,'local-port.txt');
 let port=0;
 try{const p=Number(fs.readFileSync(portFile,'utf8').trim());if(Number.isInteger(p)&&p>1024&&p<=65535)port=p}catch{}
 server.on('error',e=>{
   if(port && ['EADDRINUSE','EACCES'].includes(e.code)){port=0;server.listen(0,'127.0.0.1');return}
   process.exit(1)
 });
 server.once('listening',()=>{
   origin='http://127.0.0.1:'+server.address().port;
   try{fs.writeFileSync(portFile,String(server.address().port))}catch{}
   show()
 });
 server.listen(port,'127.0.0.1');
 const commands=require('node:readline').createInterface({input:process.stdin});
 commands.on('line',s=>{if(s==='open')show(); if(s==='stop')process.exit(0)});
 commands.on('close',()=>process.exit(0));
}
main().catch(e=>{console.error(e.code||e.name);process.exit(1)});
