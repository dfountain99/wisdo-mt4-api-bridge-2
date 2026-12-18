import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ingestReporterSnapshotToProductState, synchronizeLiveTradeLedger } from '../server/majorUpgradeRoutes.js';
import { ledgerForAccount } from '../services/calendarNexusService.js';
import { Mt4SyncService } from '../services/mt4SyncService.js';
import { PostgresMt4Store } from '../services/postgresMt4Store.js';
import { registerNexusV3Routes } from '../server/nexusV3Routes.js';

const uid='member-one', id='10001:Demo', now=new Date().toISOString(), old=new Date(Date.now()-86400000).toISOString();
const position={ticket:101,symbol:'XAUUSD',type:'buy',lots:0.1,profit:15,commission:-2,openTime:old};
const closed={ticket:102,symbol:'EURUSD',type:'sell',lots:0.2,profit:25,commission:-3,openTime:old,closeTime:now};
const past={...closed,ticket:103,closeTime:old};
const connectionRecord={discordUserId:uid,accountId:id,accountNumber:'10001',brokerServer:'Demo'};
const snapshot={balance:1000,equity:1013,floatingPL:13,currency:'USD',terminalConnected:true,expertEnabled:true,openTradeCount:1,openTrades:[position],closedTradesToday:[closed],closedTradesHistory:[past]};
const record={accountId:id,discordUserId:uid,receivedAt:now,snapshot};
function memory(initial={}){
  let state=structuredClone(initial);const sections=[];
  const loadEcosystemState=async()=>structuredClone(state);
  const saveEcosystemState=async(next)=>{state=structuredClone(next)};
  saveEcosystemState.sections=async(next,keys)=>{sections.push(keys);for(const key of keys)state[key]=structuredClone(next[key])};
  return {loadEcosystemState,saveEcosystemState,get state(){return state},sections};
}

test('low-memory mode records positions, closed and backfilled trades, observed equity, but no commands/alerts',async()=>{
  const store=memory();
  const result=await ingestReporterSnapshotToProductState({...store,connectionRecord,latestSnapshotRecord:record,lowMemoryRelayMode:true});
  assert.equal(result.openUpserts,1);
  assert.equal(result.closedUpserts,2);
  assert.deepEqual(result.newlyClosedLeaderTrades,[]);
  assert.equal(result.alerts,0);
  assert.ok(store.sections[0].includes('trades'));
  assert.ok(store.sections[0].includes('accountTelemetry'));
  assert.equal(store.sections[0].includes('alerts'),false);
  const state=store.state,ledger=ledgerForAccount(state,uid,id);
  assert.equal(ledger.open.length,1); assert.equal(ledger.closed.length,2);
  assert.equal(ledger.open[0].pnl,13);
  assert.equal(ledger.account.balance,1000);assert.equal(ledger.account.equity,1013);
  assert.equal(state.accountTelemetry[id].length,1);
  assert.equal(state.accountHealthState[id].ledgerSnapshotAt,now);
});

test('normal Reporter ingestion keeps existing alert and close detection behavior',async()=>{
  const store=memory();
  const result=await ingestReporterSnapshotToProductState({...store,connectionRecord,latestSnapshotRecord:record});
  assert.ok(result.alerts>0);
  assert.equal(result.newlyClosedLeaderTrades.length,1);
  assert.equal(result.newlyClosedLeaderTrades[0].sourceTicket,'102');
  assert.ok(store.sections[0].includes('alerts'));
  assert.ok(store.state.alerts[uid].some(x=>x.type==='trade_closed'));
});
test('selected account recovery uses only the owner-scoped snapshot and is idempotent',async()=>{
  const store=memory({tradingAccounts:{[id]:{id,user_id:uid,account_number:'10001',server:'Demo'}}});
  let reads=0;
  const mt4SyncService={repository:{
    async getLatestMt4SnapshotForAccount(owner,account){reads++;assert.equal(owner,uid);assert.equal(account,id);return record},
    async getAccessibleMt4Accounts(){throw Error('must not export other accounts')},
  }};
  const repair={...store,userId:uid,accountId:id,mt4SyncService};
  assert.equal((await synchronizeLiveTradeLedger(repair)).snapshots,1);
  assert.equal((await synchronizeLiveTradeLedger(repair)).snapshots,0);
  assert.equal(store.sections.length,1);
  assert.equal((await synchronizeLiveTradeLedger({...repair,userId:'other'})).snapshots,0);
  assert.equal(reads,2);
  assert.throws(()=>ledgerForAccount(store.state,'other',id),/own/);
  assert.equal(Object.values(store.state.trades).length,3);
});

