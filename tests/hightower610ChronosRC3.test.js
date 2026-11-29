import test from 'node:test';
import assert from 'node:assert/strict';
import {WorldCommandCenterService} from '../services/worldCommandCenterService.js';
import {buildWeeklyScheduleGlobals,supportsScheduleClock} from '../services/wisdoWeeklySchedule.js';
const state=(demo=true,version=2)=>({account:{accountId:'demo',demoVerified:demo,ownerUserId:'operator'},executionHealth:{commandLinkReady:true},campaigns:[],campaignControl:{managerOpsVersion:6101,scheduleVersion:version,scheduleClockMode:2,live:true,symbol:'XAUUSD',magic:123,campaignId:0,phase:0,positions:[],levels:[]}});
test('CHRONOS requires demo evidence and an advertised RC3 schedule receiver',()=>{
 const caps=s=>WorldCommandCenterService.prototype.capabilitiesFor(s,'operator');
 assert.equal(caps(state()).SET_EA_SCHEDULE.available,true);
 assert.equal(caps(state(false)).SET_EA_SCHEDULE.available,false);
 assert.equal(caps(state(true,0)).SET_EA_SCHEDULE.available,false);
 assert.equal(caps(state(true,1)).SET_EA_SCHEDULE.available,false);
 assert.equal(caps(state()).ARM_SONIC.available,false);
 assert.equal(supportsScheduleClock(state().campaignControl,'EASTERN'),true);
});
test('weekly update fails closed until seven masks and final clock commit are delivered',()=>{
 const masks=[0,62456,62456,62456,62456,62456,0];
 const writes=buildWeeklyScheduleGlobals({symbol:'XAUUSD',magicNumber:123,masks,clock:'EASTERN'});
 assert.equal(writes.length,9);assert.equal(writes[0].value,2);assert.equal(writes.at(-1).value,3);
 assert.deepEqual(writes.slice(1,-1).map(x=>x.value),masks);
 assert.equal(buildWeeklyScheduleGlobals({symbol:'XAUUSD',magicNumber:123,masks,clock:'BROKER_CLOCK'}).at(-1).value,1);
});
test('CHRONOS schedule preview has hold confirmation and exact receiver identity',async()=>{
 const s=state();s.capabilities=WorldCommandCenterService.prototype.capabilitiesFor(s,'operator');
 const fake={cleanupProposals(){},state:async()=>s,affectedFor:WorldCommandCenterService.prototype.affectedFor,proposals:new Map(),proposalTtlMs:45000};
 const p=await WorldCommandCenterService.prototype.propose.call(fake,'operator',{action:'SET_EA_SCHEDULE',accountId:'demo',slotMasks:[0,62456,62456,62456,62456,62456,0],scheduleClock:'EASTERN'});
 assert.equal(p.holdRequiredMs,1800);assert.equal(p.schedule.clock,'EASTERN');assert.equal(p.schedule.symbol,'XAUUSD');assert.equal(p.schedule.magicNumber,123);
 assert.equal(fake.proposals.get(p.proposalId).scheduleReceiverVersion,6101);
});
