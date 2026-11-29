import { createWorldCommandRuntime } from './command-runtime.js?v=20261129-ascension';
import { createWisdoTimeEngine } from './wisdo-time-engine.js';
import { createWisdoWeeklyScheduleEditor } from './wisdo-weekly-schedule-editor.js';
import { mountEaPowerDock } from '../../../js/ea-power-dock.js';
import { createLiveTargetTracker } from './live-target-tracker.js';

const esc=(value='')=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
const finite=(value,fallback=0)=>Number.isFinite(Number(value))?Number(value):fallback;
const money=(value,currency='USD')=>{try{return new Intl.NumberFormat(undefined,{style:'currency',currency,maximumFractionDigits:2}).format(finite(value));}catch{return `$${finite(value).toFixed(2)}`;}};
const pct=(value)=>`${(finite(value)*100).toFixed(0)}%`;

export const INTENT_OS_CAPABILITIES=Object.freeze([
  'SET_STOP_ATR','SET_TRAIL_ATR','TRIM_CAMPAIGN','ADD_IF_VALID',
  'WIDEN_EXISTING_STOPS','CLEAR_RUNTIME_OVERRIDES','COUNTER_IF_VALID',
]);

function ensureStyles(){
  const href='/app/world/command/wisdo-live-manager-v15.css?v=20261129-ascension';
  let link=document.querySelector('link[data-wisdo-live-manager-v15]');
  if(!link){link=document.createElement('link');link.rel='stylesheet';link.dataset.wisdoLiveManagerV15='1';document.head.appendChild(link);}
  link.href=href;
  let aether=document.querySelector('link[data-wisdo-aether-prism]');
  if(!aether){aether=document.createElement('link');aether.rel='stylesheet';aether.dataset.wisdoAetherPrism='1';document.head.appendChild(aether);}
  aether.href='/app/world/command/aether-prism-v1.css?v=20261129-ascension';
}

