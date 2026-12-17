import crypto from 'node:crypto';
import { CalendarError, dayInZone, validateZone } from './calendarNexusService.js';

export const finite = value => value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value));
const number = value => finite(value)?Number(value):null;
const moneySum = (rows, key) => rows.every(t=>finite(t[key])&&(key==='pnl'||Number(t[key])>=0))?rows.reduce((n,t)=>n+Number(t[key]),0):null;
export const FRESH_MS=120000;
export function isFresh(account, now=Date.now()){
  const age=now-Date.parse(account?.last_sync_at||'');
  return Number.isFinite(age)&&age>=-5000&&age<=FRESH_MS&&account?.terminal_connected!==false;
}
export function freshTicket(trade,now=Date.now()){const age=now-Date.parse(trade?.last_seen_at||trade?.updated_at||'');return Number.isFinite(age)&&age>=-5000&&age<=FRESH_MS;}
export function observedPoint(raw, source='retained'){
  if(!raw||!finite(raw.balance)||!finite(raw.equity))return null;
  const stamp=Date.parse(raw.receivedAt||raw.observed_at||raw.observedAt||raw.last_sync_at||'');
  if(!Number.isFinite(stamp))return null;
  return {at:new Date(stamp).toISOString(),balance:Number(raw.balance),equity:Number(raw.equity),floating:number(raw.floatingPL??raw.floating_pl),margin:number(raw.margin),source};
}
export function trajectory(points,zone='UTC',period='7d',now=Date.now()){
  validateZone(zone);
  const durations={'1d':1,'7d':7,'30d':30,'90d':90,all:Infinity},days=durations[period];
  if(days===undefined)throw new CalendarError('Unknown trajectory period.');
  const unique=new Map();
  for(const p of points){if(p&&finite(p.balance)&&finite(p.equity)&&Number.isFinite(Date.parse(p.at)))unique.set(p.at,p);}
  const sorted=[...unique.values()].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  const today=dayInZone(new Date(now),zone);
  const previous=sorted.filter(p=>dayInZone(p.at,zone)<today).at(-1)||null;
  const currentDay=sorted.filter(p=>dayInZone(p.at,zone)===today);
  const cutoff=now-days*86400000;
  const filtered=sorted.filter(p=>Date.parse(p.at)>=cutoff&&Date.parse(p.at)<=now+5000);
  // Preserve actual first/last samples, never interpolate gaps or fabricate a starting balance.
  const grouped=new Map();
  for(const p of filtered){
    const day=dayInZone(p.at,zone);
    const key=days<=7?p.at:day;
    grouped.set(key,p);
  }
  let result=[...grouped.values()];
  if(result.length>900){const source=result;result=Array.from({length:900},(_,i)=>source[Math.floor(i*(source.length-1)/899)]);}
  return {points:result,previous:previous&&{...previous,day:dayInZone(previous.at,zone)},todayFirst:currentDay[0]||null,latest:sorted.at(-1)||null,coverage:{earliest:sorted[0]?.at||null,latest:sorted.at(-1)?.at||null,source:'observed_account_telemetry',complete:false,period}};
}
export function pressureForAccount(account,open, budgets={}){
  const balance=number(account?.balance),equity=number(account?.equity);
  const budget=(v)=>finite(v)&&Number(v)>0&&Number(v)<=100?Number(v):null;
  const lossBudget=budget(budgets.loss),marginBudget=budget(budgets.margin),stopBudget=budget(budgets.stop);
  const groups=new Map();
  for(const t of open||[]){
    if(t.status!=='open'||!t.external_ticket||!t.symbol||!['buy','sell'].includes(String(t.side).toLowerCase()))continue;
    const key=String(t.symbol);if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(t);
  }
  const symbols=[...groups].map(([symbol,trades])=>{
    const loss=trades.every(t=>finite(t.pnl))?trades.reduce((n,t)=>n+Math.max(0,-Number(t.pnl)),0):null;
    const margin=moneySum(trades,'margin_used'),stop=moneySum(trades,'remaining_stop_risk');
    const lossPct=balance>0&&loss!==null?100*loss/balance:null;
    const marginPct=equity>0&&margin!==null?100*margin/equity:null;
    const stopPct=balance>0&&stop!==null?100*stop/balance:null;
    const factors={loss:lossPct,margin:marginPct,stop:stopPct};
    const full=lossBudget&&marginBudget&&stopBudget&&Object.values(factors).every(finite);
    const score=full?50*lossPct/lossBudget+30*marginPct/marginBudget+20*stopPct/stopBudget:null;
    return {symbol,count:trades.length,net:moneySum(trades,'pnl'),grossLoss:loss,lossPct,marginPct,stopPct,score,
      lossBudgetUsage:lossBudget&&lossPct!==null?100*lossPct/lossBudget:null,
      trades:trades.map(t=>({id:t.id,ticket:t.external_ticket,side:t.side,lots:number(t.lot_size),pnl:number(t.pnl),openedAt:t.opened_at,margin:number(t.margin_used),stopRisk:number(t.remaining_stop_risk),fresh:freshTicket(t)}))};
  }).sort((a,b)=>(b.grossLoss??-1)-(a.grossLoss??-1)||a.symbol.localeCompare(b.symbol));
  const sum=k=>symbols.every(s=>finite(s[k]))?symbols.reduce((n,s)=>n+s[k],0):null;
  return {symbols,score:sum('score'),grossLoss:sum('grossLoss'),lossPct:sum('lossPct'),lossBudgetUsage:sum('lossBudgetUsage'),fresh:isFresh(account),compositeAvailable: symbols.length>0&&symbols.every(s=>finite(s.score)),budgets:{loss:lossBudget,margin:marginBudget,stop:stopBudget}};
}
export function validateHold(state,userId,{accountId,tradeId,symbol,externalTicket},now=Date.now()){
  const account=state.tradingAccounts?.[accountId],trade=state.trades?.[tradeId];
  if(!account||String(account.user_id)!==String(userId))throw new CalendarError('Trading account not found.',404);
  if(!isFresh(account,now)||account.expert_enabled===false)throw new CalendarError('Reporter data is stale or disconnected. Refresh before closing.',409);
  if(!trade||String(trade.user_id)!==String(userId)||String(trade.account_id)!==String(accountId)||trade.status!=='open'||!trade.external_ticket||String(trade.external_ticket)!==String(externalTicket)||String(trade.symbol)!==String(symbol))throw new CalendarError('The selected ticket is no longer an open position for this account and symbol.',409);
  if(!freshTicket(trade,now))throw new CalendarError('Ticket observation is stale. Wait for a fresh trade snapshot.',409);
  if(!['buy','sell'].includes(String(trade.side).toLowerCase()))throw new CalendarError('Only open market positions can be closed with a gauge.',409);
  return {account,trade};
}
export function holdCommandKey(userId,accountId,requestId){
  return 'nexus_hold_'+crypto.createHash('sha256').update(JSON.stringify([userId,accountId,requestId])).digest('hex').slice(0,40);
}
