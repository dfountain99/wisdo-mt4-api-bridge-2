import { laneAccessibleTo } from './cultureLaneOperatingSystemService.js';

const values = (obj) => Object.values(obj || {});
const id = (value) => String(value ?? '');
const currencyCode = (value) => /^[A-Z]{3}$/.test(String(value || '').trim().toUpperCase()) ? String(value).trim().toUpperCase() : null;
const numeric = (value) => value === '' || value == null || !Number.isFinite(Number(value)) ? null : Number(value);
const timestamp = (value) => {
  const ms = Date.parse(value || '');
  return Number.isFinite(ms) ? ms : null;
};
const newest = (rows, key) => rows.reduce((best, row) =>
  !best || (timestamp(row[key]) ?? -1) > (timestamp(best[key]) ?? -1) ? row : best, null);

function accountSnapshot(state, account, now, freshnessMs) {
  const accountId = id(account.id);
  const telemetry = state.accountTelemetry?.[accountId];
  const latest = Array.isArray(telemetry) ? newest(telemetry, 'receivedAt') :
    telemetry?.latest || telemetry?.snapshot || telemetry;
  const lastSyncAt = latest?.receivedAt || telemetry?.receivedAt || account.last_sync_at || account.lastSyncAt || null;
  const synced = timestamp(lastSyncAt);
  const ageMs = synced === null ? null : now - synced;
  const fresh = ageMs !== null && ageMs >= -60_000 && ageMs <= freshnessMs;
  const connected = account.reporter_connected === true || account.status === 'connected';
  const status = !fresh ? (synced === null ? 'unknown' : 'stale') :
    account.terminal_connected === false || !connected ? 'offline' : 'online';
  // Snapshot fields may not be present on a heartbeat; do not turn missing data into zero.
  return {
    accountId, name: String(account.nickname || account.account_number || accountId),
    status, lastSyncAt, expertEnabled: account.expert_enabled ?? null,
    balance: numeric(latest?.balance ?? account.balance),
    equity: numeric(latest?.equity ?? account.equity),
    floatingPL: numeric(latest?.floatingPL ?? latest?.floating_pl ?? account.floatingPL ?? account.floating_pl),
    currency: currencyCode(latest?.currency || account.currency || account.account_currency),
    openTrades: numeric(latest?.openTradeCount ?? latest?.open_trades ?? account.open_trades),
  };
}

function totals(accounts) {
  const currencies = new Set(accounts.map((a) => a.currency));
  const complete = accounts.length > 0 && currencies.size === 1 && !currencies.has(null) &&
    accounts.every(a => a.status === 'online' && a.balance !== null && a.equity !== null && a.floatingPL !== null);
  return {
    currency: complete ? accounts[0].currency : null,
    balance: complete ? accounts.reduce((sum, a) => sum + a.balance, 0) : null,
    equity: complete ? accounts.reduce((sum, a) => sum + a.equity, 0) : null,
    floatingPL: complete ? accounts.reduce((sum, a) => sum + a.floatingPL, 0) : null,
    complete,
  };
}

/** A read-only, scoped operational projection. Never repairs a relay, saves state,
 *  queues an order or represents command delivery as execution confirmation. */
