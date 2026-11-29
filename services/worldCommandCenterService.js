import { CAMPAIGN_ACTIONS, campaignPacket } from './campaignControlContract.js';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { WorldCampaignStateService } from './worldCampaignStateService.js';
import { normalizeWeeklyMasks,buildWeeklyScheduleGlobals,normalizeScheduleClock,supportsScheduleClock } from './wisdoWeeklySchedule.js';
import { buildAetherObservation } from './aetherObservationService.js';

const clean = (value, max = 160) => String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max);
const nowIso = () => new Date().toISOString();
const hash = (value) => createHash('sha256').update(String(value)).digest('hex');

const DIRECT_MANAGER_ACTIONS = new Set(['SET_STOP_ATR','SET_TRAIL_ATR','TRIM_CAMPAIGN','CLEAR_RUNTIME_OVERRIDES']);
const COMMAND_DEFINITIONS = Object.freeze({
  ...Object.fromEntries(Object.entries(CAMPAIGN_ACTIONS).map(([key, value]) => [key, { command: 'WISDO_CAMPAIGN', level: DIRECT_MANAGER_ACTIONS.has(key) ? 2 : 3, directManager: DIRECT_MANAGER_ACTIONS.has(key), scope: 'CAMPAIGN', label: value.label }])),
  CLOSE_POSITION: { command: 'CLOSE_BY_TICKET', level: 3, scope: 'POSITION', label: 'Close Position', requires: ['position'] },
  CLOSE_CAMPAIGN: { command: 'CLOSE_BY_MAGIC', level: 3, scope: 'CAMPAIGN', label: 'Close Campaign', requires: ['campaignMagic'] },
  CLOSE_ALL: { command: 'CLOSE_ALL_TRADES', level: 3, scope: 'ACCOUNT', label: 'Close All', requires: [] },
  CLOSE_PROFIT: { command: 'CLOSE_ALL_PROFITS', level: 3, scope: 'ACCOUNT', label: 'Close Profit', requires: [] },
  LOCK_PROFIT: { command: 'LOCK_PROFIT', level: 3, scope: 'ACCOUNT', label: 'Lock Profit', requires: [] },
  PAUSE_BOT: { command: 'PAUSE_TRADING', level: 2, scope: 'ACCOUNT', label: 'Pause terminal entries', requires: [] },
  RESUME_BOT: { command: 'RESUME_TRADING', level: 2, scope: 'ACCOUNT', label: 'Resume terminal entries', requires: [] },
  STOP_NEW_ENTRIES: { command: 'STOP_ENTRIES', level: 2, scope: 'ACCOUNT', label: 'Stop New Entries', requires: [] },
  RESUME_NEW_ENTRIES: { command: 'START_ENTRIES', level: 2, scope: 'ACCOUNT', label: 'Resume New Entries', requires: [] },
  EMERGENCY_STOP: { command: 'EMERGENCY_STOP', level: 3, scope: 'ACCOUNT', label: 'Emergency Stop', requires: [] },
  SET_EA_SCHEDULE: {command:'CEM_SET_GLOBALS',level:3,scope:'CAMPAIGN',label:'Apply weekly entry schedule',requires:['scheduleReceiver']},
});

const NOT_CONNECTED = Object.freeze({
  CLOSE_BUYS: 'No canonical direction-scoped close command is exposed by the current Reporter contract.',
  CLOSE_SELLS: 'No canonical direction-scoped close command is exposed by the current Reporter contract.',
  TRAIL_TIGHTER: 'No canonical trailing-distance parameter contract has been verified yet.',
  TRAIL_LOOSER: 'No canonical trailing-distance parameter contract has been verified yet.',
  BREAK_EVEN: 'No canonical break-even parameter/offset contract has been verified yet.',
  STOP_ADDS: 'Current backend exposes STOP_ENTRIES, not a separately verified add-engine-only command.',
  RESUME_ADDS: 'Current backend exposes START_ENTRIES, not a separately verified add-engine-only command.',
});

function canControlAccount(account = {}, userId = '') {
  if (!account) return false;
  if (!account.shared) return String(account.ownerUserId || userId) === String(userId);
  return ['control_allowed', 'admin'].includes(String(account.sharePermission || '').toLowerCase());
}

