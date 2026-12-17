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
