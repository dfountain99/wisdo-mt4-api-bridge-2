import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {sanitizeMentorContext,deterministicMentor,registerCampaignMentorRoutes} from '../server/campaignMentorRoutes.js';
function fixture({id='member',env={},fetchImpl=()=>{throw Error('unexpected network')}}={}){
 let handler;
 registerCampaignMentorRoutes({get(path){assert.equal(path,'/api/wisdo/campaign-mentor/gold-feed');},post(path,fn){assert.equal(path,'/api/wisdo/campaign-mentor/explain');handler=fn;}},{currentUserId:()=>id,env,fetchImpl});
 return async(body={},site='same-origin',json=true)=>{
  const res={code:200,set(){},status(n){this.code=n;return this;},json(data){this.data=data;return this;}};
  await handler({body,get:()=>site,is:()=>json},res);return res;
 };
}
test('mentor context removes unknown credential and execution fields',()=>{
 const ctx=sanitizeMentorContext({accountId:'secret',token:'secret',action:'close_all',trade:{side:'buy',entry:12,price:Infinity,firstSeenStop:10,firstSeenTarget:16,brokerPassword:'secret'},question:'q'.repeat(1000)});
 assert.equal(ctx.trade.price,null);assert.equal(ctx.question.length,500);assert.doesNotMatch(JSON.stringify(ctx),/secret|close_all|brokerPassword/);
});
test('macro source must have fresh bounded publication and expiry timestamps',()=>{
 const now=Date.now(),macro={headline:'CPI',summary:'x'.repeat(3000),source:'BLS',publishedAt:new Date(now-60000).toISOString(),expiresAt:new Date(now+60000).toISOString()};
 assert.equal(sanitizeMentorContext({macro}).macro.state,'fresh');assert.equal(sanitizeMentorContext({macro}).macro.summary.length,1500);
 assert.deepEqual(sanitizeMentorContext({macro:{...macro,expiresAt:new Date(now-1000).toISOString(),state:'fresh'}}).macro,{state:'stale'});
 assert.equal(sanitizeMentorContext({macro:{...macro,expiresAt:new Date(now+2*86400000).toISOString()}}).macro.state,'stale');
});
test('rules identify unknowns and first observed levels',()=>{
 const ctx=sanitizeMentorContext({dataMode:'demo',trade:{side:'sell',entry:100,firstSeenStop:110,firstSeenTarget:80,observedPriceR:1},campaign:{fresh:false},macro:{state:'stale'}});
 const output=deterministicMentor(ctx);assert.match(output,/Training simulation/);assert.match(output,/may not be the original/);assert.match(output,/not realized cash return/);assert.match(output,/unavailable/);assert.match(output,/No current verified macro brief/);
});
test('reject unauthenticated, cross-site and oversized requests',async()=>{
 assert.equal((await fixture({id:''})({})).code,401);
 assert.equal((await fixture()({},'cross-site')).code,403);
 assert.equal((await fixture()({},'same-origin',false)).code,403);
 assert.equal((await fixture()({question:'a'.repeat(13000)})).code,413);
});
test('production requires a signed Discord-style member ID',async()=>{
 assert.equal((await fixture({id:'guest',env:{NODE_ENV:'production'}})({})).code,401);
 assert.equal((await fixture({id:'123456789012345678',env:{NODE_ENV:'production'}})({})).code,200);
});
test('provider calls require consent; failure returns rules and cooldown',async()=>{
 let calls=0;const invoke=fixture({env:{OPENAI_API_KEY:'test-only'},fetchImpl:async()=>{calls++;throw Error('provider failed')}});
 assert.equal((await invoke({})).data.mode,'rules');assert.equal(calls,0);
 const result=await invoke({aiConsent:true});assert.equal(result.data.mode,'rules');assert.equal(calls,1);assert.equal((await invoke({aiConsent:true})).code,429);
});
test('AI request contains sanitized context and no tools',async()=>{
 const invoke=fixture({env:{OPENAI_API_KEY:'test-only'},fetchImpl:async(url,opts)=>{
  assert.equal(url,'https://api.openai.com/v1/chat/completions');const body=JSON.parse(opts.body);assert.equal(body.tools,undefined);assert.doesNotMatch(body.messages[1].content,/never-send-me/);return {ok:true,json:async()=>({choices:[{message:{content:'Review the supplied evidence.'}}]})};
 }});
 assert.equal((await invoke({aiConsent:true,accountId:'never-send-me'})).data.mode,'ai');
});
test('academy script parses and browser requests are limited to account reading and explanation',()=>{
 const html=fs.readFileSync(new URL('../public/platforms/campaign-mentor.html',import.meta.url),'utf8');
 const js=html.match(/<script>([\s\S]*?)<\/script>/)[1];new vm.Script(js);
 const calls=[...js.matchAll(/fetch\('([^']+)'/g)].map(m=>m[1]);assert.deepEqual([...new Set(calls)].sort(),['/api/me/accounts','/api/wisdo/campaign-mentor/explain']);
 assert.match(html,/First-seen levels may differ/);assert.match(html,/id="aiConsent"/);assert.doesNotMatch(js,/localStorage|sessionStorage/);
});
