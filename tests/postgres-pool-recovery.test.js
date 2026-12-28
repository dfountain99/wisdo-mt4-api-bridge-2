import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { attachPostgresPoolErrorHandlers } from '../services/persistenceAdapter.js';

test('checked-out Postgres socket errors are recorded without crashing the process', () => {
  const pool = new EventEmitter();
  const client = new EventEmitter();
  const reported = [];
  attachPostgresPoolErrorHandlers(pool, error => reported.push(error));
  const disconnect = new Error('Connection terminated unexpectedly');
  pool.emit('acquire', client);
  pool.emit('acquire', client);
  assert.equal(client.listenerCount('error'), 1);
  assert.doesNotThrow(() => client.emit('error', disconnect));
  assert.deepEqual(reported, [disconnect]);
  pool.emit('release', undefined, client);
  assert.equal(client.listenerCount('error'), 0);
  // Simulate the pg-pool idle client reporting through the pool.
  pool.emit('error', disconnect, client);
  assert.deepEqual(reported, [disconnect, disconnect]);
  pool.emit('acquire', client);
  assert.equal(client.listenerCount('error'), 1);
  pool.emit('remove', client);
  assert.equal(client.listenerCount('error'), 0);
});

test('existing idle handlers are not removed when checked-out handler is cleaned up', () => {
  const pool = new EventEmitter();
  const client = new EventEmitter();
  const idle = () => {};
  attachPostgresPoolErrorHandlers(pool, () => {});
  pool.emit('acquire', client);
  client.on('error', idle);
  pool.emit('release', undefined, client);
  assert.deepEqual(client.listeners('error'), [idle]);
});

import { createSharedPostgresExecutor, PostgresKeyValuePersistenceAdapter } from '../services/persistenceAdapter.js';
import { WisdoCommandBusService } from '../services/wisdoCommandBusService.js';
import { createHash } from 'node:crypto';

test('command-bus executor shares configured pool and does not silently replay failed writes', async () => {
  const options = [], queries = [];
  const disconnect = Object.assign(new Error('Connection terminated unexpectedly'), { code: 'ECONNRESET' });
  const client = { release() {} };
  let failing = true;
  const actualPool = {
    async query(...args) { queries.push(args); if (failing) throw disconnect; return { rows: [{ ok: true }] }; },
    async connect() { return client; },
  };
  const executor = createSharedPostgresExecutor({ persistence: { databaseUrl: 'postgres://test', dbSsl: true } },
    async opts => { options.push(opts); return actualPool; });
  await assert.rejects(executor.query('UPDATE test SET count=count+1'), error => error === disconnect);
  assert.equal(queries.length, 1);
  failing = false;
  assert.deepEqual(await executor.query('SELECT 1'), { rows: [{ ok: true }] });
  assert.equal(await executor.connect(), client);
  assert.deepEqual(options, Array(3).fill({ databaseUrl: 'postgres://test', ssl: true }));
  const missing = createSharedPostgresExecutor({}, async () => null);
  await assert.rejects(missing.query('SELECT 1'), { code: 'WISDO_DB_UNAVAILABLE', statusCode: 503 });
});

test('device polling authenticates on every call and does not rewrite last_seen each request', async () => {
  const queries = [];
  const service = new WisdoCommandBusService();
  service.pool = {
    async query(sql, params) {
      queries.push({ sql, params });
      return { rows: params[2] === 'desktop-agent' ? [] : [{ device_id: params[0], device_type: 'pi-edge' }] };
    }
  };
  assert.equal(await service.authenticateDevice('', 'token'), null);
  assert.equal(queries.length, 0);
  assert.equal((await service.authenticateDevice('device', 'token', 'pi-edge')).device_id, 'device');
  assert.equal(await service.authenticateDevice('device', 'token', 'desktop-agent'), null);
  assert.equal(queries.length, 2);
  assert.match(queries[0].sql, /token_hash = \$2 AND status = 'active'/);
  assert.match(queries[0].sql, /device_type = \$3/);
  assert.match(queries[0].sql, /last_seen_at < NOW\(\) - INTERVAL '15 seconds'/);
  assert.deepEqual(queries[0].params, ['device', createHash('sha256').update('token').digest('hex'), 'pi-edge']);
});

