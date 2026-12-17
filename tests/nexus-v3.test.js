import test from 'node:test';
import assert from 'node:assert/strict';
import {observedPoint,trajectory,pressureForAccount,validateHold,holdCommandKey} from '../services/nexusV3Service.js';
import {registerNexusV3Routes} from '../server/nexusV3Routes.js';
const now=Date.parse('2026-12-17T15:00:00Z');
const account={id:'a',user_id:'u',balance:1000,equity:900,last_sync_at:new Date(now).toISOString(),terminal_connected:true};
const trade={id:'x',user_id:'u',account_id:'a',status:'open',external_ticket:'99',symbol:'XAUUSD',side:'buy',pnl:-100,lot_size:.1,last_seen_at:new Date(now).toISOString()};
test('trajectory uses observed data, local previous day, no invented zero, stable order',()=>{
  const p=(at,balance,equity)=>observedPoint({receivedAt:at,balance,equity});
  const previous=p('2026-12-17T03:59:00Z',900,910),current=p('2026-12-17T13:30:00Z',1000,990);
  const r=trajectory([current,previous,current,null],'America/New_York','7d',now);
  assert.equal(r.points.length,2);assert.equal(r.previous.balance,900);assert.equal(r.todayFirst.balance,1000);assert.equal(r.latest.equity,990);assert.equal(r.coverage.complete,false);
  assert.equal(observedPoint({receivedAt:new Date(now),balance:null,equity:1}),null);
  assert.throws(()=>trajectory([], 'UTC','weird',now),/Unknown/);
});
test('symbol pressure uses gross loss and reports unknown measured components',()=>{
  const r=pressureForAccount(account,[trade,{...trade,id:'y',external_ticket:'100',pnl:60},{...trade,id:'z',symbol:'GBPUSD',external_ticket:'101',pnl:20},{...trade,id:'q',status:'closing'}],{loss:20,margin:30,stop:10});
  assert.equal(r.symbols.length,2);assert.equal(r.symbols[0].net,-40);assert.equal(r.grossLoss,100);assert.equal(r.lossPct,10);assert.equal(r.lossBudgetUsage,50);assert.equal(r.score,null);assert.equal(r.compositeAvailable,false);
});
test('full composite contributions aggregate and do not hide exposure in winners',()=>{
  const r=pressureForAccount(account,[{...trade,margin_used:90,remaining_stop_risk:25},{...trade,id:'b',external_ticket:'100',symbol:'GBPUSD',pnl:30,margin_used:45,remaining_stop_risk:0}],{loss:20,margin:50,stop:10});
  assert.equal(r.compositeAvailable,true);assert.equal(r.symbols[0].score,36);assert.equal(r.symbols[1].score,3);assert.equal(r.score,39);
});
test('exact ticket, owner, account, symbol, status and freshness validated',()=>{
  const state={tradingAccounts:{a:account,b:{...account,id:'b',user_id:'other'}},trades:{x:trade}},body={accountId:'a',tradeId:'x',symbol:'XAUUSD',externalTicket:'99'};
  assert.equal(validateHold(state,'u',body,now).trade.id,'x');
  for(const invalid of [{...body,symbol:'EURUSD'},{...body,externalTicket:'100'},{...body,accountId:'b'},{...body,tradeId:'other'}])assert.throws(()=>validateHold(state,'u',invalid,now));
  assert.throws(()=>validateHold(state,'other',body,now));assert.throws(()=>validateHold(state,'u',body,now+120001),/stale/);
  assert.throws(()=>validateHold({...state,trades:{x:{...trade,status:'closing'}}},'u',body,now));
  assert.equal(holdCommandKey('u','a','x'),holdCommandKey('u','a','x'));assert.notEqual(holdCommandKey('u','a','x'),holdCommandKey('u','b','x'));
});
test('mocked gauge endpoint queues exact one ticket, prevents duplicate and cross-symbol requests',async()=>{
  const routes=new Map(),app={get:(p,...h)=>routes.set('GET '+p,h),post:(p,...h)=>routes.set('POST '+p,h)};
  const calls=[],records=[],state={tradingAccounts:{a:{...account,last_sync_at:new Date().toISOString()}},trades:{x:{...trade,last_seen_at:new Date().toISOString()}}};
  const db={query:async(sql,args)=>{
    if(sql.startsWith('SELECT')&&sql.includes('request_id=$3'))return {rows:records.filter(r=>r.request_id===args[2])};
    if(sql.startsWith('SELECT')&&sql.includes("state IN"))return {rows:records.filter(r=>['reserved','queued','unknown'].includes(r.state))};
    if(sql.startsWith('SELECT'))return {rows:records.slice(-1)};
    if(sql.startsWith('INSERT')){records.push({owner_user_id:args[0],account_id:args[1],request_id:args[2],trade_id:args[3],external_ticket:args[4],symbol:args[5],command_id:args[6],state:'reserved'});return {rows:[]};}
    if(sql.includes("state='queued'")){records[0].state='queued';records[0].command_id=args[0];return {rows:[]};}
    return {rows:[]};
  }};
  const cmd={getCommandStatus:async()=>null,queueCommandForAccount:async(...args)=>{calls.push(args);return {id:'wisdo_'+args[3].commandId};}};
  const auth=()=>{};registerNexusV3Routes(app,{requireUser:auth,loadEcosystemState:async()=>state,mt4CommandService:cmd,openPool:async()=>db,readArchive:async()=>[],historicalData:{isConfigured:()=>false}});
  assert.ok([...routes.values()].every(h=>h[0]===auth));
  const [,protect,submit]=routes.get('POST /api/v3/nexus/hold-close');
  let passed=false;protect({get:()=>undefined},{status(n){assert.equal(n,403);return this;},json(){}},()=>passed=true);assert.equal(passed,false);
  const body={accountId:'a',tradeId:'x',symbol:'XAUUSD',externalTicket:'99',requestId:'12345678-1234-1234-1234-123456789012',confirmation:'confirmed'};
  async function send(b){let code=200,payload;await submit({wisdoUser:{id:'u'},body:b},{setHeader(){},headersSent:false,status(n){code=n;return this;},json(v){payload=v;}});return {code,payload};}
  assert.equal((await send({...body,symbol:'NAS100'})).code,409);
  assert.equal((await send(body)).payload.queued,true);assert.equal(calls.length,1);assert.equal(calls[0][0],'u');assert.equal(calls[0][1],'a');assert.equal(calls[0][2],'CLOSE_BY_TICKET');assert.equal(calls[0][3].ticket,'99');
  assert.equal((await send(body)).payload.duplicate,true);assert.equal(calls.length,1);
  assert.equal((await send({...body,requestId:'22345678-1234-1234-1234-123456789012'})).code,409);assert.equal(calls.length,1);
});
test('candles refuse unrecorded symbol, never simulate provider values',async()=>{
  const routes=new Map(),app={get:(p,...h)=>routes.set(p,h),post(){}};
  const state={tradingAccounts:{a:account},trades:{x:{...trade,status:'closed',closed_at:'2026-12-17T15:00:00Z'}}};
  registerNexusV3Routes(app,{requireUser:()=>{},loadEcosystemState:async()=>state,mt4CommandService:{},historicalData:{isConfigured:()=>false}});
  const [,run]=routes.get('/api/v3/nexus/candles');
  let code=200,payload;const res={setHeader(){},headersSent:false,status(n){code=n;return this;},json(p){payload=p;}};
  await run({wisdoUser:{id:'u'},query:{account_id:'a',day:'2026-12-17',symbol:'GBPUSD',time_zone:'UTC'}},res);assert.equal(code,404);
  code=200;await run({wisdoUser:{id:'u'},query:{account_id:'a',day:'2026-12-17',symbol:'XAUUSD',time_zone:'UTC'}},res);assert.equal(payload.available,false);assert.equal(payload.candles,undefined);
});
