// Fixed official RSS sources. No caller-supplied URLs or trading authority.
export const GOLD_SOURCES=Object.freeze([
 Object.freeze({name:'Federal Reserve · Monetary Policy',url:'https://www.federalreserve.gov/feeds/press_monetary.xml',host:'www.federalreserve.gov'}),
 Object.freeze({name:'Bureau of Labor Statistics',url:'https://www.bls.gov/feed/bls_latest.rss',host:'www.bls.gov'})
]);
const MAX=512*1024;
const clean=s=>s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,'').replace(/&(amp|lt|gt|quot|apos);/g,(_,x)=>({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[x])).replace(/\s+/g,' ').trim();
export function parseOfficialRSS(xml,source,now=Date.now()){
 if(typeof xml!=='string'||xml.length>MAX||/<!DOCTYPE|<!ENTITY/i.test(xml)||!/<rss[\s>]/i.test(xml))throw Error('Unsupported feed');
 const seen=new Set(),out=[];
 for(const match of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)){
  const value=tag=>clean(match[1].match(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)<\\/'+tag+'>','i'))?.[1]||'');
  const headline=value('title').slice(0,250),time=Date.parse(value('pubDate'));
  let url;try{url=new URL(value('link'));}catch{continue;}
  if(!headline||!Number.isFinite(time)||time>now+300000||url.protocol!=='https:'||url.hostname!==source.host||url.username||url.password||url.port||seen.has(url.href))continue;
  seen.add(url.href);out.push({headline,url:url.href,publishedAt:new Date(time).toISOString(),source:source.name});
  if(out.length>=40)break;
 }
 return out.sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)).slice(0,12);
}
async function boundedBody(res){
 if(!res.body?.getReader)throw Error('No feed body');
 const reader=res.body.getReader(),decoder=new TextDecoder();let bytes=0,body='';
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX)throw Error('Feed exceeds limit');body+=decoder.decode(value,{stream:true});}return body+decoder.decode();}
 finally{try{await reader.cancel();}catch{}reader.releaseLock();}
}
export function createGoldFeed({fetchImpl=globalThis.fetch,clock=Date.now}={}){
 let cached=null,pending=null;
 return async function getFeed(){
  const now=clock();if(cached&&now-Date.parse(cached.checkedAt)<600000)return cached;if(pending)return pending;
  pending=(async()=>{
   const sources=await Promise.all(GOLD_SOURCES.map(async source=>{
    try{const res=await fetchImpl(source.url,{redirect:'error',signal:AbortSignal.timeout(7000),headers:{Accept:'application/rss+xml, application/xml, text/xml','User-Agent':'WISDO Gold Intelligence RSS Reader'}});
     if(!res.ok)throw Error('Feed unavailable');
     return {name:source.name,status:'retrieved',items:parseOfficialRSS(await boundedBody(res),source,clock())};
    }catch{return {name:source.name,status:'unavailable',items:[]};}
   }));
   const items=sources.flatMap(s=>s.items).sort((a,b)=>Date.parse(b.publishedAt)-Date.parse(a.publishedAt)).slice(0,24);
   cached={checkedAt:new Date(clock()).toISOString(),sources:sources.map(({name,status})=>({name,status})),items};
   return cached;
  })().finally(()=>{pending=null;});return pending;
 };
}
export function registerAtlasGoldFeed(app,{currentUserId,env=process.env,fetchImpl=globalThis.fetch}={}){
 const getFeed=createGoldFeed({fetchImpl});
 app.get('/api/wisdo/campaign-mentor/gold-feed',async(req,res)=>{
  res.set('Cache-Control','no-store');
  const id=String(currentUserId(req)||'');
  if(!id||(env.NODE_ENV==='production'&&!/^\d{17,20}$/.test(id)))return res.status(401).json({ok:false,error:'Sign in required.'});
  if(req.get('sec-fetch-site')==='cross-site')return res.status(403).json({ok:false,error:'Same-site access only.'});
  return res.json({ok:true,...await getFeed()});
 });
}
