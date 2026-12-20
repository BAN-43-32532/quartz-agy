// Quartz Web: window complete conversation turns. Only split exceptionally long
// tool runs at assistant boundaries so an individual turn cannot fill the DOM.
function webTurns(messages){
 const normal=groupIntoTurns(messages), out=[];
 for(const turn of normal){
  const list=turn.messages;
  if(list.length<=60){out.push(turn);continue}
  let a=0;
  for(let i=1;i<list.length;i++) if(i-a>=48 && list[i].role==='assistant'){
    out.push({messages:list.slice(a,i),startIndex:turn.startIndex+a}); a=i;
  }
  out.push({messages:list.slice(a),startIndex:turn.startIndex+a});
 }
 return out;
}
// Long conversations get a small per-thread cache of geometry only.
const readingPlaces = new Map();
// The loader is real content. The space below it is only for manual scrolling.
function contentEnd(sc){
 const blank=sc.querySelector('.openui-agent-thread-messages > [data-qspace]');
 const gap=blank ? parseFloat(getComputedStyle(blank.parentElement).rowGap)||0 : 0;
 return Math.max(0,sc.scrollHeight-sc.clientHeight-(blank?blank.offsetHeight+gap:0));
}
function useTurnWindow(ref,groups,running){
 const tid=useThreadList(s=>s.selectedThreadId);
 const loading=useThread(s=>s.isLoadingMessages);
 const total=groups.length;
 const key=loading||!total ? null : tid || groups[0]?.messages[0]?.id;
 const saved=key && readingPlaces.get(key);
 const sizes=useMemo(()=>saved?.sizes||new Map(),[key]);
 const [view,setView]=useState(null);
 const cache=useRef(null),pin=useRef(null),restore=useRef(null);
 const initial=useMemo(()=>key?readingPlaces.get(key):null,[key]);
 const v=view?.key===key ? view : null;
 const index=Math.max(0,Math.min(total-1,v?.index??initial?.index??total-1));
 const tail=v?.tail??initial?.tail??true;
 const start=tail?Math.max(0,total-10):Math.max(0,Math.min(v?.start??index-5,total-1));
 const end=tail?total:Math.min(total,v?.end??index+7);
 const offsets=[0];
 for(let i=0;i<total;i++)offsets.push(offsets[i]+(sizes.get(i)??(groups[i].messages[0].role==='user'?115:290)));
 const top=offsets[start]||0,bottom=offsets[total]-(offsets[end]||0);
 cache.current={key,start,end,total,groups,offsets,tail};
 useLayoutEffect(()=>{
   const root=ref.current, sc=root?.closest('.openui-agent-thread-scroll-area');
   if(!sc||!key)return;
   let stopped=false,frame=0;
   let target=initial ? {...initial} : {tail:true,index:total-1};
   let lastTotal=total;
   const row=i=>root.querySelector('[data-qrow="'+i+'"]');
   function align(){
     if(!target)return;
     if(target.head)sc.scrollTop=0;
     else if(target.tail)sc.scrollTop=contentEnd(sc);
     else{
       const n=row(target.index);
       if(n)sc.scrollTop+=n.getBoundingClientRect().top-sc.getBoundingClientRect().top-target.delta;
     }
   }
   function remember(i,delta,atEnd){
     readingPlaces.set(key,{index:i,delta,tail:atEnd,sizes});
     if(readingPlaces.size>80)readingPlaces.delete(readingPlaces.keys().next().value);
   }
   function move(request){
     target=request;
     const c=cache.current;
     pin.current=null;
     setView({key,index:request.index,start:Math.max(0,request.index-5),end:Math.min(c.total,request.index+7),tail:request.tail});
     align();
     schedule();
   }
   function jump(e){
     if(e.detail==="first")move({index:0,delta:0,head:true,tail:false});
     else if(e.detail==="last")move({index:cache.current.total-1,tail:true});
     else move({index:e.detail,delta:24,tail:false});
   }
   let pageFrame=0, pages=0;
   function release(){target=null}
   function nextPage(){
     pageFrame=0;
     if(stopped||!pages)return;
     const dir=Math.sign(pages);
     const rect=sc.getBoundingClientRect();
     const nodes=root.querySelectorAll('[data-qrow]');
     if(!nodes.length)return;
     const c=cache.current;
     const step=Math.max(40,sc.clientHeight-54);
     let amount=step;
     // Keep part of a real row on screen until the next window is mounted.
     if(dir>0&&c.end<c.total)
       amount=Math.min(step,nodes[nodes.length-1].getBoundingClientRect().bottom-rect.top-64);
     if(dir<0&&c.start>0)
       amount=Math.min(step,rect.bottom-nodes[0].getBoundingClientRect().top-64);
     target=null;
     if(amount>0){
       sc.scrollTop+=dir*amount;
       pages-=dir;
     }
     if(frame)cancelAnimationFrame(frame);
     refresh();
     if(amount<=0)pages=0;
     if(pages)pageFrame=requestAnimationFrame(nextPage);
   }
   function page(e){
     if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||
        (e.key!=='PageDown'&&e.key!=='PageUp'))return;
     if(e.target instanceof Element&&e.target.closest('input, textarea, select, dialog, [contenteditable=true], [role=menu], .openui-agent-sidebar-container'))return;
     if(document.querySelector('dialog[open]')||!sc.clientHeight)return;
     e.preventDefault();
     const dir=e.key==='PageDown'?1:-1;
     pages=dir*Math.min(3,Math.max(0,pages*dir)+1);
     if(!pageFrame)pageFrame=requestAnimationFrame(nextPage);
   }
   document.addEventListener('keydown',page);

   function refresh(){
     frame=0;
     const c=cache.current;
     if(stopped||!c.total||c.key!==key)return;
     if(lastTotal!==c.total){
       lastTotal=c.total;
       if(c.groups[c.total-1].messages[0].role==='user' && target?.tail){
         move({index:c.total-1,tail:true});return;
       }
     }
     align();
     const y=sc.getBoundingClientRect().top,h=sc.clientHeight;
     const nodes=Array.from(root.querySelectorAll('[data-qrow]'));
     let anchor=null,first=Infinity,final=-1;
     const gap=parseFloat(getComputedStyle(root).rowGap)||0;
     for(const n of nodes){
       const i=Number(n.dataset.qrow),r=n.getBoundingClientRect();
       if(r.height>0)sizes.set(i,r.height+gap);
       if(r.bottom>y && r.top<y+h){if(!anchor)anchor={index:i,delta:r.top-y,key};first=Math.min(first,i);final=Math.max(final,i)}
     }
     const remaining=contentEnd(sc)-sc.scrollTop;
     const atEnd=c.end===c.total && Math.abs(remaining)<=5;
     if(atEnd && !target)target={index:c.total-1,tail:true};
     if(remaining < -5 && c.end===c.total && final<0)return;
     if(anchor){
       remember(anchor.index,anchor.delta,atEnd);
       let user=atEnd?c.total-1:first;
       if(!atEnd&&row(first+1)?.getBoundingClientRect().top<=y+28)user++;
       while(user>0&&c.groups[user].messages[0].role!=='user')user--;
       if(sc.dataset.activeTurn!==String(user)){
         sc.dataset.activeTurn=String(user);
         sc.dispatchEvent(new CustomEvent('q-position',{detail:user}));
       }
     }
     let a,b;
     if(final<0){
       const pos=y-root.getBoundingClientRect().top+h/2;
       let i=c.offsets.findIndex(v=>v>=pos);
       if(i<0)i=c.total;
       const dest=Math.max(0,Math.min(c.total-1,i-1));
       a=Math.max(0,dest-8);b=Math.min(c.total,dest+9);
       if(a===c.start&&b===c.end){
         const near=row(dest);
         if(near)sc.scrollTop+=near.getBoundingClientRect().top-y-12;
         return;
       }
       pin.current={key,index:dest,delta:12};
     }else{
       if((first-c.start>=2||c.start===0)&&(c.end-final>=3||c.end===c.total)&&c.end-c.start<=Math.max(16,final-first+11))return;
       a=Math.max(0,first-5);b=Math.min(c.total,final+6);
     }
     if(b===c.total)a=Math.min(a,Math.max(0,c.total-10));
     if(a===c.start&&b===c.end)return;
     if(anchor)pin.current=anchor;
     setView({key,index:anchor?.index??a,start:a,end:b,tail:atEnd});
   }
   function schedule(){if(!frame)frame=requestAnimationFrame(refresh)}
   function onScroll(){
     if(target){
       const n=row(target.index);
       if(target.tail ? Math.abs(contentEnd(sc)-sc.scrollTop)>6 :
         n && Math.abs(n.getBoundingClientRect().top-sc.getBoundingClientRect().top-target.delta)>3)target=null;
     }
     schedule();
   }
   restore.current=()=>{align();schedule()};
   if(initial&&!initial.tail && initial.index>=total)target=null;
   setView(null);
   delete sc.dataset.activeTurn;
   align();
   const resize=new ResizeObserver(schedule);
   resize.observe(sc);resize.observe(root);
   sc.addEventListener('scroll',onScroll,{passive:true});
   sc.addEventListener('q-jump',jump);
   const inputs=['pointerdown','wheel','touchstart','keydown'];
   for(const name of inputs)sc.addEventListener(name,release,{passive:true});
   schedule();
   return ()=>{
     stopped=true;resize.disconnect();cancelAnimationFrame(frame);
     document.removeEventListener('keydown',page);cancelAnimationFrame(pageFrame);
     sc.removeEventListener('scroll',onScroll); sc.removeEventListener('q-jump',jump);
     for(const name of inputs)sc.removeEventListener(name,release);
     restore.current=null;
   };
 },[key]);
 useLayoutEffect(()=>{
   const root=ref.current, sc=root?.closest('.openui-agent-thread-scroll-area');
   const pending=pin.current;pin.current=null;
   if(!sc||!key)return;
   if(pending?.key===key){
     const n=root.querySelector('[data-qrow="'+pending.index+'"]');
     if(n)sc.scrollTop+=n.getBoundingClientRect().top-sc.getBoundingClientRect().top-pending.delta;
   }
   restore.current?.();
 },[key,start,end,total,view]);
 return {start,end,top,bottom};
}