function safeReceipt(record = {}) {
  return {
    commandId: record.id || null,
    eaRequestId: record.payload?.requestId || null,
    deliveryOnly: record.command === 'WISDO_CAMPAIGN' || (record.command==='CEM_SET_GLOBALS'&&record.payload?.scheduleFor==='BROKER_CLOCK'),
    clientCommandId: record.payload?.clientCommandId || record.payload?.commandId || null,
    accountId: record.accountId || null,
    command: record.command || null,
    status: record.status || 'pending',
    requestedAt: record.createdAt || null,
    deliveredAt: record.deliveredAt || null,
    completedAt: record.completedAt || null,
    failedAt: record.failedAt || null,
    expiredAt: record.expiredAt || null,
    result: record.result ? {
      success: record.result.success !== false,
      message: clean(record.result.message || record.result.resultMessage || '', 280) || null,
      positionsRequested: Number.isFinite(Number(record.result.positionsRequested)) ? Number(record.result.positionsRequested) : null,
      positionsClosed: Number.isFinite(Number(record.result.positionsClosed)) ? Number(record.result.positionsClosed) : null,
      remainingOpen: Number.isFinite(Number(record.result.remainingOpen)) ? Number(record.result.remainingOpen) : null,
    } : null,
    error: clean(record.errorMessage || '', 280) || null,
  };
}

export class WorldCommandCenterService {
  constructor({ mt4SyncService = null, mt4CommandService = null, eventEngine = null, logger = console } = {}) {
    if (!mt4SyncService?.repository) throw new TypeError('WorldCommandCenterService requires MT4 sync/repository access.');
    if (!mt4CommandService?.queueCommandForAccount) throw new TypeError('WorldCommandCenterService requires the MT4 command service.');
    this.mt4SyncService = mt4SyncService;
    this.mt4CommandService = mt4CommandService;
    this.eventEngine = eventEngine;
    this.logger = logger;
    this.campaignState = new WorldCampaignStateService({ mt4SyncService });
    this.proposals = new Map();
    this.proposalTtlMs = Math.max(10_000, Math.min(120_000, Number(process.env.WISDO_WORLD_COMMAND_PROPOSAL_TTL_MS || 45_000)));
  }

