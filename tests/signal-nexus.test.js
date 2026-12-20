import test from 'node:test';
import assert from 'node:assert/strict';
import {reduceSignalNexus,gauges,pipMovement,snapshotMark} from '../services/signalNexusService.js';
import {cleanPreferences,persistSignalNexusSnapshot,sharedNexusCampaigns,withArchivedCloseEvidence} from '../services/signalNexusStore.js';
import {registerSignalNexusRoutes} from '../server/signalNexusRoutes.js';
const c={discordUserId:'owner',accountId:'acct'};
const start='2026-12-19T12:00:00Z',at='2026-12-19T12:03:00Z';
const t={ticket:1,type:'buy',symbol:'XAUUSD',magicNumber:3,openTime:start,openPrice:2000,currentPrice:2001,lots:.5,profit:50,swap:-1,commission:-2,stopLoss:1998,takeProfit:2004};
const snapshot=(open,closed=[],extra={},receivedAt=at)=>({...c,receivedAt,snapshot:{openTradeCount:open.length,openTradesComplete:true,openTrades:open,closedTradesToday:closed,terminalConnected:true,...extra}});
const first=()=>reduceSignalNexus(c,snapshot([t]));
const merge=(prev,next)=>[...new Map([...prev,...next.entities].map(r=>[r.kind+':'+r.id,r])).values()];
test('owner-scoped observations, true net P/L, real timestamps, no guessed pips',()=>{
 const a=first(),r=a.entities.find(e=>e.kind==='ticket');
 assert.equal(r.pnl,47);assert.equal(a.samples.length,2);assert.equal(r.openedAt,new Date(start).toISOString());assert.equal(a.samples[0].observedAt,new Date(at).toISOString());
 assert.equal(pipMovement(r).pips,null);assert.equal(pipMovement(r,{pipSizes:{XAUUSD:.1}}).pips,10);
 assert.equal(gauges(r,{lossBudget:100},{equity:1000}).targetProgress,25);
 assert.equal(reduceSignalNexus(c,{...snapshot([t]),discordUserId:'other'}).entities.length,0);
});
test('partial and filtered snapshots not permitted to infer a close; full absence waits for broker',()=>{
 const initial=first().entities;
 for(const extra of [{openTradesComplete:false},{symbolFilter:'XAUUSD'},{openTradeCount:3}])assert.equal(reduceSignalNexus(c,snapshot([],[],extra),initial).events.length,0);
 const result=reduceSignalNexus(c,snapshot([],[],{},'2026-12-19T12:04:00Z'),initial);
 const r=result.entities.find(e=>e.kind==='ticket');assert.equal(r.status,'pending_history');assert.equal(r.pnl,null);assert.ok(!r.closedAt);assert.equal(result.samples.length,0);
});
test('scale in, exact confirmed close, duplicate history idempotency and new campaign after closure',()=>{
 let prev=first().entities;const scale=reduceSignalNexus(c,snapshot([t,{...t,ticket:2,profit:-10}],[],{},'2026-12-19T12:04:00Z'),prev);prev=merge(prev,scale);
 assert.equal(scale.events[0].type,'scale_in_detected');assert.equal(scale.entities.find(e=>e.kind==='campaign').grossLoss,13);
 const close={...t,closeTime:'2026-12-19T12:04:30Z',closePrice:2002,profit:100};
 const result=reduceSignalNexus(c,snapshot([],[close,{...close,ticket:2}],{},'2026-12-19T12:05:00Z'),prev);
 const g=result.entities.find(e=>e.kind==='campaign');assert.equal(g.status,'closed');assert.equal(g.pnl,194);assert.equal(g.closedCount,2);assert.equal(pipMovement(g,{pipSizes:{XAUUSD:.1}}).pips,20);
 prev=merge(prev,result);assert.equal(reduceSignalNexus(c,snapshot([],[close],{},'2026-12-19T12:06:00Z'),prev).events.length,0);
 const fresh=reduceSignalNexus(c,snapshot([{...t,ticket:3}],[],{},'2026-12-19T12:07:00Z'),prev);assert.notEqual(fresh.entities.find(e=>e.kind==='campaign').id,g.id);
});
test('late history recovers pending position, missing fees remain unknown',()=>{
 let prev=first().entities;const pending=reduceSignalNexus(c,snapshot([],[],{},'2026-12-19T12:04:00Z'),prev);prev=merge(prev,pending);
 const closed=reduceSignalNexus(c,snapshot([],[{...t,closeTime:'2026-12-19T12:04:10Z',closePrice:2002,commission:null}],{},'2026-12-19T12:05:00Z'),prev);
 assert.equal(closed.events[0].type,'history_recovered');assert.equal(closed.entities.find(e=>e.kind==='ticket').pnl,null);
});
test('heartbeat sampling deduplicates unchanged structure, records stop and volume changes',()=>{
 assert.equal(snapshotMark(snapshot([t])),snapshotMark(snapshot([{...t,profit:999}])));
 assert.notEqual(snapshotMark(snapshot([t])),snapshotMark(snapshot([{...t,stopLoss:1999}])));
 const changed=reduceSignalNexus(c,snapshot([{...t,lots:.25,stopLoss:1999}]),first().entities);
 assert.deepEqual(changed.events.map(e=>e.type),['volume_reduced','protection_changed']);
});
test('database batches are scoped and have idempotent conflicts',async()=>{
 const queries=[];await persistSignalNexusSnapshot({query:async(sql,args)=>{queries.push({sql,args});return {rows:[]};}},c,snapshot([t]));
 assert.equal(queries.length,4);for(const q of queries){assert.equal(q.args[0],c.discordUserId);assert.equal(q.args[1],c.accountId);}
 assert.match(queries[1].sql,/ON CONFLICT/);assert.match(queries[3].sql,/ON CONFLICT DO NOTHING/);
});
test('preferences are explicit, Discord is disabled without configured channel',async()=>{
 assert.equal(cleanPreferences({discordShare:'true'}).discordShare,false);assert.deepEqual(cleanPreferences({lossBudget:-2,pipSizes:{XAUUSD:.1,bad:-1}}),{lossBudget:null,marginBudget:null,pipSizes:{XAUUSD:.1},discordShare:false});
 assert.deepEqual(await sharedNexusCampaigns('not-configured-channel'),[]);
});
test('routes strictly deny another owner before reading telemetry',async()=>{
 const routes={};const app={get:(path,...handlers)=>routes[path]=handlers,post:(path,...handlers)=>routes[path]=handlers};
 registerSignalNexusRoutes(app,{requireUser:()=>{},repository:{getLatestMt4SnapshotForAccount:async()=>({...snapshot([t]),discordUserId:'other'})}});
 const res={set(){},status(n){this.code=n;return this;},json(body){this.body=body;}};
 await routes['/api/v3/signal-nexus/overview'][1]({method:'GET',wisdoUser:{id:'owner'},query:{accountId:'acct'}},res);
 assert.equal(res.code,404);
});

test('a confirmed archive exit repairs missed or pending lifecycle observations',async()=>{
 const prev=first().entities,latest=snapshot([],[],{},'2026-12-19T12:05:00Z');
 const archive={external_ticket:'1',symbol:'XAUUSD',side:'buy',lot_size:.5,open_price:2000,close_price:2004,opened_at:start,closed_at:'2026-12-19T12:04:00Z',pnl:197,swap:-1,commission:-2};
 const evidence=await withArchivedCloseEvidence({query:async(sql,args)=>{assert.deepEqual(args,['owner','acct',['1']]);return {rows:[{record:archive}]};}},'owner','acct',latest,prev);
 const result=reduceSignalNexus(c,evidence,prev);
 assert.equal(result.entities.find(r=>r.kind==='ticket').pnl,197);assert.equal(result.entities.find(r=>r.kind==='campaign').status,'closed');
});
