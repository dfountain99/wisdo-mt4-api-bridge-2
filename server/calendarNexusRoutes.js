import {readFile} from 'node:fs/promises';
import {getSharedPostgresPool} from '../services/persistenceAdapter.js';
import {encryptCredential,decryptCredential} from './security.js';
import {GOOGLE_CALENDAR_SCOPE,CalendarError,validateDay,validateZone,ledgerForAccount,summarizeDay,buildDailyEvent,buildPlannerEvent,publicGoogleEvent,oauthChallenge,stateHash,googleJson,tokenRequest,calendarPath} from '../services/calendarNexusService.js';

const PREFIX='/api/v2/calendar/google';
export function registerCalendarNexusRoutes(app,{requireUser,loadEcosystemState,synchronizeLedger,readTradeArchive,config={},logger}) {
  const env=process.env;
  const base=()=>String(env.PUBLIC_BASE_URL||config?.api?.publicBaseUrl||'').replace(/\/$/,'');
  const callback=()=>base()+PREFIX+'/callback';
  const ready=()=>Boolean(env.DATABASE_URL&&env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET&&String(env.ENCRYPTION_KEY||'').length>=32&&(/^https:\/\/[^/]+$/.test(base())||(/^http:\/\/localhost(?::\d+)?$/.test(base())&&env.NODE_ENV!=='production')));
  const missing=()=>[!env.DATABASE_URL&&'DATABASE_URL',!env.GOOGLE_CLIENT_ID&&'GOOGLE_CLIENT_ID',!env.GOOGLE_CLIENT_SECRET&&'GOOGLE_CLIENT_SECRET',String(env.ENCRYPTION_KEY||'').length<32&&'ENCRYPTION_KEY',!(/^https:\/\/[^/]+$/.test(base())||(/^http:\/\/localhost(?::\d+)?$/.test(base())&&env.NODE_ENV!=='production'))&&'PUBLIC_BASE_URL'].filter(Boolean);
  const importScopes=['https://www.googleapis.com/auth/calendar.calendarlist.readonly','https://www.googleapis.com/auth/calendar.events.readonly'];
  let init;
  async function pool(){
    if(!ready())throw new CalendarError('Google Calendar is not configured on this server.',503);
    const db=await getSharedPostgresPool({databaseUrl:env.DATABASE_URL,ssl:['1','true','yes','on'].includes(String(env.WISDO_DB_SSL||'true').toLowerCase())});
    if(!init)init=db.query(await readFile(new URL('../migrations/2026-12-17-wisdo-calendar-nexus.sql',import.meta.url),'utf8')).catch(e=>{init=null;throw e;});
    await init;
    return db;
  }
  const uid=req=>String(req.wisdoUser.id);
  const route=fn=>async(req,res)=>{
    try{res.setHeader('Cache-Control','no-store');await fn(req,res);}
    catch(e){const status=e instanceof CalendarError?e.status:500;logger?.warn?.('Calendar Nexus request failed',{status});if(!res.headersSent)res.status(status===401?422:status).json({ok:false,error:e instanceof CalendarError?e.message:'Calendar service unavailable. Please retry.'});}
  };
  // Calendar mutations require the authenticated session AND an explicit same-origin
  // JSON request. OAuth callback is independently bound to user ID + one-time state.
  function protect(req,res,next){
    if(req.get('x-wisdo-calendar')!=='1'||(req.get('origin')&&req.get('origin')!==base()))return res.status(403).json({ok:false,error:'Calendar request origin was not accepted.'});
    next();
  }
  async function connection(req){
    const db=await pool(),r=await db.query('SELECT * FROM wisdo_calendar_google_connections WHERE owner_user_id=$1',[uid(req)]);
    if(!r.rows[0]?.encrypted_refresh_token)throw new CalendarError('Connect your Google Calendar first.',409);
    return r.rows[0];
  }
  async function access(req){
    const row=await connection(req);
    const secret=decryptCredential(row.encrypted_refresh_token);
    if(secret?.owner!==uid(req)||secret?.googleSubject!==row.google_subject)throw new CalendarError('Google connection is invalid. Reconnect.',409);
    const data=await tokenRequest({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,refresh_token:secret.refreshToken,grant_type:'refresh_token'});
    return {row,token:data.access_token,path:calendarPath(row.calendar_id),canImport:!!secret.canImport};
  }
  async function ledger(req){
    if(!req.query.account_id&&!req.body?.accountId)throw new CalendarError('Select a trading account.');
    const accountId=String(req.query.account_id||req.body.accountId),zone=validateZone(req.query.time_zone||req.body?.timeZone||'UTC');
    // Authorization before optional Reporter sync.
    const initial=await loadEcosystemState();
    const acc=initial.tradingAccounts?.[accountId];
    if(!acc||String(acc.user_id)!==uid(req))throw new CalendarError('Trading account not found.',404);
    if(synchronizeLedger)await synchronizeLedger(uid(req),accountId).catch(()=>null);
    const reportDay=req.body?.day?validateDay(req.body.day):null;
    const archiveOptions=reportDay?{from:new Date(Date.parse(reportDay)-86400000).toISOString(),to:new Date(Date.parse(reportDay)+2*86400000).toISOString(),limit:5000}:{};
    const archive=readTradeArchive?await readTradeArchive(uid(req),accountId,archiveOptions).catch(()=>null):null;
    if(reportDay&&archive?.truncated)throw new CalendarError('Recorded history for this day exceeds the report limit; no incomplete report was exported.',409);
    return ledgerForAccount(await loadEcosystemState(),uid(req),accountId,zone,archive);
  }
  app.get('/api/v2/calendar/ledger',requireUser,route(async(req,res)=>res.json({ok:true,...await ledger(req)})));
  app.get(PREFIX+'/status',requireUser,route(async(req,res)=>{
    if(!ready())return res.json({ok:true,configured:false,connected:false,missing:missing(),callback:callback()});
    const db=await pool(),r=await db.query("SELECT updated_at,encrypted_refresh_token,google_subject FROM wisdo_calendar_google_connections WHERE owner_user_id=$1 AND encrypted_refresh_token<>''",[uid(req)]);
    const row=r.rows[0];let secret=null;try{if(row)secret=decryptCredential(row.encrypted_refresh_token);}catch{}
    res.json({ok:true,configured:true,connected:!!secret&&secret.owner===uid(req),connectedAt:row?.updated_at||null,email:secret?.email||null,canImport:!!secret?.canImport,callback:callback()});
  }));
  app.post(PREFIX+'/connect',requireUser,protect,route(async(req,res)=>{
    const db=await pool(),{verifier,challenge,state}=oauthChallenge();
    await db.query('INSERT INTO wisdo_calendar_oauth_states(owner_user_id,state_hash,encrypted_verifier,expires_at) VALUES($1,$2,$3,now()+interval \'10 minutes\') ON CONFLICT(owner_user_id) DO UPDATE SET state_hash=excluded.state_hash,encrypted_verifier=excluded.encrypted_verifier,expires_at=excluded.expires_at',[uid(req),stateHash(state),encryptCredential({owner:uid(req),verifier,includePersonal:req.body?.includePersonal===true})]);
    const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
    for(const [key,value] of Object.entries({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:callback(),response_type:'code',scope:['openid','email',GOOGLE_CALENDAR_SCOPE,...(req.body?.includePersonal===true?importScopes:[])].join(' '),access_type:'offline',prompt:'select_account consent',state,code_challenge:challenge,code_challenge_method:'S256'}))url.searchParams.set(key,value);
    res.json({ok:true,url:url.toString()});
  }));
  app.get(PREFIX+'/callback',requireUser,async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
    try{
      const state=String(req.query.state||'');
      if(!state||state.length>128)throw new CalendarError('Invalid authorization state.');
      const db=await pool();
      const result=await db.query('DELETE FROM wisdo_calendar_oauth_states WHERE owner_user_id=$1 AND state_hash=$2 AND expires_at>now() RETURNING encrypted_verifier',[uid(req),stateHash(state)]);
      if(!result.rows[0]||req.query.error||!req.query.code)throw new CalendarError('Authorization was canceled or expired.');
      const secret=decryptCredential(result.rows[0].encrypted_verifier);
      if(secret?.owner!==uid(req))throw new CalendarError('Invalid authorization owner.');
      const token=await tokenRequest({code:String(req.query.code),client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:callback(),grant_type:'authorization_code',code_verifier:secret.verifier});
      if(!String(token.scope||'').split(' ').includes(GOOGLE_CALENDAR_SCOPE))throw new CalendarError('Calendar permission was not granted.');
      const infoResponse=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+token.access_token},signal:AbortSignal.timeout(12000)});
      if(!infoResponse.ok)throw new CalendarError('Could not verify Google identity.');
      const identity=await infoResponse.json();const subject=String(identity.sub||'');
      if(!subject)throw new CalendarError('Google identity unavailable.');
      const previous=(await db.query('SELECT * FROM wisdo_calendar_google_connections WHERE owner_user_id=$1',[uid(req)])).rows[0];
      // The explicit Link another account action replaces the connection, retaining the previous Google calendar.
      const canImport=importScopes.every(scope=>String(token.scope||'').split(' ').includes(scope));
      const sameAccount=previous?.google_subject===subject;
      const refreshToken=token.refresh_token||(sameAccount&&previous.encrypted_refresh_token?decryptCredential(previous.encrypted_refresh_token)?.refreshToken:null);
      if(!refreshToken)throw new CalendarError('Google did not grant offline access.');
      let calendar;
      if(sameAccount){try{calendar=await googleJson('/calendars/'+encodeURIComponent(previous.calendar_id),token.access_token);}catch(error){if(error.status!==404)throw error;}}
      calendar ||= await googleJson('/calendars',token.access_token,{method:'POST',body:{summary:'WISDO Nexus',description:'Private calendar for WISDO scheduling and optional trading-day reports.'}});
      if(!calendar.id)throw new CalendarError('Google calendar creation did not complete.');
      await db.query('INSERT INTO wisdo_calendar_google_connections(owner_user_id,google_subject,calendar_id,encrypted_refresh_token) VALUES($1,$2,$3,$4) ON CONFLICT(owner_user_id) DO UPDATE SET google_subject=excluded.google_subject,calendar_id=excluded.calendar_id,encrypted_refresh_token=excluded.encrypted_refresh_token,updated_at=now()',[uid(req),subject,calendar.id,encryptCredential({owner:uid(req),googleSubject:subject,refreshToken,email:identity.email_verified===true?String(identity.email||'').slice(0,254):null,canImport})]);
      res.redirect('/app/calendar?google=connected');
    }catch(e){logger?.warn?.('Calendar OAuth callback failed',{status:e.status||500});const reason=req.query.error?'consent_denied':e instanceof CalendarError?(e.message.includes('permission')?'scope_missing':e.message.includes('expired')?'expired':'calendar_unavailable'):'server_error';res.redirect('/app/calendar?google=failed&reason='+reason);}
  });
  app.post(PREFIX+'/disconnect',requireUser,protect,route(async(req,res)=>{
    const db=await pool();await db.query('DELETE FROM wisdo_calendar_oauth_states WHERE owner_user_id=$1',[uid(req)]);await db.query("UPDATE wisdo_calendar_google_connections SET encrypted_refresh_token='',updated_at=now() WHERE owner_user_id=$1",[uid(req)]);
    res.json({ok:true,connected:false});
  }));
  app.get(PREFIX+'/calendars',requireUser,route(async(req,res)=>{
    const {row,token,canImport}=await access(req);
    if(!canImport)return res.json({ok:true,calendars:[],available:false});
    const page=await googleJson('/users/me/calendarList?maxResults=250',token);
    res.json({ok:true,available:true,calendars:(page.items||[]).filter(c=>c.id!==row.calendar_id&&!c.deleted).map(c=>({id:c.id,title:c.summaryOverride||c.summary||'Calendar'})),truncated:!!page.nextPageToken});
  }));
  app.get(PREFIX+'/events',requireUser,route(async(req,res)=>{
    const from=validateDay(String(req.query.from||'')),to=validateDay(String(req.query.to||''));
    const a=Date.parse(from),b=Date.parse(to);
    if(b<=a||b-a>93*86400000)throw new CalendarError('Select a range of up to 93 days.');
    const auth=await access(req);let {token,path}=auth;
    const selected=String(req.query.import_calendar||'');
    if(selected){
      if(!auth.canImport)throw new CalendarError('Reconnect and allow personal calendar reading.',403);
      const page=await googleJson('/users/me/calendarList?maxResults=250',token);
      if(!(page.items||[]).some(c=>c.id===selected&&!c.deleted))throw new CalendarError('Select an authorized Google calendar.',403);
      path=calendarPath(selected);
    }
    const zone=validateZone(req.query.time_zone||'UTC');
    const params=new URLSearchParams({timeMin:new Date(a-86400000).toISOString(),timeMax:new Date(b+86400000).toISOString(),singleEvents:'true',orderBy:'startTime',timeZone:zone,maxResults:'250'});
    const result=[];let pages=0,cursor;
    do{if(cursor)params.set('pageToken',cursor);const page=await googleJson(path+'?'+params,token);result.push(...(page.items||[]).filter(e=>e.status!=='cancelled').map(e=>({...publicGoogleEvent(e),...(selected?{imported:true,id:'import:'+selected+':'+e.id}: {})})));cursor=page.nextPageToken;pages++;}while(cursor&&pages<8);
    res.json({ok:true,events:result,truncated:!!cursor});
  }));
  app.post(PREFIX+'/events',requireUser,protect,route(async(req,res)=>{
    const body=buildPlannerEvent(req.body);const {token,path}=await access(req);
    res.status(201).json({ok:true,event:publicGoogleEvent(await googleJson(path,token,{method:'POST',body}))});
  }));
  app.patch(PREFIX+'/events/:id',requireUser,protect,route(async(req,res)=>{
    const body=buildPlannerEvent({...req.body,repeat:null});if(!req.body.etag)throw new CalendarError('Refresh event before editing.',409);
    const {token,path}=await access(req),eventPath=path+'/'+encodeURIComponent(req.params.id);
    const existing=await googleJson(eventPath,token);
    if(existing.extendedProperties?.private?.wisdoType==='daily-report')throw new CalendarError('Trading reports are regenerated from the ledger.');
    res.json({ok:true,event:publicGoogleEvent(await googleJson(eventPath,token,{method:'PATCH',body,etag:req.body.etag}))});
  }));
  app.delete(PREFIX+'/events/:id',requireUser,protect,route(async(req,res)=>{
    if(!req.body?.etag)throw new CalendarError('Refresh event before deleting.',409);
    const {token,path}=await access(req);await googleJson(path+'/'+encodeURIComponent(req.params.id),token,{method:'DELETE',etag:req.body.etag});
    res.json({ok:true});
  }));
  app.post(PREFIX+'/report',requireUser,protect,route(async(req,res)=>{
    const day=validateDay(req.body?.day),data=await ledger(req),summary=summarizeDay(data.closed,day);
    const body=buildDailyEvent({userId:uid(req),accountId:data.account.id,day,summary,currency:data.account.currency,includeAmounts:req.body.includeAmounts===true,calendarUrl:base()+'/app/calendar'});
    const {token,path}=await access(req);let event;
    try{event=await googleJson(path,token,{method:'POST',body});}
    catch(e){if(e.status!==409)throw e;const {id,...patch}=body;event=await googleJson(path+'/'+encodeURIComponent(id),token,{method:'PATCH',body:patch});}
    res.json({ok:true,event:publicGoogleEvent(event)});
  }));
}