test('late snapshots and mismatched owner are rejected without regressing balances or positions',async()=>{
  const store=memory();
  const args={...store,connectionRecord,latestSnapshotRecord:record,lowMemoryRelayMode:true};
  await ingestReporterSnapshotToProductState(args);
  const later=await ingestReporterSnapshotToProductState({...args,latestSnapshotRecord:{...record,receivedAt:old,snapshot:{...snapshot,balance:2,equity:2}}});
  assert.equal(later.skipped,true);
  const invalid=await ingestReporterSnapshotToProductState({...args,latestSnapshotRecord:{...record,discordUserId:'other'}});
  assert.equal(invalid.skipped,true);
  assert.equal(store.state.tradingAccounts[id].balance,1000);
  assert.equal(store.sections.length,1);
});

test('history-only records do not create close authority for a live position',async()=>{
  const store=memory();
  await ingestReporterSnapshotToProductState({...store,connectionRecord,latestSnapshotRecord:{...record,snapshot:{...snapshot,closedTradesToday:[],closedTradesHistory:[{...past,ticket:position.ticket}]}},lowMemoryRelayMode:true});
  assert.equal(ledgerForAccount(store.state,uid,id).open.length,1);
  assert.equal(ledgerForAccount(store.state,uid,id).closed.length,0);
});

test('compact Reporter work preserves data scope and historical batch',()=>{
  const sync=new Mt4SyncService({}, {});
  const normalized=sync.normalizeSnapshotPayload({...snapshot,pairingCode:'CEM-TEST123',accountNumber:'10001',brokerServer:'Demo',openTradesComplete:true});
  const compact=sync.compactPostSnapshotRecord({...record,snapshot:normalized});
  assert.equal(compact.snapshot.currency,'USD');
  assert.equal(compact.snapshot.openTradesComplete,true);
  assert.equal(compact.snapshot.closedTradesHistory[0].ticket,103);
  const incomplete=sync.normalizeSnapshotPayload({pairingCode:'CEM-TEST123',accountNumber:'10001',balance:1,equity:1});
  assert.equal(incomplete.openTradesComplete,false);
});

test('PostgreSQL latest snapshot fetch is selected-account and owner scoped',async()=>{
  const store=new PostgresMt4Store({});
  store.initialize=async()=>{};
  store.pool=async()=>({query:async(sql,params)=>{
    assert.match(sql,/where discord_user_id=\$1 and account_id=\$2/);
    assert.deepEqual(params,[uid,id]);
    return {rows:[{latest_snapshot:record}]};
  }});
  assert.equal(await store.getLatestSnapshot(uid,id),record);
});

test('Nexus recovers recorded equity points even if product archive is unavailable',async()=>{
  const routes=new Map(),app={get(path,...h){routes.set(path,h)},post(){}};
  const store=memory({tradingAccounts:{[id]:{id,user_id:uid,currency:'USD',balance:1000,equity:1013,source:'mt4_reporter'}}});
  let synced=0, historyReads=0;
  registerNexusV3Routes(app,{requireUser(){},loadEcosystemState:store.loadEcosystemState,mt4CommandService:{},
    synchronizeLedger:async(owner,account)=>{assert.equal(owner,uid);assert.equal(account,id);synced++},
    readArchive:async()=>{throw Error('unavailable')},
    readReporterHistory:async(owner,account)=>{assert.equal(owner,uid);assert.equal(account,id);historyReads++;return [record,{...record,receivedAt:old,snapshot:{...snapshot,balance:900,equity:920}},{...record,discordUserId:'other',snapshot:{balance:99999,equity:99999}}]},
    historicalData:{isConfigured:()=>false},
  });
  let result,status=200;const res={setHeader(){},status(n){status=n;return this},json(x){result=x}};
  const handler=routes.get('/api/v3/nexus/overview')[1];
  await handler({wisdoUser:{id:uid},query:{account_id:id,period:'7d'}},res);
  assert.equal(status,200);
  assert.equal(result.history.points.length,2);
  assert.equal(result.history.points.at(-1).equity,1013);
  assert.equal(result.history.archiveReady,false);
  await handler({wisdoUser:{id:'other'},query:{account_id:id}},res);
  assert.equal(status,404);assert.equal(synced,1);assert.equal(historyReads,1);
});

test('Reporter source has independent snapshot successful state and bounded historical import',()=>{
  const source=readFileSync(new URL('../mql4/CultureCoin_MT4_Reporter.mq4',import.meta.url),'utf8');
  assert.match(source,/#property version\s+"1\.66"/);
  assert.match(source,/httpCode != 202/);
  assert.match(source,/bool accepted = SendSnapshot\(\)/);
  assert.match(source,/batchCount >= 200/);
  assert.match(source,/closedTradesHistory/);
  assert.match(source,/g_snapshotStatus = "Failed"/);
});
