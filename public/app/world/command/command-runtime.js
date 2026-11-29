const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.error || payload.message || `Request failed: ${response.status}`);
    error.status = response.status;
    error.code = payload.code || null;
    error.payload = payload;
    throw error;
  }
  return payload;
}

export function createWorldCommandRuntime({ onState = null, onStatus = null, onReceipt = null, intervalMs = 2200, initialAccountId = '' } = {}) {
  let stopped = false;
  let timer = null;
  let currentState = null;
  let accountId = String(initialAccountId || '');
  let selectedCampaignId = null;
  let refreshing = null;
  let generation = 0;
  let ready = false;

  async function refresh({ forceAccountId = null } = {}) {
    if (stopped) return currentState;
    if (refreshing) return refreshing;
    const requestedGeneration = generation;
    refreshing = (async () => {
      try {
        if (forceAccountId !== null) accountId = forceAccountId || '';
        const query = accountId ? `?accountId=${encodeURIComponent(accountId)}` : '';
        const payload = await request(`/api/world/command/state${query}`);
        if (stopped || requestedGeneration !== generation) return null;
        if (accountId && String(payload.account?.accountId || '') !== accountId) throw new Error('Selected account does not match the response.');
        currentState = payload;
        ready = true;
        if (!accountId && payload.account?.accountId) accountId = String(payload.account.accountId);
        if (!selectedCampaignId || !payload.campaigns?.some((item) => item.campaignId === selectedCampaignId)) selectedCampaignId = payload.selectedCampaignId || payload.campaigns?.[0]?.campaignId || null;
        onState?.(payload, { selectedCampaignId });
        onStatus?.({ state: payload.executionHealth?.commandLinkReady ? 'live' : 'degraded', at: Date.now() });
        return payload;
      } catch (error) {
        if (requestedGeneration === generation) { ready = false; currentState = null; onStatus?.({ state: 'degraded', error, at: Date.now() }); }
        throw error;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  function schedule() {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try { await refresh(); } catch {}
      schedule();
    }, Math.max(1200, Number(intervalMs) || 2200));
  }

  async function start() {
    stopped = false;
    await refresh().catch(() => null);
    schedule();
    return api;
  }

  function stop() { stopped = true; generation++; ready = false; currentState = null; clearTimeout(timer); timer = null; }

  async function selectAccount(nextAccountId) {
    const requested = String(nextAccountId || '');
    const revision = ++generation;
    accountId = requested;
    selectedCampaignId = null;
    currentState = null;
    ready = false;
    onStatus?.({state:'binding',at:Date.now()});
    if (refreshing) await refreshing.catch(()=>null);
    if (revision !== generation || stopped) return null;
    return refresh({ forceAccountId: requested });
  }

  function selectCampaign(campaignId) {
    selectedCampaignId = String(campaignId || '') || null;
    onState?.(currentState, { selectedCampaignId });
    return selectedCampaignId;
  }

  async function propose(action, options = {}) {
    if (!ready || stopped || !currentState?.account?.accountId || String(currentState.account.accountId)!==String(accountId)) throw new Error('Wait for a verified account snapshot before requesting a command.');
    if (options.accountId && String(options.accountId)!==String(accountId)) throw new Error('Command account mismatch.');
    const revision = generation;
    const campaignAtPreview = selectedCampaignId;
    const body = {
      action,
      accountId: options.accountId || accountId || currentState?.account?.accountId || '',
      campaignId: options.campaignId || selectedCampaignId || undefined,
      positionId: options.positionId || undefined,
      symbol: options.symbol || undefined,
      clientCommandId: options.clientCommandId || undefined,
      stopAtr: options.stopAtr,
      trailStartAtr: options.trailStartAtr,
      trailDistanceAtr: options.trailDistanceAtr,
      trailStepAtr: options.trailStepAtr,
      trailDeltaAtr: options.trailDeltaAtr,
      trimPercent: options.trimPercent,
      tickets: options.tickets,
      persistRuntime: options.persistRuntime === true,
      slotMasks: options.slotMasks,
      scheduleClock: options.scheduleClock,
      chainWaves: options.chainWaves,
      chainPerWave: options.chainPerWave,
      chainSpacingPips: options.chainSpacingPips,
      burstCount: options.burstCount,
      durationSeconds: options.durationSeconds,
      eaCampaignId: options.eaCampaignId,
      requestedDirection: options.requestedDirection,
      requestedSymbol: options.requestedSymbol,
      referencePrice: options.referencePrice,
      counterDirection: options.counterDirection,
    };
    const payload = await request('/api/world/command/propose', { method: 'POST', body: JSON.stringify(body) });
    if (revision !== generation || campaignAtPreview !== selectedCampaignId || stopped || !ready) throw new Error('Account or campaign changed during command preview. Request a new preview.');
    return payload.proposal;
  }

  async function execute(proposal, heldForMs) {
    if (!ready || stopped || ((proposal?.account?.accountId || proposal?.accountId) && String(proposal.account?.accountId || proposal.accountId)!==String(accountId))) throw new Error('Account binding changed. Request a new preview.');
    if (!proposal?.proposalId || !proposal?.confirmationToken) throw new Error('Command proposal is incomplete.');
    const payload = await request('/api/world/command/execute', {
      method: 'POST',
      body: JSON.stringify({ proposalId: proposal.proposalId, confirmationToken: proposal.confirmationToken, heldForMs }),
    });
    if (!payload.receipt?.accountId || String(payload.receipt.accountId)===String(accountId)) onReceipt?.(payload.receipt);
    watchReceipt(payload.receipt?.commandId).catch(() => undefined);
    return payload.receipt;
  }

  async function watchReceipt(commandId, { timeoutMs = 45_000 } = {}) {
    if (!commandId) return null;
    const started = Date.now();
    while (!stopped && Date.now() - started < timeoutMs) {
      const payload = await request(`/api/world/command/receipts/${encodeURIComponent(commandId)}`);
      const receipt = payload.receipt;
      if (!receipt?.accountId || String(receipt.accountId)===String(accountId)) onReceipt?.(receipt);
      if (['completed', 'failed', 'expired', 'cancelled'].includes(String(receipt?.status || '').toLowerCase())) {
        await refresh().catch(() => null);
        return receipt;
      }
      await sleep(900);
    }
    return null;
  }

  async function receipts(limit = 40) {
    const query = new URLSearchParams();
    if (accountId) query.set('accountId', accountId);
    query.set('limit', String(limit));
    const payload = await request(`/api/world/command/receipts?${query}`);
    return payload.receipts || [];
  }

  const api = {
    start,
    stop,
    refresh,
    selectAccount,
    selectCampaign,
    propose,
    execute,
    watchReceipt,
    receipts,
    get state() { return currentState; },
    get accountId() { return accountId; },
    get selectedCampaignId() { return selectedCampaignId; },
  };
  return api;
}