function TurnRail({scrollRef,messages}){
 const [active,setActive]=useState(-1);
 const [preview,setPreview]=useState(null);
 const list=useRef(null);
 const tid=useThreadList(s=>s.selectedThreadId);
 const turns=useMemo(()=>webTurns(messages).flatMap((g,i)=>{
   const m=g.messages[0];
   if(m.role!=='user')return [];
   const text=typeof m.content==='string'?m.content:Array.isArray(m.content)?m.content.find(p=>p.type==='text')?.text:'';
   return [{index:i,text:text?.trim().slice(0,140)||'Attachment'}];
 }),[messages]);
 useLayoutEffect(()=>{
   const sc=scrollRef.current;
   if(!sc)return;
   setPreview(null);
   setActive(Number(sc.dataset.activeTurn??-1));
   const changed=e=>setActive(e.detail);
   sc.addEventListener('q-position',changed);
   return ()=>sc.removeEventListener('q-position',changed);
 },[tid,scrollRef]);
 useLayoutEffect(()=>{
   const rail=list.current, dot=rail?.querySelector('[aria-current=true]');
   if(!dot||rail.matches(':hover'))return;
   if(dot.offsetTop<rail.scrollTop || dot.offsetTop+dot.offsetHeight>rail.scrollTop+rail.clientHeight)
     rail.scrollTop=dot.offsetTop-rail.clientHeight/2;
 },[active,turns.length]);
 if(turns.length<2)return null;
 return jsxs("div",{className:"q-rail-wrap",children:[
   jsx("nav",{ref:list,className:"q-turn-rail","aria-label":"Conversation turns",onMouseLeave:()=>setPreview(null),onWheel:()=>setPreview(null),
     children:turns.map((v,n)=>{
       const label=(n+1)+" · "+v.text;
       const show=e=>{
         const r=e.currentTarget.getBoundingClientRect();
         setPreview({label,top:Math.max(56,Math.min(window.innerHeight-56,r.top+r.height/2)),right:window.innerWidth-r.left+6});
       };
       return jsx("button",{type:"button","aria-label":label,"aria-current":active===v.index?"true":undefined,
         onMouseEnter:show,onMouseMove:show,onFocus:show,onBlur:()=>setPreview(null),
         onClick:()=>{setPreview(null);scrollRef.current?.dispatchEvent(new CustomEvent("q-jump",{detail:v.index}))}},v.index);
     })}),
   preview&&jsx("div",{className:"q-turn-preview",style:{top:preview.top,right:preview.right},children:preview.label})
 ]});
}

