import {CalendarError,ledgerForAccount,validateZone,validateDay,dayInZone} from '../services/calendarNexusService.js';
import {observedPoint,trajectory,pressureForAccount,validateHold,holdCommandKey} from '../services/nexusV3Service.js';
import {nexusPool,readNexusArchive} from '../services/nexusTelemetryStore.js';
import {HistoricalMarketDataService} from '../services/historicalMarketDataService.js';

export function registerNexusV3Routes(app,{requireUser,loadEcosystemState,mt4CommandService,config,logger,openPool=nexusPool,readArchive=readNexusArchive,historicalData=null,synchronizeLedger=null,readReporterHistory=null,readTradeArchive=null}){
  const P='/api/v3/nexus',uid=req=>String(req.wisdoUser.id);
  const historical=historicalData||new HistoricalMarketDataService(config,{logger,timeoutMs:9000});
  const route=fn=>async(req,res)=>{res.setHeader('Cache-Control','no-store');try{await fn(req,res);}catch(e){const status=e instanceof CalendarError?e.status:503;logger?.warn?.('Nexus V3 request failed',{status});if(!res.headersSent)res.status(status).json({ok:false,error:e instanceof CalendarError?e.message:'Nexus service unavailable. Refresh before retrying.'});}};
  const protect=(req,res,next)=>{
    const origin=req.get('origin');const explicitBase=String(process.env.PUBLIC_BASE_URL||config?.api?.publicBaseUrl||'').replace(/\/$/,'');
    if(req.get('x-wisdo-calendar')!=='1'||(origin&&origin!==explicitBase&&origin!==req.protocol+'://'+req.get('host')))return res.status(403).json({ok:false,error:'Request origin not accepted.'});
    next();
  };
  const owned=async(req,id)=>{const state=await loadEcosystemState(),account=state.tradingAccounts?.[id];if(!account||String(account.user_id)!==uid(req))throw new CalendarError('Trading account not found.',404);return {state,account};};
  async function reconcile(db,user,accountId,state){
    const row=(await db.query("SELECT * FROM wisdo_nexus_hold_closes WHERE owner_user_id=$1 AND account_id=$2 AND state IN ('reserved','queued','unknown') ORDER BY created_at DESC LIMIT 1",[user,accountId])).rows[0];
    if(!row){
      const latest=(await db.query('SELECT * FROM wisdo_nexus_hold_closes WHERE owner_user_id=$1 AND account_id=$2 ORDER BY created_at DESC LIMIT 1',[user,accountId])).rows[0];
      return latest?{requestId:latest.request_id,symbol:latest.symbol,ticket:latest.external_ticket,status:latest.state,commandId:latest.command_id,pending:false}:null;
    }
    let command=null;try{command=await mt4CommandService.getCommandStatus(user,row.command_id,accountId);}catch{}
    // A broker receipt or recorded closed ticket is needed, never infer from stale disappearance.
    let status=row.state;
    const trade=state.trades?.[row.trade_id];
    if(trade&&['closed','closed_pending_history'].includes(trade.status))status='closed';
    else if(command&&['completed','failed','expired','cancelled','canceled'].includes(command.status))status=command.status;
    else if(command)status='queued';
    if(status!==row.state)await db.query('UPDATE wisdo_nexus_hold_closes SET state=$1,updated_at=now() WHERE owner_user_id=$2 AND account_id=$3 AND request_id=$4',[status,user,accountId,row.request_id]);
    return {requestId:row.request_id,symbol:row.symbol,ticket:row.external_ticket,status,commandId:row.command_id,pending:['reserved','queued','unknown'].includes(status)};
  }
  app.get(P+'/overview',requireUser,route(async(req,res)=>{
    const id=String(req.query.account_id||''),zone=validateZone(req.query.time_zone||'UTC'),period=String(req.query.period||'7d');
    if(!['1d','7d','30d','90d','all'].includes(period))throw new CalendarError('Unknown trajectory range.');
    await owned(req,id); // authorize before contacting the Reporter store
    if(synchronizeLedger)await synchronizeLedger(uid(req),id).catch(()=>null);
    const {state,account}=await owned(req,id),ledger=ledgerForAccount(state,uid(req),id,zone,readTradeArchive?await readTradeArchive(uid(req),id).catch(()=>null):null);
    let archive=[],archiveReady=true,hold=null;
    try{archive=await readArchive(uid(req),id,period,zone);}catch{archiveReady=false;}
    try{hold=await reconcile(await openPool(),uid(req),id,state);}catch{}
    const retained=(state.accountTelemetry?.[id]||[]).map(p=>observedPoint(p)).filter(Boolean),latest=account.source==='mt4_reporter'&&!account.reporter_snapshot_at?null:observedPoint({...account,receivedAt:account.reporter_snapshot_at||account.last_sync_at},'current');
    // Recover actual recorded measurements even if product enrichment was previously skipped.
    let reporterPoints=[];
    if(readReporterHistory)try {
      const records=await readReporterHistory(uid(req),id);
      reporterPoints=(Array.isArray(records)?records:[]).filter(r=>String(r.accountId||'')===id&&String(r.discordUserId||'')===uid(req))
        .map(r=>observedPoint({...r.snapshot,receivedAt:r.receivedAt},'reporter-history')).filter(Boolean);
    }catch{}
    const history=trajectory([...archive,...reporterPoints,...retained,latest],zone,period);
    const pressure=pressureForAccount(account,ledger.open,{loss:req.query.loss_budget,margin:req.query.margin_budget,stop:req.query.stop_budget});
    res.json({ok:true,history:{...history,archiveReady},pressure,hold,account:{id,currency:account.currency||null,balance:account.balance??null,equity:account.equity??null,lastSyncAt:account.last_sync_at||null}});
  }));
  app.post(P+'/hold-close',requireUser,protect,route(async(req,res)=>{
    const body=req.body||{},accountId=String(body.accountId||''),tradeId=String(body.tradeId||''),symbol=String(body.symbol||''),externalTicket=String(body.externalTicket||''),requestId=String(body.requestId||'');
    if(body.confirmation!=='confirmed'||!/^[a-f0-9-]{36}$/i.test(requestId))throw new CalendarError('Confirm one ticket with a fresh request ID.');
    const {state}=await owned(req,accountId),db=await openPool();
    const existing=(await db.query('SELECT * FROM wisdo_nexus_hold_closes WHERE owner_user_id=$1 AND account_id=$2 AND request_id=$3',[uid(req),accountId,requestId])).rows[0];
    if(existing)return res.json({ok:true,duplicate:true,status:existing.state,commandId:existing.command_id});
    validateHold(state,uid(req),{accountId,tradeId,symbol,externalTicket});
    const pending=await reconcile(db,uid(req),accountId,state);
    if(pending?.pending)throw new CalendarError('A gauge closure is awaiting a terminal receipt. Do not resend.',409);
    const key=holdCommandKey(uid(req),accountId,requestId),commandId='wisdo_'+key;
    try{await db.query('INSERT INTO wisdo_nexus_hold_closes(owner_user_id,account_id,request_id,trade_id,external_ticket,symbol,command_id) VALUES($1,$2,$3,$4,$5,$6,$7)',[uid(req),accountId,requestId,tradeId,externalTicket,symbol,commandId]);}
    catch(e){if(e.code==='23505')throw new CalendarError('Another gauge closure is already pending. Refresh.',409);throw e;}
    // Recheck exact scope and freshness immediately before dispatch; never use a bulk command.
    try{
      const fresh=await loadEcosystemState();validateHold(fresh,uid(req),{accountId,tradeId,symbol,externalTicket});
    }catch(e){await db.query("UPDATE wisdo_nexus_hold_closes SET state='failed',updated_at=now() WHERE owner_user_id=$1 AND account_id=$2 AND request_id=$3",[uid(req),accountId,requestId]);throw e;}
    try{
      const command=await mt4CommandService.queueCommandForAccount(uid(req),accountId,'CLOSE_BY_TICKET',{accountId,ticket:externalTicket,confirmation:'confirmed',commandId:key,immediate:true,priority:5000,ttlMinutes:2,requestedFrom:'nexus_v3_symbol_gauge'});
      await db.query("UPDATE wisdo_nexus_hold_closes SET state='queued',command_id=$1,updated_at=now() WHERE owner_user_id=$2 AND account_id=$3 AND request_id=$4",[command.id,uid(req),accountId,requestId]);
      res.json({ok:true,queued:true,status:'queued',commandId:command.id});
    }catch{await db.query("UPDATE wisdo_nexus_hold_closes SET state='unknown',updated_at=now() WHERE owner_user_id=$1 AND account_id=$2 AND request_id=$3",[uid(req),accountId,requestId]);throw new CalendarError('Command delivery is unconfirmed. Check the terminal before any further gauge closes.',409);}
  }));
  app.get(P+'/candles',requireUser,route(async(req,res)=>{
    const id=String(req.query.account_id||''),zone=validateZone(req.query.time_zone||'UTC'),day=validateDay(String(req.query.day||'')),symbol=String(req.query.symbol||'');
    const {state}=await owned(req,id),ledger=ledgerForAccount(state,uid(req),id,zone,readTradeArchive?await readTradeArchive(uid(req),id,{from:new Date(Date.parse(day)-86400000).toISOString(),to:new Date(Date.parse(day)+2*86400000).toISOString(),limit:5000}).catch(()=>null):null);
    if(!ledger.closed.some(t=>t.calendar_date===day&&t.symbol===symbol))throw new CalendarError('No recorded trades for this symbol and day.',404);
    if(!/^[A-Za-z0-9._:/-]{1,40}$/.test(symbol))throw new CalendarError('Unsupported broker symbol.');
    const start=new Date(Date.parse(day)-86400000).toISOString(),end=new Date(Date.parse(day)+2*86400000).toISOString();
    if(!historical.isConfigured(symbol,'5'))return res.json({ok:true,available:false,reason:'Real historical market data is not configured. Showing recorded trade timeline only.'});
    try{const r=await historical.getCandles({symbol,interval:'5',outputSize:900,startTime:start,endTime:end});
      const candles=(r.candles||[]).filter(c=>dayInZone(c.time,zone)===day&&[c.open,c.high,c.low,c.close].every(v=>v!==null&&Number.isFinite(Number(v)))).slice(0,350);
      res.json({ok:true,available:candles.length>0,candles,source:r.sourceName||r.provider||'Market provider',reason:candles.length?'':'No verified candles for this day.'});
    }catch{res.json({ok:true,available:false,reason:'Real historical candles unavailable. Recorded trade timeline remains available.'});}
  }));
}
