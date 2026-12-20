import { readFile } from 'node:fs/promises';
import { getSharedPostgresPool } from './persistenceAdapter.js';
import { reduceSignalNexus,numberOrNull,gauges,pipMovement,NEXUS_LIMIT } from './signalNexusService.js';
const ready=new WeakMap();
export function ensureSignalNexus(pool) {
  if (!ready.has(pool)) ready.set(pool,readFile(new URL('../migrations/2026-12-19-wisdo-signal-nexus.sql',import.meta.url),'utf8').then(sql=>pool.query(sql)).catch(e=>{ready.delete(pool);throw e;}));
  return ready.get(pool);
}
// Recover confirmed exits missed during skipped enrichment from the authoritative
// archive, without treating an archive row as a new fill or emitting execution.
export async function withArchivedCloseEvidence(client,owner,account,latest,previous) {
  const snapshot=latest?.snapshot;
  if(!snapshot||!Array.isArray(snapshot.openTrades)||snapshot.terminalConnected===false)return latest;
  const seen=new Set(snapshot.openTrades.map(t=>String(t.ticket)));
  const reported=new Set([...(snapshot.closedTradesToday||[]),...(snapshot.closedTradesHistory||[])].filter(t=>t.closeTime).map(t=>String(t.ticket)));
  const missing=previous.filter(r=>r.kind==='ticket'&&r.status!=='closed'&&!seen.has(r.id)&&!reported.has(r.id)).map(r=>r.id).slice(0,NEXUS_LIMIT);
  if(!missing.length)return latest;
  const {rows}=await client.query("SELECT record FROM wisdo_mt4_closed_trade_archive WHERE owner_user_id=$1 AND account_id=$2 AND external_ticket=ANY($3::text[])",[owner,account,missing]);
  const recovered=rows.map(({record:r})=>{
    const pnl=numberOrNull(r.pnl),swap=numberOrNull(r.swap),commission=numberOrNull(r.commission);
    return {ticket:r.external_ticket,symbol:r.symbol,type:r.side,lots:r.lot_size,openPrice:r.open_price,closePrice:r.close_price,stopLoss:r.stop_loss,takeProfit:r.take_profit,openTime:r.opened_at,closeTime:r.closed_at,magicNumber:r.magic_number,pointSize:r.point_size,pipSize:r.pip_size,profit:pnl!==null&&swap!==null&&commission!==null?pnl-swap-commission:null,swap,commission};
  });
  return {...latest,snapshot:{...snapshot,closedTradesHistory:[...recovered,...(snapshot.closedTradesHistory||[])]}};
}
export async function persistSignalNexusSnapshot(client,connection,latest) {
  const owner=String(connection?.discordUserId||''),account=String(connection?.accountId||''),snapshot=latest?.snapshot;
  if(!owner||!account||!Array.isArray(snapshot?.openTrades)||snapshot.openTrades.length>NEXUS_LIMIT||snapshot.terminalConnected===false)return;
  const ids=snapshot.openTrades.map(t=>String(t.ticket));
  const {rows}=await client.query("SELECT record FROM wisdo_signal_nexus_entities WHERE owner_user_id=$1 AND account_id=$2 AND (status<>'closed' OR (kind='ticket' AND entity_id=ANY($3::text[]))) LIMIT 2001",[owner,account,ids]);
  if(rows.length>2000)return; // incomplete working set: never infer closes.
  const previous=rows.map(r=>r.record);
  const evidence=await withArchivedCloseEvidence(client,owner,account,latest,previous);
  const result=reduceSignalNexus(connection,evidence,previous);
  if(result.entities.length)await client.query(`INSERT INTO wisdo_signal_nexus_entities(owner_user_id,account_id,kind,entity_id,status,observed_at,record)
    SELECT $1,$2,x->>'kind',x->>'id',x->>'status',(x->>'observedAt')::timestamptz,x FROM jsonb_array_elements($3::jsonb) x
    ON CONFLICT(owner_user_id,account_id,kind,entity_id) DO UPDATE SET status=excluded.status,observed_at=excluded.observed_at,record=excluded.record WHERE excluded.observed_at>=wisdo_signal_nexus_entities.observed_at`,[owner,account,JSON.stringify(result.entities)]);
  if(result.samples.length)await client.query(`INSERT INTO wisdo_signal_nexus_samples(owner_user_id,account_id,kind,entity_id,bucket,observed_at,pnl)
    SELECT $1,$2,x->>'kind',x->>'id',x->>'bucket',(x->>'observedAt')::timestamptz,(x->>'pnl')::double precision FROM jsonb_array_elements($3::jsonb) x
    ON CONFLICT(owner_user_id,account_id,kind,entity_id,bucket) DO UPDATE SET observed_at=excluded.observed_at,pnl=excluded.pnl WHERE excluded.observed_at>=wisdo_signal_nexus_samples.observed_at`,[owner,account,JSON.stringify(result.samples)]);
  if(result.events.length)await client.query(`INSERT INTO wisdo_signal_nexus_events(owner_user_id,account_id,event_id,observed_at,record)
    SELECT $1,$2,x->>'id',(x->>'observedAt')::timestamptz,x FROM jsonb_array_elements($3::jsonb) x ON CONFLICT DO NOTHING`,[owner,account,JSON.stringify(result.events)]);
}
async function poolForRead(){
  if(!process.env.DATABASE_URL||process.env.WISDO_SIGNAL_NEXUS_ENABLED==='false')return null;
  const pool=await getSharedPostgresPool({databaseUrl:process.env.DATABASE_URL,ssl:['1','true','yes','on'].includes(String(process.env.WISDO_DB_SSL||'true').toLowerCase())});if(!pool||pool.waitingCount>0)throw new Error('Reporter database busy');await ensureSignalNexus(pool);return pool;
}
export function accountStats(latest) {
  const s=latest?.snapshot||{};return {receivedAt:latest?.receivedAt||null,currency:s.currency||null,terminalConnected:s.terminalConnected??null,balance:numberOrNull(s.balance),equity:numberOrNull(s.equity),margin:numberOrNull(s.margin),freeMargin:numberOrNull(s.freeMargin),marginLevel:numberOrNull(s.marginLevel),openTradeCount:numberOrNull(s.openTradeCount),floatingPnl:numberOrNull(s.floatingPL)};
}
export async function readSignalNexus(owner,account,latest) {
  const snapshot=accountStats(latest),pool=await poolForRead(),args=[String(owner),String(account)];let entities,events=[],preferences={},durable=Boolean(pool),series=[],accountSeries=[];
  if(pool){
    const result=await pool.query("SELECT record FROM wisdo_signal_nexus_entities WHERE owner_user_id=$1 AND account_id=$2 AND status<>'closed' ORDER BY observed_at DESC LIMIT 1000",args);
    const closed=await pool.query("SELECT record FROM wisdo_signal_nexus_entities WHERE owner_user_id=$1 AND account_id=$2 AND status='closed' ORDER BY observed_at DESC LIMIT 100",args);
    entities=[...result.rows,...closed.rows].map(r=>r.record);
    const recent=await pool.query("SELECT record FROM wisdo_signal_nexus_events WHERE owner_user_id=$1 AND account_id=$2 ORDER BY observed_at DESC LIMIT 50",args);events=recent.rows.map(r=>r.record);
    const prefs=await pool.query("SELECT record FROM wisdo_signal_nexus_preferences WHERE owner_user_id=$1 AND account_id=$2",args);preferences=prefs.rows[0]?.record||{};
    const accountRows=await pool.query("SELECT observed_at AS at,balance,equity FROM wisdo_nexus_account_samples WHERE owner_user_id=$1 AND account_id=$2 ORDER BY observed_at DESC LIMIT 150",args);accountSeries=accountRows.rows.reverse();
    const sampleIds=entities.slice(0,40).map(e=>e.id);
    if(sampleIds.length){
      const sampled=await pool.query(`SELECT entity_id,kind,observed_at,pnl FROM (SELECT DISTINCT kind,entity_id FROM wisdo_signal_nexus_entities WHERE owner_user_id=$1 AND account_id=$2 AND entity_id=ANY($3::text[])) e CROSS JOIN LATERAL (SELECT s.observed_at,s.pnl FROM wisdo_signal_nexus_samples s WHERE s.owner_user_id=$1 AND s.account_id=$2 AND s.kind=e.kind AND s.entity_id=e.entity_id ORDER BY observed_at DESC LIMIT 60) sp ORDER BY observed_at ASC`,[...args,sampleIds]);series=sampled.rows;
    }
    // Overlay actual latest Reporter observations; don't invent historical samples.
    const evidence=await withArchivedCloseEvidence(pool,owner,account,latest,entities);
    const overlay=reduceSignalNexus({discordUserId:owner,accountId:account},evidence,entities);
    const map=new Map(entities.map(e=>[e.kind+':'+e.id,e]));for(const e of overlay.entities)map.set(e.kind+':'+e.id,e);entities=[...map.values()];
  }else entities=reduceSignalNexus({discordUserId:owner,accountId:account},latest).entities;
  const histories=new Map();for(const row of series){const key=row.kind+':'+row.entity_id;if(!histories.has(key))histories.set(key,[]);histories.get(key).push({at:row.observed_at,pnl:row.pnl});}
  return {durable,account:snapshot,accountSeries,preferences,events,discordChannelConfigured:Boolean(nexusDiscordChannel()),entities:entities.map(e=>({...e,...pipMovement(e,preferences),gauges:gauges(e,preferences,snapshot),samples:histories.get(e.kind+':'+e.id)||[]}))};
}
export async function readSignalNexusDetail(owner,account,kind,id){
  const pool=await poolForRead();if(!pool)return {samples:[],available:false};
  const result=await pool.query("SELECT observed_at AS at,pnl FROM wisdo_signal_nexus_samples WHERE owner_user_id=$1 AND account_id=$2 AND kind=$3 AND entity_id=$4 ORDER BY observed_at DESC LIMIT 240",[String(owner),String(account),kind,id]);
  return {samples:result.rows.reverse(),available:true};
}
export function cleanPreferences(input={}){
  const positive=v=>numberOrNull(v)>0?Math.min(Number(v),1e12):null;
  const pipSizes={};for(const [symbol,value] of Object.entries(input.pipSizes||{}).slice(0,100))if(/^[a-zA-Z0-9_.#-]{1,64}$/.test(symbol)&&positive(value)&&!['__proto__','constructor','prototype'].includes(symbol))pipSizes[symbol]=positive(value);
  return {lossBudget:positive(input.lossBudget),marginBudget:positive(input.marginBudget),pipSizes,discordShare:input.discordShare===true};
}
export async function saveSignalNexusPreferences(owner,account,input){
  const pool=await poolForRead();if(!pool)throw new Error('Durable storage unavailable');
  const preferences=cleanPreferences(input);await pool.query("INSERT INTO wisdo_signal_nexus_preferences(owner_user_id,account_id,record) VALUES($1,$2,$3::jsonb) ON CONFLICT(owner_user_id,account_id) DO UPDATE SET record=excluded.record",[String(owner),String(account),JSON.stringify(preferences)]);return preferences;
}
export const nexusDiscordChannel=()=>String(process.env.WISDO_SIGNAL_NEXUS_DISCORD_CHANNEL_ID||process.env.SIGNAL_CHANNEL_ID||process.env.TRADE_SIGNAL_CHANNEL_ID||'').trim();
export async function sharedNexusCampaigns(channel){
  if(!nexusDiscordChannel()||String(channel)!==nexusDiscordChannel())return [];
  const pool=await poolForRead();if(!pool)return [];
  const {rows}=await pool.query(`SELECT e.record,p.record AS preferences FROM wisdo_signal_nexus_entities e JOIN wisdo_signal_nexus_preferences p USING(owner_user_id,account_id)
    JOIN wisdo_mt4_accounts a ON a.account_id=e.account_id AND a.discord_user_id=e.owner_user_id
    WHERE p.record->'discordShare'='true'::jsonb AND e.kind='campaign' AND e.observed_at>now()-interval '24 hours'
    ORDER BY e.observed_at DESC LIMIT 10`);
  return rows.map(({record:r,preferences})=>({closedPips:pipMovement(r,preferences).pips,symbol:String(r.symbol||'').replace(/[^A-Za-z0-9_.#-]/g,'').slice(0,32),side:r.side==='buy'?'BUY':'SELL',status:r.status,openCount:r.openCount||0,closedCount:r.closedCount||0,openedAt:r.openedAt,closedAt:r.closedAt,observedAt:r.observedAt}));
}

export async function deleteSignalNexusRecords(pool,owner,account=null){
  await ensureSignalNexus(pool);
  const args=account===null?[String(owner)]:[String(owner),String(account)];
  for(const table of ['entities','samples','events','preferences'])await pool.query('DELETE FROM wisdo_signal_nexus_'+table+' WHERE owner_user_id=$1'+(account===null?'':' AND account_id=$2'),args);
}