function TurnEdges({scrollRef}){
 const [visible,setVisible]=useState(0);
 useLayoutEffect(()=>{
   const sc=scrollRef.current;
   if(!sc)return;
   let frame=0;
   const measure=()=>{
     frame=0;
     const gap=contentEnd(sc);
     const tolerance=Math.min(42,gap/3);
     setVisible((sc.scrollTop>Math.max(3,tolerance)?1:0)|(gap-sc.scrollTop>Math.max(3,tolerance)?2:0));
   };
   const schedule=()=>{if(!frame)frame=requestAnimationFrame(measure)};
   const resize=new ResizeObserver(schedule);
   resize.observe(sc);
   if(sc.firstElementChild)resize.observe(sc.firstElementChild);
   const changes=new MutationObserver(()=>{
     if(sc.firstElementChild)resize.observe(sc.firstElementChild);
     schedule();
   });
   changes.observe(sc,{childList:true,subtree:true});
   sc.addEventListener("scroll",schedule,{passive:true});
   measure();
   return ()=>{resize.disconnect();changes.disconnect();sc.removeEventListener("scroll",schedule);cancelAnimationFrame(frame)};
 },[scrollRef]);
 return [1,2].map(dir=>{
   if(!(visible&dir))return null;
   const label=dir===1?"Jump to top":"Jump to bottom";
   return jsx("button",{className:"q-edge "+(dir===1?"q-edge-start":"q-edge-end"),type:"button",title:label,"aria-label":label,
     onClick:()=>scrollRef.current?.dispatchEvent(new CustomEvent("q-jump",{detail:dir===1?"first":"last"})),
     children:jsx("svg",{width:17,height:17,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:1.9,strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":true,
       children:jsx("path",{d:dir===1?"M12 20V5m-7 7 7-7 7 7":"M12 4v15m-7-7 7 7 7-7"})})
   },dir);
 });
}
