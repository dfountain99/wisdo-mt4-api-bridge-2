// Procedural articulated 3D model projected onto Canvas 2D. No remote assets,
// external libraries, account data, network calls or trading permissions.
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const palette={standby:'#8191a5',sentinel:'#77dcff',prism:'#c391ff',guardian:'#edbd70'};
export function prismVisualState({link,mode,mood}={}){
 if(link!=='live')return {form:'standby',gesture:'standby',color:palette.standby};
 if(mood==='drained'||mood==='sick'||mode==='guardian')return {form:'guardian',gesture:'shield',color:palette.guardian};
 if(mood==='resting')return {form:'sentinel',gesture:'rest',color:palette.sentinel};
 if(mode==='prism')return {form:'prism',gesture:'project',color:palette.prism};
 return {form:'sentinel',gesture:mood==='protecting'?'shield':mood==='celebrating'?'acknowledge':'scan',color:palette.sentinel};
}
export function prismPose(state,t=0,look=0,reduced=false){
 t=reduced?0:Math.max(0,Number.isFinite(t)?t:0);
 look=reduced?0:clamp(Number.isFinite(look)?look:0,-1,1);
 const g=state.gesture,wave=Math.sin(t*1.4),still=g==='standby'||g==='rest';
 const shield=g==='shield',project=g==='project',ack=g==='acknowledge';
 return {yaw:still?0:look*.28+Math.sin(t*.64)*.14,bob:still?-.07:wave*.034,
 head:still?-.08:Math.sin(t*.8)*.06+look*.05,
 leftShoulder:shield?-.52:project?-.68:ack?-.28:-.14-wave*.025,
 rightShoulder:shield?.52:project?.68:ack?1.05:.14+wave*.025,
 elbow:shield?.65:project?.48:ack?.65:.10,
 energy:still?.24:.75+.15*Math.sin(t*2.0)};
}
const add=(a,b)=>a.map((n,i)=>n+b[i]);
const rx=(p,a)=>[p[0],p[1]*Math.cos(a)-p[2]*Math.sin(a),p[1]*Math.sin(a)+p[2]*Math.cos(a)];
const ry=(p,a)=>[p[0]*Math.cos(a)+p[2]*Math.sin(a),p[1],-p[0]*Math.sin(a)+p[2]*Math.cos(a)];
const rz=(p,a)=>[p[0]*Math.cos(a)-p[1]*Math.sin(a),p[0]*Math.sin(a)+p[1]*Math.cos(a),p[2]];
// Octagonal bevelled armor, actual XYZ mesh; segment transforms form a hierarchy.
export function prismMesh(pose,color){
 const faces=[];
 const root=p=>ry(add(p,[0,pose.bob,0]),pose.yaw);
 const metal='#697b92',dark='#26364a',gold='#ae8d57',light='#b5c1d0';
 function segment(transform,center,h,w1,d1,w2,d2,material){
  const ring=(y,w,d)=>[[-.7,-1],[.7,-1],[1,-.7],[1,.7],[.7,1],[-.7,1],[-1,.7],[-1,-.7]].map(([x,z])=>transform(add(center,[x*w,y,z*d])));
  const lo=ring(-h/2,w1,d1),hi=ring(h/2,w2,d2);
  for(let i=0;i<8;i++){const j=(i+1)%8;faces.push({points:[lo[i],lo[j],hi[j],hi[i]],material});}
  faces.push({points:lo.slice().reverse(),material},{points:hi,material});
 }
 const body=(...a)=>segment(root,...a);
 body([0,.25,0],.76,.29,.20,.45,.25,metal);
 body([0,-.22,0],.23,.24,.19,.27,.19,dark);
 body([0,-.45,0],.31,.34,.20,.24,.17,gold);
 body([0,.76,0],.19,.12,.12,.14,.13,dark);
 const head=p=>root(add(rz(p,pose.head),[0,1.03,0]));
 segment(head,[0,0,0],.48,.17,.17,.23,.20,metal);
 segment(head,[0,.15,0],.17,.25,.21,.17,.15,gold);
 segment(head,[0,-.12,.13],.13,.14,.09,.18,.08,dark);
 for(const sign of [-1,1]) {
  segment(head,[sign*.105,.035,.193],.045,.074,.025,.074,.025,color);
  body([sign*.285,.37,.19],.32,.085,.06,.13,.065,gold);
 }
 body([0,.34,.245],.26,.09,.045,.09,.045,color);
 body([0,.34,.29],.12,.035,.015,.035,.015,light);
 for(const sign of [-1,1]){
  const shoulder=[sign*.49,.49,0],a=sign===-1?pose.leftShoulder:pose.rightShoulder;
  const upper=p=>root(add(rz(p,a),shoulder));
  const lower=p=>upper(add(rx(p,-pose.elbow),[0,-.50,0]));
  segment(upper,[0,-.045,0],.23,.18,.19,.20,.22,gold);
  segment(upper,[0,-.28,0],.37,.105,.115,.145,.15,metal);
  segment(upper,[0,-.50,0],.14,.105,.10,.105,.10,dark);
  segment(lower,[0,-.20,0],.37,.095,.12,.13,.14,metal);
  segment(lower,[0,-.20,.135],.20,.045,.025,.055,.025,color);
  segment(lower,[0,-.44,0],.16,.085,.09,.09,.10,dark);
  const leg=p=>root(add(p,[sign*.18,-.58,0]));
  segment(leg,[0,-.22,0],.42,.115,.12,.145,.15,metal);
  segment(leg,[0,-.46,0],.16,.12,.12,.12,.12,gold);
  segment(leg,[0,-.73,0],.42,.10,.115,.13,.15,metal);
  segment(leg,[0,-.77,.133],.24,.04,.025,.045,.025,color);
  segment(leg,[0,-1.01,.055],.17,.125,.21,.105,.14,dark);
 }
 return faces;
}
function shade(hex,f){
 const v=parseInt(hex.slice(1),16);
 return 'rgb('+[v>>16&255,v>>8&255,v&255].map(n=>Math.round(clamp(n*f,0,255))).join(',')+')';
}
function paint(ctx,w,h,stage,time,look,reduced){
 const state=prismVisualState(stage.dataset),pose=prismPose(state,time,look,reduced),mesh=prismMesh(pose,state.color);
 ctx.clearRect(0,0,w,h);
 const scale=Math.min(w*.29,h*.29),project=p=>{const z=4.8/(4.8-p[2]);return [w/2+p[0]*scale*z,h*.51-p[1]*scale*z];};
 const depth=f=>f.points.reduce((s,p)=>s+p[2],0)/f.points.length;
 mesh.sort((a,b)=>depth(a)-depth(b));
 for(const f of mesh){
  const p=f.points, a=p[1].map((n,i)=>n-p[0][i]),b=p[2].map((n,i)=>n-p[0][i]);
  const n=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],len=Math.hypot(...n)||1;
  const glow=f.material===state.color;
  const light=glow?pose.energy:.66+.34*Math.abs((n[0]*-.35+n[1]*.6+n[2]*.72)/len);
  ctx.beginPath();p.forEach((v,i)=>{const xy=project(v);if(i)ctx.lineTo(...xy);else ctx.moveTo(...xy);});ctx.closePath();
  ctx.fillStyle=shade(f.material,light);ctx.strokeStyle=glow?state.color:'#122136';ctx.lineWidth=glow?1.1:.65;
  ctx.shadowColor=glow?state.color:'transparent';ctx.shadowBlur=glow?8:0;ctx.fill();ctx.stroke();
 }
 ctx.shadowBlur=0;
}
export function mountPrismAscension(stage,{canvas,button,status}){
 let ctx=null;try{ctx=canvas.getContext('2d',{alpha:true});}catch{}
 let enabled=Boolean(ctx),active=false,visible=true,raf=0,last=0,look=0,destroyed=false;
 const mq=window.matchMedia('(prefers-reduced-motion: reduce)');
 function stopFrame(){if(raf)cancelAnimationFrame(raf);raf=0;last=0;}
 function draw(now){
  if(!ctx||destroyed||!enabled||!active||!visible||document.hidden||!stage.isConnected)return;
  const r=canvas.getBoundingClientRect();if(r.width<1||r.height<1)return;
  const dpr=Math.min(window.devicePixelRatio||1,1.5),w=Math.round(r.width*dpr),h=Math.round(r.height*dpr);
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  paint(ctx,w,h,stage,now/1000,look,mq.matches);
 }
 function tick(now){raf=0;if(!enabled||!active||!visible||document.hidden||!stage.isConnected)return;if(now-last>=33){try{draw(now);last=now;}catch{enabled=false;sync();return;}}if(!mq.matches)raf=requestAnimationFrame(tick);}
 function restart(){stopFrame();if(enabled&&active&&visible&&!document.hidden&&!destroyed){if(mq.matches){try{draw(0);}catch{enabled=false;sync();}}else raf=requestAnimationFrame(tick);}}
 function sync(){stage.dataset.prismRenderer=enabled?'procedural':'portrait';button.setAttribute('aria-pressed',String(enabled));button.disabled=!ctx;button.textContent=enabled?'Use original portrait':'Use 3D character';status.textContent=!ctx?'Portrait fallback · canvas unavailable':enabled?'Articulated 3D prototype · visual only':'Original portrait · visual only';restart();}
 const toggle=()=>{if(ctx){enabled=!enabled;sync();}};
 const pointer=e=>{const rect=stage.getBoundingClientRect();look=clamp((e.clientX-rect.left)/Math.max(1,rect.width)*2-1,-1,1);};
 const leave=()=>{look=0;};
 const observer=new MutationObserver(()=>{if(mq.matches&&enabled)restart();});
 observer.observe(stage,{attributes:true,attributeFilter:['data-link','data-mode','data-mood']});
 const intersection=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{visible=entries[0]?.isIntersecting!==false;restart();}):null;
 intersection?.observe(stage);
 const resize=typeof ResizeObserver==='function'?new ResizeObserver(()=>{if(mq.matches)restart();}):null;resize?.observe(canvas);
 button.addEventListener('click',toggle);stage.addEventListener('pointermove',pointer,{passive:true});stage.addEventListener('pointerleave',leave);
 document.addEventListener('visibilitychange',restart);mq.addEventListener?.('change',restart);window.addEventListener('resize',restart);
 sync();
 return {setActive(value){active=Boolean(value);restart();},destroy(){destroyed=true;stopFrame();observer.disconnect();intersection?.disconnect();resize?.disconnect();button.removeEventListener('click',toggle);stage.removeEventListener('pointermove',pointer);stage.removeEventListener('pointerleave',leave);document.removeEventListener('visibilitychange',restart);mq.removeEventListener?.('change',restart);window.removeEventListener('resize',restart);}};
}
