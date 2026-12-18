import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { reporterArchiveRows, mergeArchivedTrades, observedSample, writeArchiveRows, ensureTradeArchive } from '../services/mt4TradeArchive.js';
import { PostgresMt4Store } from '../services/postgresMt4Store.js';
const c={discordUserId:'owner',accountId:'1:Demo',accountNumber:'1',brokerServer:'Demo'};
const raw={ticket:42,type:'buy',symbol:'XAUUSD',profit:15,swap:-1,commission:-2,lots:.1,openTime:'2026-12-10T00:00:00Z',closeTime:'2026-12-11T00:00:00Z'};
const latest={discordUserId:'owner',accountId:c.accountId,receivedAt:'2026-12-17T14:00:00Z',snapshot:{balance:100,equity:102,closedTradesToday:[raw],closedTradesHistory:[raw,{...raw,ticket:43,closeTime:null}]}};
test('archive uses actual closed tickets, true net P/L, deduplication and exact authenticated owner',()=>{
 const rows=reporterArchiveRows(c,latest);assert.equal(rows.length,1);assert.equal(rows[0].pnl,12);assert.deepEqual(reporterArchiveRows(c,{...latest,discordUserId:'other'}),[]);
 const sample=observedSample(c,latest);assert.equal(sample[4],100);assert.equal(sample[5],102);
 assert.equal(observedSample(c,{...latest,snapshot:{balance:null,equity:1}}),null);
});
test('archive reads are owner and account scoped, deduplicated, and retain current positions',()=>{
 const [r]=reporterArchiveRows(c,latest);const active={...r,id:'active',external_ticket:'44',status:'open'};
 assert.deepEqual(mergeArchivedTrades([active,r],[r,{...r,user_id:'other'},{...r,account_id:'other'}],'owner',[c.accountId]),[r,active]);
});
test('archive persistence batches idempotently and never allows legacy to overwrite confirmed rows',async()=>{
 const calls=[];const client={query:async(sql,args)=>{calls.push({sql,args});return {rows:[]};}};
 await writeArchiveRows(client,'owner',c.accountId,reporterArchiveRows(c,latest),{provenance:'legacy'});
 assert.match(calls[0].sql,/ON CONFLICT\(owner_user_id,account_id,external_ticket\)/);assert.match(calls[0].sql,/excluded.provenance='reporter'/);assert.equal(calls[0].args[3],'legacy');
});
test('schema initialization retries after database disconnect',async()=>{
 let calls=0;const db={query:async()=>{if(++calls===1)throw Error('disconnected')}};
 await assert.rejects(ensureTradeArchive(db));await ensureTradeArchive(db);assert.equal(calls,2);
});
test('snapshot commits durable trade and equity records before acknowledgement; failure rolls back',async()=>{
 const queries=[];let fail=true;const db={connect:async()=>({query:async(sql)=>{queries.push(String(sql));if(fail&&String(sql).includes('INSERT INTO wisdo_mt4_closed_trade_archive'))throw Error('disconnect');return {rows:[]}},release(){}})};
 const store=new PostgresMt4Store({databaseUrl:'postgres://test',ssl:false});store.ready=Promise.resolve(true);store.pool=async()=>db;
 const args={pairingRecord:{pairingCode:'CEM-TEST',discordUserId:'owner'},connectionRecord:c,latestSnapshotRecord:latest,settings:{}};
 await assert.rejects(store.persistSnapshot(args));assert.equal(queries.at(-1),'rollback');fail=false;queries.length=0;
 await store.persistSnapshot(args);assert.ok(queries.findIndex(q=>q.includes('INSERT INTO wisdo_mt4_closed_trade_archive'))<queries.indexOf('commit'));assert.ok(queries.some(q=>q.includes('INSERT INTO wisdo_nexus_account_samples')));
});
test('metadata updates do not replay snapshots and history; Reporter history only advances after accepted snapshot',()=>{
 const repo=fs.readFileSync(new URL('../storage/operatorDeskRepository.js',import.meta.url),'utf8');assert.match(repo,/includeHistory: false/);assert.match(repo,/metadataOnly: true/);assert.match(repo,/buildMt4MetadataDelta/);
 const source=fs.readFileSync(new URL('../mql4/CultureCoin_MT4_Reporter.mq4',import.meta.url),'utf8');
 assert.match(source,/g_historyBackfillOffset = g_historyBackfillNextOffset/);assert.doesNotMatch(source,/dayStart - 30 \* 86400/);assert.match(source,/httpCode != 202/);
});
