(() => {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const dateKey = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  const localDate = d => new Date(d+'T12:00:00');
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const localDay = raw => raw?.length===10 ? raw : raw && Number.isFinite(Date.parse(raw)) ? dateKey(new Date(raw)) : '';
  const shortTime = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}) : '—';
  const finite = v => v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v));
  const sign = v => finite(v) && Number(v)>0?'positive':finite(v)&&Number(v)<0?'negative':'muted';
  const req = (method,body) => ({method,headers:{'X-WISDO-Calendar':'1'},body:JSON.stringify(body||{})});
  const API='/api/v2/calendar/google';
  let cleanup = null;
  function mount({container,api,ledger,accountId,readAccountId,getLocalItems,selectDay,refreshLedger,onLedgerUpdated,createLocal,onPrivacy,notify}) {
    cleanup?.();
    if(!container) return;
    let data=ledger||{account:{},open:[],closed:[],coverage:{}}, selected=dateKey(new Date()),cursor=localDate(selected), view='month',layer='combined', privacy=false, tab='open', query='', google={configured:false,connected:false}, googleEvents=[], googleCalendars=[], importCalendar='', busy=false, status='', googleStatus='', tracker=null, rangeVersion=0, timer=null, disposed=false, dialogEvent=null;
    let monthArchiveRows=[],monthArchiveCursor=null,monthArchiveKey='',monthArchiveMessage='',monthArchiveBusy=false,ledgerBusy=false;
    const $=q=>container.querySelector(q);
    const tradeKey=t=>String(t.account_id)+'|'+String(t.external_ticket||t.id);
    const mergeClosed=(previous,current)=>[...new Map([...previous,...current].map(t=>[tradeKey(t),t])).values()].sort((a,b)=>Date.parse(b.closed_at)-Date.parse(a.closed_at));
    let priorBase=null,priorMonth=null,mergedView=[];
    const visibleClosed=()=>{
      if(priorBase!==data.closed||priorMonth!==monthArchiveRows){priorBase=data.closed;priorMonth=monthArchiveRows;mergedView=mergeClosed(monthArchiveRows,data.closed||[]);}
      return mergedView;
    };
    const account=()=>data.account||{};
    const money=v=>{
      if(!finite(v))return '—';if(privacy)return '••••';
      const cur=account().currency;
      try{return cur?new Intl.NumberFormat(undefined,{style:'currency',currency:cur,maximumFractionDigits:2}).format(Number(v)):Number(v).toLocaleString(undefined,{maximumFractionDigits:2})+' acct.';}
      catch{return Number(v).toLocaleString(undefined,{maximumFractionDigits:2})+' acct.';}
    };
    const compact=v=>{if(privacy)return '••••';const n=Number(v);return (n>0?'+':n<0?'−':'')+new Intl.NumberFormat(undefined,{notation:'compact',maximumFractionDigits:1}).format(Math.abs(n));};
    const stats=rows=>({count:rows.length,net:rows.filter(t=>finite(t.pnl)).reduce((n,t)=>n+Number(t.pnl),0),wins:rows.filter(t=>finite(t.pnl)&&Number(t.pnl)>0).length,losses:rows.filter(t=>finite(t.pnl)&&Number(t.pnl)<0).length,known:rows.filter(t=>finite(t.pnl)).length});
    const closedOn=day=>visibleClosed().filter(t=>t.calendar_date===day);
    const shownEvents=day=>[...getLocalItems().filter(x=>{const start=x.date||localDay(x.startsAt),end=localDay(x.endsAt);return start===day||(x.type==='event'&&start&&start<day&&end&&day<end);}).map(x=>({id:x.id,title:x.title||x.body||'Note',source:'WISDO',type:x.type,allDay:!String(x.startsAt||'').includes('T'),start:x.startsAt||x.date})),...googleEvents.filter(x=>{const start=localDay(x.start),end=localDay(x.end);return start===day||(start&&start<day&&end&&day<end);}).map(x=>({...x,source:'Google'}))];
    const monthRange=()=>[new Date(cursor.getFullYear(),cursor.getMonth(),1),new Date(cursor.getFullYear(),cursor.getMonth()+1,1)];
    const monthRows=()=>{const [a,b]=monthRange();return visibleClosed().filter(t=>t.calendar_date>=dateKey(a)&&t.calendar_date<dateKey(b));};
    const isLive=()=>{const a=account(),stamp=Date.parse(a.source==='mt4_reporter'?a.reporter_snapshot_at:a.last_sync_at);return Number.isFinite(stamp)&&Date.now()-stamp>=-5000&&Date.now()-stamp<120000;};
    const accountName=()=>account().nickname||accountId||'No account selected';
    const validTarget=()=>accountId&&String(readAccountId())===String(accountId);
    function safeNotice(message,tone='ok'){status=message;const x=$('[data-nx-status]');if(x){x.textContent=message;x.dataset.tone=tone;}notify?.(message,tone);}
    container.innerHTML=`
      <div class="nx2-hero">
        <div><div class="nx2-eyebrow"><span class="nx2-scan-dot"></span> TEMPORAL COMMAND CENTER</div><h1>Trading <span>Calendar</span></h1><div class="nx2-account" data-nx-account></div></div>
        <div class="nx2-actions"><button type="button" data-nx-action="privacy" aria-pressed="false">Privacy</button><button type="button" data-nx-action="refresh">↻ Refresh</button><button type="button" class="nx2-primary" data-nx-action="new">＋ Event</button></div>
      </div>
      <div class="nx2-kpis" data-nx-kpis></div>
      <div class="nx2-control">
        <div><small>ACCOUNT EXECUTION</small><strong data-nx-target></strong><span class="nx2-sub">Commands target this selected account — not the historical day.</span></div>
        <div class="nx2-execution"><button type="button" class="nx2-close-win" data-nx-close="profitable">✓ Profit Secure</button><button type="button" class="nx2-close-loss" data-nx-close="losing">− Close Losing</button><button type="button" class="nx2-close-all" data-nx-close="all">■ Close All</button></div>
        <p class="nx2-status" data-nx-status role="status" aria-live="polite"></p><p class="nx2-status" data-nx-tracker></p>
      </div>
      <div class="nx2-main">
        <section class="nx2-panel nx2-calendar">
          <div class="nx2-panel-head"><div><small>TRADING PERFORMANCE &amp; SCHEDULE</small><h2 data-nx-month></h2></div><div class="nx2-actions"><button data-nx-action="prev" aria-label="Previous period">‹</button><button data-nx-action="today">Today</button><button data-nx-action="next" aria-label="Next period">›</button></div></div>
          <div class="nx2-options"><div class="nx2-segment"><button data-nx-view="month">Month</button><button data-nx-view="week">Week</button><button data-nx-view="agenda">Agenda</button></div><div class="nx2-segment"><button data-nx-layer="combined">Combined</button><button data-nx-layer="trades">Trades</button><button data-nx-layer="schedule">Schedule</button></div></div>
          <div data-nx-grid></div><div class="nx2-legend"><span><i class="win"></i>Profit</span><span><i class="loss"></i>Loss</span><span><i class="schedule"></i>Event</span><span>— No recorded trades</span></div>
          <div class="nx2-coverage" data-nx-coverage></div><div class="nx2-actions"><button type="button" data-nx-action="history-more" hidden>Load more recorded trades</button><span class="nx2-coverage" data-nx-history-status role="status"></span></div>
        </section>
        <section class="nx2-panel nx2-insight">
          <div class="nx2-panel-head"><div><small>SELECTED DAY</small><h2 data-nx-day></h2></div><button type="button" data-nx-action="replay">Trade Intelligence ↓</button></div>
          <div data-nx-daymetrics></div><div data-nx-curve></div>
          <div class="nx2-schedule-head"><h3>Day agenda</h3><button data-nx-action="new" class="nx2-small">＋</button></div><div data-nx-events></div>
          <div class="nx2-google"><div><strong>Google Calendar</strong><small data-nx-google></small></div><div class="nx2-actions" data-nx-google-actions></div></div>
          <div data-nx-google-import></div><p class="nx2-status" data-nx-google-status role="status" aria-live="polite"></p>
          <button type="button" class="nx2-export" data-nx-action="export" hidden>Export day summary to Google</button>
        </section>
      </div>
      <section class="nx2-panel nx2-ledger">
        <div class="nx2-panel-head"><div><small>ACCOUNT LEDGER</small><h2>Live positions &amp; trade history</h2></div><div class="nx2-actions"><div class="nx2-segment"><button data-nx-tab="open">Open</button><button data-nx-tab="day">Selected day</button><button data-nx-tab="month">Month</button></div><input type="search" data-nx-search placeholder="Symbol or ticket" aria-label="Search trades"></div></div>
        <div data-nx-table></div>
      </section>
      <dialog class="nx2-dialog" data-nx-dialog><form data-nx-event-form>
        <div class="nx2-panel-head"><h2 data-nx-dialog-title>New event</h2><button type="button" data-nx-action="cancel" aria-label="Close dialog">×</button></div>
        <label>Destination<select name="destination"><option value="wisdo">WISDO private calendar</option><option value="google">Google · WISDO Nexus</option></select></label><label>WISDO item type<select name="localType"><option value="event">Event</option><option value="note">Private note</option><option value="lesson">Trading lesson</option><option value="goal">Goal</option></select></label><label>Title<input name="title" maxlength="160" required></label>
        <label>Description<textarea name="description" maxlength="2000" rows="3"></textarea></label>
        <label class="nx2-check"><input type="checkbox" name="allDay"> All day</label>
        <label>Starts<input name="start" required type="datetime-local"></label><label>Ends (exclusive for all-day events)<input name="end" required type="datetime-local"></label>
        <label data-nx-repeat>Repeat (Google only)<select name="repeat"><option value="">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option></select></label><label>Google reminder<select name="reminder"><option value="">None</option><option value="5">5 minutes</option><option value="15">15 minutes</option><option value="30">30 minutes</option><option value="60">1 hour</option></select></label>
        <label class="nx2-check"><input type="checkbox" name="busy" checked> Mark as busy</label>
        <p data-nx-dialog-status role="status"></p><button type="submit" class="nx2-primary">Save event</button>
      </form></dialog>`;
    function renderKpis(){
      const a=account(),m=stats(monthRows()),days=new Map();
      for(const t of monthRows())if(finite(t.pnl))days.set(t.calendar_date,(days.get(t.calendar_date)||0)+Number(t.pnl));
      const winDays=[...days.values()].filter(n=>n>0).length;
      const cards=[['Balance',money(a.balance),'neutral'],['Equity',money(a.equity),'neutral'],['Floating P/L',money(a.floating_pl),sign(a.floating_pl)],['Month recorded P/L',m.known?money(m.net):'—',sign(m.net)],['Profit days',days.size?winDays+'/'+days.size:'—','neutral'],['Open / pending',String(data.open.length),'neutral']];
      $('[data-nx-kpis]').innerHTML=cards.map(([label,val,tone])=>`<article><small>${label}</small><strong class="${tone}">${esc(val)}</strong></article>`).join('');
      $('[data-nx-account]').innerHTML=`<span class="${isLive()?'positive':'muted'}">● ${isLive()?'REPORTER LIVE':'REPORTER STALE / UNKNOWN'}</span> · ${esc(accountName())} · ${esc(tz)}`;
      $('[data-nx-target]').textContent=accountName();
      container.querySelectorAll('[data-nx-close]').forEach(b=>b.disabled=busy||!validTarget());
      $('[data-nx-coverage]').textContent=(account().source==='mt4_reporter'&&!account().reporter_ledger_at?'Waiting for trade ledger synchronization. ':!isLive()&&accountId?'Account snapshot is not live. ':'')+(data.coverage?.earliest?'Recorded ledger coverage '+data.coverage.earliest+' to '+data.coverage.latest+' · '+(data.coverage?.archiveAvailable?(data.coverage.archiveTruncated?'Durable history · older pages available.':'Durable history · completeness depends on broker records.'):'Archive unavailable; retained history may be incomplete.'):'No recorded closed trade coverage for this account.');
      const more=$('[data-nx-action="history-more"]');more.hidden=!(monthArchiveCursor||monthArchiveMessage.startsWith('Archive unavailable'));more.disabled=monthArchiveBusy;more.textContent=monthArchiveCursor?'Load more recorded trades':'Retry month history';
      $('[data-nx-history-status]').textContent=monthArchiveMessage;
    }
    function renderGrid(){
      const [a,b]=monthRange(),m=stats(monthRows()),max=Math.max(1,...Array.from({length:31},(_,i)=>Math.abs(stats(closedOn(dateKey(new Date(a.getFullYear(),a.getMonth(),i+1)))).net)));
      $('[data-nx-month]').textContent=cursor.toLocaleDateString(undefined,{month:'long',year:'numeric'});
      for(const key of ['view','layer','tab'])container.querySelectorAll('[data-nx-'+key+']').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset['nx'+key[0].toUpperCase()+key.slice(1)]===({view,layer,tab})[key])));
      let days=[];
      if(view==='week'){
        const start=localDate(selected);start.setDate(start.getDate()-start.getDay());
        days=Array.from({length:7},(_,i)=>{const d=new Date(start);d.setDate(d.getDate()+i);return d;});
      } else if(view==='agenda')days=Array.from({length:new Date(b.getFullYear(),b.getMonth(),0).getDate()},(_,i)=>new Date(a.getFullYear(),a.getMonth(),i+1)).filter(d=>closedOn(dateKey(d)).length||shownEvents(dateKey(d)).length||dateKey(d)===selected);
      else {
        const start=new Date(a);start.setDate(a.getDate()-a.getDay());
        const count=Math.ceil((a.getDay()+new Date(a.getFullYear(),a.getMonth()+1,0).getDate())/7)*7;
        days=Array.from({length:count},(_,i)=>new Date(start.getFullYear(),start.getMonth(),start.getDate()+i));
      }
      const grid=$('[data-nx-grid]');
      grid.className=view==='agenda'?'nx2-agenda-grid':'nx2-date-grid';
      const weekdays=view==='agenda'?'':['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=>`<span class="nx2-weekday">${d}</span>`).join('');
      grid.innerHTML=weekdays+days.map(d=>{const key=dateKey(d),s=stats(closedOn(key)),events=shownEvents(key),today=key===dateKey(new Date()),trade=layer!=='schedule',schedule=layer!=='trades',tone=trade&&s.known?(s.net>0?'win':s.net<0?'loss':'flat'):'empty';
        return `<button type="button" class="nx2-date ${tone} ${d.getMonth()!==cursor.getMonth()?'outside':''}" style="--nx-intensity:${Math.min(1,Math.abs(s.net)/max).toFixed(2)}" data-nx-date="${key}" aria-pressed="${key===selected}" aria-label="${esc(key+(s.known&&trade?' recorded P/L '+money(s.net):'')+(schedule?' '+events.length+' events':''))}"><span class="nx2-date-top"><b>${view==='agenda'?esc(d.toLocaleDateString(undefined,{weekday:'short',day:'numeric'})):d.getDate()}</b>${today?'<i title="Today"></i>':''}</span>${trade&&s.known?`<strong class="${sign(s.net)}">${esc(compact(s.net))}</strong><small>${s.count} trades</small>`:trade?'<small>—</small>':''}${schedule&&events.length?`<span class="nx2-eventdot">${events.length} event${events.length!==1?'s':''}</span>`:''}</button>`;
      }).join('');
    }
    function renderCurve(rows){
      const valid=rows.filter(x=>finite(x.pnl)).sort((a,b)=>Date.parse(a.closed_at)-Date.parse(b.closed_at));
      if(!valid.length)return '<div class="nx2-empty">No recorded closed trades for this day.</div>';
      let total=0;const values=[0,...valid.map(t=>total+=Number(t.pnl))],min=Math.min(...values),max=Math.max(...values),span=Math.max(max-min,1);
      const samples=values.length<=120?values:Array.from({length:120},(_,i)=>values[Math.round(i*(values.length-1)/119)]);
      const coords=samples.map((n,i)=>[i/(samples.length-1)*300,78-(n-min)/span*66]);
      const points=coords.map(([x,y])=>x.toFixed(1)+','+y.toFixed(1)).join(' '),zero=78-(0-min)/span*66,stroke=total>=0?'#5ce8b3':'#ff8292';
      return `<div class="nx2-curve"><small>CUMULATIVE RECORDED REALIZED P/L</small><svg viewBox="0 0 300 90" role="img" aria-label="Recorded cumulative realized profit and loss"><line x1="0" y1="${zero}" x2="300" y2="${zero}" stroke="#405766" stroke-dasharray="4 4"/><polyline points="${points}" fill="none" stroke="${stroke}" stroke-width="2.5" vector-effect="non-scaling-stroke"/><circle cx="300" cy="${coords.at(-1)[1]}" r="3" fill="${stroke}"/></svg><p>Closed-trade sequence, not an equity curve.</p></div>`;
    }
    function renderDay(){
      const rows=closedOn(selected),s=stats(rows),events=shownEvents(selected);
      $('[data-nx-day]').textContent=localDate(selected).toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});
      $('[data-nx-daymetrics]').innerHTML=`<div class="nx2-day-hero"><div><small>REALIZED P/L</small><strong class="${sign(s.net)}">${s.known?esc(money(s.net)):'—'}</strong></div><div><small>WIN RATE</small><strong>${s.known?Math.round(s.wins/s.known*100)+'%':'—'}</strong></div></div><div class="nx2-day-mini"><span>${s.count} closed</span><span class="positive">${s.wins} wins</span><span class="negative">${s.losses} losses</span></div>`;
      $('[data-nx-curve]').innerHTML=renderCurve([...rows]);
      $('[data-nx-events]').innerHTML=events.length?events.map(e=>`<article class="nx2-event"><span class="nx2-event-icon ${e.source==='Google'?'google':''}">●</span><div><strong>${esc(e.title)}</strong><small>${esc(e.imported?'Google · read-only':e.source)} · ${e.allDay?'All day':esc(shortTime(e.start))}${e.report?' · Trading report':''}</small></div>${e.source==='Google'&&!e.imported?`<div class="nx2-actions">${e.report?'':`<button data-nx-edit="${esc(e.id)}" aria-label="Edit event">Edit</button>`}<button data-nx-delete="${esc(e.id)}" aria-label="Delete event">×</button></div>`:''}</article>`).join(''):'<p class="nx2-empty">Nothing scheduled. Select + to add an event.</p>';
      $('[data-nx-action="export"]').hidden=!(google.connected&&s.known&&validTarget());
    }
    function renderGoogle(){
      $('[data-nx-google]').textContent=google.connected?(privacy?'Google account linked':google.email||'Google account linked')+' · WISDO Nexus':google.configured?'Link a Google account':'Google connection needs server setup';
      $('[data-nx-google-actions]').innerHTML=google.connected?'<button data-nx-action="sync">Sync</button><button data-nx-action="connect">Switch / reconnect</button><button data-nx-action="disconnect">Disconnect</button>':'<button class="nx2-primary" data-nx-action="connect">Link Google account</button>';
      $('[data-nx-google-import]').innerHTML=google.connected?(google.canImport?'<label>Optional read-only Google calendar <select data-nx-import><option value="">WISDO calendar only</option>'+googleCalendars.map(c=>'<option value="'+esc(c.id)+'" '+(importCalendar===c.id?'selected':'')+'>'+esc(privacy?'Private calendar':c.title)+'</option>').join('')+'</select></label>':'<button data-nx-action="connect-personal">Allow personal calendar reading</button>'):'';
      $('[data-nx-google-status]').textContent=googleStatus||(!google.configured&&google.missing?.length?'Server setup required: '+google.missing.join(', ')+'.':'');
    }
    async function loadGoogleCalendars(){
      if(!google.connected||!google.canImport)return;
      try{const r=await api(API+'/calendars');if(!disposed){googleCalendars=r.calendars||[];renderGoogle();}}catch(err){googleStatus=err.message;renderGoogle();}
    }
    function renderTable(){
      let rows=tab==='open'?data.open:tab==='day'?closedOn(selected):monthRows();
      if(query)rows=rows.filter(t=>`${t.symbol} ${t.external_ticket} ${t.side}`.toLowerCase().includes(query.toLowerCase()));
      const limited=rows.slice(0,200);
      $('[data-nx-table]').innerHTML=limited.length?`<div class="nx2-table-scroll"><table><thead><tr><th>Symbol / ticket</th><th>Side</th><th>Lots</th><th>${tab==='open'?'Opened':'Closed'}</th><th>Status</th><th>${tab==='open'?'Recorded floating P/L':'Realized P/L'}</th><th>Action</th></tr></thead><tbody>${limited.map(t=>`<tr><td><strong>${esc(t.symbol||'—')}</strong><small>${esc(t.external_ticket||'—')}</small></td><td>${esc(String(t.side||'').toUpperCase())}</td><td>${esc(t.lot_size??t.lots??'—')}</td><td>${esc((tab==='open'?t.opened_at:t.closed_at)?new Date(tab==='open'?t.opened_at:t.closed_at).toLocaleString():'—')}</td><td>${esc(t.status)}</td><td class="${sign(t.pnl)}">${esc(money(t.pnl))}</td><td>${tab==='open'&&t.status==='open'&&t.external_ticket&&validTarget()?`<button data-nx-ticket="${esc(t.id)}" ${busy?'disabled':''}>Close ticket</button>`:'—'}</td></tr>`).join('')}</tbody></table></div>${rows.length>200?`<p class="nx2-empty">Showing 200 of ${rows.length} matching retained records. Use search to narrow.</p>`:''}`:'<p class="nx2-empty">No matching recorded positions.</p>';
    }
    function renderAll(){if(disposed)return;renderKpis();renderGrid();renderDay();renderTable();renderGoogle();$('[data-nx-tracker]').textContent=tracker?'Latest bulk close: '+String(tracker.label||tracker.mode||'Command')+' · '+String(tracker.status||'queued'):'No bulk close tracker loaded.';}
    async function refreshTracker(){if(!validTarget())return;try{const r=await api('/api/v2/trades/compound-trackers?'+new URLSearchParams({account_id:accountId,limit:'1'}));if(!disposed){tracker=r.trackers?.[0]||null;renderAll();}}catch{}}
    async function syncGoogle(){
      if(!google.connected)return;
      const version=++rangeVersion,[a,b]=monthRange(),start=new Date(a),end=new Date(b);
      start.setDate(start.getDate()-7);end.setDate(end.getDate()+7);
      googleStatus='Reading Google calendar…';renderGoogle();
      try{const parameters={from:dateKey(start),to:dateKey(end),time_zone:tz};const r=await api(API+'/events?'+new URLSearchParams(parameters));let imported=[];if(importCalendar){const external=await api(API+'/events?'+new URLSearchParams({...parameters,import_calendar:importCalendar}));imported=external.events||[];}if(version!==rangeVersion||disposed)return;googleEvents=[...(r.events||[]),...imported];googleStatus=r.truncated?'Loaded first 2,000 events; range may be incomplete.':'Synced '+new Date().toLocaleTimeString();renderAll();}
      catch(e){if(version!==rangeVersion||disposed)return;googleStatus=e.message;googleEvents=[];renderAll();}
    }
    async function refresh({quiet=false}={}){
      if(busy||ledgerBusy||disposed||!validTarget())return;
      ledgerBusy=true;
      try{
        const next=await refreshLedger();if(disposed||!validTarget())return;
        if(next.coverage?.archiveAvailable===false&&String(next.account?.id)===String(data.account?.id)){
          next.closed=mergeClosed(data.closed||[],next.closed||[]).slice(0,4000);
          next.coverage={...next.coverage,earliest:next.closed.at(-1)?.calendar_date||null,latest:next.closed[0]?.calendar_date||null,closedCount:next.closed.length};
        }
        data=next;onLedgerUpdated(next);renderAll();if(!quiet)safeNotice('Recorded account ledger refreshed.');refreshTracker();
      }catch(e){if(!quiet)safeNotice(e.message,'error');}
      finally{ledgerBusy=false;}
    }
    function currentMonthKey(){return dateKey(monthRange()[0]);}
    async function loadMonthHistory(more=false){
      if(disposed||!validTarget())return;
      const key=currentMonthKey();
      if(monthArchiveBusy)return;
      if(!more&&monthArchiveKey===key&&!monthArchiveMessage.startsWith('Archive unavailable'))return;
      if(monthArchiveKey!==key){monthArchiveRows=[];monthArchiveCursor=null;monthArchiveKey=key;}
      monthArchiveBusy=true;monthArchiveMessage='Reading recorded history for this month…';renderKpis();
      try{
        const [from,to]=monthRange();from.setDate(from.getDate()-7);to.setDate(to.getDate()+7);
        const params={account_id:String(accountId),from:from.toISOString(),to:to.toISOString(),limit:'500'};
        if(more&&monthArchiveCursor){params.before_at=monthArchiveCursor.beforeAt;params.before_ticket=monthArchiveCursor.beforeTicket;}
        const page=await api('/api/v2/trades/history?'+new URLSearchParams(params));
        if(disposed||!validTarget()||key!==currentMonthKey())return;
        const rows=(page.rows||[]).filter(t=>String(t.account_id)===String(accountId)&&t.status==='closed'&&Number.isFinite(Date.parse(t.closed_at))).map(t=>({...t,calendar_date:dateKey(new Date(t.closed_at))}));
        monthArchiveRows=mergeClosed(more?monthArchiveRows:[],rows);
        monthArchiveCursor=page.next||null;
        monthArchiveMessage=monthArchiveCursor?'More recorded history is available for this month.':monthArchiveRows.length?'Loaded archived records for this month.':'No additional archived trades for this month.';
      }catch(e){if(!disposed&&key===currentMonthKey())monthArchiveMessage='Archive unavailable. Previously recorded trades retained; retry month history.';}
      finally{monthArchiveBusy=false;if(!disposed&&validTarget()){renderAll();if(key!==currentMonthKey())loadMonthHistory();}}
    }
    function chooseDay(day){selected=day;cursor=localDate(day);renderAll();selectDay(day);loadMonthHistory();}
    function navigate(step){
      if(view==='week'){const d=localDate(selected);d.setDate(d.getDate()+step*7);selected=dateKey(d);cursor=d;}
      else{cursor=new Date(cursor.getFullYear(),cursor.getMonth()+step,1,12);selected=dateKey(cursor);}
      renderAll();selectDay(selected);syncGoogle();loadMonthHistory();
    }
    function openEvent(event=null){
      const dialog=$('[data-nx-dialog]'),f=$('[data-nx-event-form]');dialogEvent=event;
      const asInput=raw=>{const d=new Date(raw);if(!Number.isFinite(d.getTime()))return '';return dateKey(d)+'T'+String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');};
      f.reset();f.elements.destination.options[1].disabled=!google.connected;f.elements.destination.value=google.connected?'google':'wisdo';f.elements.destination.disabled=!!event;f.elements.repeat.disabled=!google.connected||!!event;f.elements.reminder.disabled=f.elements.busy.disabled=!google.connected;f.elements.title.value=event?.title||'';f.elements.description.value=event?.description||'';f.elements.allDay.checked=event?.allDay??false;
      f.elements.start.type=f.elements.end.type=f.elements.allDay.checked?'date':'datetime-local';
      f.elements.start.value=event?(event.allDay?event.start:asInput(event.start)):selected+'T09:00';
      f.elements.end.value=event?(event.allDay?event.end:asInput(event.end)):selected+'T10:00';f.elements.reminder.value=event?.reminder==null?'':String(event.reminder);f.elements.busy.checked=event?.busy??true;
      $('[data-nx-dialog-title]').textContent=event?'Edit Google event':'New calendar event';$('[data-nx-dialog-status]').textContent='';
      dialog.showModal();
    }
    async function executeClose(mode,ticket){
      if(busy||!validTarget())return;
      const target=String(accountId),label=mode==='profitable'?'close current profitable positions':mode==='losing'?'close current losing positions':mode==='ticket'?'close the selected ticket':'close ALL open positions';
      const trade=ticket?data.open.find(t=>String(t.id)===String(ticket)&&t.status==='open'&&String(t.account_id)===target):null;
      if(ticket&&!trade)return safeNotice('Ticket no longer belongs to this open account ledger.','warn');
      if(!confirm(`Send an immediate request to ${label} on ${accountName()}?${ticket?' Ticket '+trade.external_ticket+'.':''} ${isLive()?'':'Reporter data may be stale. '}The execution price and final P/L may change. This is a real trading action.`))return;
      if(!validTarget())return safeNotice('Account changed. Request cancelled.','warn');
      busy=true;renderKpis();renderTable();
      try{const r=await api(ticket?'/api/v2/trades/'+encodeURIComponent(ticket)+'/close':'/api/v2/trades/close-bulk',{method:'POST',body:JSON.stringify(ticket?{confirmation:'confirmed'}:{account_id:target,mode,confirmation:'confirmed'})},30000);
        if(!r.queued)throw new Error('Server did not confirm queue acceptance.');
        safeNotice('Close command queued. Waiting for terminal confirmation; not yet confirmed executed.');
      }catch(e){safeNotice(e.message+' — verify terminal and command status before retrying.','error');}
      finally{busy=false;renderKpis();renderTable();refresh({quiet:true});}
    }
    container.addEventListener('input',e=>{if(e.target.matches('[data-nx-search]')){query=e.target.value;renderTable();}});
    container.addEventListener('change',e=>{if(e.target.matches('[data-nx-import]')){importCalendar=e.target.value;syncGoogle();return;}if(e.target.name==='destination'){const f=$('[data-nx-event-form]');f.elements.localType.disabled=e.target.value==='google';f.elements.repeat.disabled=e.target.value!=='google';f.elements.reminder.disabled=f.elements.busy.disabled=e.target.value!=='google';if(f.elements.repeat.disabled){f.elements.repeat.value='';f.elements.reminder.value='';}}if(e.target.name==='allDay'){const f=$('[data-nx-event-form]'),all=e.target.checked;f.elements.start.type=f.elements.end.type=all?'date':'datetime-local';f.elements.start.value=all?selected:selected+'T09:00';const tomorrow=localDate(selected);tomorrow.setDate(tomorrow.getDate()+1);f.elements.end.value=all?dateKey(tomorrow):selected+'T10:00';}});
    $('[data-nx-event-form]').onsubmit=async e=>{
      e.preventDefault();const f=e.currentTarget,btn=f.querySelector('[type=submit]'),all=f.elements.allDay.checked;
      btn.disabled=true;$('[data-nx-dialog-status]').textContent='Saving…';
      try{const body={localType:f.elements.localType.value,title:f.elements.title.value,description:f.elements.description.value,allDay:all,start:all?f.elements.start.value:new Date(f.elements.start.value).toISOString(),end:all?f.elements.end.value:new Date(f.elements.end.value).toISOString(),reminder:f.elements.reminder.value,busy:f.elements.busy.checked,timeZone:tz,etag:dialogEvent?.etag,repeat:f.elements.repeat.disabled?'':f.elements.repeat.value};if(f.elements.destination.value==='wisdo'&&!dialogEvent){if(!createLocal)throw new Error('Private calendar unavailable.');await createLocal({...body,date:all?body.start:localDay(body.start)});$('[data-nx-dialog]').close();renderAll();selectDay(selected);}else{await api(API+'/events'+(dialogEvent?'/'+encodeURIComponent(dialogEvent.id):''),req(dialogEvent?'PATCH':'POST',body));$('[data-nx-dialog]').close();await syncGoogle();}}
      catch(err){$('[data-nx-dialog-status]').textContent=err.message;}
      finally{btn.disabled=false;}
    };
    container.addEventListener('click',async e=>{
      const b=e.target.closest('button');if(!b||b.disabled||disposed)return;
      if(b.dataset.nxDate){const month=cursor.getMonth(),year=cursor.getFullYear();chooseDay(b.dataset.nxDate);if(month!==cursor.getMonth()||year!==cursor.getFullYear())syncGoogle();return;}
      if(b.dataset.nxView){view=b.dataset.nxView;renderAll();return;}
      if(b.dataset.nxLayer){layer=b.dataset.nxLayer;renderAll();return;}
      if(b.dataset.nxTab){tab=b.dataset.nxTab;renderAll();return;}
      if(b.dataset.nxClose){executeClose(b.dataset.nxClose);return;}
      if(b.dataset.nxTicket){executeClose('ticket',b.dataset.nxTicket);return;}
      if(b.dataset.nxEdit){openEvent(googleEvents.find(x=>x.id===b.dataset.nxEdit));return;}
      if(b.dataset.nxDelete){
        const event=googleEvents.find(x=>x.id===b.dataset.nxDelete);if(!event||!confirm('Delete '+event.title+' from the WISDO Google calendar?'))return;
        try{await api(API+'/events/'+encodeURIComponent(event.id),req('DELETE',{etag:event.etag}));await syncGoogle();}catch(err){safeNotice(err.message,'error');}return;
      }
      const a=b.dataset.nxAction;if(!a)return;
      if(a==='prev'||a==='next')return navigate(a==='prev'?-1:1);
      if(a==='today'){chooseDay(dateKey(new Date()));return syncGoogle();}
      if(a==='privacy'){privacy=!privacy;onPrivacy?.(privacy);b.setAttribute('aria-pressed',String(privacy));container.closest('.calendar-nexus')?.classList.toggle('nx2-private',privacy);renderAll();return;}
      if(a==='refresh'){await refresh();monthArchiveKey='';loadMonthHistory();return syncGoogle();}
      if(a==='history-more')return loadMonthHistory(Boolean(monthArchiveCursor));
      if(a==='new')return openEvent();
      if(a==='cancel')return $('[data-nx-dialog]').close();
      if(a==='replay')return document.querySelector('#nexus-v3-studio')?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
      if(a==='sync')return syncGoogle();
      if(a==='connect'||a==='connect-personal'){if(!google.configured){googleStatus='Google Cloud administrator must configure '+(google.missing||[]).join(', ')+'. Callback: '+(google.callback||'not configured');renderGoogle();return;}if(google.connected&&a==='connect'&&!confirm('Replace or reconnect the linked Google account? Existing Google calendar events are retained.'))return;try{const r=await api(API+'/connect',req('POST',{includePersonal:a==='connect-personal'||!!google.canImport}));location.assign(r.url);}catch(err){googleStatus=err.message;renderGoogle();}return;}
      if(a==='disconnect'){if(!confirm('Disconnect WISDO from Google? Existing Google events will be retained.'))return;try{await api(API+'/disconnect',req('POST'));google.connected=false;rangeVersion++;googleEvents=[];googleStatus='Disconnected; existing Google calendar retained.';renderAll();}catch(err){safeNotice(err.message,'error');}return;}
      if(a==='export'){
        const exportDay=selected;
        if(!confirm('Export a recorded trading summary to your WISDO Google calendar?'))return;
        const includeAmounts=!privacy&&confirm('Include realized monetary P/L in this private Google event? Cancel exports counts only.');
        b.disabled=true;try{await api(API+'/report',req('POST',{accountId,day:exportDay,timeZone:tz,includeAmounts}));googleStatus='Trading day report saved (existing report updated if present).';await syncGoogle();}catch(err){safeNotice(err.message,'error');}finally{b.disabled=false;}return;
      }
    });
    renderAll();selectDay(selected);refreshTracker();if(data.coverage?.archiveTruncated||!data.coverage?.archiveAvailable)loadMonthHistory();
    api(API+'/status').then(r=>{if(disposed)return;google=r;const flag=new URLSearchParams(location.search).get('google');googleStatus=flag==='failed'?('Google authorization failed: '+(new URLSearchParams(location.search).get('reason')||'unknown')+'. Check OAuth consent and callback configuration.'):flag==='connected'?'Google connected.':'';renderAll();if(google.connected){loadGoogleCalendars();syncGoogle();}}).catch(err=>{if(!disposed){googleStatus=err.message;renderGoogle();}});
    timer=setInterval(()=>{if(!container.isConnected){clearInterval(timer);disposed=true;return;}if(!document.hidden&&!busy)refresh({quiet:true});},30000);
    cleanup=()=>{disposed=true;clearInterval(timer);rangeVersion++;};
    return {refreshLocal:()=>renderAll(),destroy:cleanup};
  }
  window.WisdoCalendarNexus={mount};
})();