  capabilitiesFor(snapshot = {}, userId = '') {
    const account = snapshot.account;
    const controlAllowed = canControlAccount(account, userId);
    const linkReady = Boolean(snapshot.executionHealth?.commandLinkReady);
    const connected = {};
    for (const [key, definition] of Object.entries(COMMAND_DEFINITIONS)) {
      let available = controlAllowed && linkReady;
      let reason = available ? '' : !controlAllowed ? 'This account is not authorized for control.' : 'Reporter command link is not live.';
      if (key === 'CLOSE_POSITION' && !snapshot.campaigns.some((campaign) => campaign.positions?.length)) {
        available = false; reason = 'No open positions.';
      }
      if (key === 'CLOSE_CAMPAIGN' && !snapshot.campaigns.some((campaign) => campaign.canTargetByMagic)) {
        available = false; reason = 'No active campaign has one verified magic number for safe targeting.';
      }
      if (CAMPAIGN_ACTIONS[key] && !snapshot.campaignControl?.live) { available = false; reason = 'Campaign EA telemetry is missing or stale. Install the campaign receiver and match Reporter symbol/magic.'; }
      // Operation 18 is not supported by the Rewire mailbox, regardless of telemetry.
      // Even if an older EA omits the manager version, do not expose op18 as a clickable Add.
      if (key==='ADD_IF_VALID' && Number(snapshot.campaignControl?.managerOpsVersion||0)!==1) {
        available=false;reason='This HIGHTOWER Rewire only supports a manual SONIC addition (operation 12). Use ADD ONE instead of operation 18.';
      }
      if (key==='ARM_SONIC' && Number(snapshot.campaignControl?.managerOpsVersion||0)===12 &&
          snapshot.campaignControl?.phase!==1) {
        // Manual entry may seed a flat Rewire lane; v6.12 publishes phase 0 when flat.
        // campaignPacket applies its current campaign-phase rule, so do not claim flat seeding here.
        available=false;reason='This live SONIC window requires an active Rewire campaign.';
      }
      if (['SET_STOP_ATR','SET_TRAIL_ATR','TRIM_CAMPAIGN','CLEAR_RUNTIME_OVERRIDES','WIDEN_EXISTING_STOPS'].includes(key) && Number(snapshot.campaignControl?.managerOpsVersion||0)<1) {available=false;reason='This EA only supports bursts. Load the manager-compatible Rewire update to control stops, trails and trims.';}
      if (['CHAIN_ARM','CHAIN_CANCEL','CHAIN_PAUSE','CHAIN_RESUME'].includes(key) && (Number(snapshot.campaignControl?.behaviorVersion||0)!==13||snapshot.campaignControl?.behaviorEnabled!==true)){available=false;reason='Compatible V13 EA and Reporter with chain opt-in enabled required.';}
      if (['CHAIN_CANCEL','CHAIN_PAUSE','CHAIN_RESUME'].includes(key) && !snapshot.campaignControl?.behaviorActive){available=false;reason='No active staged chain.';}
      if(key==='CHAIN_ARM' && (!snapshot.campaignControl?.positions?.length || snapshot.campaignControl?.behaviorActive || ![1,-1].includes(snapshot.campaignControl?.direction))){available=false;reason='One active, unambiguous EA-managed position direction is required and no staged chain may be running.';}
      if(key==='CHAIN_PAUSE' && snapshot.campaignControl?.behaviorPaused){available=false;reason='Chain is already paused.';}
      if(key==='CHAIN_RESUME' && !snapshot.campaignControl?.behaviorPaused){available=false;reason='Chain is not paused.';}
      if (['COUNTER_IF_VALID','DIRECTIONAL_ENTRY_IF_VALID'].includes(key) && Number(snapshot.campaignControl?.behaviorVersion||0)===13){available=false;reason='V13 assigns these operation IDs to staged-chain controls.';}
      if (key==='SET_EA_SCHEDULE' && (!supportsScheduleClock(snapshot.campaignControl))) {available=false;reason='Weekly schedule requires a compatible HIGHTOWER v6.21 or Rewire v6.12 EA with the matching updated Reporter; the website alone cannot enforce hours.';}
      if(snapshot.campaignControl?.managerOpsVersion===6101 && key==='SET_EA_SCHEDULE'){
        if(snapshot.account?.demoVerified!==true||snapshot.campaignControl.scheduleVersion!==2||!supportsScheduleClock(snapshot.campaignControl)){available=false;reason='CHRONOS requires a Reporter-confirmed demo account, locally armed RC3 schedule receiver and no scoped pending orders.';}
      }
      if(snapshot.campaignControl?.managerOpsVersion===6101 && CAMPAIGN_ACTIONS[key]){
        if(snapshot.account?.demoVerified!==true||!['SET_STOP_ATR','TRIM_CAMPAIGN'].includes(key)){available=false;reason='6.10 RC2 is demo-only and supports only one-time stop tightening and add-on trims.';}
        else if(snapshot.campaignControl.phase!==1||!snapshot.campaignControl.positions?.some(p=>key!=='TRIM_CAMPAIGN'||p.role===1)){available=false;reason='6.10 RC2 requires an active eligible ticket; trims exclude core holds.';}
      }
      connected[key] = { key, label: definition.label, command: definition.command, safetyLevel: definition.level, scope: definition.scope, available, reason, connected: true };
    }
    for (const [key, reason] of Object.entries(NOT_CONNECTED)) connected[key] = { key, label: key.replaceAll('_', ' '), available: false, connected: false, reason, safetyLevel: key.includes('CLOSE') || key === 'LOCK_PROFIT' ? 3 : 2 };
    return connected;
  }

  async state(userId, { accountId = '' } = {}) {
    const snapshot = await this.campaignState.snapshot(String(userId), { accountId });
    return {
      ...snapshot,
      aetherObservation: buildAetherObservation(snapshot),
      capabilities: this.capabilitiesFor(snapshot, userId),
      executionFromWorldEnabled: true,
      safetyModel: {
        level1: 'information',
        level2: 'live-setting-confirmation',
        level3: 'destructive-hold-confirmation',
      },
    };
  }

  cleanupProposals() {
    const now = Date.now();
    for (const [id, proposal] of this.proposals) if (proposal.expiresAtMs <= now || proposal.usedAt) this.proposals.delete(id);
  }

