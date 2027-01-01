import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUnifiedTradingSnapshot, readRelayEvidence } from '../services/unifiedTradingEngine.js';
const now = Date.parse('2026-12-31T12:00:00Z');
const at = new Date(now - 1000).toISOString();
function fixture() {
  const account = (id, uid, equity) => ({id, user_id: uid, reporter_connected:true, terminal_connected:true, expert_enabled:true, currency:'USD', balance:100, equity, floating_pl:equity-100, last_sync_at:at, encrypted_credentials:'SECRET'});
  return {
    tradingAccounts:{a:account('a','u',105),b:account('b','u',97),c:account('c','other',99999)},
    accountTelemetry:{a:[{receivedAt:at,balance:100,equity:105,floatingPL:5,currency:'USD'}]},
    cultureLanesById:{l:{laneId:'l',ownerUserId:'u',name:'Alpha',accountIds:['a','b','c'],status:'active'},other:{laneId:'other',ownerUserId:'other',accountIds:['c']}},
    copierRules:{r:{id:'r',user_id:'u',culture_lane_id:'l',master_id:'a',slave_id:'b',is_active:true},foreign:{id:'foreign',user_id:'other',culture_lane_id:'other',is_active:true}},
    trades:{t:{user_id:'u',account_id:'a',status:'closed',pnl:5},t2:{user_id:'other',account_id:'c',status:'closed',pnl:9999}},
    tradePassportsById:{p:{laneId:'l',status:'finalized'}}, laneTimelineEventsById:{e:{laneId:'l',eventType:'lane.created',createdAt:at,payload:{secret:'SECRET'}}}
  };
}
test('snapshot is user-scoped, bounded to lane, read-only and excludes shared money',()=>{
  const state=fixture(); const before=JSON.stringify(state);
  const snapshot=buildUnifiedTradingSnapshot(state,'u',{now,laneId:'l',relayRoutes:[{routeId:'r',leaderAccountId:'a',followerAccountId:'b',status:'active'}]});
  assert.equal(snapshot.accounts.length,2);
  assert.equal(snapshot.lanes.length,1);
  assert.equal(snapshot.totals.equity,202);
  assert.equal(snapshot.copier.registered,1);
  assert.equal(snapshot.insights.ledgerClosed,1);
  assert.equal(snapshot.audit.finalizedPassports,1);
  assert.ok(snapshot.warnings.some(w=>w.includes('Shared')));
  assert.equal(JSON.stringify(state),before);
  assert.ok(!JSON.stringify(snapshot).includes('SECRET'));
  assert.equal(buildUnifiedTradingSnapshot(state,'u',{now,laneId:'other'}),null);
});
test('stale status, mismatched relay and incomplete currency are never optimistic',()=>{
  const state=fixture();
  state.tradingAccounts.b.last_sync_at='2026-12-01T00:00:00Z';
  state.tradingAccounts.b.currency='EUR';
  const result=buildUnifiedTradingSnapshot(state,'u',{now,relayRoutes:[{routeId:'r',leaderAccountId:'c',followerAccountId:'b',status:'active'}]});
  assert.equal(result.accounts[1].status,'stale');
  assert.equal(result.totals.complete,false);
  assert.equal(result.totals.equity,null);
  assert.equal(result.copier.rules[0].status,'mismatch');
  assert.equal(result.intelligence.confidence,null);
});
test('relay outage and timeout are unverified, not repaired',async()=>{
  assert.equal(await readRelayEvidence({getCopyRoutesForUser:()=>Promise.reject(Error('offline'))},'u'),null);
  assert.equal(await readRelayEvidence({getCopyRoutesForUser:()=>new Promise(()=>{})},'u',5),null);
  const result=buildUnifiedTradingSnapshot(fixture(),'u',{now});
  assert.equal(result.copier.rules[0].status,'unverified');
  assert.equal(result.copier.relayVerified,false);
});
test('portfolio scope aggregates each owned account once',()=>{
  const state=fixture();
  const result=buildUnifiedTradingSnapshot(state,'u',{now,laneId:'portfolio',relayRoutes:[]});
  assert.equal(result.scope,'owned_portfolio');
  assert.equal(result.selectedLane,null);
  assert.equal(result.totals.equity,202);
  assert.equal(result.copier.rules.length,1);
});
