import { deleteSignalNexusRecords } from './signalNexusStore.js';
import crypto from 'node:crypto';
import { getSharedPostgresPool } from './persistenceAdapter.js';

// An archive is independent of the working-set ledger, snapshot ring, and copier.
// No retention job deletes these rows. Only an explicit owner data deletion may.
export const TRADE_ARCHIVE_SCHEMA = `
CREATE TABLE IF NOT EXISTS wisdo_mt4_closed_trade_archive (
  owner_user_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  external_ticket TEXT NOT NULL,
  closed_at TIMESTAMPTZ NOT NULL,
  record JSONB NOT NULL,
  provenance TEXT NOT NULL DEFAULT 'reporter',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_user_id, account_id, external_ticket)
);
CREATE INDEX IF NOT EXISTS wisdo_mt4_closed_archive_time
  ON wisdo_mt4_closed_trade_archive(owner_user_id, account_id, closed_at DESC, external_ticket DESC);
CREATE TABLE IF NOT EXISTS wisdo_nexus_account_samples (
  owner_user_id TEXT NOT NULL, account_id TEXT NOT NULL,
  bucket_at TIMESTAMPTZ NOT NULL, observed_at TIMESTAMPTZ NOT NULL,
  balance DOUBLE PRECISION NOT NULL, equity DOUBLE PRECISION NOT NULL,
  floating_pl DOUBLE PRECISION, margin DOUBLE PRECISION, currency TEXT,
  PRIMARY KEY(owner_user_id,account_id,bucket_at)
);
CREATE INDEX IF NOT EXISTS wisdo_nexus_sample_time
  ON wisdo_nexus_account_samples(owner_user_id,account_id,observed_at DESC);
`;
const schemaReady = new WeakMap();
export async function ensureTradeArchive(pool) {
  if (!schemaReady.has(pool)) schemaReady.set(pool, Promise.resolve().then(()=>pool.query(TRADE_ARCHIVE_SCHEMA)).catch(error=>{schemaReady.delete(pool);throw error;}));
  await schemaReady.get(pool);
}
async function archivePool(){
  if(!process.env.DATABASE_URL) return null;
  const pool=await getSharedPostgresPool({databaseUrl:process.env.DATABASE_URL,ssl:['1','true','yes','on'].includes(String(process.env.WISDO_DB_SSL||'true').toLowerCase())});
  await ensureTradeArchive(pool);return pool;
}
const number=value=>value===null||value===undefined||value===''||!Number.isFinite(Number(value))?null:Number(value);
const iso=value=>value&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():null;
const idFor=(account,ticket)=>'live_'+crypto.createHash('sha256').update(account+':'+ticket).digest('hex').slice(0,20);
function rawClosedRow(user,account,t){
  const ticket=String(t?.ticket??'').trim(), closed=iso(t?.closeTime), opened=iso(t?.openTime),side=String(t?.type||'').toLowerCase(),symbol=String(t?.symbol||'').trim();
  if(!ticket||ticket.length>64||!closed||!symbol||!['buy','sell'].includes(side))return null;
  const profit=number(t.profit),swap=number(t.swap),commission=number(t.commission);
  return {id:idFor(account,ticket),user_id:user,account_id:account,external_ticket:ticket,status:'closed',
    symbol,side,lot_size:number(t.lots),open_price:number(t.openPrice),close_price:number(t.closePrice),stop_loss:number(t.stopLoss),take_profit:number(t.takeProfit),point_size:number(t.pointSize),pip_size:number(t.pipSize),commission,swap,
    pnl:profit===null?null:profit+(swap??0)+(commission??0),opened_at:opened,closed_at:closed,magic_number:number(t.magicNumber),comment:String(t.comment||'').slice(0,255),source:'mt4_reporter_archive'};
}
export function reporterArchiveRows(connection,latest){
  const user=String(connection?.discordUserId||''),account=String(connection?.accountId||'');
  if(!user||!account||String(latest?.discordUserId||'')!==user||String(latest?.accountId||'')!==account)return [];
  const snapshot=latest.snapshot||{},records=new Map();
  // Prior-day backfill and today's actual closed orders are distinct from open or pending tickets.
  for(const list of [snapshot.closedTradesHistory,snapshot.closedTradesToday]){
    for(const raw of Array.isArray(list)?list:[]){
      const row=rawClosedRow(user,account,raw);
      if(row)records.set(row.external_ticket,row);
    }
  }
  return [...records.values()];
}