  affectedFor(snapshot, action, body = {}) {
    const campaignId = clean(body.campaignId, 180);
    const ticket = clean(body.positionId || body.ticket, 100);
    const symbol = clean(body.symbol, 32).toUpperCase();
    const campaign = campaignId ? snapshot.campaigns.find((item) => item.campaignId === campaignId) || null : null;
    const allPositions = snapshot.campaigns.flatMap((item) => item.positions || []);
    const position = ticket ? allPositions.find((item) => String(item.ticket) === ticket) || null : null;
    if (action === 'CLOSE_POSITION') return { campaign, position, count: position ? 1 : 0 };
    if (action === 'CLOSE_CAMPAIGN') return { campaign, position: null, count: campaign?.positions?.length || 0 };
    if (symbol) {
      const matching = allPositions.filter((item) => item.symbol === symbol);
      return { campaign, position, count: matching.length };
    }
    return { campaign, position, count: allPositions.length };
  }

  async propose(userId, body = {}) {
    this.cleanupProposals();
    const requestedAction = clean(body.action, 64).toUpperCase();
    if (!COMMAND_DEFINITIONS[requestedAction]) {
      const reason = NOT_CONNECTED[requestedAction] || 'Unknown World Command action.';
      const error = new Error(reason); error.statusCode = NOT_CONNECTED[requestedAction] ? 409 : 400; error.code = NOT_CONNECTED[requestedAction] ? 'not_connected' : 'unknown_action'; throw error;
    }
    const snapshot = await this.state(userId, { accountId: clean(body.accountId, 160) });
    // Commands retain their exact requested semantics. An unsupported add
    // must never be silently replaced with a SONIC burst or another order.
    const action = requestedAction;
    const definition = COMMAND_DEFINITIONS[action];
    const capability = snapshot.capabilities[action];
    if (!capability?.available) {
      const error = new Error(capability?.reason || 'Command is unavailable.'); error.statusCode = 409; error.code = 'command_unavailable'; throw error;
    }
    // Rewire V6.12 implements operation 12 for user-requested SONIC additions.
    // Operation 18 is a Unity v6.21 evaluate-add instruction, not a direct add in Rewire.
    // The explicit Add One UI requests ARM_SONIC itself, with a single, bounded ticket.
    const rc2=snapshot.campaignControl?.managerOpsVersion===6101&&Boolean(CAMPAIGN_ACTIONS[action]);
    if(rc2){
      const c=snapshot.campaignControl, lane=snapshot.campaigns.find(x=>x.campaignId===body.campaignId);
      if(!lane||String(lane.symbol)!==String(c.symbol)||Number(lane.magicNumber)!==Number(c.magic))throw Object.assign(new Error('Select the exact RC2 demo symbol and magic lane.'),{statusCode:409});
      const eligible=c.positions.filter(p=>lane.positions?.some(t=>Number(t.ticket)===p.ticket)&&(action!=='TRIM_CAMPAIGN'||p.role===1)).map(p=>p.ticket);
      const tickets=Array.isArray(body.tickets)&&body.tickets.length?body.tickets.map(Number):eligible;
      if(!tickets.length||tickets.length>12||tickets.some(t=>!eligible.includes(t)))throw Object.assign(new Error('Choose up to 12 eligible RC2 demo tickets.'),{statusCode:409});
      body={...body,tickets};
    }
    const packet = CAMPAIGN_ACTIONS[action] ? campaignPacket(action, {
      ...body,
      ...(action==='ARM_SONIC' ? {burstCount:Math.max(1,Math.min(3,Number(body.burstCount)||1)),durationSeconds:Number(body.durationSeconds)||30} : {}),
      eaCampaignId:body.eaCampaignId ?? snapshot.campaignControl?.campaignId,
    }, snapshot) : null;
    const affected = this.affectedFor(snapshot, action, body);
    const weeklyMasks=action==='SET_EA_SCHEDULE'?normalizeWeeklyMasks(body.slotMasks):null;
    const scheduleClock=action==='SET_EA_SCHEDULE'?normalizeScheduleClock(body.scheduleClock):null;
    const chronos=action==='SET_EA_SCHEDULE'&&snapshot.campaignControl?.managerOpsVersion===6101;
    if(chronos && (snapshot.account?.demoVerified!==true||snapshot.campaignControl.scheduleVersion!==2))throw Object.assign(new Error('RC3 requires verified demo schedule receiver.'),{statusCode:409});
    if(action==='SET_EA_SCHEDULE'&&!supportsScheduleClock(snapshot.campaignControl,scheduleClock)){
      throw Object.assign(new Error('Selected clock requires the compatible live EA and Reporter.'),{statusCode:409});
    }
    if(action==='SET_EA_SCHEDULE' && (!snapshot.campaignControl?.live || (affected.campaign && (String(affected.campaign.symbol)!==String(snapshot.campaignControl.symbol)||Number(affected.campaign.magicNumber)!==Number(snapshot.campaignControl.magic))))) {const error=new Error('Selected EA lane does not match the Reporter symbol and MagicNumber.');error.statusCode=409;throw error;}
    if (action === 'CLOSE_POSITION' && !affected.position) { const error = new Error('The selected position is no longer open.'); error.statusCode = 409; throw error; }
    if (action === 'CLOSE_CAMPAIGN' && (!affected.campaign || !affected.campaign.canTargetByMagic || affected.campaign.magicNumber == null)) { const error = new Error('This campaign cannot be safely targeted by the current Reporter command contract.'); error.statusCode = 409; throw error; }

    const proposalId = `world-proposal:${randomUUID()}`;
    const token = randomBytes(24).toString('base64url');
    const createdAt = nowIso();
    const expiresAtMs = Date.now() + this.proposalTtlMs;
    const clientCommandId = clean(body.clientCommandId, 120) || `world-${randomUUID()}`;
    const proposal = {
      proposalId,
      packet,
      weeklyMasks,
      scheduleClock,
      requestId: Date.now() * 1000 + Math.floor(Math.random() * 1000),
      tokenHash: hash(token),
      userId: String(userId),
      accountId: snapshot.account.accountId,
      action,
      definition,
      campaignId: affected.campaign?.campaignId || null,
      positionId: affected.position?.ticket || null,
      symbol: action==='SET_EA_SCHEDULE' ? snapshot.campaignControl.symbol : (affected.campaign?.symbol || affected.position?.symbol || clean(body.symbol, 32).toUpperCase() || null),
      magicNumber: action==='SET_EA_SCHEDULE' ? snapshot.campaignControl.magic : (affected.campaign?.magicNumber ?? null),
      affectedCount: rc2?body.tickets.length:affected.count,
      createdAt,
      expiresAt: new Date(expiresAtMs).toISOString(),
      expiresAtMs,
      clientCommandId,
      holdRequiredMs: rc2 ? 1800 : definition.directManager ? 0 : definition.level >= 3 ? 1800 : 700,
      receiverVersion:rc2?6101:null,
      scheduleReceiverVersion:chronos?6101:null,
      usedAt: null,
      snapshotGeneratedAt: snapshot.generatedAt,
      accountState: {
        openPositions: snapshot.campaigns.reduce((sum, row) => sum + Number(row.positionCount || 0), 0),
        // Capture the exact positions approved by the user. A subsequent fill
        // must not silently broaden an account-wide or campaign-wide close.
        tickets: snapshot.campaigns.flatMap((row) => row.positions || [])
          .map((row) => String(row.ticket)).filter(Boolean).sort(),
        floatingPL: snapshot.financial?.floatingPL ?? null,
        currency: snapshot.financial?.currency || 'USD',
      },
    };
    this.proposals.set(proposalId, proposal);
    return {
      proposalId,
      confirmationToken: token,
      clientCommandId,
      action,
      label: rc2?(action==='SET_STOP_ATR'?'DEMO · Tighten existing stops once':'DEMO · Trim selected add-ons only'):action==='SET_EA_SCHEDULE'?(chronos?'DEMO CHRONOS · Apply ':'Apply ')+(scheduleClock==='EASTERN'?'Eastern-time':'broker-time')+' weekly entry schedule':definition.label,
      schedule: action==='SET_EA_SCHEDULE'?{clock:scheduleClock,masks:weeklyMasks,symbol:proposal.symbol,magicNumber:proposal.magicNumber}:null,
      safetyLevel: definition.level,
      scope: definition.scope,
      account: snapshot.account,
      campaign: affected.campaign ? {
        campaignId: affected.campaign.campaignId,
        symbol: affected.campaign.symbol,
        direction: affected.campaign.direction,
        strategyName: affected.campaign.strategyName,
        positionCount: affected.campaign.positionCount,
        averageEntry: affected.campaign.averageEntry,
        currentPrice: affected.campaign.currentPrice,
        stopLoss: affected.campaign.stopLoss,
        takeProfit: affected.campaign.takeProfit,
      } : null,
      position: affected.position || null,
      affectedCount: rc2?body.tickets.length:affected.count,
      holdRequiredMs: proposal.holdRequiredMs,
      expiresAt: proposal.expiresAt,
      currentFloatingPL: proposal.accountState.floatingPL,
      currency: proposal.accountState.currency,
      packet,
      executionNotice: 'Nothing has been sent to MT4 yet. This is a proposal only.',
    };
  }

