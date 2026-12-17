(() => {
  'use strict';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const finite=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v));
  const fmt=v=>finite(v)?Number(v).toFixed(1):'—';
  const date=v=>v&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString():'—';
  const dayKey=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  const positive=v=>finite(v)&&Number(v)>0?'positive':finite(v)&&Number(v)<0?'negative':'muted';
  const pct=v=>finite(v)?fmt(v)+'%':'—';
  const gauge=(value,label,max=100)=>{
    const valid=finite(value),fill=valid?Math.min(100,Math.max(0,Number(value)/max*100)):0;
    const color=!valid?'#64748b':fill>=80?'#fb7185':fill>=50?'#fbbf24':'#5eead4';
    return '<svg viewBox="0 0 100 100" class="nx3-gauge" role="img" aria-label="'+esc(label+': '+(valid?fmt(value):'unknown'))+'"><circle cx="50" cy="50" r="41" fill="none" stroke="#223b4e" stroke-width="8"/><circle cx="50" cy="50" r="41" fill="none" stroke="'+color+'" stroke-width="8" stroke-linecap="round" pathLength="100" stroke-dasharray="'+fill+' 100" transform="rotate(-90 50 50)"/><text x="50" y="51" dominant-baseline="middle" text-anchor="middle" fill="currentColor" font-size="25" font-weight="700">'+(valid?esc(fmt(value)):'—')+'</text><text x="50" y="70" text-anchor="middle" fill="#90aabd" font-size="9">'+esc(label)+'</text></svg>';
  };
  function mount({top,studio,api,ledger,accountId,readAccountId,zone,openOperations,notify,onOverview,onAskPrism}){
    let data=ledger,day=dayKey(new Date()),period='7d',info=null,privateMode=false,disposed=false,loading=false,pending=false,closeUncertain=false,requestVersion=0,overviewStatus='',candleStatus='',candles=[],symbol='',candleKey='',candleVersion=0,candleSource='',press=null,prismMode='roam',prismTimer=null,holdTimer=null,holdIntent=null,prismPos=0,activeRequestId=null;
    const budgets={loss:'',margin:'',stop:''};
    const scope=()=>!!accountId&&String(readAccountId())===String(accountId)&&!disposed;
    const money=v=>{
      if(privateMode)return '••••';if(!finite(v))return '—';
      const cur=data.account?.currency||info?.account?.currency;
      try{return cur?new Intl.NumberFormat(undefined,{style:'currency',currency:cur,maximumFractionDigits:2}).format(+v):Number(v).toLocaleString(undefined,{maximumFractionDigits:2})+' acct.';}catch{return Number(v).toLocaleString()+' acct.';}
    };
    const $=q=>top.querySelector(q),s$=q=>studio.querySelector(q);
    top.innerHTML=`<header class="nx3-hero"><div><div class="nx3-kicker"><i></i> WISDO NEXUS V5</div><h1>Living Command Center</h1><p>Monitor your account, manage positions and review recorded performance.</p></div><div class="nx3-nav"><button type="button" data-nx3="ops">Advanced operations ↗</button><a href="/app/dashboard">Culture Lane</a><a href="#compound-tracker">Compound Tracker</a><a href="#living-nexus">Living Capital OS</a><a href="#calendar-v2-mount">Calendar ↓</a></div></header>
      <section class="nx3-panel nx3-trajectory"><div class="nx3-head"><div><small>OBSERVED ACCOUNT TELEMETRY</small><h2>Live balance &amp; equity</h2></div><div class="nx3-period" data-nx3-period>${['1d','7d','30d','90d','all'].map(p=>'<button type="button" data-period="'+p+'" aria-pressed="'+(p===period)+'">'+p.toUpperCase()+'</button>').join('')}</div></div><div data-nx3-metrics></div><div data-nx3-chart class="nx3-chart"></div><div data-nx3-inspect></div><p data-nx3-coverage class="nx3-meta"></p></section>
      <section class="nx3-panel nx3-weights"><div class="nx3-head"><div><small>ACCOUNT EXPOSURE</small><h2>Trade Weight Engine</h2><p>One deliberate hold closes one verified ticket, never the whole symbol.</p></div><div class="nx3-nav"><button type="button" data-nx3="budget">Trade-weight settings</button></div></div>
      <div class="nx3-budget" data-nx3-budget hidden><label>Gross floating loss budget (% balance)<input type="number" min=".01" max="100" step=".1" data-budget="loss" placeholder="Set budget"></label><label>Margin budget (% equity)<input type="number" min=".01" max="100" step=".1" data-budget="margin" placeholder="Set budget"></label><label>Remaining stop exposure budget (% balance)<input type="number" min=".01" max="100" step=".1" data-budget="stop" placeholder="Set budget"></label><button type="button" data-nx3="apply-budget">Apply session budgets</button><p>50% loss · 30% margin · 20% remaining stop exposure. A composite score needs measured data and all three budgets. These settings only affect visualization.</p></div>
      <div data-nx3-account-pressure></div><div class="nx3-gauges" data-nx3-gauges></div><p class="nx3-meta" data-nx3-pressure-status role="status" aria-live="polite"></p></section>
      <dialog class="nx3-dialog" data-nx3-hold-dialog><div class="nx3-head"><h2>Close one position</h2><button type="button" data-nx3="cancel-hold" aria-label="Cancel">×</button></div><p data-nx3-hold-target></p><label>Choose exact open ticket<select data-nx3-ticket></select></label><div data-nx3-ticket-details></div><p class="nx3-meta">A close realizes the current result and changes exposure; it does not recover floating losses. A copied leader trade may propagate matching closes using your existing copier rules.</p><button type="button" class="nx3-hold-button" data-nx3-hold-confirm>Hold 2 seconds to confirm</button><button type="button" data-nx3="keyboard-confirm">Accessible confirmation</button><p role="status" data-nx3-hold-status></p></dialog>`;
    studio.innerHTML=`<section class="nx3-panel nx3-studio"><div class="nx3-head"><div><small>TRADE INTELLIGENCE STUDIO</small><h2>Recorded campaign review</h2><p>Inspect actual execution timestamps, ticket outcomes and provider candles.</p></div><div class="nx3-review-select"><label>Symbol <select data-nx3-symbol></select></label><button type="button" data-nx3-candles>Load real candles</button></div></div><div data-nx3-review></div><div class="nx3-candle-area" data-nx3-candlechart></div><p class="nx3-meta" data-nx3-candlestatus role="status"></p><div data-nx3-timeline></div></section>`;
    const prism=document.createElement('aside');prism.className='nx3-prism';prism.innerHTML='<button type="button" class="nx3-prism-body" aria-label="PRISM companion"><img src="/app/world/command/aether-prism-character-v1.png" alt="PRISM"><span data-prism-mood>SENTINEL</span></button><div class="nx3-prism-pop" hidden><strong>PRISM · Observer</strong><p data-prism-text></p><div class="nx3-nav"><button type="button" data-prism="ask">Ask PRISM</button><button type="button" data-prism="speak">Speak</button><button type="button" data-prism="focus">Show gauges</button><button type="button" data-prism="dock">Dock</button><button type="button" data-prism="hide">Minimize</button></div></div>';document.body.appendChild(prism);
    function prismMessage(){
      if(!scope())return 'Select a connected account.';
      if(!info?.pressure?.fresh)return 'Reporter not verified as fresh. I will observe until new account telemetry arrives.';
      const ranked=info.pressure.symbols||[],worst=ranked[0];
      if(worst&&finite(worst.grossLoss)&&worst.grossLoss>0)return privateMode?'A symbol contributes floating losses. Review its gauge.':worst.symbol+' has '+money(worst.grossLoss)+' in recorded gross floating losses across '+worst.count+' positions. Review its gauge to inspect individual tickets.';
      return ranked.length?'I am monitoring '+ranked.length+' active symbols and the recorded account trajectory.':'There are no recorded open market positions.';
    }
    function updatePrism(){
      if(disposed)return;const risky=info?.pressure?.symbols?.some(t=>t.grossLoss>0);
      prism.dataset.mood=!scope()||!info?.pressure?.fresh?'offline':risky?'guardian':'sentinel';
      prism.querySelector('[data-prism-mood]').textContent=['thinking','speaking'].includes(prism.dataset.activity)?prism.dataset.activity.toUpperCase():prism.dataset.mood.toUpperCase();
      prism.querySelector('[data-prism-text]').textContent=prismMessage();
    }
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    function movePrism(){
      if(disposed||document.hidden||prismMode!=='roam'||reduced.matches||window.innerWidth<650||!prism.querySelector('.nx3-prism-pop').hidden||document.querySelector('dialog[open]'))return;
      // Wander only around viewport edges, away from the pointer and command buttons.
      const slots=[['right','bottom','18px','24px'],['right','top','18px','120px'],['left','bottom','18px','24px'],['right','bottom','18px','150px']];
      // Observe the currently visible panel; choose a peripheral position rather than covering its controls.
      const gaugeBox=$('.nx3-weights').getBoundingClientRect(),weightVisible=gaugeBox.top<window.innerHeight&&gaugeBox.bottom>0;
      const preferred=weightVisible&&info?.pressure?.symbols?.some(x=>x.grossLoss>0)?1:Math.floor(Math.random()*slots.length);
      prismPos=preferred===prismPos?(preferred+1)%slots.length:preferred;
      const slot=slots[prismPos];Object.assign(prism.style,{top:'auto',bottom:'auto',left:'auto',right:'auto'});prism.style[slot[0]]=slot[2];prism.style[slot[1]]=slot[3];
    }
    prism.querySelector('.nx3-prism-body').onclick=()=>{prism.classList.remove('nx3-minimized');const pop=prism.querySelector('.nx3-prism-pop');pop.hidden=!pop.hidden;updatePrism();};
    prism.addEventListener('click',e=>{
      const act=e.target.closest('[data-prism]')?.dataset.prism;if(!act)return;
      if(act==='ask'){prism.querySelector('.nx3-prism-pop').hidden=true;onAskPrism?.();}
      if(act==='speak'&&'speechSynthesis'in window){window.speechSynthesis.cancel();window.speechSynthesis.speak(new SpeechSynthesisUtterance(prismMessage()));}
      if(act==='focus')$('.nx3-weights').scrollIntoView({behavior:reduced.matches?'auto':'smooth'});
      if(act==='dock'){prismMode=prismMode==='dock'?'roam':'dock';Object.assign(prism.style,{top:'auto',left:'auto',right:'18px',bottom:'24px'});e.target.textContent=prismMode==='dock'?'Roam':'Dock';}
      if(act==='hide'){prism.classList.toggle('nx3-minimized');prism.querySelector('.nx3-prism-pop').hidden=true;}
    });
    prismTimer=setInterval(movePrism,9000);
    function renderChart(){
      const hist=info?.history,latest=hist?.latest,prev=hist?.previous,first=hist?.todayFirst;
      $('[data-nx3-metrics]').innerHTML='<div class="nx3-metrics">'+[
        ['Current balance',money(latest?.balance)],['Current equity',money(latest?.equity)],['Previous recorded close',money(prev?.balance)],['Balance change vs previous close',finite(latest?.balance)&&finite(prev?.balance)?money(latest.balance-prev.balance):'—'],['First recorded today',money(first?.balance)]
      ].map(([k,v])=>'<article><small>'+esc(k)+'</small><strong>'+esc(v)+'</strong></article>').join('')+'</div>';
      const points=hist?.points||[],chart=$('[data-nx3-chart]');
      if(privateMode){chart.innerHTML='<p class="nx3-empty">Chart hidden in privacy mode.</p>';$('[data-nx3-inspect]').innerHTML='';}
      else if(!points.length){chart.innerHTML='<p class="nx3-empty">'+esc(overviewStatus||'Waiting for observed balance and equity samples.')+'</p>';$('[data-nx3-inspect]').innerHTML='';}
      else{
        const values=points.flatMap(p=>[p.balance,p.equity]).filter(finite),min=Math.min(...values),max=Math.max(...values),span=Math.max(max-min,Math.abs(max)*.001,1),t0=Date.parse(points[0].at),t1=Date.parse(points.at(-1).at),scale=Math.max(1,t1-t0);
        const x=p=>68+816*(Date.parse(p.at)-t0)/scale,y=v=>190-(v-min)/span*158;
        const path=key=>points.map((p,i)=>(i===0?'M':'L')+x(p).toFixed(2)+' '+y(p[key]).toFixed(2)).join(' ');
        const ticks=Array.from({length:5},(_,i)=>{const v=min+span*i/4;return '<line x1="68" y1="'+y(v)+'" x2="884" y2="'+y(v)+'" stroke="#223b4e" stroke-dasharray="4 5"/><text x="60" y="'+(y(v)+3)+'" text-anchor="end">'+esc(new Intl.NumberFormat(undefined,{notation:'compact',maximumFractionDigits:1}).format(v))+'</text>';}).join('');
        const last=points.at(-1);chart.innerHTML='<svg viewBox="0 0 900 220" role="img" aria-label="Recorded balance and equity over time">'+ticks+'<path d="'+path('balance')+'" fill="none" stroke="#5eead4" stroke-width="3" vector-effect="non-scaling-stroke"/><path d="'+path('equity')+'" fill="none" stroke="#60a5fa" stroke-width="2.5" vector-effect="non-scaling-stroke"/><circle cx="'+x(last)+'" cy="'+y(last.balance)+'" r="4" fill="#5eead4"/><circle cx="'+x(last)+'" cy="'+y(last.equity)+'" r="4" fill="#60a5fa"/><text x="68" y="212">'+esc(date(points[0].at))+'</text><text x="884" y="212" text-anchor="end">'+esc(date(last.at))+'</text><line data-nx3-crosshair x1="'+x(last)+'" x2="'+x(last)+'" y1="18" y2="190" stroke="#ced9e6" stroke-dasharray="3 5"/></svg><div class="nx3-legend"><span>● Balance</span><span>● Equity</span></div>';
        const inspect=$('[data-nx3-inspect]');inspect.innerHTML='<label>Inspect recorded sample <input type="range" min="0" max="'+(points.length-1)+'" value="'+(points.length-1)+'" data-nx3-scrub></label><div data-nx3-sample></div>';
        const show=i=>{const p=points[i]||last;inspect.querySelector('[data-nx3-sample]').textContent=date(p.at)+' · Balance '+money(p.balance)+' · Equity '+money(p.equity)+' · Floating '+money(p.floating);const line=chart.querySelector('[data-nx3-crosshair]');line.setAttribute('x1',x(p));line.setAttribute('x2',x(p));};
        inspect.querySelector('input').oninput=e=>show(+e.target.value);show(points.length-1);
      }
      $('[data-nx3-coverage]').textContent=latest?'Last observed '+date(latest.at)+' · '+(hist.archiveReady?'Persistent archive active':'Only retained local telemetry available')+' · Historical coverage is incomplete. Balance changes can include cash transfers; no unreported transfers are inferred.':'No account trajectory data yet.';
      top.querySelectorAll('[data-period]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.period===period)));
    }
    function renderPressure(){
      const p=info?.pressure,rows=p?.symbols||[],full=!!p?.compositeAvailable;
      const value=full?p.score:(p?.lossBudgetUsage??p?.lossPct),label=full?'pressure pts':finite(p?.lossBudgetUsage)?'loss budget %':'loss / balance %';
      $('[data-nx3-account-pressure]').innerHTML='<div class="nx3-pressure-total">'+(privateMode?'<span>Hidden</span>':gauge(value,label))+'<div><strong>'+(!p?'Awaiting account data':full?'Composite account pressure':'Gross floating loss pressure')+'</strong><p>'+esc(privateMode?'Financial details hidden.':'Known gross floating loss '+money(p?.grossLoss)+' · '+pct(p?.lossPct)+' of balance')+'</p><small>'+esc(full?'All three measured components available.':'Margin or remaining stop exposure unavailable, or budgets not set. Composite score not calculated.')+'</small></div></div>';
      if(press||$('[data-nx3-hold-dialog]').open)return;
      $('[data-nx3-gauges]').innerHTML=rows.length?rows.map(row=>{
        const value=full?row.score:(row.lossBudgetUsage??row.lossPct),canClose=scope()&&p.fresh&&info.history?.archiveReady&&row.trades.some(t=>t.fresh)&&!pending&&!closeUncertain&&!info.hold?.pending;
        return '<article class="nx3-symbol"><div><strong>'+esc(row.symbol)+'</strong><span>'+row.count+' open</span></div><button type="button" class="nx3-symbol-gauge" data-nx3-symbol-hold="'+esc(row.symbol)+'" '+(!canClose?'disabled':'')+' aria-label="Review one '+esc(row.symbol)+' ticket">'+(privateMode?'<span>Hidden</span>':gauge(value,label))+'<span>'+(canClose?'Hold to review / close one':'Execution unavailable')+'</span></button><strong class="'+positive(row.net)+'">'+esc(money(row.net))+'</strong><small>Gross loss '+esc(money(row.grossLoss))+' · '+(privateMode?'••••':pct(row.lossPct))+' of balance</small><small>Margin '+(privateMode?'••••':pct(row.marginPct))+' · Stop '+(privateMode?'••••':pct(row.stopPct))+'</small></article>';
      }).join(''):'<p class="nx3-empty">No verified open market positions.</p>';
      const hold=info?.hold;
      $('[data-nx3-pressure-status]').textContent=hold?'Ticket '+hold.ticket+' · '+hold.symbol+' · '+hold.status+(hold.pending?' — awaiting a terminal receipt.':''):closeUncertain?'A close request is unconfirmed. Verify terminal status before retrying.':overviewStatus||(!p?.fresh?'Reporter stale or unavailable. Gauge execution is disabled.':'Current recorded positions only. Choose one exact ticket before closing.');
    }
    async function refresh(){
      if(!scope()||loading)return;loading=true;const version=++requestVersion;
      try{
        const args={account_id:accountId,time_zone:zone,period,loss_budget:budgets.loss,margin_budget:budgets.margin,stop_budget:budgets.stop};
        const result=await api('/api/v3/nexus/overview?'+new URLSearchParams(args),{},18000);
        if(!scope()||version!==requestVersion)return;
        info=result;onOverview?.(result);overviewStatus='';if(result.hold?.pending&&result.hold.requestId===activeRequestId)closeUncertain=false;
        else if(result.hold&&result.hold.requestId===activeRequestId&&['completed','closed','failed','expired','cancelled','canceled'].includes(result.hold.status))closeUncertain=false;
        renderChart();renderPressure();renderReview();updatePrism();
      }catch(e){if(!disposed){overviewStatus=e.message;info=null;onOverview?.(null);renderChart();renderPressure();updatePrism();}}finally{loading=false;}
    }
    function cancelPress(){if(holdTimer)clearTimeout(holdTimer);holdTimer=null;if(press?.button)press.button.classList.remove('holding');press=null;}
    function openHold(sym){
      if(!scope()||!info?.pressure?.fresh||pending||closeUncertain||info?.hold?.pending||!info?.history?.archiveReady)return;
      const row=info.pressure.symbols.find(r=>r.symbol===sym);if(!row?.trades?.length)return;
      holdIntent={symbol:sym,trades:row.trades.filter(t=>t.fresh)};if(!holdIntent.trades.length){holdIntent=null;return;}
      $('[data-nx3-hold-target]').textContent=(data.account?.nickname||accountId)+' · '+sym+' only';
      const select=$('[data-nx3-ticket]');select.innerHTML='<option value="">Select a ticket</option>'+holdIntent.trades.map(t=>'<option value="'+esc(t.id)+'">'+esc(t.ticket+' · '+String(t.side).toUpperCase()+' · '+(t.lots??'—')+' lots · '+money(t.pnl))+'</option>').join('');
      $('[data-nx3-ticket-details]').textContent='Choose the position you intend to close.';
      $('[data-nx3-hold-status]').textContent='';$('[data-nx3-hold-confirm]').disabled=true;$('[data-nx3-hold-dialog]').showModal();
    }
    function chosen(){return holdIntent?.trades.find(t=>String(t.id)===$('[data-nx3-ticket]').value);}
    $('[data-nx3-ticket]').onchange=()=>{cancelPress();const t=chosen();$('[data-nx3-hold-confirm]').disabled=!t;$('[data-nx3-ticket-details]').textContent=t?'Ticket '+t.ticket+' · '+t.side+' · '+t.lots+' lots · '+money(t.pnl):'Choose the exact position.';};
    async function dispatch(){
      const t=chosen();if(!t||pending||!scope()||closeUncertain||info?.hold?.pending||!info?.pressure?.fresh)return;
      const symbol=holdIntent.symbol;activeRequestId=crypto.randomUUID();pending=true;cancelPress();$('[data-nx3-hold-dialog]').close();renderPressure();
      try{const r=await api('/api/v3/nexus/hold-close',{method:'POST',headers:{'X-WISDO-Calendar':'1'},body:JSON.stringify({accountId,symbol,tradeId:t.id,externalTicket:t.ticket,requestId:activeRequestId,confirmation:'confirmed'})},30000);
        if(!r.ok)throw new Error('No confirmation from server.');
        closeUncertain=true;overviewStatus='Single ticket queued. Waiting for terminal receipt.';
      }catch(e){closeUncertain=true;overviewStatus=e.message+' · verify terminal status before retrying.';}
      finally{pending=false;holdIntent=null;renderPressure();refresh();}
    }
    // First hold opens exact-ticket review. A separate deliberate hold confirms only that ticket.
    top.addEventListener('pointerdown',e=>{
      const b=e.target.closest('[data-nx3-symbol-hold],[data-nx3-hold-confirm]');if(!b||b.disabled||e.button!==0||press)return;
      if(b.hasAttribute('data-nx3-hold-confirm')&&!chosen())return;
      press={button:b,x:e.clientX,y:e.clientY};b.classList.add('holding');
      holdTimer=setTimeout(()=>{const target=press?.button;cancelPress();if(!target?.isConnected)return;if(target.hasAttribute('data-nx3-hold-confirm'))dispatch();else openHold(target.dataset.nx3SymbolHold);},b.hasAttribute('data-nx3-hold-confirm')?2000:600);
    });
    top.addEventListener('pointermove',e=>{if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>14)cancelPress();});
    for(const event of ['pointerup','pointercancel','pointerleave','lostpointercapture'])top.addEventListener(event,cancelPress);
    window.addEventListener('blur',cancelPress);window.addEventListener('pointerup',cancelPress,true);window.addEventListener('pointercancel',cancelPress,true);
    $('[data-nx3-hold-dialog]').addEventListener('close',()=>{cancelPress();if(!pending)renderPressure();});
    top.addEventListener('click',e=>{
      const b=e.target.closest('button');if(!b||b.disabled)return;
      if(b.dataset.period){period=b.dataset.period;refresh();return;}
      if(b.hasAttribute('data-nx3-symbol-hold')){if(!$('[data-nx3-hold-dialog]').open)openHold(b.dataset.nx3SymbolHold);return;}
      const act=b.dataset.nx3;
      if(act==='ops')openOperations();
      if(act==='budget')$('[data-nx3-budget]').hidden=!$('[data-nx3-budget]').hidden;
      if(act==='apply-budget'){top.querySelectorAll('[data-budget]').forEach(el=>{budgets[el.dataset.budget]=el.value;});refresh();}
      if(act==='cancel-hold')$('[data-nx3-hold-dialog]').close();
      if(act==='keyboard-confirm'&&chosen()&&confirm('Close exact ticket '+chosen().ticket+' on '+holdIntent.symbol+'?'))dispatch();
    });
    function renderReview(){
      const all=(data.closed||[]).filter(t=>t.calendar_date===day),symbols=[...new Set(all.map(t=>String(t.symbol||'')).filter(Boolean))].sort();
      if(!symbols.includes(symbol))symbol=symbols[0]||'';
      const select=s$('[data-nx3-symbol]');select.innerHTML=symbols.map(s=>'<option value="'+esc(s)+'" '+(s===symbol?'selected':'')+'>'+esc(s)+'</option>').join('');
      const rows=all.filter(t=>t.symbol===symbol).sort((a,b)=>Date.parse(a.closed_at)-Date.parse(b.closed_at));
      const valid=rows.filter(t=>finite(t.pnl)),net=valid.length?valid.reduce((n,t)=>n+Number(t.pnl),0):null;
      const samples=(info?.history?.points||[]).filter(p=>dayKey(new Date(p.at))===day),equities=samples.map(p=>p.equity).filter(finite),floating=samples.map(p=>p.floating).filter(finite);
      const groups=new Map();for(const t of rows){const key=t.campaign_id||t.campaignId||(t.magic_number!=null?'Magic '+t.magic_number:'Unclassified');const g=groups.get(key)||{n:0,pnl:0,known:0};g.n++;if(finite(t.pnl)){g.pnl+=Number(t.pnl);g.known++;}groups.set(key,g);}
      s$('[data-nx3-review]').innerHTML='<div class="nx3-metrics">'+[['Selected date',day],['Closed tickets',rows.length],['Recorded realized P/L',money(net)],['Winners',valid.filter(t=>t.pnl>0).length],['Losers',valid.filter(t=>t.pnl<0).length],['Recorded account equity high',money(equities.length?Math.max(...equities):null)],['Recorded account equity low',money(equities.length?Math.min(...equities):null)],['Recorded account floating peak',money(floating.length?Math.max(...floating):null)]].map(([k,v])=>'<article><small>'+esc(k)+'</small><strong>'+esc(v)+'</strong></article>').join('')+'</div>';
      s$('[data-nx3-timeline]').innerHTML=rows.length?'<div class="nx3-group-list">'+[...groups].map(([k,v])=>'<span>'+esc(k)+' · '+v.n+' tickets · '+esc(money(v.known?v.pnl:null))+'</span>').join('')+'</div><div class="nx3-timeline">'+rows.map(t=>'<article><div><strong>'+esc(t.symbol)+' · '+esc(String(t.side||'').toUpperCase())+'</strong><small>Ticket '+esc(t.external_ticket||'—')+' · '+esc(t.lot_size??'—')+' lots</small></div><div><small>Opened '+esc(date(t.opened_at))+'</small><small>Closed '+esc(date(t.closed_at))+'</small><small>'+esc(privateMode?'Prices hidden':String(t.open_price??'—')+' → '+String(t.close_price??'—'))+'</small></div><div><strong class="'+positive(t.pnl)+'">'+esc(money(t.pnl))+'</strong><small>'+esc(t.comment||'No recorded bot rationale')+'</small></div></article>').join('')+'</div>':'<p class="nx3-empty">No recorded closed trades on this date.</p>';
      s$('[data-nx3-candles]').disabled=!symbol;
      if(candleKey!==day+'|'+symbol){candles=[];candleStatus='Load provider candles to inspect this recorded symbol. No synthetic market path.';}
      drawCandles(rows);
    }
    function drawCandles(rows){
      const el=s$('[data-nx3-candlechart]');s$('[data-nx3-candlestatus]').textContent=candleStatus;
      if(privateMode||!candles.length){el.innerHTML='<p class="nx3-empty">'+esc(privateMode?'Market chart hidden in privacy mode.':candleStatus||'No verified market candles loaded.')+'</p>';return;}
      const low=Math.min(...candles.map(c=>Number(c.low))),high=Math.max(...candles.map(c=>Number(c.high))),span=Math.max(high-low,.000001),n=candles.length,dx=860/Math.max(n,1),y=v=>220-(Number(v)-low)/span*194;
      const elements=candles.map((c,i)=>{const x=24+(i+.5)*dx,col=Number(c.close)>=Number(c.open)?'#5eead4':'#fb7185';return '<line x1="'+x+'" x2="'+x+'" y1="'+y(c.high)+'" y2="'+y(c.low)+'" stroke="'+col+'"/><rect x="'+(x-dx*.31)+'" width="'+Math.max(1,dx*.62)+'" y="'+Math.min(y(c.open),y(c.close))+'" height="'+Math.max(1,Math.abs(y(c.close)-y(c.open)))+'" fill="'+col+'"/>';}).join('');
      const start=Date.parse(candles[0].time),end=Date.parse(candles.at(-1).time)+300000;
      const marks=rows.flatMap(t=>[[t.opened_at,t.open_price,'entry'],[t.closed_at,t.close_price,'exit']].flatMap(([at,p,k])=>{
        const tm=Date.parse(at);if(tm<start||tm>=end||!finite(p)||p<low||p>high)return [];
        let i=candles.findLastIndex(c=>Date.parse(c.time)<=tm);if(i<0||tm-Date.parse(candles[i].time)>=300000)return [];
        const x=24+(i+.5)*dx;return '<circle cx="'+x+'" cy="'+y(p)+'" r="4" fill="'+(k==='entry'?'#60a5fa':'#fbbf24')+'"><title>'+esc(k+' '+t.external_ticket+' at '+date(at))+'</title></circle>';
      })).join('');
      el.innerHTML='<svg viewBox="0 0 900 250" role="img" aria-label="Verified market provider candlesticks with recorded entry and exit markers">'+elements+marks+'<text x="24" y="241">'+esc(date(candles[0].time))+'</text><text x="884" y="241" text-anchor="end">'+esc(date(candles.at(-1).time))+'</text></svg><div class="nx3-legend"><span>● Recorded entries</span><span>● Recorded exits</span></div><p class="nx3-meta">Provider: '+esc(candleSource)+' · Provider prices may differ from broker fills. Off-chart or outside-range tickets remain in the timeline.</p>';
    }
    s$('[data-nx3-symbol]').onchange=e=>{symbol=e.target.value;candleKey='';candleVersion++;renderReview();};
    s$('[data-nx3-candles]').onclick=async()=>{
      if(!scope()||!symbol)return;const key=day+'|'+symbol,version=++candleVersion;candleKey=key;candles=[];candleStatus='Loading real historical candles…';renderReview();
      try{const r=await api('/api/v3/nexus/candles?'+new URLSearchParams({account_id:accountId,day,symbol,time_zone:zone}),{},30000);if(disposed||version!==candleVersion||key!==day+'|'+symbol)return;candles=r.candles||[];candleSource=r.source||'';candleStatus=r.available?'Verified provider candles loaded.':r.reason||'No historical market data.';}
      catch(e){if(version!==candleVersion)return;candleStatus=e.message;}renderReview();
    };
    renderChart();renderPressure();renderReview();updatePrism();refresh();
    const timer=setInterval(()=>{if(!top.isConnected){destroy();return;}if(!document.hidden&&!press&&!$('[data-nx3-hold-dialog]').open)refresh();},15000);
    function destroy(){if(disposed)return;disposed=true;cancelPress();clearInterval(timer);clearInterval(prismTimer);window.removeEventListener('blur',cancelPress);window.removeEventListener('pointerup',cancelPress,true);window.removeEventListener('pointercancel',cancelPress,true);prism.remove();candleVersion++;}
    return {activity(value){if(disposed)return;prism.dataset.activity=['thinking','speaking'].includes(value)?value:'observer';const mood=prism.querySelector('[data-prism-mood]');if(value==='thinking'||value==='speaking')mood.textContent=value.toUpperCase();else updatePrism();},selectDay(v){if(day!==v){day=v;candleKey='';candleVersion++;}renderReview();},update(next){data=next;renderReview();},privacy(value){privateMode=!!value;renderChart();renderPressure();renderReview();updatePrism();},destroy};
  }
  window.WisdoNexusV3={mount};
})();
