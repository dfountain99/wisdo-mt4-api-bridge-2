import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildCompoundTrackerReport,setCompoundTrackerGoals} from '../services/tradeCloseIntelligence.js';
const now = new Date().toISOString();
const fixture = () => ({
  tradingAccounts: {
    a:{id:'a',user_id:'u',balance:1000,equity:1050,reporter_connected:true},
    b:{id:'b',user_id:'u',balance:2000,equity:2050,reporter_connected:true},
    other:{id:'other',user_id:'someone',balance:50000,equity:50000}
  },
  trades:{
    a:{id:'a1',user_id:'u',account_id:'a',status:'closed',closed_at:now,pnl:80},
    b:{id:'b1',user_id:'u',account_id:'b',status:'closed',closed_at:now,pnl:-10},
    live:{id:'a2',user_id:'u',account_id:'a',status:'open',pnl:50},
    other:{id:'o1',user_id:'someone',account_id:'other',status:'closed',closed_at:now,pnl:5000}
  },
  cultureLanesById:{
    lane:{laneId:'lane',ownerUserId:'u',accountIds:['a']},
    empty:{laneId:'empty',ownerUserId:'u',accountIds:[]},
    forbidden:{laneId:'forbidden',ownerUserId:'someone',accountIds:['other']}
  }
});
test('compound goals are scope-specific and based on recorded closed, not floating profit',()=>{
  const state=fixture();
  setCompoundTrackerGoals(state,'u',{accountId:'a'},{dailyTargetAmount:100,weeklyTargetAmount:200,monthlyTargetAmount:400});
  const a=buildCompoundTrackerReport(state,'u',{accountId:'a',period:'30d'});
  const b=buildCompoundTrackerReport(state,'u',{accountId:'b',period:'30d'});
  assert.equal(a.selected.pnl,80);assert.equal(a.floatingPnl,50);assert.equal(a.goals.dailyProgress,80);
  assert.equal(a.goals.weeklyProgress,40);assert.equal(a.goals.monthlyProgress,20);
  assert.equal(b.selected.pnl,-10);assert.equal(b.goals.dailyProgress,null);
  assert.equal(buildCompoundTrackerReport(state,'u').selected.pnl,70);
});
test('empty or unavailable lane does not widen scope to portfolio',()=>{
  const state=fixture();
  assert.equal(buildCompoundTrackerReport(state,'u',{laneId:'lane'}).selected.pnl,80);
  for(const laneId of ['empty','missing','forbidden']){
    const report=buildCompoundTrackerReport(state,'u',{laneId});
    assert.equal(report.accountCount,0);assert.equal(report.selected.trades,0);
  }
});
test('Nexus mount, route and privacy contract preserve compound integration',()=>{
  const workspace=readFileSync(new URL('../public/js/workspace.js',import.meta.url),'utf8');
  const nexus=readFileSync(new URL('../public/js/nexus-v3.js',import.meta.url),'utf8');
  const routes=readFileSync(new URL('../server/majorUpgradeRoutes.js',import.meta.url),'utf8');
  assert.match(nexus,/href="#compound-tracker"/);
  assert.match(workspace,/id="nexus-compound-content"/);
  assert.match(workspace,/compoundMount\.hidden=enabled/);
  assert.match(workspace,/compoundMount\.innerHTML=''/);
  assert.match(workspace,/onCompoundLedgerUpdated\(next\)/);
  assert.match(routes,/app\.get\('\/app\/compound-tracker'/);
  assert.match(routes,/#compound-tracker/);
});

test('compound renderer targets embedded container, shows negative/reached goals and rejects stale renders',async()=>{
  const {runInNewContext}=await import('node:vm');
  const workspace=readFileSync(new URL('../public/js/workspace.js',import.meta.url),'utf8');
  const body=workspace.slice(workspace.indexOf('  const compoundRenderVersions='),workspace.indexOf('  async function drawTrades()'));
  const nodes=new Map();
  const target={
    isConnected:true,dataset:{},inert:false,innerHTML:'',
    querySelector(selector){if(!nodes.has(selector))nodes.set(selector,{value:'',open:false,addEventListener(){}});return nodes.get(selector);},
    querySelectorAll(){return [];},setAttribute(){},removeAttribute(){}
  };
  let allowed=true,release;
  const calls=[];
  const report={accountCount:1,connectedAccountCount:1,dataSource:'mt4_reporter_history',today:{pnl:120},weekly:{pnl:-40},monthly:{pnl:540},goals:{dailyTargetAmount:100,weeklyTargetAmount:200,monthlyTargetAmount:1000}};
  const context={root:()=>{throw Error('Must not replace workspace root')},URL,URLSearchParams,location:{search:'',href:'https://example.test/app/calendar'},accounts:[{id:'a',nickname:'Account A'},{id:'b',nickname:'Account B'}],loadCultureLanes:async()=>[],api:async path=>{calls.push(path);return {report};},html:value=>String(value??''),gaugeCard:()=>'',lineChart:()=>'',trackerCard:()=>'',durationLabel:()=>'',toast:()=>{}};
  runInNewContext(body+'\nthis.render=drawCompoundTracker;',context);
  await context.render({target,defaultScope:'account:a',isCurrent:()=>allowed});
  assert.match(target.innerHTML,/Target reached/);assert.match(target.innerHTML,/Below zero/);
  assert.match(target.innerHTML,/Remaining 240\.00/);
  assert.match(target.innerHTML,/Detailed analytics &amp; execution ledger/);
  assert.ok(calls[0].includes('account_id=a'));
  assert.equal(target.inert,false);
  context.api=()=>new Promise(resolve=>{release=resolve;});
  const pending=context.render({target,defaultScope:'account:b',isCurrent:()=>allowed});
  await new Promise(resolve=>setImmediate(resolve));
  allowed=false;target.innerHTML='';
  release({report});await pending;
  assert.equal(target.innerHTML,'');
});