  payloadFor(proposal, currentSnapshot) {
    const base = {
      source: 'wisdo_world_command_center',
      immediate: true,
      priority: proposal.definition.level >= 3 ? 200 : 150,
      ttlMinutes: 2,
      confirmation: 'confirmed',
      commandId: proposal.clientCommandId,
      clientCommandId: proposal.clientCommandId,
      worldProposalId: proposal.proposalId,
      scope: proposal.definition.scope,
      symbol: proposal.symbol || undefined,
      campaignId: proposal.campaignId || undefined,
    };
    if (proposal.packet) Object.assign(base, proposal.packet, { requestId: proposal.requestId, expiresEpoch: Math.floor(Date.now() / 1000) + 90 });
    if (proposal.action==='SET_EA_SCHEDULE') {base.globals=buildWeeklyScheduleGlobals({symbol:proposal.symbol,magicNumber:proposal.magicNumber,masks:proposal.weeklyMasks,clock:proposal.scheduleClock});base.scheduleFor='BROKER_CLOCK';base.scheduleClock=proposal.scheduleClock;}
    if (proposal.action === 'CLOSE_POSITION') base.ticket = proposal.positionId;
    if (proposal.action === 'CLOSE_CAMPAIGN') base.magicNumber = proposal.magicNumber;
    if (['PAUSE_BOT', 'RESUME_BOT', 'STOP_NEW_ENTRIES', 'RESUME_NEW_ENTRIES'].includes(proposal.action)) {
      const campaign = proposal.campaignId
        ? currentSnapshot.campaigns.find((item) => item.campaignId === proposal.campaignId)
        : null;
      if (campaign?.magicNumber != null) base.magicNumber = campaign.magicNumber;
      if (campaign?.strategyName) base.botName = campaign.strategyName;
    }
    return base;
  }