export async function writeArchiveRows(client,user,account,records,{provenance='reporter'}={}){
  if(!records.length)return;
  // One bounded bulk statement per batch, keyed by owner/account/ticket.
  // Legacy recovery can fill gaps but must never overwrite confirmed Reporter data.
  for(let start=0;start<records.length;start+=200){
    const rows=records.slice(start,start+200).map(r=>({ticket:r.external_ticket,closed_at:r.closed_at,record:r}));
    await client.query(`
      INSERT INTO wisdo_mt4_closed_trade_archive(owner_user_id,account_id,external_ticket,closed_at,record,provenance)
      SELECT $1,$2,x.ticket,x.closed_at,x.record,$4
      FROM jsonb_to_recordset($3::jsonb) AS x(ticket text,closed_at timestamptz,record jsonb)
      ON CONFLICT(owner_user_id,account_id,external_ticket) DO UPDATE
      SET closed_at=excluded.closed_at,record=excluded.record,provenance=excluded.provenance,updated_at=now()
      WHERE excluded.provenance='reporter' AND (wisdo_mt4_closed_trade_archive.provenance<>'reporter' OR wisdo_mt4_closed_trade_archive.record IS DISTINCT FROM excluded.record)
    `,[user,account,JSON.stringify(rows),provenance]);
  }
}
export function archiveFingerprint(rows){
  return crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
export function observedSample(connection, latest){
  const user=String(connection?.discordUserId||''),account=String(connection?.accountId||''),snapshot=latest?.snapshot;
  if(!user||!account||String(latest?.discordUserId||'')!==user||String(latest?.accountId||'')!==account||!snapshot||snapshot.terminalConnected===false)return null;
  const stamp=iso(latest.receivedAt),balance=number(snapshot.balance),equity=number(snapshot.equity);
  if(!stamp||balance===null||equity===null)return null;
  const bucket=new Date(Math.floor(Date.parse(stamp)/300000)*300000).toISOString();
  return [user,account,bucket,stamp,balance,equity,number(snapshot.floatingPL),number(snapshot.margin),String(snapshot.currency||'').slice(0,12)||null];
}
export async function writeObservedSample(client,params){
  await client.query(`
    INSERT INTO wisdo_nexus_account_samples(owner_user_id,account_id,bucket_at,observed_at,balance,equity,floating_pl,margin,currency)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT(owner_user_id,account_id,bucket_at) DO UPDATE
    SET observed_at=excluded.observed_at,balance=excluded.balance,equity=excluded.equity,floating_pl=excluded.floating_pl,margin=excluded.margin,currency=excluded.currency
    WHERE wisdo_nexus_account_samples.observed_at<excluded.observed_at
  `,params);
}

// Recover only broker-reported evidence from the retained snapshot ring and previous latest row.
export async function recoverRetainedSnapshotRecords(client,records) {
  const samples=new Map(),groups=new Map();
  for(const entry of records||[]){
    const user=String(entry.discord_user_id||''),account=String(entry.account_id||''),record=entry.record;
    if(!user||!account||!record||String(record.discordUserId||'')!==user||String(record.accountId||'')!==account)continue;
    const connection={discordUserId:user,accountId:account};
    const sample=observedSample(connection,record);
    if(sample){
      const key=JSON.stringify(sample.slice(0,3)),prior=samples.get(key);
      if(!prior||Date.parse(sample[3])>Date.parse(prior[3]))samples.set(key,sample);
    }
    const rows=reporterArchiveRows(connection,record);
    if(rows.length){
      const key=JSON.stringify([user,account]);
      if(!groups.has(key))groups.set(key,{user,account,rows:new Map()});
      for(const row of rows)groups.get(key).rows.set(row.external_ticket,row);
    }
  }
  for(const group of groups.values())await writeArchiveRows(client,group.user,group.account,[...group.rows.values()],{provenance:'legacy'});
  if(samples.size){
    const rows=[...samples.values()].map(([owner_user_id,account_id,bucket_at,observed_at,balance,equity,floating_pl,margin,currency])=>({owner_user_id,account_id,bucket_at,observed_at,balance,equity,floating_pl,margin,currency}));
    await client.query(`
      INSERT INTO wisdo_nexus_account_samples(owner_user_id,account_id,bucket_at,observed_at,balance,equity,floating_pl,margin,currency)
      SELECT owner_user_id,account_id,bucket_at,observed_at,balance,equity,floating_pl,margin,currency
      FROM jsonb_to_recordset($1::jsonb) AS x(owner_user_id text,account_id text,bucket_at timestamptz,observed_at timestamptz,balance double precision,equity double precision,floating_pl double precision,margin double precision,currency text)
      ON CONFLICT(owner_user_id,account_id,bucket_at) DO UPDATE SET observed_at=excluded.observed_at,balance=excluded.balance,equity=excluded.equity,floating_pl=excluded.floating_pl,margin=excluded.margin,currency=excluded.currency
      WHERE wisdo_nexus_account_samples.observed_at<excluded.observed_at
    `,[JSON.stringify(rows)]);
  }
}

// Working-set records are evicted ONLY after every eligible closed row is present
// in the durable archive. Unidentified/unconfirmed records stay in the working set.
export async function archiveLegacyClosedRows(user,account,rows){
  const eligible=rows.filter(r=>r.status==='closed'&&String(r.user_id)===String(user)&&String(r.account_id)===String(account)&&String(r.external_ticket||'').trim()&&iso(r.closed_at));
  if(!eligible.length)return [];
  const pool=await archivePool();if(!pool)return [];
  const dedup=new Map(eligible.map(row=>[String(row.external_ticket),{...row,external_ticket:String(row.external_ticket),closed_at:iso(row.closed_at)}]));
  await writeArchiveRows(pool,String(user),String(account),[...dedup.values()],{provenance:'legacy'});
  return eligible.map(r=>r.id);
}

// Owner and currently authorized account IDs are supplied by authenticated routes.
export async function listArchivedClosedTrades(user,accounts,{limit=2000,beforeAt=null,beforeTicket=null,from=null,to=null}={}){
  const ids=[...new Set((Array.isArray(accounts)?accounts:[accounts]).map(String).filter(Boolean))];
  if(!user||!ids.length)return {rows:[],truncated:false,available:true,next:null};
  const pool=await archivePool();if(!pool||Number(pool.waitingCount||0)>0)return {rows:[],truncated:false,available:false,next:null};
  const size=Math.max(1,Math.min(5000,Number.isFinite(Number(limit))?Math.floor(Number(limit)):2000));
  const args=[String(user),ids,size+1];
  let where='owner_user_id=$1 AND account_id=ANY($2::text[])';
  if(beforeAt&&beforeTicket&&iso(beforeAt)){args.push(iso(beforeAt),String(beforeTicket));where+=' AND (closed_at,external_ticket)<($'+(args.length-1)+'::timestamptz,$'+args.length+'::text)';}
  if(from&&iso(from)){args.push(iso(from));where+=' AND closed_at >= $'+args.length+'::timestamptz';}
  if(to&&iso(to)){args.push(iso(to));where+=' AND closed_at < $'+args.length+'::timestamptz';}
  const {rows}=await pool.query('SELECT record,closed_at,external_ticket FROM wisdo_mt4_closed_trade_archive WHERE '+where+' ORDER BY closed_at DESC,external_ticket DESC LIMIT $3',args);
  const page=rows.slice(0,size),last=page.at(-1);
  return {rows:page.map(r=>r.record),truncated:rows.length>size,available:true,next:rows.length>size&&last?{beforeAt:new Date(last.closed_at).toISOString(),beforeTicket:last.external_ticket}:null};
}
export function mergeArchivedTrades(hot,archived,user,accounts){
  const allowed=new Set((Array.isArray(accounts)?accounts:[accounts]).map(String));
  const map=new Map();
  const key=r=>String(r.account_id)+'\u0000'+String(r.external_ticket||r.id);
  const owned=r=>r&&String(r.user_id)===String(user)&&allowed.has(String(r.account_id));
  for(const r of archived||[])if(owned(r)&&r.status==='closed')map.set(key(r),r);
  // Preserve current working-set state and copier metadata. Archive is read-only.
  for(const r of hot||[])if(owned(r)){
    const confirmed=map.get(key(r));
    // A pending close is no longer pending if an authenticated broker history record confirms it.
    // Retain the hot row's ID and linkage for read-only reporting, never mutate execution state.
    if(confirmed&&r.status==='closed_pending_history')map.set(key(r),{...r,...confirmed,id:r.id,copier_rule_id:r.copier_rule_id,source_trade_id:r.source_trade_id});
    else if(confirmed&&r.status==='closed'&&(r.pnl===null||r.pnl===undefined)&&confirmed.pnl!==null)map.set(key(r),{...r,...confirmed,id:r.id,copier_rule_id:r.copier_rule_id,source_trade_id:r.source_trade_id});
    else map.set(key(r),r);
  }
  return [...map.values()];
}
export async function deleteArchivedTradeRecords(user,account=null){
  const pool=await archivePool();if(!pool)return;
  await deleteSignalNexusRecords(pool,user,account);
  await pool.query('DELETE FROM wisdo_mt4_closed_trade_archive WHERE owner_user_id=$1'+(account===null?'':' AND account_id=$2'),account===null?[String(user)]:[String(user),String(account)]);
}