export function buildUnifiedTradingSnapshot(state = {}, userId, {
  relayRoutes = null, now = Date.now(), freshnessMs = 180_000, laneId = '',
} = {}) {
  const uid = id(userId);
  if (!uid) throw new Error('Authenticated user is required');
  const owned = values(state.tradingAccounts).filter(a => id(a.user_id) === uid);
  const accounts = owned.map(a => accountSnapshot(state, a, now, freshnessMs));
  const accountById = new Map(accounts.map(a => [a.accountId, a]));
  const rules = values(state.copierRules).filter(r => id(r.user_id) === uid);
  const routes = Array.isArray(relayRoutes) ? new Map(relayRoutes.map(r => [id(r.routeId), r])) : null;
  const laneRows = values(state.cultureLanesById).filter(l => laneAccessibleTo(l, uid));
  const selected = laneId === 'portfolio' ? null : laneId ? laneRows.find(l => id(l.laneId) === id(laneId)) : laneRows[0];
  const lanes = laneRows.map(lane => ({
    laneId: id(lane.laneId), name: String(lane.name || lane.laneId), status: String(lane.status || 'unknown'),
  }));
  if (laneId && laneId !== 'portfolio' && !selected) return null;
  const selectedId = id(selected?.laneId);
  const laneAccountIds = new Set((selected?.accountIds || []).map(id));
  const scopedAccounts = selected ? accounts.filter(a => laneAccountIds.has(a.accountId)) : accounts;
  const scopedRules = selected ? rules.filter(r => id(r.culture_lane_id) === selectedId) : rules;

  const relay = scopedRules.map(rule => {
    const route = routes?.get(id(rule.id));
    const matches = route && id(route.leaderAccountId) === id(rule.master_id) && id(route.followerAccountId) === id(rule.slave_id);
    const receiver = accountById.get(id(rule.slave_id));
    let status = 'unknown';
    if (!rule.is_active) status = 'paused';
    else if (!routes) status = 'unverified';
    else if (!route) status = 'missing';
    else if (!matches) status = 'mismatch';
    else if (route.status !== 'active') status = 'inactive';
    else if (receiver?.status !== 'online' || receiver.expertEnabled === false) status = 'receiver_unready';
    else status = 'registered';
    return { ruleId: id(rule.id), status,
      leaderAccountId: id(rule.master_id), receiverAccountId: id(rule.slave_id) };
  });
  const forLane = (source) => selected ? values(source).filter(row => id(row.laneId) === selectedId) : [];
  const events = forLane(state.laneTimelineEventsById);
  const passports = forLane(state.tradePassportsById);
  const genomes = forLane(state.laneGenomesById);
  const reports = forLane(state.cultureIntelligenceReportsById);
  const report = newest(reports, 'generatedAt');
  const dna = newest(forLane(state.laneDnaSnapshotsById), 'createdAt');
  const tradeRows = values(state.trades).filter(t => id(t.user_id) === uid &&
    (!selected || laneAccountIds.has(id(t.account_id))));
  const closed = tradeRows.filter(t => t.status === 'closed');
  const pricedClosed = closed.filter(t => numeric(t.pnl) !== null);
  const insights = {
    ledgerClosed: closed.length, ledgerOpen: tradeRows.filter(t => t.status === 'open').length,
    observedWinRate: pricedClosed.length ? pricedClosed.filter(t => Number(t.pnl) > 0).length / pricedClosed.length * 100 : null,
    pricedClosed: pricedClosed.length,
    source: 'current loaded trade ledger; full history in Insight tab',
  };
  const lastEvent = newest(events, 'createdAt');
  const warnings = [];
  if (scopedAccounts.some(a => a.status !== 'online')) warnings.push('Some account heartbeats are stale, offline or unknown.');
  if (selected && scopedAccounts.length !== laneAccountIds.size) warnings.push('Shared or missing accounts are excluded from private financial totals.');
  if (!routes) warnings.push('Live relay registration could not be verified.');
  if (relay.some(r => !['paused', 'registered'].includes(r.status))) warnings.push('One or more active rules need relay or receiver review.');
  if (!report) warnings.push('No saved lane intelligence report is available.');
  return {
    ok: true, generatedAt: new Date(now).toISOString(), scope: selected ? 'lane' : 'owned_portfolio',
    lanes, selectedLane: lanes.find(l => l.laneId === selectedId) || null,
    accounts: scopedAccounts, totals: totals(scopedAccounts), insights,
    copier: { relayVerified: routes !== null, rules: relay, registered: relay.filter(r => r.status === 'registered').length },
    audit: { genomes: genomes.length, timeline: events.length, passports: passports.length,
      finalizedPassports: passports.filter(p => p.status === 'finalized').length,
      lastEvent: lastEvent ? { type: String(lastEvent.eventType || ''), at: lastEvent.createdAt } : null },
    intelligence: { reports: reports.length, lastReportAt: report?.generatedAt || null,
      observations: Array.isArray(report?.observations) ? report.observations.slice(0, 5).map(String) : [],
      confidence: numeric(dna?.confidence), sampleSize: numeric(dna?.sampleSize) },
    warnings,
  };
}

/** Limit the optional relay check so a broken data dependency cannot hang the hub. */
export async function readRelayEvidence(repository, userId, timeoutMs = 1800) {
  if (typeof repository?.getCopyRoutesForUser !== 'function') return null;
  let timer;
  try {
    const result = await Promise.race([
      Promise.resolve().then(() => repository.getCopyRoutesForUser(String(userId))),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); }),
    ]);
    return Array.isArray(result) ? result : null;
  } catch { return null; }
  finally { clearTimeout(timer); }
}
