import test from 'node:test';
import assert from 'node:assert/strict';
import {dayInZone,validateDay,ledgerForAccount,summarizeDay,exportEventId,buildDailyEvent,buildPlannerEvent,oauthChallenge,googleJson,publicGoogleEvent} from '../services/calendarNexusService.js';
import {registerCalendarNexusRoutes} from '../server/calendarNexusRoutes.js';
const state={tradingAccounts:{a:{id:'a',user_id:'u',currency:'USD'},b:{id:'b',user_id:'other',currency:'EUR'}},trades:{
  first:{id:'1',user_id:'u',account_id:'a',status:'closed',closed_at:'2026-12-17T02:30:00Z',pnl:50},
  second:{id:'2',user_id:'u',account_id:'a',status:'closed',closed_at:'2026-12-17T20:15:00Z',pnl:-10},
  third:{id:'3',user_id:'u',account_id:'a',status:'open',pnl:100},
  fourth:{id:'4',user_id:'other',account_id:'a',status:'open',pnl:1000},
  fifth:{id:'5',user_id:'other',account_id:'b',status:'closed',closed_at:'2026-12-17T20:15:00Z',pnl:800},
  invalid:{id:'6',user_id:'u',account_id:'a',status:'closed',closed_at:null,pnl:99},
}};
test('timezone-correct dates; reject impossible day',()=>{
  assert.equal(dayInZone('2026-12-17T02:30:00Z','America/New_York'),'2026-12-16');
  assert.throws(()=>validateDay('2026-02-30'));
  assert.throws(()=>validateDay('no'));
});
test('ledger isolates account and owner; marks incomplete coverage',()=>{
  const r=ledgerForAccount(state,'u','a','America/New_York');
  assert.equal(r.open.length,1);assert.equal(r.closed.length,2);
  assert.equal(r.coverage.complete,false);assert.equal(r.coverage.earliest,'2026-12-16');
  assert.deepEqual(summarizeDay(r.closed,'2026-12-16'),{day:'2026-12-16',trades:1,pnl:50,wins:1,losses:0});
  assert.throws(()=>ledgerForAccount(state,'u','b','UTC'),/own/);
});
test('Google export has stable base32hex-compatible ID, no monetary values by default',()=>{
  const args={userId:'u',accountId:'a',day:'2026-12-17',currency:'USD',summary:{trades:2,pnl:123.45,wins:1,losses:1}};
  const a=buildDailyEvent(args),b=buildDailyEvent({...args,includeAmounts:true});
  assert.equal(a.id,b.id);assert.match(a.id,/^[0-9a-v]{5,1024}$/);assert.notEqual(a.id,exportEventId('other','a',args.day));
  assert.equal(a.end.date,'2026-12-18');assert.equal(a.transparency,'transparent');assert.equal(a.visibility,'private');
  assert.ok(!a.description.includes('123.45'));assert.match(b.description,/123.45 USD/);
});
test('planner rejects bad durations, supports private timed and recurring events',()=>{
  const a=buildPlannerEvent({title:'Review',allDay:true,start:'2026-12-17',repeat:'weekly',reminder:15});
  assert.deepEqual(a.recurrence,['RRULE:FREQ=WEEKLY']);assert.deepEqual(a.end,{date:'2026-12-18'});assert.equal(a.visibility,'private');
  assert.throws(()=>buildPlannerEvent({title:'Invalid',allDay:true,start:'2026-12-17',end:'2026-12-16'}));
  const b=buildPlannerEvent({title:'Timed',start:'2026-12-17T10:00:00-05:00',end:'2026-12-17T11:00:00-05:00',timeZone:'America/New_York',busy:false});
  assert.equal(b.start.dateTime,'2026-12-17T15:00:00.000Z');assert.equal(b.transparency,'transparent');
  assert.throws(()=>buildPlannerEvent({title:'Oops',start:'2026-12-17T10:00',end:'2026-12-17T11:00'}));
});
test('PKCE challenge and OAuth state are independently randomized',()=>{
  const a=oauthChallenge(),b=oauthChallenge();assert.notEqual(a.state,b.state);assert.notEqual(a.verifier,a.challenge);assert.equal(a.challenge.length,43);
});
test('Google HTTP API preserves ETag and avoids exposing token/error body',async()=>{
  let call;
  const response=await googleJson('/calendars/x/events/y','secret',{method:'PATCH',body:{summary:'hello'},etag:'abc',fetchImpl:async(url,options)=>{call={url,options};return new Response(JSON.stringify({id:'y'}),{status:200});}});
  assert.equal(response.id,'y');assert.equal(call.options.headers['If-Match'],'abc');assert.equal(call.options.method,'PATCH');
  await assert.rejects(()=>googleJson('/calendars/x','secret',{fetchImpl:async()=>new Response('private provider response',{status:412})}),/Refresh before editing/);
  const p=publicGoogleEvent({id:'a',summary:'Plan',start:{date:'2026-12-17'},end:{date:'2026-12-18'},attendees:[{email:'private'}]});
  assert.equal(p.allDay,true);assert.ok(!('attendees' in p));
});
test('routes require user and prohibit calendar mutation without explicit origin header',async()=>{
  const routes=new Map(),app={};for(const method of ['get','post','patch','delete'])app[method]=(path,...handlers)=>routes.set(method+' '+path,handlers);
  const auth=()=>{};registerCalendarNexusRoutes(app,{requireUser:auth,loadEcosystemState:async()=>state});
  for(const handlers of routes.values())assert.equal(handlers[0],auth);
  const route=routes.get('post /api/v2/calendar/google/connect');
  let code=0,next=false;
  route[1]({get:()=>undefined},{status(n){code=n;return this},json(){}},()=>{next=true});
  assert.equal(code,403);assert.equal(next,false);
  const ledger=routes.get('get /api/v2/calendar/ledger');let response;
  await ledger[1]({wisdoUser:{id:'u'},query:{account_id:'b'},body:{}},{setHeader(){},status(n){code=n;return this},json(x){response=x},headersSent:false});
  assert.equal(code,404);assert.equal(response.ok,false);
  await ledger[1]({wisdoUser:{id:'u'},query:{account_id:'a',time_zone:'America/New_York'},body:{}},{setHeader(){},json(x){response=x}});
  assert.equal(response.closed.length,2);assert.equal(response.open.length,1);
});