  async execute(userId, body = {}) {
    this.cleanupProposals();
    const proposalId = clean(body.proposalId, 200);
    const proposal = this.proposals.get(proposalId);
    if (!proposal || String(proposal.userId) !== String(userId)) { const error = new Error('Command proposal expired or not found.'); error.statusCode = 409; error.code = 'proposal_expired'; throw error; }
    if (proposal.usedAt) { const existing = await this.findReceipt(userId, proposal.clientCommandId, proposal.accountId); if (existing) return existing; const error = new Error('Command proposal has already been used.'); error.statusCode = 409; throw error; }
    if (proposal.expiresAtMs <= Date.now()) { this.proposals.delete(proposalId); const error = new Error('Command proposal expired. Review current live state and arm again.'); error.statusCode = 409; throw error; }
    if (hash(clean(body.confirmationToken, 200)) !== proposal.tokenHash) { const error = new Error('Invalid confirmation token.'); error.statusCode = 403; throw error; }
    if (Number(body.heldForMs || 0) < proposal.holdRequiredMs) { const error = new Error(`Hold confirmation for at least ${proposal.holdRequiredMs}ms.`); error.statusCode = 409; error.code = 'hold_required'; throw error; }

    const current = await this.state(userId, { accountId: proposal.accountId });
    const capability = current.capabilities[proposal.action];
    if (!capability?.available) { const error = new Error(capability?.reason || 'Command link is no longer ready.'); error.statusCode = 409; error.code = 'revalidation_failed'; throw error; }
    const currentAffected = this.affectedFor(current, proposal.action, { campaignId: proposal.campaignId, positionId: proposal.positionId, symbol: proposal.symbol });
    if (['CLOSE_ALL','CLOSE_PROFIT','CLOSE_CAMPAIGN'].includes(proposal.action)) {
      const currentTickets = current.campaigns.flatMap((row) => row.positions || [])
        .map((row) => String(row.ticket)).filter(Boolean).sort();
      if (JSON.stringify(currentTickets) !== JSON.stringify(proposal.accountState.tickets)) {
        const error = new Error('Open positions changed after the command preview. Review and confirm the updated account state.');
        error.statusCode = 409;
        error.code = 'position_set_changed';
        throw error;
      }
    }
    if (proposal.action === 'CLOSE_POSITION' && !currentAffected.position) { const error = new Error('Position already closed or changed before confirmation. Refresh Command Core.'); error.statusCode = 409; throw error; }
    if (proposal.action === 'CLOSE_CAMPAIGN' && (!currentAffected.campaign || currentAffected.campaign.magicNumber == null || String(currentAffected.campaign.magicNumber) !== String(proposal.magicNumber))) { const error = new Error('Campaign targeting changed before confirmation. Review the live campaign again.'); error.statusCode = 409; throw error; }

    if(proposal.receiverVersion===6101){
      const c=current.campaignControl;
      if(c?.managerOpsVersion!==6101||current.account?.demoVerified!==true||String(c.symbol)!==String(proposal.packet?.symbol)||Number(c.magic)!==Number(proposal.packet?.magicNumber))throw Object.assign(new Error('RC2 demo receiver changed after preview.'),{statusCode:409});
    } else if(proposal.packet&&current.campaignControl?.managerOpsVersion===6101)throw Object.assign(new Error('Receiver changed to RC2 after preview.'),{statusCode:409});
    if (proposal.packet) campaignPacket(proposal.action, { ...proposal.packet, tickets: proposal.packet.tickets.split(',').filter(Boolean) }, current);
    if(proposal.action==='SET_EA_SCHEDULE'&&(proposal.scheduleReceiverVersion===6101||current.campaignControl?.managerOpsVersion===6101)){
      if(proposal.scheduleReceiverVersion!==6101||current.campaignControl?.managerOpsVersion!==6101||current.account?.demoVerified!==true||current.campaignControl?.scheduleVersion!==2)throw Object.assign(new Error('RC3 demo schedule receiver changed after preview.'),{statusCode:409});
    }
    if (proposal.action==='SET_EA_SCHEDULE' && (String(current.campaignControl?.symbol)!==String(proposal.symbol)||Number(current.campaignControl?.magic)!==Number(proposal.magicNumber)||!supportsScheduleClock(current.campaignControl,proposal.scheduleClock))) {const error=new Error('Bound schedule receiver changed before confirmation.');error.statusCode=409;throw error;}
    if (proposal.inFlight) { const error = new Error('Command is already being queued.'); error.statusCode = 409; throw error; }
    proposal.inFlight = true;
    const payload = this.payloadFor(proposal, current);
    let record;
    try { record = await this.mt4CommandService.queueCommandForAccount(String(userId), proposal.accountId, proposal.definition.command, payload); }
    catch (error) { proposal.inFlight = false; throw error; }
    proposal.usedAt = nowIso();
    if (this.eventEngine?.publish) {
      this.eventEngine.publish('command.requested', { userId: String(userId) }, {
        eventId: `world-command:${record.id}`,
        detail: { commandId: record.id, action: proposal.action, accountId: proposal.accountId, campaignId: proposal.campaignId, status: record.status },
      });
    }
    return safeReceipt(record);
  }

