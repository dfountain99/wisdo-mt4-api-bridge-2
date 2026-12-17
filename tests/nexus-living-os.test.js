import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../public/js/nexus-living-os.js',import.meta.url),'utf8');
const sandbox={window:{},URLSearchParams,Date,JSON,Intl,Number,Math,Set,Map};
runInNewContext(source,sandbox);
const core=sandbox.window.WisdoLivingNexus;
const ledger={account:{id:'a',currency:'USD',balance:1000,equity:960,last_sync_at:'2026-12-17T15:00:00Z',secret:'never-send',brokerPassword:'secret',floating_pl:-40},open:[
  {id:'x',status:'open',external_ticket:'101',symbol:'XAUUSD',side:'buy',pnl:-100,lot_size:.1,opened_at:'2026-12-17T10:00:00Z'},
  {id:'y',status:'open',external_ticket:'102',symbol:'XAUUSD',side:'sell',pnl:60,lot_size:.2,opened_at:'2026-12-17T11:00:00Z'},
  {id:'z',status:'closing',external_ticket:'103',symbol:'EURUSD',side:'buy',pnl:-999},
  {id:'q',status:'open',external_ticket:'104',symbol:'EURUSD',side:'buy',pnl:null,lot_size:.2}
],closed:[{id:'a',calendar_date:'2026-12-17',closed_at:'2026-12-17T12:00:00Z',pnl:50,symbol:'XAUUSD',magic_number:99},
  {id:'b',calendar_date:'2026-12-17',closed_at:'2026-12-17T13:00:00Z',pnl:-20,symbol:'EURUSD',magic_number:99},
  {id:'c',calendar_date:'2026-12-16',closed_at:'2026-12-16T19:00:00Z',pnl:5,symbol:'XAUUSD'}]};
test('capital groups use only open market positions and preserve unavailable P/L',()=>{
  const groups=core.groupPositions(ledger);assert.equal(groups.length,2);assert.equal(groups[0].symbol,'XAUUSD');assert.equal(groups[0].count,2);assert.equal(groups[0].pnl,-40);assert.equal(groups[0].loss,100);assert.equal(groups[1].pnl,null);
});
test('decompression uses explicit chosen position IDs and is read-only',()=>{
  const before=JSON.stringify(ledger);const r=core.simulate(ledger,['x','z','fake','x']);assert.equal(r.count,3);assert.equal(r.removed,1);assert.equal(r.remaining,2);assert.equal(r.selectedPnl,-100);assert.equal(r.remainingPnl,null);assert.equal(JSON.stringify(ledger),before);
});
test('recorded day and strategy groups do not manufacture data or double count UTC windows',()=>{
  const d=core.closedBreakdown(ledger,'2026-12-17');assert.equal(d.count,2);assert.equal(d.pnl,30);assert.equal(d.wins,1);assert.equal(d.losses,1);
  const r=core.recordedGroups(ledger);assert.equal(r.windows.reduce((n,g)=>n+g.count,0),3);assert.equal(r.strategies.find(g=>g.label==='Magic 99').pnl,30);assert.equal(core.closedBreakdown(ledger,'2026-10-01').count,0);
});
test('equity velocity requires a real recent time interval; scenario is separately hypothetical',()=>{
  assert.equal(core.velocity([{at:'2026-12-17T14:57:00Z',equity:100}]),null);
  const v=core.velocity([{at:'2026-12-17T14:57:00Z',equity:100},{at:'2026-12-17T15:00:00Z',equity:130}]);assert.equal(v.perMinute,10);
  assert.equal(core.scenarioPath(100,10,2).at(-1).toFixed(2),'121.00');assert.equal(core.scenarioPath(100,-100,2).at(-1),0);assert.equal(core.scenarioPath(100,10,0),null);
});
test('PRISM prompt excludes arbitrary credentials and includes context only when supplied',()=>{
  const ctx=core.contextFor(ledger,null,'2026-12-17');const prompt=core.buildPrompt('summarize',ctx,[],[]);assert.match(prompt,/XAUUSD/);assert.doesNotMatch(prompt,/never-send|brokerPassword|secret|external_ticket/);
  assert.doesNotMatch(core.buildPrompt('hello',null,[],[]),/XAUUSD|balance":1000/);
  assert.ok(core.buildPrompt('x'.repeat(20000),ctx,[{title:'a',text:'x'.repeat(20000)}],[]).length<=15500);
});
test('event stream only reflects recorded events, and privacy teardown is wired to the existing switch',()=>{
  assert.ok(core.eventStream(ledger).some(e=>e.title==='Recorded close'));
  const workspace=readFileSync(new URL('../public/js/workspace.js',import.meta.url),'utf8');
  const shell=readFileSync(new URL('../server/majorUpgradeRoutes.js',import.meta.url),'utf8');
  assert.match(workspace,/living\.privacy\(enabled\)/);
  assert.match(workspace,/living\.destroy\(\)/);
  assert.match(shell,/nexus-living-os\.js/);
  assert.match(source,/stop\(true\);saved=\{notes:\[\],missions:\[\],journal:\[\]\}/);
  assert.doesNotMatch(source,/api\(['"]\/api\/.*close/);
});
