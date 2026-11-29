import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createWorldCommandRuntime} from '../public/app/world/command/command-runtime.js';
const response=data=>({ok:true,json:async()=>data});
const snapshot=id=>({account:{accountId:id},campaigns:[{campaignId:'campaign-'+id}],executionHealth:{commandLinkReady:true}});
test('schedule proposals forward the selected clock and require fresh account state',async()=>{
 const original=globalThis.fetch;let body;
 globalThis.fetch=async(url,opts)=>url.includes('/state')?response(snapshot('one')):(body=JSON.parse(opts.body),response({proposal:{account:{accountId:'one'},proposalId:'p'}}));
 const runtime=createWorldCommandRuntime({initialAccountId:'one'});
 try{await assert.rejects(runtime.propose('SET_EA_SCHEDULE'),/verified account/);await runtime.start();await runtime.propose('SET_EA_SCHEDULE',{slotMasks:Array(7).fill(3),scheduleClock:'EASTERN'});assert.equal(body.scheduleClock,'EASTERN');assert.equal(body.accountId,'one');await assert.rejects(runtime.propose('SET_EA_SCHEDULE',{accountId:'two'}),/mismatch/);}finally{runtime.stop();globalThis.fetch=original;}
});
test('account switches discard in-flight old snapshots and block stale previews',async()=>{
 const original=globalThis.fetch;let resolveOld;const seen=[];
 globalThis.fetch=async(url)=>url.endsWith('one')?new Promise(resolve=>{resolveOld=resolve}):response(snapshot('two'));
 const runtime=createWorldCommandRuntime({initialAccountId:'one',onState:s=>seen.push(s.account.accountId)});
 try{const start=runtime.start();const change=runtime.selectAccount('two');await assert.rejects(runtime.propose('PAUSE_BOT'),/verified account/);resolveOld(response(snapshot('one')));await Promise.all([start,change]);assert.deepEqual(seen,['two']);assert.equal(runtime.accountId,'two');await assert.rejects(runtime.execute({account:{accountId:'one'},proposalId:'p',confirmationToken:'t'},1000),/binding changed/);}finally{runtime.stop();globalThis.fetch=original;}
});
test('Ascension retains existing input defaults and verified command workflow',()=>{
 const runtime=readFileSync(new URL('../public/app/world/command/command-center-runtime.js',import.meta.url),'utf8');
 assert.match(runtime,/id="lmChainWaves" type="number" value="3" min="1" max="4"/);
 assert.match(runtime,/id="lmChainPerWave" type="number" value="2" min="1" max="10"/);
 assert.match(runtime,/id="lmChainSpacing" type="number" value="5" min="1" max="50"/);
 assert.match(runtime,/lmCapabilityCount/);assert.match(runtime,/runtime\.propose\(action/);assert.match(runtime,/runtime\.execute\(active/);assert.match(runtime,/PRISM_CONTINUOUS_ADD/);assert.match(runtime,/invalidateView/);
});