  async loadRecords() {
    const state = await this.mt4CommandService.load({ cloneResult: true, includeIndexes: false });
    return Array.isArray(state.commandQueue) ? state.commandQueue : [];
  }

  async findReceipt(userId, clientCommandId, accountId = '') {
    const records = await this.loadRecords();
    const row = records.find((record) => String(record.userId) === String(userId)
      && (!accountId || String(record.accountId || '') === String(accountId))
      && (String(record.payload?.clientCommandId || record.payload?.commandId || '') === String(clientCommandId) || String(record.id || '') === String(clientCommandId)));
    return row ? safeReceipt(row) : null;
  }

  async receipts(userId, { accountId = '', limit = 40 } = {}) {
    const records = await this.loadRecords();
    return records
      .filter((record) => String(record.userId) === String(userId) && (!accountId || String(record.accountId || '') === String(accountId)))
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .slice(0, Math.max(1, Math.min(100, Number(limit) || 40)))
      .map(safeReceipt);
  }

  async receiptById(userId, commandId) {
    const records = await this.loadRecords();
    const row = records.find((record) => String(record.userId) === String(userId) && String(record.id || '') === String(commandId));
    return row ? safeReceipt(row) : null;
  }
}

export { COMMAND_DEFINITIONS as WORLD_COMMAND_DEFINITIONS, NOT_CONNECTED as WORLD_COMMAND_NOT_CONNECTED };
