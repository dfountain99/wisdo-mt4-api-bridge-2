import crypto from 'node:crypto';
import { mergeArchivedTrades } from './mt4TradeArchive.js';

export const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
const GOOGLE_API = 'https://www.googleapis.com/calendar/v3';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export class CalendarError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export function validateDay(day) {
  if (typeof day !== 'string' || !DAY.test(day)) throw new CalendarError('Use a valid YYYY-MM-DD date.');
  const timestamp = Date.parse(day + 'T00:00:00Z');
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== day) throw new CalendarError('Invalid calendar date.');
  return day;
}
export function nextDay(day) {
  return new Date(Date.parse(validateDay(day) + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
}
export function validateZone(value = 'UTC') {
  try { return new Intl.DateTimeFormat('en', { timeZone: String(value) }).resolvedOptions().timeZone; }
  catch { throw new CalendarError('Invalid time zone.'); }
}
export function dayInZone(value, zone = 'UTC') {
  const t = new Date(value);
  if (!value || !Number.isFinite(t.getTime())) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone: zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(t).map(x => [x.type,x.value]));
  return [p.year,p.month,p.day].join('-');
}
export function ledgerForAccount(state, userId, accountId, zone = 'UTC', archive = null) {
  zone = validateZone(zone);
  const account = state.tradingAccounts?.[accountId];
  if (!account || String(account.user_id) !== String(userId)) throw new CalendarError('Select a trading account you own.',404);
  const trades = mergeArchivedTrades(Object.values(state.trades || {}),archive?.rows||[],userId,[accountId]);
  const open = [], closed = [];
  for (const t of trades) {
    if (t.status === 'closed') {
      const date = dayInZone(t.closed_at, zone);
      if (date) closed.push({...t,calendar_date:date});
    } else if (['open','closing','closed_pending_history'].includes(t.status)) open.push(t);
  }
  open.sort((a,b)=>Date.parse(b.opened_at||0)-Date.parse(a.opened_at||0));
  closed.sort((a,b)=>Date.parse(b.closed_at)-Date.parse(a.closed_at));
  return {
    account:{id:String(account.id||accountId),nickname:account.nickname||account.broker||'Trading account',currency:account.currency||null,balance:account.balance??null,equity:account.equity??null,floating_pl:account.floating_pl??null,last_sync_at:account.last_sync_at??null,reporter_snapshot_at:account.reporter_snapshot_at??null,reporter_ledger_at:account.reporter_ledger_at??null,source:account.source??null},
    open,closed,zone,coverage:{source:archive?.available?'durable_reporter_archive':'retained_reporter_ledger',complete:false,archiveAvailable:!!archive?.available,archiveTruncated:!!archive?.truncated,next:archive?.next||null,earliest:closed.at(-1)?.calendar_date||null,latest:closed[0]?.calendar_date||null,closedCount:closed.length}
  };
}
export function summarizeDay(closed, day) {
  validateDay(day);
  const rows=closed.filter(t=>t.calendar_date===day&&Number.isFinite(Number(t.pnl))&&t.pnl!==null&&t.pnl!=='');
  return {day,trades:rows.length,pnl:rows.reduce((n,t)=>n+Number(t.pnl),0),wins:rows.filter(t=>Number(t.pnl)>0).length,losses:rows.filter(t=>Number(t.pnl)<0).length};
}
export function exportEventId(userId,accountId,day) {
  return 'd'+crypto.createHash('sha256').update(JSON.stringify([userId,accountId,validateDay(day)])).digest('hex');
}
export function buildDailyEvent({userId,accountId,day,summary,currency,includeAmounts=false,calendarUrl}) {
  if (!summary.trades) throw new CalendarError('No recorded closed trades for this day.');
  const lines=[summary.trades+' recorded closed trade(s)',summary.wins+' winners · '+summary.losses+' losers','Retained ledger only; history may be incomplete.'];
  if (includeAmounts) lines.unshift('Recorded realized P/L: '+summary.pnl.toFixed(2)+(currency?' '+currency:' (account currency)'));
  if (calendarUrl) lines.push(calendarUrl);
  return {id:exportEventId(userId,accountId,day),summary:'WISDO · Trading day review',description:lines.join('\n'),start:{date:day},end:{date:nextDay(day)},transparency:'transparent',visibility:'private',colorId:'7',extendedProperties:{private:{wisdoType:'daily-report'}}};
}
export function buildPlannerEvent(body={}) {
  const summary=String(body.title||'').trim().slice(0,160);
  if (!summary) throw new CalendarError('Enter an event title.');
  const description=String(body.description||'').slice(0,2000);
  let start,end;
  if (body.allDay===true) {
    const date=validateDay(body.start);
    const endDate=body.end?validateDay(body.end):nextDay(date);
    if (endDate<=date) throw new CalendarError('End date must follow start date.');
    start={date};end={date:endDate};
  } else {
    const zone=validateZone(body.timeZone||'UTC');
    const startTime=Date.parse(body.start),endTime=Date.parse(body.end);
    if(!Number.isFinite(startTime)||!Number.isFinite(endTime)||endTime<=startTime||!/(Z|[+-]\d\d:\d\d)$/.test(String(body.start))||!/(Z|[+-]\d\d:\d\d)$/.test(String(body.end)))throw new CalendarError('Enter valid start and end times.');
    start={dateTime:new Date(startTime).toISOString(),timeZone:zone};end={dateTime:new Date(endTime).toISOString(),timeZone:zone};
  }
  const reminder=body.reminder===''||body.reminder==null?null:Number(body.reminder);
  if(reminder!==null&&(!Number.isInteger(reminder)||reminder<0||reminder>40320))throw new CalendarError('Invalid reminder minutes.');
  const recurrence=body.repeat?({daily:'DAILY',weekly:'WEEKLY',monthly:'MONTHLY'})[body.repeat]:null;
  if(body.repeat&&!recurrence)throw new CalendarError('Invalid repeat frequency.');
  return {summary,description,start,end,visibility:'private',transparency:body.busy===false?'transparent':'opaque',reminders:{useDefault:false,overrides:reminder===null?[]:[{method:'popup',minutes:reminder}]},...(recurrence?{recurrence:['RRULE:FREQ='+recurrence]}:{})};
}
export function publicGoogleEvent(e) {
  return {id:e.id,title:e.summary||'(Untitled)',description:e.description||'',start:e.start?.date||e.start?.dateTime||null,end:e.end?.date||e.end?.dateTime||null,allDay:!!e.start?.date,recurring:!!e.recurringEventId,report:e.extendedProperties?.private?.wisdoType==='daily-report',etag:e.etag||null,updated:e.updated||null,busy:e.transparency!=='transparent',reminder:e.reminders?.overrides?.find(x=>x.method==='popup')?.minutes??null};
}
export function oauthChallenge() {
  const verifier=crypto.randomBytes(48).toString('base64url');
  return {verifier,challenge:crypto.createHash('sha256').update(verifier).digest('base64url'),state:crypto.randomBytes(32).toString('base64url')};
}
export const stateHash = value => crypto.createHash('sha256').update(String(value)).digest('hex');
export async function googleJson(path,token,{method='GET',body,etag,fetchImpl=fetch}={}) {
  const headers={Authorization:'Bearer '+token,Accept:'application/json'};
  if(body!==undefined)headers['Content-Type']='application/json';
  if(etag)headers['If-Match']=etag;
  const response=await fetchImpl(GOOGLE_API+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new CalendarError(response.status===412?'Event changed in Google. Refresh before editing.':response.status===401?'Google connection expired. Reconnect to continue.':response.status===404?'Google calendar or event no longer exists.':response.status===429?'Google is rate limiting requests. Try again shortly.':'Google Calendar request failed.',response.status===401?401:response.status===404?404:response.status===409?409:response.status===412?412:response.status===429?429:502);
  return response.status===204?null:response.json();
}
export async function tokenRequest(params,fetchImpl=fetch) {
  const r=await fetchImpl('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params),signal:AbortSignal.timeout(12000)});
  const data=await r.json().catch(()=>({}));
  if(!r.ok||!data.access_token)throw new CalendarError('Google authorization expired or was not granted. Reconnect Google Calendar.',502);
  return data;
}
export const calendarPath = calendarId => '/calendars/'+encodeURIComponent(calendarId)+'/events';
