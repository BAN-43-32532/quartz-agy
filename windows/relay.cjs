'use strict';
// Private loopback transport for one AGY child. Never follow upstream redirects.
const http=require('node:http'),https=require('node:https'),crypto=require('node:crypto');
const input=require('node:readline').createInterface({input:process.stdin});
input.once('close',()=>process.exit(0));
input.once('line',line=>{
 const {address,key}=JSON.parse(line.replace(/^\uFEFF/,''));
 const lab=key==='offline-test-only'&&/^http:\/\/127\.0\.0\.1:\d+$/.test(address);
 function allowed(base){
   if(lab)return base===address;
   if(typeof base!=='string'||!/^https:\/\/[a-zA-Z0-9.-]+(:\d+)?(\/[a-zA-Z0-9._~-]+)*$/.test(base))return false;
   const name=new URL(base).hostname.toLowerCase().replace(/\.+$/,'');
   return !/(^|\.)(google\.com|googleapis\.com|google|googleusercontent\.com|gstatic\.com|google\.cn|googleapis\.cn|google\.dev|googlecloud\.com|g\.co|goo\.gl)$/.test(name);
 }
 if(!key||!allowed(address))process.exit(2);
 const token=crypto.randomBytes(32).toString('hex');
 const pending=[];
 input.on('line',line=>{
   const resolve=pending.shift();
   if(resolve)try{resolve(JSON.parse(line))}catch{resolve('')}
 });
 function loadKey(){
   return new Promise(resolve=>{
     const timer=setTimeout(()=>resolve(''),5000);
     pending.push(value=>{clearTimeout(timer);resolve(value)});
     console.log('KEY');
   });
 }
 const server=http.createServer(async(req,res)=>{
   let tracked=false,reported=false;
   const event=(kind,code=0)=>{
     if(!tracked||reported)return;
     if(kind!=='start'&&kind!=='headers')reported=true;
     process.stderr.write('QNET '+kind+' '+code+'\n');
   };
   function fail(code){event("error",code);if(res.headersSent)return res.destroy();res.writeHead(code);res.end()}
   try{
    if(req.headers.host!=='127.0.0.1:'+server.address().port||req.headers.origin||!req.url.startsWith('/v1beta/'))return fail(403);
    const url=new URL(req.url,'http://127.0.0.1');
    if((req.headers['x-goog-api-key']||url.searchParams.get('key'))!==token)return fail(403);
    let route=url.pathname;
    const get=req.method==='GET'&&/^\/v1beta\/models(?:\/[a-zA-Z0-9._-]+)?$/.test(route);
    if(!get&&(req.method!=='POST'||!/^\/v1beta\/models\/[a-zA-Z0-9._-]+:(?:generateContent|streamGenerateContent|countTokens)$/.test(route)))return fail(404);
    let parts=[],size=0;
    for await(const part of req){
     if((size+=part.length)>256*1024*1024)return fail(413);
     parts.push(part);
    }
    let body=Buffer.concat(parts,size);parts=null;
    tracked=route.endsWith(':streamGenerateContent')||route.endsWith(':generateContent');
    event('start');
    // Reload the entire pair atomically. Never reuse a key with a stale URL.
    const current=await loadKey();
    if(!current?.key || !allowed(current.address))return fail(401);
    const {address:provider,key:activeKey}=current;
    // Read per-provider settings at each search, including in long-lived sessions.
    const adjusted=require('./search-settings.cjs').apply(provider,route,body);
    route=adjusted.route;body=adjusted.body;size=body.length;
    const qs=new URLSearchParams();
    for(const k of ['alt','pageSize','pageToken'])if(url.searchParams.has(k))qs.set(k,url.searchParams.get(k));
    if(qs.size)route+='?'+qs;
    const up=(lab?http:https).request(provider+route,{method:req.method,agent:false,
       headers:{'x-goog-api-key':activeKey,'Content-Type':'application/json','Content-Length':size,'Accept-Encoding':'identity',
       'Accept':route.includes('streamGenerateContent')?'text/event-stream':'application/json'}},r=>{
        if(res.destroyed){r.destroy();return}
        if(r.statusCode>=300&&r.statusCode<400){r.destroy();return fail(502)}
        if(r.statusCode>=400)event('error',r.statusCode);
        else {
          event('headers',r.statusCode);
          r.once('end',()=>event('ok',r.statusCode));
          r.once('aborted',()=>event('error',502));
        }
        res.writeHead(r.statusCode,{'Content-Type':r.headers['content-type']||'application/json','Cache-Control':'no-store'});
        res.flushHeaders();
        r.on('error',()=>{event('error',502);res.destroy()});r.pipe(res);
    });
    up.setTimeout(300000,()=>{event('error',504);up.destroy()});
    up.on('error',()=>fail(502));
    res.once('close',()=>{if(!res.writableEnded)up.destroy()});
    up.end(body);
   }catch{fail(400)}
 });
 server.listen(0,'127.0.0.1',()=>console.log(server.address().port+' '+token));
});