test('failed command lease retains the initiating error and discards broken transaction connection', async () => {
  const cause = new Error('Connection terminated unexpectedly');
  const calls = [], released = [];
  const service = new WisdoCommandBusService();
  service.pool = { async connect() { return {
    async query(sql) { calls.push(sql); if (sql !== 'BEGIN') throw sql === 'ROLLBACK' ? new Error('Rollback failed') : cause; },
    release(error) { released.push(error); }
  }; } };
  await assert.rejects(service.leaseCommands({ device_type: 'pi-edge', device_id: 'device' }), error => error === cause);
  assert.equal(calls.at(-1), 'ROLLBACK');
  assert.deepEqual(released, [cause]);
});
function makeAdapter(namespace) {
  return new PostgresKeyValuePersistenceAdapter({
    databaseUrl: 'postgres://unused-for-test', namespace, bufferWrites: true,
  });
}

test('read-only/no-op buffered mutations do not rewrite unrelated large sections', async () => {
  const adapter = makeAdapter('no-op-sections');
  const ledger = Array.from({ length: 1000 }, (_, i) => ({ i }));
  adapter.runtime.state = { ledger, balance: 10 };
  adapter.runtime.source = 'postgres';
  const timers = [];
  adapter.scheduleFlush = () => timers.push(true);
  await adapter.bufferedUpdate(state => { assert.equal(state.ledger.length, 1000); return state; }, { cloneResult:false });
  assert.equal(adapter.runtime.state.ledger, ledger);
  assert.equal(adapter.runtime.dirtySections.size, 0);
  assert.equal(timers.length, 0);
  await adapter.bufferedUpdate(state => { state.ledger[0].i = 11; return state; }, { cloneResult:false });
  assert.equal(adapter.runtime.dirtySections.size, 1);
  assert.equal(adapter.runtime.dirtySections.get('ledger')[0].i, 11);
  assert.equal(ledger[0].i, 0);
});

test('buffered writes retain pending sections and obey retry delay after a failed flush', async () => {
  const adapter = makeAdapter('flush-backoff');
  adapter.runtime.state = { ledger: [1] };
  adapter.runtime.dirtySections.set('ledger', [1]);
  adapter.persistDirtySections = async () => { throw new Error('Connection terminated unexpectedly'); };
  await assert.rejects(adapter.flushBufferedWrites({ strict:true }), /Connection terminated/);
  assert.equal(adapter.runtime.dirtySections.size, 1);
  assert.ok(adapter.runtime.flushRetryAt > Date.now());
  assert.ok(adapter.runtime.flushTimer);
  assert.ok(adapter.runtime.flushTimer._idleTimeout >= adapter.retryMs - 100);
  clearTimeout(adapter.runtime.flushTimer);
  adapter.runtime.flushTimer = null;
});

test('refresh skips database reads while buffered writes are in flight and does not replace hot state', async () => {
  const adapter = makeAdapter('refresh-race');
  adapter.runtime.state = { ledger: [1] };
  adapter.getPool = () => { throw new Error('unexpected database access'); };
  adapter.runtime.flushPromise = Promise.resolve();
  assert.equal(await adapter.refreshFromDatabase(), adapter.runtime.state);
  adapter.runtime.flushPromise = null;
  let resolveRows;
  const rows = new Promise(resolve => { resolveRows = resolve; });
  adapter.getPool = async () => ({});
  adapter.importLegacyIfNeeded = async () => {};
  adapter.loadRows = async () => rows;
  const refresh = adapter.refreshFromDatabase();
  adapter.setCache({ ledger: [2] }, 'hot-cache', { cloneState:false });
  resolveRows([{ section:'ledger', state:[1] }]);
  assert.deepEqual(await refresh, { ledger:[2] });
});

test('buffered section upserts skip physically rewriting identical JSONB', async () => {
  const adapter = makeAdapter('identical-section-upserts');
  const queries = [];
  const client = { async query(sql, params) { queries.push({ sql, params }); return { rows:[{ acquired:true }] }; }, release(){} };
  adapter.getPool = async () => ({ async connect(){ return client; } });
  adapter.importLegacyIfNeeded = async () => {};
  await adapter.persistDirtySections([['ledger', [1,2,3]]]);
  const upsert = queries.find(item => item.sql.includes('insert into wisdo_state_sections'));
  assert.match(upsert.sql, /where wisdo_state_sections.state is distinct from excluded.state/);
  assert.equal(upsert.params[2], '[1,2,3]');
});

test('shared command executor rejects overload rather than building an unbounded wait queue', async () => {
  const executor = createSharedPostgresExecutor({}, async () => ({
    waitingCount: 100,
    query() { throw new Error('should not enqueue'); },
    connect() { throw new Error('should not enqueue'); },
  }));
  await assert.rejects(executor.query('SELECT 1'), { code: 'WISDO_DB_BUSY', statusCode: 503 });
  await assert.rejects(executor.connect(), { code: 'WISDO_DB_BUSY', statusCode: 503 });
});
