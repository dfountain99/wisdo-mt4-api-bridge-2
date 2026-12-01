import test from 'node:test';
import assert from 'node:assert/strict';
import {campaignPacket} from '../services/campaignControlContract.js';
import {WorldCommandCenterService} from '../services/worldCommandCenterService.js';
const snapshot=(demoVerified=true)=>({account:{accountId:'demo1',demoVerified,ownerUserId:'operator'},executionHealth:{commandLinkReady:true},campaigns:[{campaignId:'gold',symbol:'XAUUSD',magicNumber:123,canTargetByMagic:true,positions:[{ticket:'1'},{ticket:'2'}]}],campaignControl:{live:true,managerOpsVersion:6101,campaignId:0,phase:1,symbol:'XAUUSD',magic:123,positions:[{ticket:1,role:0},{ticket:2,role:1}],levels:[]}});
test('6.10 RC2 allows only confirmed demo ticket-bound stop and addon trim',()=>{
 const state=snapshot(),base={eaCampaignId:0,tickets:[2],stopAtr:1.6,trimPercent:50};
 assert.equal(campaignPacket('SET_STOP_ATR',base,state).operation,15);
 assert.equal(campaignPacket('TRIM_CAMPAIGN',base,state).operation,17);
 assert.throws(()=>campaignPacket('SET_STOP_ATR',base,snapshot(false)),/demo account/);
 assert.throws(()=>campaignPacket('TRIM_CAMPAIGN',{...base,tickets:[1]},state),/eligible tickets/);
 assert.throws(()=>campaignPacket('SET_STOP_ATR',{...base,tickets:[]},state),/eligible tickets/);
 assert.throws(()=>campaignPacket('SET_STOP_ATR',{...base,persistRuntime:true},state),/one-time/);
 assert.throws(()=>campaignPacket('SET_STOP_ATR',{...base,magicNumber:456},state),/lane changed/);
 assert.throws(()=>campaignPacket('WIDEN_EXISTING_STOPS',base,state),/does not implement/);
 assert.throws(()=>campaignPacket('SET_TRAIL_ATR',base,state),/does not implement/);
});
test('RC2 capabilities never advertise newer entry, schedule or trailing operations',()=>{
 const caps=WorldCommandCenterService.prototype.capabilitiesFor(snapshot(),'operator');
 for(const name of ['ARM_SONIC','SET_TRAIL_ATR','WIDEN_EXISTING_STOPS','SET_EA_SCHEDULE','EVALUATE_ENTRY','ADD_IF_VALID','CHAIN_ARM'])assert.equal(caps[name].available,false,name);
 assert.equal(caps.SET_STOP_ATR.available,true);assert.equal(caps.TRIM_CAMPAIGN.available,true);
 assert.equal(WorldCommandCenterService.prototype.capabilitiesFor(snapshot(false),'operator').SET_STOP_ATR.available,false);
});
test('RC2 preview binds exact lane and holds for explicit confirmation',async()=>{
 const state=snapshot();state.capabilities=WorldCommandCenterService.prototype.capabilitiesFor(state,'operator');
 const fake={cleanupProposals(){},state:async()=>state,affectedFor:WorldCommandCenterService.prototype.affectedFor,proposals:new Map(),proposalTtlMs:45000};
 const preview=await WorldCommandCenterService.prototype.propose.call(fake,'operator',{action:'TRIM_CAMPAIGN',accountId:'demo1',campaignId:'gold',trimPercent:50});
 assert.equal(preview.packet.tickets,'2');assert.equal(preview.holdRequiredMs,1800);assert.equal(preview.affectedCount,1);
 await assert.rejects(WorldCommandCenterService.prototype.propose.call(fake,'operator',{action:'SET_STOP_ATR',campaignId:'wrong',stopAtr:1.6}),/exact RC2/);
});
