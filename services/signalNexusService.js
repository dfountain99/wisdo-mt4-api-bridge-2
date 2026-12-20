import { createHash } from 'node:crypto';

export const NEXUS_LIMIT = 500;
export const numberOrNull = v => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
const iso = v => v && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;
const hash = v => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0,32);
const list = v => Array.isArray(v) ? v : [];
const positive = v => numberOrNull(v) > 0 ? Number(v) : null;
const sum = v => v.length && v.every(x=>x!==null) ? v.reduce((a,b)=>a+b,0) : null;
const ticketOf = t => /^\d{1,20}$/.test(String(t?.ticket)) && Number(t.ticket)>0 ? String(t.ticket) : null;
const valid = t => ticketOf(t) && ['buy','sell'].includes(t.type) && typeof t.symbol==='string' && t.symbol.length>0 && t.symbol.length<=64;
const groupKey = t => JSON.stringify([t.symbol,t.type,t.magicNumber??null,String(t.campaignId||'').slice(0,100)]);
function net(t) {
  return sum([numberOrNull(t.profit),numberOrNull(t.swap),numberOrNull(t.commission)]);
}
export function snapshotMark(latest) {
  const s=latest?.snapshot||{};
  return hash([Math.floor(Date.parse(latest?.receivedAt)/60000),s.openTradeCount,s.openTradesComplete,s.terminalConnected,s.magicNumberFilter,s.symbolFilter,
    list(s.openTrades).slice(0,NEXUS_LIMIT).map(t=>[t.ticket,t.lots,t.stopLoss,t.takeProfit,t.campaignId]),
    [...list(s.closedTradesToday),...list(s.closedTradesHistory)].slice(0,2000).map(t=>[t.ticket,t.closeTime,t.profit,t.swap,t.commission])]);
}
function position(t,prior,at,closed=false) {
  const pnl=net(t);
  const peak=prior?.peakPnl??null,trough=prior?.troughPnl??null;
  return {...prior,kind:'ticket',id:ticketOf(t),ticket:ticketOf(t),symbol:t.symbol,side:t.type,magic:t.magicNumber??null,
    groupKey:prior?.groupKey||groupKey(t),openedAt:iso(t.openTime)||prior?.openedAt||null,
    closedAt:closed?iso(t.closeTime):null,status:closed?'closed':'active',observedAt:at,
    lots:numberOrNull(t.lots),entryPrice:positive(t.openPrice),price:positive(closed?t.closePrice:t.currentPrice),
    stopLoss:positive(t.stopLoss),targetPrice:positive(t.takeProfit),pointSize:positive(t.pointSize)||prior?.pointSize||null,pipSize:positive(t.pipSize)||prior?.pipSize||null,
    grossPnl:numberOrNull(t.profit),swap:numberOrNull(t.swap),commission:numberOrNull(t.commission),pnl,
    peakPnl:pnl===null?peak:peak===null?pnl:Math.max(peak,pnl),troughPnl:pnl===null?trough:trough===null?pnl:Math.min(trough,pnl)};
}
export function pipMovement(record,prefs={}) {
  const pipSize=positive(record.pipSize)||positive(prefs.pipSizes?.[record.symbol]);
  const pointSize=positive(record.pointSize);
  const movement=numberOrNull(record.price)!==null&&numberOrNull(record.entryPrice)!==null ? (record.price-record.entryPrice)*(record.side==='sell'?-1:1):null;
  if(record.kind==='campaign')return {pips:pipSize&&record.closedLots>0&&numberOrNull(record.closedPriceLotMovement)!==null?record.closedPriceLotMovement/record.closedLots/pipSize:null,points:null,pipSize,pointSize};
  return {pips:pipSize&&movement!==null?movement/pipSize:null,points:pointSize&&movement!==null?movement/pointSize:null,pipSize,pointSize};
}
export function gauges(record,prefs={},account={}) {
  const direction=record.side==='sell'?-1:1;
  const movement=numberOrNull(record.price)!==null&&numberOrNull(record.entryPrice)!==null?(record.price-record.entryPrice)*direction:null;
  const target=record.targetPrice&&record.entryPrice?(record.targetPrice-record.entryPrice)*direction:null;
  const stop=record.stopLoss&&record.entryPrice?(record.entryPrice-record.stopLoss)*direction:null;
  const budget=positive(prefs.lossBudget),marginBudget=positive(prefs.marginBudget),equity=positive(account.equity);
  return {targetProgress:movement!==null&&target>0?movement/target*100:null,
    stopPressure:movement!==null&&stop>0?Math.max(0,-movement/stop*100):null,
    retention:record.pnl!==null&&record.peakPnl>0?record.pnl/record.peakPnl*100:null,
    lossPressure:budget&&record.grossLoss!==null&&record.grossLoss!==undefined?record.grossLoss/budget*100:budget&&record.kind==='ticket'&&record.pnl!==null?Math.max(0,-record.pnl)/budget*100:null,
    weight:equity&&record.pnl!==null?record.pnl/equity*100:null,
    marginPressure:marginBudget&&numberOrNull(account.margin)!==null?account.margin/marginBudget*100:null};
}
export function reduceSignalNexus(connection,latest,previous=[]) {
  const s=latest?.snapshot||{},at=iso(latest?.receivedAt),owner=String(connection?.discordUserId||''),account=String(connection?.accountId||'');
  if(!owner||!account||String(latest?.discordUserId||'')!==owner||String(latest?.accountId||'')!==account||!at||s.terminalConnected===false||!Array.isArray(s.openTrades)||s.openTrades.length>NEXUS_LIMIT)return {entities:[],samples:[],events:[],complete:false};
  const all=new Map(previous.map(r=>[r.kind+':'+r.id,r]));
  const tickets=new Map(previous.filter(r=>r.kind==='ticket').map(r=>[r.id,r]));
  const groups=new Map(previous.filter(r=>r.kind==='campaign').map(r=>[r.id,r]));
  const changed=new Map(),samples=[],events=[],affected=new Set();
  const activeRows=s.openTrades.filter(valid),openIds=new Set(activeRows.map(ticketOf));
  const complete=s.openTradesComplete!==false&&Number.isInteger(s.openTradeCount)&&s.openTradeCount===openIds.size&&openIds.size===s.openTrades.length&&!s.symbolFilter&&(!s.magicNumberFilter||Number(s.magicNumberFilter)===-1);
  const put=r=>{changed.set(r.kind+':'+r.id,r);all.set(r.kind+':'+r.id,r);};
  const event=(type,r,extra={})=>events.push({id:hash([type,r.id,at,extra]),type,observedAt:at,ticket:r.ticket,campaignId:r.campaignId,symbol:r.symbol,side:r.side,...extra});
  const sample=(r,final=false)=>{if(r.pnl!==null&&r.pnl!==undefined)samples.push({kind:r.kind,id:r.id,bucket:final?'closed':String(Math.floor(Date.parse(at)/60000)),observedAt:final?(r.closedAt||at):at,pnl:r.pnl});};
  const closeRows=new Map([...list(s.closedTradesHistory),...list(s.closedTradesToday)].filter(t=>valid(t)&&iso(t.closeTime)).map(t=>[ticketOf(t),t]));
  // Confirm old closes before selecting a campaign for new tickets.
  for(const prior of tickets.values()){
    if(prior.status==='closed'||openIds.has(prior.id)||Date.parse(prior.observedAt)>Date.parse(at))continue;
    const row=closeRows.get(prior.id);
    if(row&&Date.parse(row.closeTime)<=Date.parse(at)&&(!prior.openedAt||Date.parse(row.closeTime)>=Date.parse(prior.openedAt))){
      const r=position(row,prior,at,true);put(r);tickets.set(r.id,r);affected.add(r.campaignId);
      const g=groups.get(r.campaignId);
      if(g){g.realizedPnl=g.realizedPnl===null||r.pnl===null?null:(g.realizedPnl||0)+r.pnl;g.closedCount=(g.closedCount||0)+1;const movement=r.entryPrice&&r.price&&r.lots?(r.price-r.entryPrice)*(r.side==='sell'?-1:1)*r.lots:null;g.closedPriceLotMovement=g.closedPriceLotMovement===null||movement===null?null:(g.closedPriceLotMovement||0)+movement;g.closedLots=(g.closedLots||0)+(r.lots||0);g.pipSize=g.pipSize||r.pipSize||null;g.lastCloseAt=!g.lastCloseAt||r.closedAt>g.lastCloseAt?r.closedAt:g.lastCloseAt;}
      event(prior.status==='pending_history'?'history_recovered':'position_closed',r,{closedAt:r.closedAt,pnl:r.pnl});sample(r,true);
    }else if(complete&&prior.status==='active'){
      const r={...prior,status:'pending_history',observedAt:at,pnl:null};put(r);tickets.set(r.id,r);affected.add(r.campaignId);event('close_pending_history',r);
    }
  }
  const groupByKey=new Map();
  for(const t of tickets.values())if(t.status!=='closed'&&groups.has(t.campaignId))groupByKey.set(t.groupKey,groups.get(t.campaignId));
  for(const raw of activeRows){
    const id=ticketOf(raw),prior=tickets.get(id);
    if(prior?.status==='closed'||(prior&&Date.parse(prior.observedAt)>Date.parse(at)))continue;
    const r=position(raw,prior,at);
    let g=prior&&groups.get(prior.campaignId)||groupByKey.get(r.groupKey);
    if(!g){g={kind:'campaign',id:hash([owner,account,r.groupKey,id,r.openedAt||at]),groupKey:r.groupKey,symbol:r.symbol,side:r.side,magic:r.magic,openedAt:r.openedAt,realizedPnl:0,closedPriceLotMovement:0,closedLots:0,closedCount:0,entryCount:0,peakPnl:null,troughPnl:null};groups.set(g.id,g);groupByKey.set(r.groupKey,g);}
    r.campaignId=g.id;
    if(!prior){event(g.entryCount?'scale_in_detected':'position_detected',r);g.entryCount++;}
    else{
      if(prior.status==='pending_history')event('position_reappeared',r);
      if(r.lots!==null&&prior.lots!==null&&r.lots<prior.lots)event('volume_reduced',r,{from:prior.lots,to:r.lots});
      if(r.stopLoss!==prior.stopLoss||r.targetPrice!==prior.targetPrice)event('protection_changed',r,{stopLoss:r.stopLoss,targetPrice:r.targetPrice});
    }
    if(r.openedAt&&(!g.openedAt||r.openedAt<g.openedAt))g.openedAt=r.openedAt;
    tickets.set(id,r);put(r);affected.add(g.id);sample(r);
  }
  for(const id of affected){
    const g=groups.get(id);if(!g)continue;
    const members=[...tickets.values()].filter(t=>t.campaignId===id&&t.status!=='closed');
    const active=members.filter(t=>t.status==='active'),pending=members.length-active.length;
    const covered=active.every(t=>t.observedAt===at)&&pending===0;
    const floating=active.length?sum(active.map(t=>t.pnl)):0;
    const pnl=covered&&floating!==null&&g.realizedPnl!==null?floating+g.realizedPnl:null;
    Object.assign(g,{status:members.length?(active.length?'active':'pending_history'):'closed',observedAt:at,closedAt:members.length?null:g.lastCloseAt||null,openCount:active.length,pendingCount:pending,floatingPnl:covered?floating:null,pnl,
      grossLoss:covered&&active.every(t=>t.pnl!==null)?active.reduce((a,t)=>a+Math.max(0,-t.pnl),0):null,
      peakPnl:pnl===null?g.peakPnl:g.peakPnl===null?pnl:Math.max(g.peakPnl,pnl),troughPnl:pnl===null?g.troughPnl:g.troughPnl===null?pnl:Math.min(g.troughPnl,pnl),
      // A basket's monetary P/L is not a single instrument price or an unweighted pip sum.
      price:null,entryPrice:null,stopLoss:null,targetPrice:null,ticketIds:members.map(t=>t.id)});
    put(g);sample(g,g.status==='closed');if(g.status==='closed')event('campaign_closed',{...g,campaignId:g.id},{closedAt:g.closedAt,pnl:g.pnl});
  }
  return {entities:[...changed.values()],samples,events,complete};
}