function markup(){
  return `<section id="wisdoCommandOverlay" class="wisdo-command-overlay" hidden aria-label="WISDO Live Manager">
    <div class="lm-shell lm-ascension" data-manager-version="18">
      <header class="lm-top">
        <div class="lm-brand"><span>CONNECT · COPY · CONTROL</span><strong>WISDO <b>LIVE MANAGER</b></strong></div>
        <div class="lm-scope">
          <div><span>ACCOUNT</span><strong id="lmScopeAccount">—</strong></div>
          <div><span>SYMBOL</span><strong id="lmScopeSymbol">—</strong></div>
          <div><span>CAMPAIGN</span><strong id="lmScopeCampaign">—</strong></div>
          <div><span>EA LINK</span><strong id="lmScopeLink">—</strong></div>
        </div>
        <button id="lmClose" class="lm-close" type="button">EXIT</button>
      </header>

      <nav class="lm-section-nav" aria-label="Command Center sections"><a href="#apExperience">PRISM chamber</a><a href="#lmOperations">Operations</a><a href="#lmCampaignProgress">Campaign</a><a href="#lmProtection">Protection</a><a href="#lmWeeklyEditor">Schedule</a><a href="#lmPowerDock">Power dock</a><a href="#lmPositions">Positions</a><a href="#lmAccountPanel">Account & receipts</a><a href="/app/campaign-academy" target="_blank" rel="noopener noreferrer">Academy ↗</a></nav>
      <section class="ap-experience" id="apExperience" data-mode="sentinel" aria-label="WISDO AETHER PRISM living intelligence">
        <header class="ap-head">
          <div><strong>WISDO</strong><span>AETHER PRISM · LIVING COMMAND INTELLIGENCE</span></div>
          <div class="ap-live" id="apLive" data-online="false"><i aria-hidden="true"></i><span id="apLinkText">AWAITING EA LINK</span></div>
        </header>
        <div class="ap-stage">
          <section class="ap-panel ap-core" aria-label="Original campaign telemetry">
            <span class="ap-panel-eyebrow">ORIGINAL POSITIONS</span><h2>CORE CAMPAIGN</h2>
            <div class="ap-data-row"><span>Floating P/L</span><strong id="apCoreFloating">—</strong></div>
            <div class="ap-data-row"><span>Open positions</span><strong id="apCorePositions">—</strong></div>
            <div class="ap-data-row"><span>Margin level</span><strong id="apCoreMargin">—</strong></div>
          </section>
          <div class="ap-figure" role="img" aria-label="WISDO, a bronze and obsidian holographic intelligence transforming into rainbow crystalline energy">
            <div class="ap-orbit" aria-hidden="true"></div><div class="ap-ascension-halo" aria-hidden="true"></div><div class="ap-ascension-shield" aria-hidden="true"></div><div class="ap-ascension-scan" aria-hidden="true"></div><div class="ap-ascension-platform" aria-hidden="true"></div>
            <img class="ap-character" src="/app/world/command/aether-prism-character-v1.png" alt="" loading="eager" decoding="async">
            <div class="ap-modes" aria-label="Current character form"><span id="apModeSentinel" aria-current="true">SENTINEL</span><span id="apModePrism" aria-current="false">PRISM</span><span id="apModeGuardian" aria-current="false">GUARDIAN</span></div>
          </div>
          <section class="ap-panel ap-recovery" aria-label="PRISM recovery telemetry">
            <span class="ap-panel-eyebrow">INDEPENDENT RECOVERY</span><h2>PRISM RECOVERY</h2>
            <div class="ap-data-row"><span>Recovery Bank · net realized</span><strong class="ap-gold" id="apRecoveryBank">—</strong></div>
            <div class="ap-data-row"><span>Verified cycles</span><strong id="apRecoveryCycles">—</strong></div>
            <div class="ap-data-row"><span>Next add price</span><strong id="apRecoveryTrigger">—</strong></div>
          </section>
        </div>
        <footer class="ap-footer">
          <a class="ap-academy-link" href="/app/campaign-academy" target="_blank" rel="noopener noreferrer"><span>PRISM · READ-ONLY MENTOR</span><strong>Open Campaign Academy ↗</strong><small>Train tracks · Trade memory · ATLAS Gold</small></a>
          <button id="apDrawdownAdd" class="ap-drawdown" type="button" data-prism-ready="false" aria-disabled="true" title="PRISM EA receiver not verified; select to view diagnostics">DRAWDOWN ADD</button>
          <div class="ap-prism-status" role="status" aria-live="polite"><b id="apPrismState">PRISM RECEIVER NOT VERIFIED</b> · <span id="apCharacterMood">SENTINEL · OBSERVING</span></div>
          <div class="ap-footnote" id="apRecoveryNotice">Core and PRISM results stay separate. Trading requests require verified EA receiver capability and acknowledgement.</div>
        </footer>
      </section>

      <div class="lm-grid">
        <main class="lm-main">
          <section class="lm-card lm-command-card" id="lmOperations">
            <div class="lm-command-title">
              <div><span class="lm-label">VOICE + TEXT → VERIFIED EA COMMANDS</span><h1>Tell WISDO what to do.</h1><p>Guardian present · authenticated bot controls · every change needs a verifiable terminal receipt.</p></div>
              <span id="lmLinkPill" class="lm-link-pill bad">LINK CHECKING</span>
            </div>
            <form id="lmComposer" class="lm-composer">
              <input id="lmIntentInput" autocomplete="off" placeholder="Example: tighten the trailer a little" aria-label="WISDO trading command">
              <button class="lm-send" type="submit">SEND TO WISDO</button>
            </form>
            <div id="lmIntentState" class="lm-intent">Waiting for live account state.</div>
            <div class="lm-examples" aria-label="Command examples">
              <button class="lm-example" type="button" data-example="tighten the trailer a little">TIGHTEN TRAILER</button>
              <button class="lm-example" type="button" data-example="move stop losses to 1.6 ATR">STOP 1.6 ATR</button>
              <button class="lm-example" type="button" data-example="trim half of the campaign">TRIM HALF</button>
              <button class="lm-example" type="button" data-example="add another position now">ADD IF VALID</button>
              <button class="lm-btn" type="button" data-manual-add="one">ADD ONE NOW<span>Request one SONIC entry · normal risk checks</span></button>
              <button class="lm-example" type="button" data-example="intentionally widen my existing stop losses to 2 ATR">WIDEN STOPS</button>
              <button class="lm-example" type="button" data-example="return stops to normal EA management">RETURN TO EA</button>
            </div>
            <div class="lm-operation-heading"><span>01 / TERMINAL &amp; CAMPAIGN</span><b id="lmCapabilityCount">Waiting for capabilities</b></div>
            <div class="lm-quick">
              <button class="lm-btn" type="button" data-live-action="PAUSE_BOT">PAUSE TERMINAL<span>Block new EA entries</span></button>
              <button class="lm-btn good" type="button" data-live-action="RESUME_BOT">RESUME TERMINAL<span>Other entry gates still apply</span></button>
              <button class="lm-btn" type="button" data-live-action="STOP_NEW_ENTRIES">STOP ENTRIES<span>Manage current trades only</span></button>
              <button class="lm-btn good" type="button" data-live-action="RESUME_NEW_ENTRIES">ALLOW ENTRIES<span>Reopen entry gate</span></button>
              <button class="lm-btn" type="button" data-manager-action="SET_TRAIL_ATR" data-delta="-0.25">TIGHTEN TRAIL<span>−0.25 ATR</span></button>
              <button class="lm-btn" type="button" data-manager-action="SET_STOP_ATR" data-stop="1.6" id="lmRC2Stop" hidden disabled>TIGHTEN SL ONCE<span>DEMO · 1.6 ATR · never widen</span></button>
              <button class="lm-btn" type="button" data-manager-action="TRIM_CAMPAIGN" data-trim="50">TRIM 50%<span>Current campaign</span></button>
              <button class="lm-btn danger" type="button" data-live-action="CLOSE_CAMPAIGN">CLOSE CAMPAIGN<span>Hold confirmation</span></button>
              <button class="lm-btn danger" type="button" data-live-action="EMERGENCY_STOP">EMERGENCY STOP<span>Hold confirmation</span></button>
            </div>
            <p class="lm-intent warn" id="lmManagerCapabilityNotice" role="status">Checking whether this EA can modify broker stops, trails, and trims.</p>
            <details class="lm-receiver-diagnostics" id="lmReceiverDiagnosticPanel" open>
              <summary>Receiver readiness &amp; compatibility</summary>
              <div id="lmReceiverDiagnostics" aria-live="polite">Waiting for account telemetry.</div>
            </details>
          </section>

          <section class="lm-card" id="lmCampaignProgress">
            <div class="lm-card-head"><div><span class="lm-label">02 / CAMPAIGN</span><h2>Live Progress</h2></div><small id="lmCampaignStatus">STANDBY</small></div>
            <div class="lm-metrics">
              <div class="lm-metric"><small>FLOATING P/L</small><strong id="lmFloating">—</strong></div>
              <div class="lm-metric"><small>POSITIONS</small><strong id="lmPositionsCount">0</strong></div>
              <div class="lm-metric"><small>CAMPAIGN BASE</small><strong id="lmCampaignBase">—</strong></div>
              <div class="lm-metric"><small>NEXT TARGET</small><strong id="lmTargetEquity">—</strong></div>
            </div>
            <div class="lm-progress-showcase"><div class="lm-progress"><i id="lmProgressBar"></i><span class="lm-progress-glint"></span></div><div class="lm-progress-stats"><b id="lmProgressPercent">—</b><span id="lmProgressCaption">Awaiting verified account target</span></div></div>
            <div class="lm-victory-line" id="lmVictoryLine" aria-live="polite">Every favorable movement counts only when HIGHTOWER reports it.</div>
          </section>

          <section class="lm-card" id="lmProtection">
            <div class="lm-card-head"><div><span class="lm-label">03 / RUNTIME CONTROL</span><h2>Protection & Market Sense</h2></div><small id="lmRuntimeScope">EA INPUTS</small></div>
            <div class="lm-risk-grid">
              <div class="lm-data"><small>STOP ATR</small><b id="lmStopAtr">—</b></div>
              <div class="lm-data"><small>TRAIL START</small><b id="lmTrailStart">—</b></div>
              <div class="lm-data"><small>TRAIL DISTANCE</small><b id="lmTrailDistance">—</b></div>
              <div class="lm-data"><small>TRAIL STEP</small><b id="lmTrailStep">—</b></div>
            </div>
            <div class="lm-sense-grid" style="margin-top:8px">
              <div class="lm-data"><small>DIRECTION</small><b id="lmDirection">—</b></div>
              <div class="lm-data"><small>SESSION</small><b id="lmSession">—</b></div>
              <div class="lm-data"><small>ENTRY GATE</small><b id="lmEntryGate">—</b></div>
              <div class="lm-data"><small>CONTINUE / REVERSE</small><b id="lmProbability">—</b></div>
            </div>
          </section>

          <section class="lm-card lm-time-host" id="lmTimeHost"></section>
          <section class="lm-card lm-weekly-editor" id="lmWeeklyEditor"></section>
          <section id="lmTargetTracker"></section>
          <section class="lm-card" id="lmChainControls"><div class="lm-card-head"><div><span class="lm-label">V13 BEHAVIOR CONTROL</span><h2>Sonic Staircase</h2></div><small id="lmChainTruth">RECEIVER CHECK</small></div><p>Current campaign entry triggers a bounded series of waves. Demo verification required. No new EA signal gate.</p><div class="lm-risk-grid"><label>Waves<input id="lmChainWaves" type="number" value="3" min="1" max="4" step="1"></label><label>Trades / wave<input id="lmChainPerWave" type="number" value="2" min="1" max="10" step="1"></label><label>Favorable spacing (broker pips)<input id="lmChainSpacing" type="number" value="5" min="1" max="50" step="0.5"></label></div><div class="lm-quick"><button type="button" data-chain-action="CHAIN_ARM" disabled>ARM CHAIN</button><button type="button" data-chain-action="CHAIN_PAUSE" disabled>PAUSE CHAIN</button><button type="button" data-chain-action="CHAIN_RESUME" disabled>RESUME CHAIN</button><button type="button" data-chain-action="CHAIN_CANCEL" disabled>CANCEL CHAIN</button></div><p id="lmChainProgress">Waiting for verified V13 EA telemetry.</p></section>
          <section id="lmPowerDock"></section>

          <section class="lm-card" id="lmPositions">
            <div class="lm-card-head"><div><span class="lm-label">04 / BROKER TRUTH</span><h2>Open Positions</h2></div><small id="lmPositionSummary">NO OPEN POSITIONS</small></div>
            <div class="lm-table-wrap"><table class="lm-table"><thead><tr><th>TICKET</th><th>SIDE</th><th>LOTS</th><th>ENTRY</th><th>NOW</th><th>SL</th><th>TP</th><th>P/L</th></tr></thead><tbody id="lmPositionRows"><tr><td colspan="8">Waiting for Reporter.</td></tr></tbody></table></div>
          </section>
        </main>

        <aside class="lm-side">
          <section class="lm-card" id="lmAccountPanel">
            <div class="lm-card-head"><div><span class="lm-label">05 / BOUND ACCOUNT</span><h3>Account & Campaign</h3></div></div>
            <select id="lmAccountSelect" class="lm-account-select" aria-label="Trading account"></select>
            <div id="lmCampaigns" class="lm-campaigns"></div>
          </section>

          <section class="lm-voice-note">
            <strong>ONE INTENT OS · VOICE + WEB + REPORTER</strong>
            <p>Speak from your enrolled WISDO voice device or type naturally here. Both surfaces use the same server-side intent compiler, standing-behavior fabric, command bus and HIGHTOWER truth loop.</p>
          </section>

          <section class="lm-card">
            <div class="lm-card-head"><div><span class="lm-label">STANDING INTENTIONS</span><h3>What WISDO Is Carrying For You</h3></div><small id="lmIntentionsStatus">SYNCING</small></div>
            <div id="lmIntentions" class="lm-intentions"><div class="lm-intention empty">No standing intentions loaded.</div></div>
          </section>

          <section class="lm-card">
            <div class="lm-card-head"><div><span class="lm-label">EA TRUTH LOOP</span><h3>Last Verified Receipt</h3></div></div>
            <div id="lmReceipt" class="lm-receipt">No command sent.</div>
          </section>

          <section class="lm-card">
            <div class="lm-card-head"><div><span class="lm-label">CONNECTION</span><h3>Execution Health</h3></div></div>
            <div class="lm-sense-grid">
              <div class="lm-data"><small>REPORTER</small><b id="lmReporter">—</b></div>
              <div class="lm-data"><small>TERMINAL</small><b id="lmTerminal">—</b></div>
              <div class="lm-data"><small>AUTOTRADING</small><b id="lmExpert">—</b></div>
              <div class="lm-data"><small>BOT</small><b id="lmBot">—</b></div>
            </div>
          </section>
        </aside>
      </div>
    </div>

    <section id="lmProposal" class="lm-proposal" hidden>
      <span>CONFIRM LIVE COMMAND · MT4 RECEIPT REQUIRED</span>
      <h2 id="lmProposalTitle">—</h2>
      <p id="lmProposalScope">—</p>
      <p id="lmProposalEffect">Server and EA state will be revalidated before execution.</p>
      <div class="lm-proposal-actions">
        <button id="lmHold" class="lm-hold" type="button"><i></i><span>HOLD TO CONFIRM</span></button>
        <button id="lmCancel" class="lm-close" type="button">CANCEL</button>
      </div>
    </section>
  </section>`;
}

