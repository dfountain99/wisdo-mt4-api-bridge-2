import { readSignalNexus,readSignalNexusDetail,saveSignalNexusPreferences } from '../services/signalNexusStore.js';
import { pipMovement } from '../services/signalNexusService.js';
export function registerSignalNexusRoutes(app,{requireUser,repository,readArchive,logger}){
  const base='/api/v3/signal-nexus';
  const wrap=fn=>async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    try{await fn(req,res,String(req.wisdoUser.id));}catch(e){logger?.warn?.('Signal Nexus read or preference update unavailable',{message:e.message});res.status(503).json({ok:false,error:'Reporter data temporarily unavailable. Retry shortly.'});}
  };
  const owned=async(user,id)=>{
    if(!id||id.length>160)return null;
    const latest=await repository?.getLatestMt4SnapshotForAccount?.(user,id);
    return latest&&String(latest.discordUserId)===user&&String(latest.accountId)===id?latest:null;
  };
  const accountRoute=fn=>wrap(async(req,res,user)=>{
    const id=String(req.method==='POST'?req.body?.accountId||'':req.query.accountId||'');
    const latest=await owned(user,id);if(!latest)return res.status(404).json({ok:false,error:'Reporter account not found.'});
    await fn(req,res,user,id,latest);
  });
  app.get(base+'/accounts',requireUser,wrap(async(req,res,user)=>{
    const accounts=await repository?.getMt4Accounts?.(user)||[];
    res.json({ok:true,accounts:accounts.filter(a=>!a.shared&&String(a.discordUserId||a.ownerUserId||a.latestSnapshot?.discordUserId||'')===user).map(a=>({id:String(a.accountId),name:String(a.nickname||a.accountNickname||a.accountNumber||a.accountId),server:String(a.server||a.brokerServer||'')}))});
  }));
  app.get(base+'/overview',requireUser,accountRoute(async(req,res,user,id,latest)=>{
    res.json({ok:true,...await readSignalNexus(user,id,latest)});
  }));
  app.get(base+'/detail',requireUser,accountRoute(async(req,res,user,id)=>{
    const kind=String(req.query.kind||''),entity=String(req.query.id||'');
    if(!['ticket','campaign'].includes(kind)||!/^[a-f0-9]{1,40}$/.test(entity))return res.status(400).json({ok:false,error:'Invalid entity.'});
    res.json({ok:true,...await readSignalNexusDetail(user,id,kind,entity)});
  }));
  app.get(base+'/history',requireUser,accountRoute(async(req,res,user,id)=>{
    const archive=await readArchive(user,id,{limit:50,beforeAt:req.query.beforeAt,beforeTicket:req.query.beforeTicket});
    res.json({ok:true,...archive,rows:archive.rows.filter(r=>String(r.user_id)===user&&String(r.account_id)===id).map(r=>({id:r.external_ticket,ticket:r.external_ticket,kind:'ticket',status:'closed',symbol:r.symbol,side:r.side,lots:r.lot_size,openedAt:r.opened_at,closedAt:r.closed_at,entryPrice:r.open_price,price:r.close_price,stopLoss:r.stop_loss,targetPrice:r.take_profit,pnl:r.pnl,pointSize:r.point_size??null,pipSize:r.pip_size??null,...pipMovement({symbol:r.symbol,side:r.side,entryPrice:r.open_price,price:r.close_price,pointSize:r.point_size,pipSize:r.pip_size})}))});
  }));
  app.post(base+'/preferences',requireUser,accountRoute(async(req,res,user,id)=>{
    if(req.get('X-WISDO-Signal-Nexus')!=='1'||!req.is('application/json'))return res.status(403).json({ok:false,error:'Invalid request.'});
    res.json({ok:true,preferences:await saveSignalNexusPreferences(user,id,req.body)});
  }));
}
