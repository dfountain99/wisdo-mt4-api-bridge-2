import {getSharedPostgresPool} from './persistenceAdapter.js';
import {readFile} from 'node:fs/promises';
import {observedPoint} from './nexusV3Service.js';
let initialization;
const active=new Set(),seen=new Map();
export async function nexusPool(){
  if(!process.env.DATABASE_URL)throw new Error('PostgreSQL unavailable');
  const db=await getSharedPostgresPool({databaseUrl:process.env.DATABASE_URL,ssl:['1','true','yes','on'].includes(String(process.env.WISDO_DB_SSL||'true').toLowerCase())});
  if(!initialization)initialization=readFile(new URL('../migrations/2026-12-17-wisdo-nexus-v3.sql',import.meta.url),'utf8').then(sql=>db.query(sql)).catch(error=>{initialization=null;throw error;});
  await initialization;return db;
}
// Sample no more than once per minute per account, coalesced into a 5-minute bucket.
// No extra unbounded queue, no synchronous dependency on database availability for trade ingestion.
export function recordNexusSample(connectionRecord,latestSnapshotRecord){
  const user=String(connectionRecord?.discordUserId||latestSnapshotRecord?.discordUserId||''),account=String(connectionRecord?.accountId||'');
  const raw=latestSnapshotRecord?.snapshot;
  if(!process.env.DATABASE_URL||!user||!account||!raw||raw.terminalConnected===false)return;
  const p=observedPoint({...raw,receivedAt:latestSnapshotRecord.receivedAt},'archive');
  if(!p)return;
  const key=JSON.stringify([user,account]),stamp=Date.parse(p.at),last=seen.get(key)||0;
  if(stamp-last<60000||active.has(key)||active.size>=16)return;
  active.add(key);
  const bucket=new Date(Math.floor(stamp/300000)*300000).toISOString();
  void nexusPool().then(db=>db.query(`INSERT INTO wisdo_nexus_account_samples(owner_user_id,account_id,bucket_at,observed_at,balance,equity,floating_pl,margin,currency)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
    ON CONFLICT(owner_user_id,account_id,bucket_at) DO UPDATE SET observed_at=excluded.observed_at,balance=excluded.balance,equity=excluded.equity,floating_pl=excluded.floating_pl,margin=excluded.margin,currency=excluded.currency
    WHERE wisdo_nexus_account_samples.observed_at<excluded.observed_at`,[user,account,bucket,p.at,p.balance,p.equity,p.floating,p.margin,raw.currency||null])).then(()=>{seen.set(key,stamp);if(seen.size>2000)seen.delete(seen.keys().next().value);}).catch(()=>{}).finally(()=>active.delete(key));
}
export async function readNexusArchive(user,account,period,zone){
  const db=await nexusPool(),days={'1d':2,'7d':8,'30d':31,'90d':91,all:36500}[period];
  // For longer horizons fetch a single observed close per local date; always retain last 2 days of samples.
  const {rows}=await db.query(days<=8?`SELECT observed_at,balance,equity,floating_pl,margin FROM wisdo_nexus_account_samples WHERE owner_user_id=$1 AND account_id=$2 AND observed_at>=now()-($3::integer*interval '1 day') ORDER BY observed_at DESC LIMIT 2500`:`SELECT observed_at,balance,equity,floating_pl,margin FROM (
    SELECT DISTINCT ON ((observed_at AT TIME ZONE $4)::date) observed_at,balance,equity,floating_pl,margin
    FROM wisdo_nexus_account_samples WHERE owner_user_id=$1 AND account_id=$2 AND observed_at>=now()-($3::integer*interval '1 day')
    ORDER BY (observed_at AT TIME ZONE $4)::date DESC,observed_at DESC
  ) daily ORDER BY observed_at DESC LIMIT 2000`,days<=8?[user,account,days]:[user,account,days,zone]);
  return rows.map(p=>observedPoint(p,'archive')).filter(Boolean);
}

export async function deleteNexusRecords(owner,account=null){
  if(!process.env.DATABASE_URL)return;
  const db=await nexusPool();
  const where=account==null?'owner_user_id=$1':'owner_user_id=$1 AND account_id=$2';
  const args=account==null?[String(owner)]:[String(owner),String(account)];
  await db.query('DELETE FROM wisdo_nexus_account_samples WHERE '+where,args);
  await db.query('DELETE FROM wisdo_nexus_hold_closes WHERE '+where,args);
}