function appendLaunchButton(){
  const nav=document.querySelector('.top-actions');
  if(!nav||document.getElementById('wisdoCommandLaunch'))return;
  const button=document.createElement('button');
  button.id='wisdoCommandLaunch';
  button.className='chip wisdo-command-launch';
  button.textContent='Live Manager';
  nav.prepend(button);
}

export function startCampaignCommandCenter({initialAccountId=''}={}){
  ensureStyles();
  document.getElementById('wisdoCommandOverlay')?.remove();
  document.body.insertAdjacentHTML('beforeend',markup());
  appendLaunchButton();

  const overlay=document.getElementById('wisdoCommandOverlay');
  const q=(id)=>overlay.querySelector(id);
  let commandState=null;
  let selectedCampaignId=null;
  let latestReceipt=null;
  let proposal=null;
  let holdStart=0;
  let holdTimer=0;
  let opened=false;
  let intentSessionId=sessionStorage.getItem('wisdo.intentSessionId')||'';
  let intentionsRefreshAt=0;
  const announced=new Set();

  const activeCampaign=()=>commandState?.campaigns?.find((row)=>String(row.campaignId)===String(selectedCampaignId))||commandState?.campaigns?.[0]||null;
  const selectedAccount=()=>commandState?.account||null;
  const capability=(action)=>commandState?.capabilities?.[action]||null;

  let lastIntentMessage='';
  const setIntent=(text,tone='')=>{
    lastIntentMessage=text;
    const el=q('#lmIntentState');
    if(!el)return;
    el.textContent=text;
    el.className=`lm-intent ${tone}`.trim();
  };

  function announceReceipt(receipt){
    const status=String(receipt?.status||'').toLowerCase();
    if(!['completed','failed'].includes(status)||!receipt?.commandId||announced.has(receipt.commandId))return;
    announced.add(receipt.commandId);
    const deliveredOnly=status==='completed'&&receipt.deliveryOnly;
    const detail=String(receipt?.result?.message||receipt?.error||receipt?.command||'Trading command').trim();
    try{
      if('speechSynthesis'in window&&localStorage.getItem('wisdo.commandVoiceAlerts')!=='off'){
        const utterance=new SpeechSynthesisUtterance(status==='completed'?`WISDO. ${deliveredOnly?'Reporter delivery confirmed; EA enforcement not yet verified.':'Command executed.'} ${detail}`:`WISDO. Command failed. ${detail}`);
        utterance.rate=.92;utterance.pitch=.92;window.speechSynthesis.speak(utterance);
      }
    }catch{}
    try{
      if('Notification'in window&&Notification.permission==='granted'&&navigator.serviceWorker?.ready){
        navigator.serviceWorker.ready.then((registration)=>registration.showNotification(status==='completed'?(deliveredOnly?'WISDO · REPORTER DELIVERY':'WISDO · COMMAND EXECUTED'):'WISDO · COMMAND FAILED',{body:detail.slice(0,220),tag:`wisdo-command-${receipt.commandId}`,renotify:true,data:{commandId:receipt.commandId,status}})).catch(()=>{});
      }
    }catch{}
  }

  function renderReceipt(){
    const el=q('#lmReceipt');
    if(!el)return;
    const r=latestReceipt;
    if(!r){el.className='lm-receipt';el.textContent='No command sent.';return;}
    const status=String(r.status||'pending').toLowerCase();
    const control=commandState?.campaignControl;
    const requestId=Number(r.eaRequestId);
    const acknowledged=(r.deliveryOnly && Number.isSafeInteger(requestId) && requestId>0 && control?.live)
      ? control.acknowledgements?.find(a=>Number(a.id)===requestId)
        || (Number(control.ackId)===requestId?{status:Number(control.ackStatus)}:null)
      : null;
    const code=acknowledged?Number(acknowledged.status):null;
    const rejected=code!==null&&code<0;
    const transportOnly=r.deliveryOnly&&status==='completed'&&!acknowledged;
    const commandResult=String(rejected?'EA REJECTED THE INSTRUCTION · status '+code:
      acknowledged?'EA ACKNOWLEDGED · status '+code+(code===5?' · armed, not evidence of filled orders':'')+'. Inspect broker position changes before claiming execution.':
      transportOnly?'Reporter delivery recorded. Awaiting EA acknowledgement; broker execution not verified.':
      r.result?.message||r.error||'Waiting for HIGHTOWER acknowledgement.');
    const shownStatus=rejected?'EA REJECTED':acknowledged?'EA ACKNOWLEDGED':transportOnly?'DELIVERED ONLY':status.toUpperCase();
    el.className=`lm-receipt ${rejected||status==='failed'?'fail':status==='completed'&&!r.deliveryOnly?'ok':'pending'}`;
    el.innerHTML=`<strong>${esc(shownStatus)}</strong><br>${esc(r.command||'COMMAND')}<br><span>${esc(commandResult)}</span>${r.commandId?`<br><small>ID ${esc(r.commandId)}</small>`:''}`;
  }

  function renderState(){
    if(!commandState)return;
    const account=selectedAccount();
    const campaign=activeCampaign();
    const control=commandState.campaignControl||null;
    const health=commandState.executionHealth||{};
    const currency=commandState.financial?.currency||'USD';
    // Reconcile latest campaign Reporter receipt against authoritative EA acknowledgements.
    if(latestReceipt?.deliveryOnly)renderReceipt();

    q('#lmScopeAccount').textContent=account?.accountNumberMasked||account?.nickname||'SELECT ACCOUNT';
    q('#lmScopeSymbol').textContent=campaign?.symbol||control?.symbol||'—';
    q('#lmScopeCampaign').textContent=campaign?.strategyName||campaign?.campaignId|| (control?.live?`EA ${Math.trunc(finite(control.campaignId))}`:'—');
    const receiverReady=Boolean(health.commandLinkReady&&control?.live);
    q('#lmScopeLink').textContent=receiverReady?'EA RECEIVER LIVE':health.commandLinkReady?'REPORTER ONLY':'NOT READY';
    q('#lmLinkPill').textContent=receiverReady?'EA RECEIVER LIVE':health.commandLinkReady?'REPORTER ONLY':'LINK NOT READY';
    q('#lmLinkPill').className=`lm-link-pill ${receiverReady?'live':'bad'}`;
    // Preserve the last command status. Connection health has its own link pill and diagnostics.
    if(!lastIntentMessage) setIntent(receiverReady?'Receiver reachable. Manager controls require the compatible EA version and verified broker receipts.':health.commandLinkReady?'Reporter online; EA receiver not verified.':'Reporter/terminal link not ready.',receiverReady?'live':'error');

    const accounts=commandState.accounts||[];
    q('#lmAccountSelect').innerHTML=accounts.map((row)=>`<option value="${esc(row.accountId)}" ${String(row.accountId)===String(account?.accountId)?'selected':''}>${esc(row.nickname||row.accountId)}${row.mt4Login?` · MT4 ${esc(row.mt4Login)}`:''}</option>`).join('');
    const campaigns=commandState.campaigns||[];
    q('#lmCampaigns').innerHTML=campaigns.length?campaigns.map((row)=>`<button type="button" class="lm-campaign ${String(row.campaignId)===String(campaign?.campaignId)?'active':''}" data-campaign-id="${esc(row.campaignId)}">${esc(row.symbol)} · ${esc(row.direction)} · ${row.positionCount||0}</button>`).join(''):'<small>No active campaigns.</small>';

    const progress=control?.progress||{};
    const base=finite(progress.campaignBase);
    const realized=finite(progress.realized);
    const floating=finite(progress.floating,campaign?.floatingMoney||0);
    const target=finite(progress.targetEquity);
    const progressRatio=target>base?Math.max(0,Math.min(1,(base+realized+floating-base)/(target-base))):0;
    q('#lmFloating').textContent=money(campaign?.floatingMoney??commandState.financial?.floatingPL??floating,currency);
    q('#lmFloating').className=finite(campaign?.floatingMoney??floating)>=0?'lm-profit':'lm-loss';
    q('#lmPositionsCount').textContent=String(campaign?.positionCount||0);
    q('#lmCampaignBase').textContent=base>0?money(base,currency):'—';
    q('#lmTargetEquity').textContent=target>0?money(target,currency):'—';
    q('#lmProgressBar').style.width=`${(progressRatio*100).toFixed(1)}%`;
    q('#lmProgressPercent').textContent=target>base?`${(progressRatio*100).toFixed(1)}%`:'NO TARGET';
    q('#lmProgressCaption').textContent=target>base?`${money(Math.max(0,base+realized+floating),currency)} tracked toward ${money(target,currency)}`:'Set a verified campaign target to activate progress';
    q('#lmVictoryLine').textContent=control?.live?`✦ ${realized>=0?'Realized gains':'Realized result'} ${money(realized,currency)} · Floating ${money(floating,currency)} · ${control.paused?'CAMPAIGN PAUSED':'LIVE'} `:'Guardian waiting for EA campaign telemetry.';
    const equityNow=(commandState.financial?.equity??account?.equity??account?.currentEquity)==null?NaN:Number(commandState.financial?.equity??account?.equity??account?.currentEquity);
    const stressRatio=base>0?Math.abs(Math.min(floating,0))/base:0;
    const balanceNow=Number(commandState.financial?.balance);
    const healthDrawdown=Number.isFinite(balanceNow)&&balanceNow>0&&Number.isFinite(equityNow)?Math.max(0,(balanceNow-equityNow)/balanceNow):0;
    const marginLevel=Number(commandState.financial?.marginLevel);
    const marginStress=Number.isFinite(marginLevel)&&marginLevel>0&&marginLevel<125;
    const recentWin=Array.isArray(commandState.victoryEvents)&&commandState.victoryEvents.some(event=>{
      const t=Date.parse(event.closeTime||'');return Number.isFinite(t)&&Date.now()-t>=0&&Date.now()-t<90000&&Number(event.profit)>0;
    });
    const guardianMood=!receiverReady?'standby':Number.isFinite(equityNow)&&equityNow<=0?'drained':control?.paused?'resting':healthDrawdown>=0.12||marginStress||stressRatio>=0.08?'sick':floating<0?'protecting':recentWin?'celebrating':'watching';
    // The PRISM contract is intentionally separate from campaign P/L. Never
    // attribute normal campaign gains to recovery or infer EA execution from UI state.
    const prism=control?.prismRecovery||commandState.prismRecovery||null;
    const prismVerified=receiverReady&&prism?.receiverReady===true&&prism?.reported===true;
    const prismReady=prismVerified&&capability('PRISM_CONTINUOUS_ADD')?.available===true;
    const prismActive=prismVerified&&prism?.active===true;
    const mode=healthDrawdown>=0.12||marginStress||stressRatio>=0.08?'guardian':prismActive?'prism':'sentinel';
    const stage=q('#apExperience');stage.dataset.mode=receiverReady?mode:'sentinel';stage.dataset.mood=guardianMood;stage.dataset.link=receiverReady?'live':'offline';
    for(const [name,id] of [['sentinel','#apModeSentinel'],['prism','#apModePrism'],['guardian','#apModeGuardian']])q(id).setAttribute('aria-current',String(name===(receiverReady?mode:'sentinel')));
    q('#apCharacterMood').textContent=({drained:'ENERGY DEPLETED',standby:'AWAITING CONNECTION',resting:'OBSERVING · PAUSED',sick:'GUARDIAN · DRAWDOWN',protecting:'GUARDIAN · MONITORING',celebrating:'SENTINEL · CELEBRATING',watching:'SENTINEL · OBSERVING'})[guardianMood];
    q('#apLive').dataset.online=String(receiverReady);q('#apLinkText').textContent=receiverReady?'EA RECEIVER LIVE':'EA LINK UNVERIFIED';
    q('#apCoreFloating').textContent=money(campaign?.floatingMoney??commandState.financial?.floatingPL??floating,currency);
    q('#apCoreFloating').className=finite(campaign?.floatingMoney??floating)>=0?'ap-positive':'ap-negative';
    q('#apCorePositions').textContent=campaign?String(campaign.positionCount||0):'—';
    q('#apCoreMargin').textContent=Number.isFinite(marginLevel)&&marginLevel>0?`${marginLevel.toFixed(0)}%`:'—';
    const hasPrismNumber=(value)=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value));
    q('#apRecoveryBank').textContent=prismVerified&&hasPrismNumber(prism.netRealized)?money(prism.netRealized,currency):'—';
    q('#apRecoveryCycles').textContent=prismVerified&&Number.isInteger(Number(prism.cyclesCompleted))&&prism.cyclesCompleted!=null?String(prism.cyclesCompleted):'—';
    q('#apRecoveryTrigger').textContent=prismVerified&&hasPrismNumber(prism.nextAddPrice)?Number(prism.nextAddPrice).toFixed(2):'—';
    q('#apPrismState').textContent=prismActive?'PRISM CONTINUOUS · ACTIVE':prismReady?'PRISM RECEIVER · READY':'PRISM RECEIVER NOT VERIFIED';
    q('#apRecoveryNotice').textContent=prismActive?'PRISM reporting active. Recovery Bank reflects realized net results only; core exposure remains at risk.':prismReady?'PRISM receiver ready. Confirm the action through the verified EA command path.':'Awaiting separate PRISM EA telemetry. Drawdown Add will not silently submit a normal campaign order.';
    const drawdown=q('#apDrawdownAdd');drawdown.dataset.prismReady=String(prismReady);drawdown.setAttribute('aria-disabled',String(!prismReady));drawdown.title=prismReady?'Request PRISM addition through verified EA proposal':'PRISM EA receiver not verified; select for diagnostics';
    const rc2=control?.managerOpsVersion===6101;const stopButton=q('#lmRC2Stop');stopButton.hidden=!rc2;const trimButton=q('[data-trim]');trimButton.querySelector('span').textContent=rc2?'DEMO · add-ons only':'Current campaign';
    const caps=Object.values(commandState.capabilities||{});q('#lmCapabilityCount').textContent=caps.length?caps.filter(c=>c.available===true).length+' / '+caps.length+' advertised ready':'No capabilities reported';
    q('#lmCampaignStatus').textContent=control?.live?(control.paused?'EA LIVE · PAUSED':'EA LIVE'):'CAMPAIGN TELEMETRY STANDBY';

    const runtime=control?.runtime||{};
    q('#lmStopAtr').textContent=Number.isFinite(Number(runtime.stopAtr))?`${Number(runtime.stopAtr).toFixed(2)} ATR`:'—';
    q('#lmTrailStart').textContent=Number.isFinite(Number(runtime.trailStartAtr))?`${Number(runtime.trailStartAtr).toFixed(2)} ATR`:'—';
    q('#lmTrailDistance').textContent=Number.isFinite(Number(runtime.trailDistanceAtr))?`${Number(runtime.trailDistanceAtr).toFixed(2)} ATR`:'—';
    q('#lmTrailStep').textContent=Number.isFinite(Number(runtime.trailStepAtr))?`${Number(runtime.trailStepAtr).toFixed(2)} ATR`:'—';
    q('#lmRuntimeScope').textContent=runtime.overrideMask? (runtime.scope===2?'LIVE OVERRIDE · PERSISTENT':'LIVE OVERRIDE · CAMPAIGN'):'VISIBLE EA INPUTS';
    q('#lmDirection').textContent=control?.direction===1?'BUY':control?.direction===-1?'SELL':campaign?.direction||'—';
    q('#lmSession').textContent=control?.session?.reported?control.session.name:'NOT REPORTED';
    q('#lmEntryGate').textContent=control?.session?.reported?(control.session.entryAllowed?'OPEN':'BLOCKED'):'UNKNOWN';
    q('#lmProbability').textContent=control?.marketSense?`${pct(control.marketSense.continuationProbability)} / ${pct(control.marketSense.reversalProbability)}`:'—';

    q('#lmReporter').textContent=health.reporter||'DISCONNECTED';
    q('#lmTerminal').textContent=health.terminalConnected===true?'CONNECTED':health.terminalConnected===false?'OFFLINE':'UNKNOWN';
    q('#lmExpert').textContent=health.expertEnabled===true?'ON':health.expertEnabled===false?'OFF':'UNKNOWN';
    q('#lmBot').textContent=commandState.bot?.name? `${commandState.bot.name}${commandState.bot.version?` · v${commandState.bot.version}`:''}`:'NOT REPORTED';

    const positions=campaign?.positions||[];
    q('#lmPositionSummary').textContent=positions.length?`${positions.length} OPEN · ${finite(campaign.totalLots).toFixed(2)} LOTS`:'NO OPEN POSITIONS';
    q('#lmPositionRows').innerHTML=positions.length?positions.map((p)=>{
      const pl=finite(p.floatingMoney);
      return `<tr><td>${esc(p.ticket||'—')}</td><td>${esc(p.direction||'—')}</td><td>${finite(p.lots).toFixed(2)}</td><td>${p.entryPrice??'—'}</td><td>${p.currentPrice??'—'}</td><td>${p.stopLoss??'—'}</td><td>${p.takeProfit??'—'}</td><td class="${pl>=0?'lm-profit':'lm-loss'}">${money(pl,currency)}</td></tr>`;
    }).join(''):'<tr><td colspan="8">No open positions in this campaign.</td></tr>';

    overlay.querySelectorAll('[data-live-action]').forEach((button)=>{
      const cap=capability(button.dataset.liveAction);
      button.disabled=cap?cap.available===false:!health.commandLinkReady;
      button.title=cap?.reason||'';
    });
    overlay.querySelectorAll('[data-manager-action]').forEach((button)=>{
      const cap=capability(button.dataset.managerAction);
      button.disabled=cap?cap.available===false:!control?.live;
      button.title=cap?.reason||'';
    });

    timeEngine.setState(commandState,campaign);
    weeklyEditor.setState(commandState,campaign,capability('SET_EA_SCHEDULE'));
    const reportedEquity=(commandState.financial?.equity??account?.equity??account?.currentEquity)==null?NaN:Number(commandState.financial?.equity??account?.equity??account?.currentEquity);
    targetTracker.setState({accountId:account?.accountId,equity:Number.isFinite(reportedEquity)?reportedEquity:null});
    powerDock.update({positions:(commandState.campaigns||[]).flatMap(x=>x.positions||[]),live:receiverReady,capabilities:commandState.capabilities||{}});
    const bc=commandState.campaignControl||{};
    q('#lmChainTruth').textContent=bc.behaviorVersion===13&&bc.behaviorEnabled?'V13 ENABLED':'RECEIVER NOT VERIFIED';
    q('#lmChainProgress').textContent=bc.behaviorVersion===13?(bc.behaviorActive?'ACTIVE':'IDLE')+' · Wave '+(bc.behaviorWave||0)+'/'+(bc.behaviorWaveCount||0)+' · Filled '+(bc.behaviorFilled||0)+(bc.behaviorPaused?' · PAUSED':''):'Install compiled V13 EA and updated Reporter to unlock chain commands.';
    overlay.querySelectorAll('[data-chain-action]').forEach(button=>{const cap=capability(button.dataset.chainAction);button.disabled=cap?.available!==true;button.title=cap?.reason||'';});
    const diagnostic=q('#lmReceiverDiagnostics');
    if(diagnostic){
      const report=[];
      const chk=(good,label,detail)=>report.push('<div class="lm-diag-row"><span class="'+(good?'lm-diag-good':'lm-diag-bad')+'">'+(good?'● READY':'● CHECK')+'</span><strong>'+esc(label)+'</strong><small>'+esc(String(detail))+'</small></div>');
      chk(!!account,'Selected WISDO account',account?.nickname||'Select the paired account.');
      chk(!!health.commandLinkReady,'Reporter / command polling',health.commandLinkReady?'Connected to WISDO.':'Reporter pairing, WebRequest or terminal health is missing.');
      const age=Number(control?.ageSeconds);
      chk(!!control?.live,'EA campaign heartbeat',control?.live?'Fresh EA heartbeat.':control?'Heartbeat stale or EA receiver disabled (age: '+(Number.isFinite(age)?age+' s':'unknown')+').':'No campaign receiver detected. Compile and attach matching Rewire EA in the Reporter terminal.');
      const version=Number(control?.managerOpsVersion||0);
      chk(!!control?.live&&version>=1,'Stop / trail / trim receiver',version===6101?'RC2 DEMO · one-time stop and add-on trim only':version?'Reported managerOpsVersion = '+version+'.':'No compatible manager version reported. Rewire v6.12 requires the exact account pin and RewireAllowLiveManager=true.');
      chk(!!control?.live&&[1,2].includes(Number(control?.scheduleVersion)),'Weekly trading schedule','Reported scheduleVersion = '+Number(control?.scheduleVersion||0)+'. RewireEnableWeeklySchedule must be true for Rewire.');
      chk(!!control?.symbol&&Number(control?.magic)>0,'Reporter symbol + MagicNumber',control?.symbol?(control.symbol+' · magic '+(Number(control.magic)||'missing')):'Reporter CampaignControlSymbol/Magic must match one attached EA.');
      const positions=(campaign?.positions||[]).length;
      chk(positions>0,'Positions to manage',positions>0?positions+' selected campaign position(s).':'No selected open positions: stop, trail and trim have nothing to modify. Schedules can still be configured.');
      for(const action of ['SET_STOP_ATR','SET_TRAIL_ATR','TRIM_CAMPAIGN','SET_EA_SCHEDULE']){
        const cap=capability(action);
        if(cap?.available!==true)report.push('<div class="lm-diag-reason"><strong>'+esc(action.replaceAll('_',' '))+'</strong><small>'+esc(cap?.reason||'Not advertised as executable by the selected EA.')+'</small></div>');
      }
      diagnostic.innerHTML=report.join('');
    }
    const addButton=q('[data-manual-add]');
    if(addButton){
      const action=Number(control?.managerOpsVersion)===1?'ADD_IF_VALID':'ARM_SONIC';
      const addCap=capability(action);
      addButton.disabled=addCap?.available!==true;
      addButton.title=addCap?.available?'Request one new entry under current broker limits':addCap?.reason||'EA receiver unavailable';
    }
    const managerCommands=['SET_STOP_ATR','SET_TRAIL_ATR','TRIM_CAMPAIGN'];
    const blocked=managerCommands.filter(name=>capability(name)?.available!==true);
    const notice=q('#lmManagerCapabilityNotice');
    if(notice){
      notice.hidden=blocked.length===0;
      notice.textContent=blocked.length
        ? 'EA MANAGER NOT READY · '+(capability(blocked[0])?.reason||'Install and pair the matching updated HIGHTOWER campaign EA and Culture Coin Reporter. Buttons remain disabled until receiver support is verified.')
        : '';
    }
    overlay.querySelectorAll('[data-manager-action],[data-live-action]').forEach((button)=>{
      const key=button.dataset.managerAction||button.dataset.liveAction;
      const cap=capability(key);button.disabled=cap?.available!==true;
      button.title=cap?.available?'EA verified capability · click to preview':cap?.reason||'Reporter/EA control capability unavailable';
    });
  }

  function invalidateView(message){
    commandState=null;selectedCampaignId=null;latestReceipt=null;cancelProposal();renderReceipt();
    overlay.querySelectorAll('[data-live-action],[data-manager-action],[data-chain-action],[data-manual-add]').forEach(b=>{b.disabled=true;b.title=message;});
    q('#lmComposer').querySelector('button').disabled=true;
    q('#apDrawdownAdd').dataset.prismReady='false';q('#apDrawdownAdd').setAttribute('aria-disabled','true');
    q('#apExperience').dataset.link='offline';q('#apExperience').dataset.mood='standby';q('#apExperience').dataset.mode='sentinel';
    q('#apLive').dataset.online='false';q('#apLinkText').textContent='TELEMETRY UNAVAILABLE';
    q('#lmScopeLink').textContent='NOT READY';q('#lmLinkPill').textContent='LINK NOT READY';q('#lmLinkPill').className='lm-link-pill bad';
    q('#lmRC2Stop').hidden=true;q('#lmCapabilityCount').textContent='Awaiting verified state';
    for(const id of ['lmScopeAccount','lmScopeSymbol','lmScopeCampaign','lmFloating','lmPositionsCount','lmCampaignBase','lmTargetEquity','lmStopAtr','lmTrailStart','lmTrailDistance','lmTrailStep','lmDirection','lmSession','lmEntryGate','lmProbability','apCoreFloating','apCorePositions','apCoreMargin','apRecoveryBank','apRecoveryCycles','apRecoveryTrigger','lmReporter','lmTerminal','lmExpert','lmBot'])q('#'+id).textContent='—';
    q('#lmProgressBar').style.width='0%';q('#lmProgressPercent').textContent='—';q('#lmProgressCaption').textContent=message;q('#lmVictoryLine').textContent=message;q('#lmCampaignStatus').textContent='STANDBY';q('#lmRuntimeScope').textContent='UNVERIFIED';q('#lmPositionSummary').textContent='UNVERIFIED';q('#lmPositionRows').innerHTML='<tr><td colspan="8">Waiting for verified account data.</td></tr>';q('#lmCampaigns').textContent='Waiting for account data.';q('#apCharacterMood').textContent='AWAITING CONNECTION';q('#apPrismState').textContent='PRISM RECEIVER NOT VERIFIED';q('#apRecoveryNotice').textContent=message;q('#lmReceiverDiagnostics').textContent=message;q('#lmManagerCapabilityNotice').hidden=false;q('#lmManagerCapabilityNotice').textContent=message;
    timeEngine.setState({},null);weeklyEditor.setState({},null,null);targetTracker.setState({accountId:null,equity:null});powerDock.update({positions:[],live:false,capabilities:{}});setIntent(message,'error');
  }
  const runtime=createWorldCommandRuntime({
    initialAccountId:initialAccountId||sessionStorage.getItem('wisdo.selectedAccountId')||'',
    onState:(state,meta)=>{if(!state)return; q('#lmComposer').querySelector('button').disabled=false;commandState=state;selectedCampaignId=meta?.selectedCampaignId||state?.selectedCampaignId||state?.campaigns?.[0]?.campaignId||null;renderState();refreshIntentions();},
    onStatus:({state,error})=>{if(state==='binding'||(state==='degraded'&&error))invalidateView(error?`Live state unavailable · ${error.message}`:'Binding selected account…');},
    onReceipt:(receipt)=>{latestReceipt=receipt;renderReceipt();announceReceipt(receipt);},
  });

  const timeEngine=createWisdoTimeEngine(q('#lmTimeHost'),{resetWindowSeconds:120});
  const weeklyEditor=createWisdoWeeklyScheduleEditor(q('#lmWeeklyEditor'),{onApply:(slotMasks,scheduleClock)=>arm('SET_EA_SCHEDULE',{slotMasks,scheduleClock,campaignId:selectedCampaignId})});
  const targetTracker=createLiveTargetTracker(q('#lmTargetTracker'));
  const powerDock=mountEaPowerDock(q('#lmPowerDock'),{onCommand:async(action)=>{const receipt=await arm(action,{burstCount:1,durationSeconds:30,campaignId:selectedCampaignId});if(!receipt)throw new Error('EA or server rejected the command. Review the Live Manager status.');return receipt;}});

  function cancelProposal(){
    proposal=null;holdStart=0;clearInterval(holdTimer);holdTimer=0;
    q('#lmProposal').hidden=true;
    const bar=q('#lmHold i');if(bar)bar.style.width='0%';
    const label=q('#lmHold span');if(label)label.textContent='HOLD TO CONFIRM';
  }

  async function arm(action,options={}){
    try{
      if(capability(action)?.available!==true)throw new Error(capability(action)?.reason||'Command not advertised by the selected receiver.');
      setIntent(`Revalidating ${action.replaceAll('_',' ')} against the live account…`,'warn');
      const next=await runtime.propose(action,{campaignId:selectedCampaignId,...options});
      if(Number(next.holdRequiredMs||0)<=0){
        latestReceipt=await runtime.execute(next,0);renderReceipt();
        setIntent('Command queued. Waiting for Reporter poll and EA/broker verification; a queue receipt is not an SL modification.','warn');
        return latestReceipt;
      }
      proposal=next;
      q('#lmProposalTitle').textContent=next.label||action.replaceAll('_',' ');
      q('#lmProposalScope').textContent=`${next.scope||'ACCOUNT'} · ${next.affectedCount??0} affected · hold ${(Number(next.holdRequiredMs)/1000).toFixed(1)}s`;
      const schedule=next.schedule;
      const scheduleSummary=schedule?.masks?.map((mask,day)=>{
        const windows=[];let start=-1;
        for(let h=0;h<=24;h++){
          const allowed=h<24&&Boolean(mask&(1<<h));
          if(allowed&&start<0)start=h;
          if(!allowed&&start>=0){windows.push(String(start).padStart(2,'0')+':00–'+String(h).padStart(2,'0')+':00');start=-1;}
        }
        return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][day]+': '+(windows.join(', ')||'blocked');
      }).join(' · ');
      q('#lmProposalEffect').textContent=action==='SET_EA_SCHEDULE'&&schedule
        ? (schedule.clock==='EASTERN'?'Eastern time (DST automatic)':'Broker time')+' · '+schedule.symbol+' · magic '+schedule.magicNumber+' · '+scheduleSummary+'. Replaces weekly entry hours only; other gates remain active. Nothing sent yet.'
        : commandState?.campaignControl?.managerOpsVersion===6101&&['SET_STOP_ATR','TRIM_CAMPAIGN'].includes(action)
        ? 'DEMO only · tickets '+String(next.packet?.tickets||'—')+' · '+(action==='SET_STOP_ATR'?'one-time tightening at '+next.packet?.stopAtr+' ATR; never widen':'trim '+next.packet?.trimPercent+'% of eligible add-ons; core holds excluded')+'. Nothing sent yet.'
        : action==='WIDEN_EXISTING_STOPS'
        ? `Intentional stop widening can increase maximum loss on open positions. Requested stop: ${Number(options.stopAtr).toFixed(2)} ATR.`
        : 'Nothing has been sent yet. Release early to cancel.';
      q('#lmProposal').hidden=false;
      setIntent('Command understood. Review the live proposal and hold to confirm.','warn');
      return next;
    }catch(error){
      latestReceipt={status:'failed',command:action,error:error.message};renderReceipt();
      setIntent(`Blocked · ${error.message}`,'error');
      return null;
    }
  }

  async function intentRequest(textValue){
    const response=await fetch('/api/world/intent',{
      method:'POST',
      credentials:'same-origin',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({text:textValue,sessionId:intentSessionId||null,accountId:runtime.accountId||selectedAccount()?.accountId||null,symbol:activeCampaign()?.symbol||commandState?.campaignControl?.symbol||null,campaignId:commandState?.campaignControl?.campaignId||activeCampaign()?.campaignId||null,magicNumber:commandState?.campaignControl?.magic||activeCampaign()?.magicNumber||null}),
    });
    const payload=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(payload.error||payload.message||`Intent OS request failed: ${response.status}`);
    if(payload.sessionId){intentSessionId=payload.sessionId;sessionStorage.setItem('wisdo.intentSessionId',intentSessionId);}
    return payload;
  }

  function triggerLabel(trigger={}){
    if(trigger.type==='event'&&trigger.event==='stop_loss_hit')return 'WAITING · STOP LOSS HIT';
    if(trigger.type==='event'&&trigger.event==='campaign_closed')return 'WAITING · CAMPAIGN CLOSE';
    if(trigger.type==='event'&&trigger.event==='new_entry')return 'WAITING · NEW ENTRY';
    if(trigger.type==='metric')return `WAITING · ${String(trigger.metric||'METRIC').replaceAll('_',' ').toUpperCase()} ${trigger.operator||''} ${trigger.value??''}`;
    if(trigger.type==='interval')return `EVERY ${trigger.interval_seconds||0}s`;
    if(trigger.type==='resettable_inactivity_timer')return `RESETTABLE TIMER · ${trigger.timeout_seconds||0}s`;
    return String(trigger.type||'MANUAL').replaceAll('_',' ').toUpperCase();
  }

  function renderIntentions(intentions=[]){
    const host=q('#lmIntentions'),status=q('#lmIntentionsStatus');if(!host||!status)return;
    const visible=(intentions||[]).filter((row)=>!['cancelled'].includes(String(row.status||'').toLowerCase()));
    status.textContent=visible.length?`${visible.length} TRACKED`:'NONE';
    host.innerHTML=visible.length?visible.slice(0,12).map((row)=>{
      const runtimeState=row.lastRuntime||{};
      const actions=(row.actions||[]).map((a)=>String(a.type||'').replaceAll('_',' ')).filter(Boolean).join(' → ');
      const state=String(runtimeState.state||row.status||'armed').toUpperCase();
      const detail=runtimeState.last_triggered_at?`LAST TRIGGER ${new Date(runtimeState.last_triggered_at).toLocaleString()}`:triggerLabel(row.trigger||{});
      return `<article class="lm-intention" data-state="${esc(state.toLowerCase())}"><div><strong>${esc(row.purpose||row.name||'Standing intention')}</strong><small>${esc(actions||'Observe')}</small></div><span>${esc(state)}</span><em>${esc(detail)}</em></article>`;
    }).join(''):'<div class="lm-intention empty">No standing intentions. Tell WISDO an “if / when / after” instruction and it can compile one.</div>';
  }

  async function refreshIntentions(force=false){
    if(!force&&Date.now()<intentionsRefreshAt)return;
    intentionsRefreshAt=Date.now()+4000;
    try{
      const response=await fetch('/api/world/intentions',{credentials:'same-origin',cache:'no-store'});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(payload.error||'Intentions unavailable');
      renderIntentions(payload.intentions||[]);
    }catch(error){
      const status=q('#lmIntentionsStatus');if(status)status.textContent='UNAVAILABLE';
      const host=q('#lmIntentions');if(host)host.innerHTML=`<div class="lm-intention empty">${esc(error.message)}</div>`;
    }
  }

  async function handleIntentResult(result){
    if(result.state==='awaiting_confirmation'){
      proposal={intentOs:true,holdRequiredMs:1800,result};
      q('#lmProposalTitle').textContent=result.behaviorId?'ACTIVATE STANDING INTENTION':'CONFIRM WISDO INTENT';
      q('#lmProposalScope').textContent=result.text||'Review the exact WISDO interpretation before execution.';
      q('#lmProposalEffect').textContent=result.behaviorId?'This standing instruction remains armed after confirmation and wakes on verified Reporter events.':'Hold to send the explicit confirmation back through the same WISDO conversation session.';
      q('#lmProposal').hidden=false;
      setIntent(result.text||'WISDO is waiting for confirmation.','warn');
      return;
    }
    if(result.commandId){
      setIntent(result.text||'Command queued. Waiting for verified Reporter/HIGHTOWER truth.','live');
      runtime.watchReceipt(result.commandId).catch(()=>undefined);
    }else setIntent(result.text||'WISDO understood the intention.',result.ok===false?'error':'live');
    await refreshIntentions(true);
  }

  async function submitText(raw){
    try{
      if(!commandState?.account?.accountId)throw new Error('Wait for the selected account to bind.');
      setIntent('WISDO is resolving your meaning against the live account and current conversation…','warn');
      const result=await intentRequest(raw);
      await handleIntentResult(result);
    }catch(error){
      setIntent(`Intent blocked · ${error.message}`,'error');
    }
  }

  q('#lmComposer').addEventListener('submit',async(event)=>{
    event.preventDefault();
    try{if('Notification'in window&&Notification.permission==='default')Notification.requestPermission().catch(()=>{});}catch{}
    const input=q('#lmIntentInput');const raw=String(input.value||'').trim();if(!raw)return;input.value='';await submitText(raw);
  });

  overlay.querySelectorAll('[data-example]').forEach((button)=>button.addEventListener('click',()=>{q('#lmIntentInput').value=button.dataset.example||'';q('#lmIntentInput').focus();}));
  overlay.querySelectorAll('[data-live-action]').forEach((button)=>button.addEventListener('click',()=>arm(button.dataset.liveAction,{})));
  overlay.querySelectorAll('[data-chain-action]').forEach(button=>button.addEventListener('click',()=>{
    const action=button.dataset.chainAction;
    const chainWaves=Number(q('#lmChainWaves').value),chainPerWave=Number(q('#lmChainPerWave').value),chainSpacingPips=Number(q('#lmChainSpacing').value);
    if(action==='CHAIN_ARM' && (!Number.isInteger(chainWaves)||chainWaves<1||chainWaves>4||!Number.isInteger(chainPerWave)||chainPerWave<1||chainPerWave>10||chainWaves*chainPerWave>40||chainSpacingPips<1||chainSpacingPips>50)){setIntent('Blocked: choose 1–4 waves, 1–10 trades per wave, 40 maximum, and 1–50 pip spacing.','error');return;}
    arm(action,action==='CHAIN_ARM'?{chainWaves,chainPerWave,chainSpacingPips}:{});
  }));
  overlay.querySelectorAll('[data-manual-add]').forEach((button)=>button.addEventListener('click',()=>arm(
    commandState?.campaignControl?.managerOpsVersion===1?'ADD_IF_VALID':'ARM_SONIC',
    commandState?.campaignControl?.managerOpsVersion===1?{}:{burstCount:1,durationSeconds:30}
  )));
  q('#apDrawdownAdd').addEventListener('click',()=>{
    const prism=commandState?.campaignControl?.prismRecovery||commandState?.prismRecovery;
    if(!(commandState?.executionHealth?.commandLinkReady&&commandState?.campaignControl?.live&&prism?.receiverReady===true&&prism?.reported===true&&capability('PRISM_CONTINUOUS_ADD')?.available===true)){
      setIntent('PRISM is not executable: install a compatible EA/Reporter receiver and advertise PRISM_CONTINUOUS_ADD separately from the original campaign. No order submitted.','error');
      q('#lmReceiverDiagnosticPanel').open=true;
      q('#lmReceiverDiagnosticPanel').scrollIntoView({behavior:'smooth',block:'center'});
      return;
    }
    arm('PRISM_CONTINUOUS_ADD',{campaignId:selectedCampaignId});
  });
  overlay.querySelectorAll('[data-manager-action]').forEach((button)=>button.addEventListener('click',()=>{
    const action=button.dataset.managerAction;
    const options={};
    if(button.dataset.delta)options.trailDeltaAtr=Number(button.dataset.delta);
    if(button.dataset.trim)options.trimPercent=Number(button.dataset.trim);
    if(button.dataset.stop)options.stopAtr=Number(button.dataset.stop);
    arm(action,options);
  }));

  q('#lmAccountSelect').addEventListener('change',async(event)=>{
    const accountId=String(event.target.value||'');
    sessionStorage.setItem('wisdo.selectedAccountId',accountId);
    selectedCampaignId=null;
    await runtime.selectAccount(accountId).catch((error)=>setIntent(`Account bind failed · ${error.message}`,'error'));
  });
  q('#lmCampaigns').addEventListener('click',(event)=>{
    const button=event.target.closest('[data-campaign-id]');if(!button)return;
    cancelProposal();selectedCampaignId=runtime.selectCampaign(button.dataset.campaignId);renderState();
  });

  q('#lmHold').addEventListener('pointerdown',(event)=>{
    if(!proposal)return;
    event.preventDefault();q('#lmHold').setPointerCapture?.(event.pointerId);holdStart=performance.now();clearInterval(holdTimer);
    holdTimer=setInterval(()=>{const elapsed=performance.now()-holdStart;const required=Math.max(1,Number(proposal?.holdRequiredMs||1));q('#lmHold i').style.width=`${Math.min(100,(elapsed/required)*100)}%`;},30);
  });
  const finishHold=async()=>{
    if(!proposal||!holdStart)return;
    const elapsed=performance.now()-holdStart;clearInterval(holdTimer);holdTimer=0;holdStart=0;
    if(elapsed<Number(proposal.holdRequiredMs||0)){q('#lmHold i').style.width='0%';return;}
    const active=proposal;q('#lmHold span').textContent='SENDING…';
    try{
      if(active.intentOs){
        const result=await intentRequest('Confirm Coach, execute');
        cancelProposal();
        await handleIntentResult(result);
      }else{
        latestReceipt=await runtime.execute(active,Math.round(elapsed));renderReceipt();setIntent('Command QUEUED · waiting for MT4/EA acknowledgment and refreshed position stop/lot data.','warn');cancelProposal();
      }
    }
    catch(error){latestReceipt={status:'failed',command:active.action||'WISDO_INTENT',error:error.message};renderReceipt();setIntent(`Execution failed · ${error.message}`,'error');cancelProposal();}
  };
  q('#lmHold').addEventListener('pointerup',finishHold);
  q('#lmHold').addEventListener('pointercancel',()=>{holdStart=0;clearInterval(holdTimer);q('#lmHold i').style.width='0%';});
  q('#lmCancel').addEventListener('click',cancelProposal);

  function open(){
    opened=true;overlay.hidden=false;document.documentElement.classList.add('wisdo-live-manager-active');
    invalidateView('Waiting for verified account snapshot…');runtime.start().catch((error)=>setIntent(`Live Manager unavailable · ${error.message}`,'error'));
    refreshIntentions(true);
  }
  function close(){
    opened=false;runtime.stop();overlay.hidden=true;document.documentElement.classList.remove('wisdo-live-manager-active');cancelProposal();
  }
  const keyHandler=(event)=>{if(opened&&event.key==='Escape'){event.preventDefault();proposal?cancelProposal():close();}};
  window.addEventListener('keydown',keyHandler,true);
  document.getElementById('wisdoCommandLaunch')?.addEventListener('click',open);
  q('#lmClose').addEventListener('click',close);

  const workspaceHandler=(event)=>{
    const accountId=String(event.detail?.selectedAccountId||'');if(!accountId||accountId===runtime.accountId)return;
    sessionStorage.setItem('wisdo.selectedAccountId',accountId);runtime.selectAccount(accountId).catch(()=>{});
  };
  window.addEventListener('wisdo:account-selected',workspaceHandler);

  return {open,close,stop(){runtime.stop();timeEngine.destroy();powerDock.destroy();targetTracker.destroy();clearInterval(holdTimer);window.removeEventListener('keydown',keyHandler,true);window.removeEventListener('wisdo:account-selected',workspaceHandler);document.documentElement.classList.remove('wisdo-live-manager-active');overlay.remove();}};
}
