import {
 WORLD_LIMIT as MAP_LIMIT, CHUNK_SIZE, WAYSTONES, LANDMARKS,
 biomeAt, nearbyGeneratedNodes, generatedNodeFromId, RESOURCE_REWARDS,
} from '../public/js/genesisWorldMap.js';
import {
 GENESIS_HYBRIDS,hybridById,activeResonance,resonanceHarvestBonus,
 resonanceScanDistance,resonanceStatBonus,
} from '../public/js/genesisHybrids.js';
import {
 genesisResolvePlacement,genesisBuildOverlap,GENESIS_MODULAR_PARTS,
} from '../public/js/genesisConstruction.js';
import {genesisIslandName} from '../server/genesisIslands.js';
import {genesisStarterWreck,genesisWreckWithinReach} from '../public/js/genesisWrecks.js';
import {
 ensureGenesisEvolution,genesisEvolutionSnapshot,buyGenesisEvolution,
 applyGenesisGatherEvolution,applyGenesisMaterialRebate,applyGenesisXpEvolution,
} from './genesisEvolutionService.js';
// WISDO Genesis v2: server-authoritative open world with six explorable biomes.
// The renderer never awards resources, owns inventory, or approves structures.
import {ensureSimulation,simulationSnapshot,simulationAction,requireAge,ENGINEERING_RECIPES,ENGINEERING_BUILDINGS} from './genesisSimulationService.js';
export const GENESIS_VERSION = 'genesis-open-world-v2';
export const WORLD_LIMIT = MAP_LIMIT;
export const STAT_KEYS = Object.freeze(['strength','speed','defense','agility','energy','intelligence']);
const COLORS = Object.freeze(['#59def4','#ab8dff','#75e2a6','#ffc078','#f38fad','#ffffff','#ff7272']);
export const ECHOES = Object.freeze([
  {id:'voltfang',name:'Voltfang',x:-19,z:20,description:'Electric sprint and agility.',cost:{iron:1,crystal:1},bonus:{speed:22,agility:12,energy:5},color:'#72d9ff'},
  {id:'terrakron',name:'Terrakron',x:25,z:-17,description:'Heavy armor and tremendous strength.',cost:{stone:4,iron:1},bonus:{strength:24,defense:20,speed:-6},color:'#eeac72'},
  {id:'shadeveil',name:'Shadeveil',x:-27,z:-21,description:'Stealth, climbing, and curiosity.',cost:{wood:4,crystal:1},bonus:{agility:20,intelligence:12},color:'#bd92fe'},
  {id:'circuit-lynx',name:'Circuit Lynx',x:875,z:-240,description:'Neon speed, scanning and power surges.',cost:{circuit:4,iron:3},bonus:{speed:17,energy:14,intelligence:6},color:'#5cecf5'},
  {id:'embermaw',name:'Embermaw',x:830,z:815,description:'Magma armor and titan strength.',cost:{obsidian:4,iron:3},bonus:{strength:22,defense:26,speed:-7},color:'#ff995c'},
  {id:'aetherwing',name:'Aetherwing',x:-855,z:-715,description:'Aerial agility and high-altitude resonance.',cost:{aether_shard:5,crystal:2},bonus:{agility:28,energy:22},color:'#b3b5ff'},
  {id:'mirestalker',name:'Mirestalker',x:-490,z:1140,description:'Adaptable marsh exploration and natural stealth.',cost:{moonleaf:6,wood:3},bonus:{defense:12,agility:18,intelligence:10},color:'#83deb3'},
  {id:'lumen-stag',name:'Lumen Stag',x:-590,z:510,description:'Grotto resonance, light and exploration awareness.',cost:{crystal:4,aether_shard:2},bonus:{intelligence:22,energy:18,agility:8},color:'#65ffe7'},
  ...GENESIS_HYBRIDS,
]);
const RESOURCE_LOCATIONS = Object.freeze({
  wood:[[5,4],[2,12],[-8,8],[-12,-4],[13,11],[-18,19],[20,-12],[-28,-4],[28,7],[0,-20],[16,22],[-5,27]],
  stone:[[7,-5],[15,-1],[-16,1],[-9,-16],[20,-19],[-25,12],[29,23],[12,28],[-29,-29]],
  iron:[[16,-15],[24,-24],[-19,-17],[19,26],[-30,15]],
  crystal:[[-21,24],[25,27],[-30,-23],[8,29],[-24,1]],
});
const RESPAWNS = Object.freeze({wood:25000,stone:35000,iron:55000,crystal:75000});
const REWARDS = Object.freeze({wood:2,stone:2,iron:1,crystal:1});
export const RESOURCE_NODES = Object.freeze(Object.entries(RESOURCE_LOCATIONS).flatMap(([type,points]) =>
  points.map(([x,z],i)=>Object.freeze({id:type+'-'+(i+1),type,x,z,respawnMs:RESPAWNS[type]})
)));
export const RECIPES = Object.freeze({
  ...ENGINEERING_RECIPES,
  planks:{label:'Saw 4 Planks',requires:{wood:2},grants:{planks:4}},
  pickaxe:{label:'Stone Pickaxe',requires:{wood:3,stone:3},grants:{pickaxe:1}},
  energy_core:{label:'Energy Core',requires:{iron:2,crystal:2},grants:{energy_core:1},needs:'workbench'},
  storm_cell:{label:'Storm Cell',requires:{circuit:3,crystal:2},grants:{energy_core:2},needs:'workbench'},
  sky_alloy:{label:'Sky Alloy',requires:{iron:3,aether_shard:2},grants:{energy_core:2},needs:'workbench'},
  rope:{label:'Twist Fiber Rope',requires:{wood:3},grants:{rope:2}},
  stone_bricks:{label:'Cut Stone Bricks',requires:{stone:4},grants:{stone_bricks:2}},
  nails:{label:'Forge 6 Iron Nails',requires:{iron:2},grants:{nails:6},needs:'workbench'},
  iron_ingot:{label:'Smelt Iron Ingot',requires:{iron:2,stone:1},grants:{iron_ingot:1},needs:'kiln'},
  crystal_glass:{label:'Fuse Crystal Glass',requires:{crystal:2,stone:2},grants:{crystal_glass:2},needs:'kiln'},
  resonance_bait:{label:'Blend Creature Resonance Bait',requires:{moonleaf:2,crystal:1},grants:{resonance_bait:2},needs:'workbench'},
  stone_axe:{label:'Stone Felling Axe',requires:{wood:2,stone:3,rope:1},grants:{stone_axe:1},needs:'workbench'},
  reinforced_pickaxe:{label:'Reinforced Mining Pickaxe',requires:{iron_ingot:2,planks:2,nails:2},grants:{reinforced_pickaxe:1},needs:'workbench'},
  engine_parts:{label:'Rebuild Engine Components',requires:{scrap_metal:2,iron:2},grants:{engine_parts:1},needs:'workbench'},
});
export const BUILDINGS = Object.freeze({
  ...ENGINEERING_BUILDINGS,
  hut:{label:'Starter Hut',cost:{wood:8,stone:4},width:4,height:3},
  workbench:{label:'Workbench',cost:{wood:4,stone:2},width:2,height:1},
  floor:{label:'Wood Floor',cost:{planks:2},width:3,height:.2},
  wall:{label:'Wood Wall',cost:{planks:2},width:3,height:2.7},
  campfire:{label:'Campfire',cost:{wood:2,stone:3},width:1,height:.5},
  morph_station:{label:'Morph Station',cost:{iron:4,crystal:3,planks:4},width:3,height:2,needs:'workbench'},
  watchtower:{label:'Forest Watchtower',cost:{wood:12,stone:6,planks:8},width:4,height:10},
  neon_lab:{label:'Neon Research Lab',cost:{iron:8,circuit:5,crystal:3},width:6,height:7,needs:'workbench'},
  titan_forge:{label:'Titan Forge',cost:{obsidian:8,iron:6,stone:10},width:5,height:6,needs:'workbench'},
  sky_dock:{label:'Aether Sky Dock',cost:{aether_shard:6,planks:10,iron:4},width:8,height:3,needs:'workbench'},
  storage_chest:{label:'Supply Chest',cost:{planks:4,rope:1},width:2,height:1},
  kiln:{label:'Stone Smelting Kiln',cost:{stone_bricks:4,stone:4,iron:2},width:3,height:3,needs:'workbench'},
  fence:{label:'Palisade Fence',cost:{planks:3},width:3,height:2},
  gate:{label:'Wooden Gate',cost:{planks:4,rope:2},width:3,height:3},
  ramp:{label:'Timber Ramp',cost:{planks:4,nails:2},width:3,height:1.6},
  bridge:{label:'Raised Timber Bridge',cost:{planks:8,rope:3},width:6,height:1.3},
  lantern:{label:'Crystal Lantern',cost:{circuit:1,iron:1,crystal:1},width:1,height:3},
  creature_habitat:{label:'Wildlife Sanctuary',cost:{planks:8,stone_bricks:4,moonleaf:3},width:6,height:4},
  stone_foundation:{label:'Stone Foundation',cost:{stone_bricks:4},width:3,height:.4},
  greenhouse:{label:'Crystal Greenhouse',cost:{planks:6,crystal_glass:4,rope:2},width:5,height:4,needs:'workbench'},
  staircase:{label:'Timber Staircase',cost:{planks:4,nails:2},width:3,height:2},
  roof_panel:{label:'Sloped Timber Roof',cost:{planks:4},width:3,height:1.5},
  door_frame:{label:'Wood Door Frame',cost:{planks:3,rope:1},width:3,height:2.8},
  stone_wall:{label:'Stone Fortification Wall',cost:{stone_bricks:5},width:3,height:2.7},
  stone_roof:{label:'Reinforced Stone Roof',cost:{stone_bricks:5,iron:1},width:3,height:1.3},
});
const DEFAULT_INVENTORY = Object.freeze({
 wood:0,stone:0,iron:0,crystal:0,circuit:0,obsidian:0,aether_shard:0,moonleaf:0,
 planks:0,pickaxe:0,energy_core:0,rope:0,stone_bricks:0,nails:0,
 scrap_metal:0,engine_parts:0,fuel_cell:0,airframe:0,flight_control:0,
 iron_ingot:0,crystal_glass:0,resonance_bait:0,stone_axe:0,reinforced_pickaxe:0,
});
export const CHEST_CAPACITY=60;
export const MAX_CREATURE_TRUST=3;
const nowString=(now)=>new Date(now).toISOString();
const compact=(value)=>String(value||'').trim().slice(0,28);
export function fail(message,status=400){const error=new Error(message);error.status=status;return error;}
const finite=(n)=>typeof n==='number'&&Number.isFinite(n);
const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const lookup=(table,key)=>Object.prototype.hasOwnProperty.call(table,key)?table[key]:null;
function take(profile,need){
 for(const [key,count] of Object.entries(need))if((profile.inventory[key]||0)<count)throw fail('Not enough '+key+'.');
 for(const [key,count] of Object.entries(need))profile.inventory[key]-=count;
}
function award(profile,xp){const adjusted=applyGenesisXpEvolution(profile,xp);const prev=Math.floor(profile.xp/15);profile.xp+=adjusted;const newly=Math.floor(profile.xp/15)-prev;if(newly)profile.statPoints=Math.min(60,profile.statPoints+newly);}
export function createGenesisProfile(userId,now=Date.now()){
 return {
  schemaVersion:1,userId:String(userId),createdAt:nowString(now),updatedAt:nowString(now),
  character:{name:'PRISM',color:'#59def4',movement:'follow',frame:'core',size:1,eyeStyle:'round',equipped:'core',statTraining:Object.fromEntries(STAT_KEYS.map(k=>[k,0]))},
  inventory:{...DEFAULT_INVENTORY},xp:0,statPoints:8,structures:[],
  depleted:{},discovered:[],echoforms:[],resonanceCooldowns:{},activeResonance:null,
  storage:{},creatureTrust:{},feedCooldowns:{},
  tamedCreatures:{},creatureCompanion:null,wreckRecovery:{salvaged:false,restored:false},
  lastMessage:'Welcome to Genesis Forest. Collect wood and stone to craft your first tools.',
 };
}
export function ensureGenesisProfile(state,userId,now=Date.now()){
 state.genesisProfilesByUserId ||= {};
 const key=String(userId);
 state.genesisProfilesByUserId[key] ||= createGenesisProfile(key,now);
 const profile=state.genesisProfilesByUserId[key];
 // Preserve all existing v1 progress, adding only new biome resource keys.
 profile.inventory={...DEFAULT_INVENTORY,...profile.inventory};
 profile.depleted ||= {};
 profile.structures ||= [];
 profile.echoforms ||= [];
 profile.discovered ||= [];
 profile.resonanceCooldowns ||= {};
 profile.activeResonance ||= null;
 profile.storage ||= {};
 profile.creatureTrust ||= {};
 profile.feedCooldowns ||= {};
 profile.tamedCreatures ||= {};
 profile.creatureCompanion ||= null;
 profile.wreckRecovery ||= {salvaged:false,restored:false};
 ensureGenesisEvolution(profile);
 ensureSimulation(profile);
 return profile;
}
export function getStats(profile,now=Date.now()){
 const equip=ECHOES.find(x=>x.id===profile.character.equipped);
 return Object.fromEntries(STAT_KEYS.map(key=>[key,
  Math.max(10,Math.min(100,50+3*(profile.character.statTraining?.[key]||0)+
   (equip?.bonus?.[key]||0)+resonanceStatBonus(profile,key,now)))
 ]));
}
export function moveSpeed(profile,now=Date.now()){return 2.7+getStats(profile,now).speed/22;}
export function worldWeather(now=Date.now()){
 const quarter=Math.floor(now/900000);
 const stages=['Dawn','Day','Dusk','Night'];
 const weather=['Clear','Light Rain','Clear','Crystal Storm'][Math.floor(quarter/2)%4];
 return {timeOfDay:stages[quarter%4],weather,event:weather==='Crystal Storm'?'Crystal Surge':'No regional event',season:'Genesis Cycle'};
}
export function profileSnapshot(profile,position={x:0,z:0},now=Date.now(),{visibleStructures,visibleWreckRecovery}={}){
 const activeWreck=genesisStarterWreck(profile.currentIslandId);
 const wreckStatus=visibleWreckRecovery??(profile.currentIslandId===profile.homeIslandId?profile.wreckRecovery:{});
 return {
  ok:true,version:GENESIS_VERSION,realm:profile.homeIslandId?'archipelago':'private',position,
  island:{id:profile.currentIslandId||null,homeId:profile.homeIslandId||null,
    name:genesisIslandName(profile.currentIslandId),
    isHome:Boolean(profile.homeIslandId&&profile.homeIslandId===profile.currentIslandId)},
  map:{widthMeters:WORLD_LIMIT*2,lengthMeters:WORLD_LIMIT*2,chunkSize:CHUNK_SIZE,
    biome:biomeAt(position.x,position.z).id,biomeName:biomeAt(position.x,position.z).name,
    waystones:WAYSTONES,landmarks:LANDMARKS},
  area:biomeAt(position.x,position.z).name,
  world:worldWeather(now),stats:getStats(profile,now),speed:moveSpeed(profile,now),
  resonance:{
    active:(()=>{const value=activeResonance(profile,now);return value?{
      form:value.form,name:value.power.name,kind:value.kind,expiresAt:value.expiresAt
    }:null;})(),
    cooldowns:Object.fromEntries(GENESIS_HYBRIDS.map(c=>[c.id,Math.max(0,(profile.resonanceCooldowns?.[c.id]||0)-now)])),
  },
  wreck:activeWreck?{...activeWreck,salvaged:Boolean(wreckStatus?.salvaged),restored:Boolean(wreckStatus?.restored)}:null,
  character:profile.character,inventory:{...DEFAULT_INVENTORY,...profile.inventory},statPoints:profile.statPoints,xp:profile.xp,
  structures:Array.isArray(visibleStructures)?
    visibleStructures.map(s=>({id:s.id,kind:s.kind,x:s.x,z:s.z,
      rotation:s.rotation||0,snappedTo:s.snappedTo,snapSide:s.snapSide})):
    profile.homeIslandId&&profile.homeIslandId!==profile.currentIslandId?[]:profile.structures,
  storage:profile.homeIslandId&&profile.homeIslandId!==profile.currentIslandId?{}:profile.storage||{},
  tamedCreatures:Object.values(profile.tamedCreatures||{}).map(pet=>{
    const species=hybridById(pet.id);
    return species?{...pet,name:pet.name||species.name,baseName:species.name,
      color:species.color,silhouette:species.silhouette,biome:species.biome}:null;
  }).filter(Boolean),
  creatureCompanion:profile.creatureCompanion||null,
  construction:{modularParts:GENESIS_MODULAR_PARTS,snapSpacing:3},
  evolution:genesisEvolutionSnapshot(profile),simulation:simulationSnapshot(profile,now),
  resources:[
    ...RESOURCE_NODES.filter(node=>Math.hypot(node.x-position.x,node.z-position.z)<CHUNK_SIZE*1.75),
    ...nearbyGeneratedNodes(position.x,position.z,1),
  ].map(node=>({...node,ready:!(profile.depleted?.[node.id]>now),readyAt:Math.max(0,profile.depleted?.[node.id]||0)})),
  echoes:ECHOES.map(e=>({...e,discovered:profile.discovered.includes(e.id),
    bonded:profile.echoforms.includes(e.id),trust:Math.min(MAX_CREATURE_TRUST,profile.creatureTrust?.[e.id]||0),
    canFeedAt:profile.feedCooldowns?.[e.id]||0})),
  recipes:RECIPES,buildings:BUILDINGS,lastMessage:profile.lastMessage,
 };
}
function near(position,target,meters=5){if(!position||!finite(position.x)||!finite(position.z)||dist(position,target)>meters)throw fail('Move closer to interact.');}
function buildablePosition(position,x,z,{snapped=false}={}){
 if(!finite(x)||!finite(z)||Math.abs(x)>WORLD_LIMIT-4||Math.abs(z)>WORLD_LIMIT-4)throw fail('Select a location within the connected Genesis world.');
 if(Math.abs(x)<2.5&&Math.abs(z)<2.5)throw fail('The arrival circle must stay clear.');
 // Old Genesis v1 construction near arrival remains valid; new portals are protected.
 if(WAYSTONES.some(w=>w.id!=='arrival'&&Math.hypot(w.x-x,w.z-z)<9))
   throw fail('Waystone plazas must remain open for travelers.');
 near(position,{x,z},7);
 const gx=snapped?x:Math.round(x/2)*2,gz=snapped?z:Math.round(z/2)*2;
 return {x:gx,z:gz};
}
export function applyGenesisAction(profile,body,position,now=Date.now()){
 const action=String(body?.action||'').slice(0,32);
 let message='';
 if(['researchAge','prismMode','profession','machineStart','machineCollect'].includes(action)){
  message=simulationAction(profile,body,position,now,{take,fail,award});
 }else if(action==='evolve'){
  let purchase;
  try{purchase=buyGenesisEvolution(profile,body.track,body.steps??1);}
  catch(error){throw fail(error.message);}
  message='Upgraded '+purchase.label+' to tier '+purchase.level+'/100 (research cost '+purchase.spent+').';
 }else if(action==='salvageWreck'||action==='restoreWreck'){
  const wreck=genesisStarterWreck(profile.homeIslandId);
  if(!wreck||profile.currentIslandId!==profile.homeIslandId)
    throw fail('Return to your home island to recover its vehicle.');
  if(!genesisWreckWithinReach(position,wreck))
    throw fail('Move within seven meters of your damaged vehicle.');
  profile.wreckRecovery ||= {salvaged:false,restored:false};
  if(action==='salvageWreck'){
    if(profile.wreckRecovery.salvaged)throw fail('You already recovered the usable components.');
    for(const [item,amount] of Object.entries(wreck.salvage))
      profile.inventory[item]=(profile.inventory[item]||0)+amount;
    profile.wreckRecovery.salvaged=true;
    award(profile,8);
    message='Recovered damaged components from the '+wreck.label+'.';
  }else{
    if(!profile.wreckRecovery.salvaged)throw fail('Salvage the vehicle before repairing it.');
    if(profile.wreckRecovery.restored)throw fail('This vehicle is already restored.');
    take(profile,wreck.repair);
    profile.wreckRecovery.restored=true;
    award(profile,18);
    message=wreck.label+' restored! Visit a discovered island from the World Atlas. Travel is a route transition, not full vehicle piloting yet.';
  }
 }else if(action==='gather'){
  const node=RESOURCE_NODES.find(x=>x.id===body.nodeId)||generatedNodeFromId(body.nodeId);
  if(!node)throw fail('Unknown resource node.');
  near(position,node,5);
  if((profile.depleted[node.id]||0)>now)throw fail('This deposit is regenerating.');
  if(!['wood','stone','moonleaf'].includes(node.type)&&!profile.inventory.pickaxe&&!profile.inventory.reinforced_pickaxe)
    throw fail('Craft a stone pickaxe before mining advanced resources.');
  const weather=worldWeather(now).weather;
  // Live ecology: rainy forests replenish more quickly and crystal surges increase yield.
  const bonus=(weather==='Light Rain'&&(node.type==='wood'||node.type==='moonleaf'))||
    (weather==='Crystal Storm'&&['crystal','aether_shard'].includes(node.type))?1:0;
  const resonanceYield=resonanceHarvestBonus(profile,node.type,now);
  const toolYield=((node.type==='wood'||node.type==='moonleaf')&&profile.inventory.stone_axe?1:0)+
    (!['wood','moonleaf'].includes(node.type)&&profile.inventory.reinforced_pickaxe?1:0);
  const baseYield=(RESOURCE_REWARDS[node.type]||REWARDS[node.type]||1)+bonus+resonanceYield+toolYield;
  const yieldCount=applyGenesisGatherEvolution(profile,{
   type:node.type,baseYield,weather,biomeResources:biomeAt(node.x,node.z).resources,
  });
  profile.inventory[node.type]+=yieldCount;
  profile.depleted[node.id]=now+Math.floor(node.respawnMs*(weather==='Light Rain'&&(node.type==='wood'||node.type==='moonleaf') ? .70 : 1));
  if(Object.keys(profile.depleted).length>600)for(const [key,expires] of Object.entries(profile.depleted))if(expires<=now)delete profile.depleted[key];
  award(profile,node.type==='crystal'?5:node.type==='iron'?3:2);
  message='Collected '+yieldCount+' '+node.type+(bonus?' (ecosystem bonus)':'')+
   (resonanceYield?' (PRISM resonance +1)':'')+
   (toolYield?' (tool bonus +1)':'')+'.';
 }else if(action==='craft'){
  const key=String(body.recipe||'');
  const recipe=lookup(RECIPES,key);
  if(!recipe)throw fail('Unknown crafting recipe.');
  requireAge(profile,recipe.age,fail);
  if(recipe.needs&&!profile.structures.some(s=>s.kind===recipe.needs))throw fail('Build a '+recipe.needs+' first.');
  if(['pickaxe','stone_axe','reinforced_pickaxe'].includes(key)&&profile.inventory[key])
   throw fail('You already own that tool.');
  take(profile,recipe.requires);
  applyGenesisMaterialRebate(profile,recipe.requires,'fabrication');
  for(const [item,count] of Object.entries(recipe.grants))profile.inventory[item]+=count;
  award(profile,4);message='Crafted '+recipe.label+'.';
 }else if(action==='build'){
  const kind=String(body.kind||'');
  const blueprint=lookup(BUILDINGS,kind);
  if(!blueprint)throw fail('Unknown building blueprint.');
  requireAge(profile,blueprint.age,fail);
  const settlementLimit=genesisEvolutionSnapshot(profile).settlementLimit;
  if(profile.structures.length>=settlementLimit)throw fail('Your private settlement reached the '+settlementLimit+'-piece limit.');
  if(blueprint.needs&&!profile.structures.some(s=>s.kind===blueprint.needs))throw fail('Build a '+blueprint.needs+' first.');
  let requested;
  try{requested=genesisResolvePlacement(body,profile.structures);}
  catch(error){throw fail(error.message);}
  const pos=buildablePosition(position,requested.x,requested.z,{snapped:requested.snapped});
  if(genesisBuildOverlap(profile.structures,pos))
   throw fail('Too close to another building. Select another snap side.');
  take(profile,blueprint.cost);
  applyGenesisMaterialRebate(profile,blueprint.cost,'architecture');
  const id='structure-'+String(profile.structures.length+1)+'-'+Math.trunc(now);
  profile.structures.push({id,kind,...pos,
    rotation:[0,90,180,270].includes(body.rotation)?body.rotation:0,
    ...(requested.snapped?{snappedTo:requested.anchorId,snapSide:body.snapSide}:{})});
  if(kind==='storage_chest'){profile.storage ||= {};profile.storage[id]={};}
  award(profile,6);message='Built '+blueprint.label+
    (requested.snapped?' snapped to your settlement.':'. Your settlement is saved.');
 }else if(action==='dismantle'){
  const piece=profile.structures.find(s=>s.id===body.structureId);
  if(!piece)throw fail('Select one of your existing buildings.');
  near(position,piece,6);
  if(ensureSimulation(profile).machines[piece.id])throw fail('Collect the machine batch before dismantling.');
  if(piece.kind==='storage_chest'&&
     Object.values(profile.storage?.[piece.id]||{}).some(n=>Number(n)>0))
    throw fail('Empty this chest before dismantling it.');
  const blueprint=lookup(BUILDINGS,piece.kind);
  if(!blueprint)throw fail('That legacy structure cannot be dismantled.');
  // Refund half of each resource count, rounded down. No duplication exploits.
  const refund=Object.fromEntries(Object.entries(blueprint.cost)
    .map(([item,count])=>[item,Math.floor(count/2)]).filter(([,count])=>count>0));
  profile.structures=profile.structures.filter(s=>s.id!==piece.id);
  if(piece.kind==='storage_chest')delete profile.storage[piece.id];
  for(const [item,count] of Object.entries(refund))profile.inventory[item]=(profile.inventory[item]||0)+count;
  message='Dismantled '+blueprint.label+'. Salvaged half the materials (rounded down).';
 }else if(action==='store'||action==='retrieve'){
  const chest=profile.structures.find(s=>s.id===body.chestId&&s.kind==='storage_chest');
  if(!chest)throw fail('Find a built supply chest.');
  near(position,chest,5);
  const item=String(body.item||''),count=body.count;
  if(!Object.prototype.hasOwnProperty.call(DEFAULT_INVENTORY,item)||
     !Number.isSafeInteger(count)||count<1||count>20)throw fail('Select a valid item and quantity (1–20).');
  profile.storage ||= {};
  const box=profile.storage[chest.id] ||= {};
  if(action==='store'){
    const occupied=Object.values(box).reduce((total,amount)=>total+Number(amount||0),0);
    if(occupied+count>CHEST_CAPACITY)throw fail('Chest is full (60 item capacity).');
    take(profile,{[item]:count});
    box[item]=(box[item]||0)+count;
    message='Stored '+count+' '+item+' in your chest.';
  }else{
    if((box[item]||0)<count)throw fail('Not enough '+item+' stored in that chest.');
    box[item]-=count;profile.inventory[item]+=count;
    if(box[item]===0)delete box[item];
    message='Retrieved '+count+' '+item+' from your chest.';
  }
 }else if(action==='feed'){
  const echo=ECHOES.find(e=>e.id===body.echoId&&e.hybrid);
  if(!echo)throw fail('Find a hybrid creature to feed.');
  near(position,echo,6);
  if(!profile.discovered.includes(echo.id))throw fail('Scan the hybrid before feeding it.');
  profile.creatureTrust ||= {};profile.feedCooldowns ||= {};
  if((profile.creatureTrust[echo.id]||0)>=MAX_CREATURE_TRUST)
   throw fail('This hybrid already trusts PRISM completely.');
  if((profile.feedCooldowns[echo.id]||0)>now)
   throw fail('Creature needs time before another feeding.');
  take(profile,{resonance_bait:1});
  profile.creatureTrust[echo.id]=(profile.creatureTrust[echo.id]||0)+1;
  const sanctuary=profile.structures.some(s=>s.kind==='creature_habitat'&&dist(s,echo)<=24);
  profile.feedCooldowns[echo.id]=now+(sanctuary?30000:45000);
  award(profile,6);
  message=echo.name+' accepted resonance bait. Trust '+profile.creatureTrust[echo.id]+'/3.'+
    (sanctuary?' Sanctuary comfort shortens feeding recovery.':'');
 }else if(action==='tame'){
  const echo=hybridById(String(body.echoId||''));
  if(!echo)throw fail('Only hybrid wildlife can be tamed.');
  near(position,echo,6);
  if(!profile.discovered.includes(echo.id))throw fail('Scan this hybrid first.');
  if((profile.creatureTrust?.[echo.id]||0)<2)
    throw fail('Earn at least 2 trust by feeding this hybrid before taming.');
  profile.tamedCreatures ||= {};
  if(profile.tamedCreatures[echo.id])throw fail('You already tamed this species.');
  if(Object.keys(profile.tamedCreatures).length>=12)throw fail('Your stable is full (12 creature limit).');
  take(profile,{resonance_bait:2,rope:1});
  const pet={id:echo.id,name:echo.name,mode:'follow',tamedAt:nowString(now),
    stayAt:null};
  profile.tamedCreatures[echo.id]=pet;
  profile.creatureCompanion=echo.id;
  award(profile,20);
  message=echo.name+' tamed! Your companion will follow you.';
 }else if(action==='commandCreature'){
  const id=String(body.echoId||''),command=String(body.command||'');
  const pet=Object.hasOwn(profile.tamedCreatures||{},id)?profile.tamedCreatures[id]:null;
  if(!pet)throw fail('You do not own this creature.');
  if(!['follow','stay','dismiss'].includes(command))
    throw fail('Use Follow, Stay, or Dismiss.');
  if(command==='stay'){
    if(!position||!finite(position.x)||!finite(position.z))
      throw fail('Your player position must be known.');
    if(profile.creatureCompanion!==id)throw fail('Summon this creature first.');
    pet.mode='stay';pet.stayAt={x:position.x,z:position.z};
    message=pet.name+' is staying here.';
  }else if(command==='follow'){
    pet.mode='follow';pet.stayAt=null;profile.creatureCompanion=id;
    message=pet.name+' is following you.';
  }else{
    if(profile.creatureCompanion!==id)throw fail('This creature is not active.');
    profile.creatureCompanion=null;
    message=pet.name+' returned to your stable.';
  }
 }else if(action==='nameCreature'){
  const id=String(body.echoId||'');
  const pet=Object.hasOwn(profile.tamedCreatures||{},id)?profile.tamedCreatures[id]:null;
  if(!pet)throw fail('You do not own this creature.');
  const name=compact(body.name);
  if(!/^[\p{L}\p{N} _-]{1,24}$/u.test(name))
    throw fail('Creature name must be 1–24 letters, numbers, spaces, _ or -.');
  pet.name=name;
  message='Your companion is now named '+name+'.';
 }else if(action==='scan'){
  const echo=ECHOES.find(x=>x.id===body.echoId);
  if(!echo)throw fail('Unknown Echoform.');
  near(position,echo,resonanceScanDistance(profile,now));
  if(!profile.discovered.includes(echo.id)){profile.discovered.push(echo.id);award(profile,8);}
  message='Scanned '+echo.name+'. '+echo.description+' Complete its resonance offering to bond.';
 }else if(action==='bond'){
  const echo=ECHOES.find(x=>x.id===body.echoId);
  if(!echo)throw fail('Unknown Echoform.');
  near(position,echo,6);
  if(!profile.discovered.includes(echo.id))throw fail('Scan the Echoform before bonding.');
  if(profile.echoforms.includes(echo.id))throw fail('This Echoform is already bonded.');
  take(profile,echo.cost);profile.echoforms.push(echo.id);
  award(profile,15);message='Resonance complete! '+echo.name+' can now morph with PRISM.';
 }else if(action==='equip'){
  const form=String(body.form||'core');
  if(form!=='core'&&!profile.echoforms.includes(form))throw fail('Discover and bond this form first.');
  profile.character.equipped=form;
  message=form==='core'?'PRISM returned to Core form.':'PRISM morphed into '+ECHOES.find(e=>e.id===form).name+'.';
 }else if(action==='activate'){
  const form=String(body.form||'');
  const creature=hybridById(form);
  if(!creature||!profile.echoforms.includes(form)||profile.character.equipped!==form)
   throw fail('Bond and equip this hybrid before activating its power.');
  profile.resonanceCooldowns ||= {};
  if((profile.resonanceCooldowns[form]||0)>now)
   throw fail('Resonance recharging: '+Math.ceil((profile.resonanceCooldowns[form]-now)/1000)+'s.');
  const trusted=Math.min(MAX_CREATURE_TRUST,Math.max(0,profile.creatureTrust?.[form]||0));
  profile.activeResonance={form,kind:creature.power.kind,
    expiresAt:now+creature.power.durationMs+trusted*3000};
  profile.resonanceCooldowns[form]=now+creature.power.cooldownMs;
  message=creature.name+' activated '+creature.power.name+' for '+
   Math.ceil((creature.power.durationMs+trusted*3000)/1000)+'s'+
   (trusted?' (bonded trust bonus).':'.');
 }else if(action==='train'){
  const stat=String(body.stat||'');
  if(!STAT_KEYS.includes(stat))throw fail('Unknown attribute.');
  if(profile.statPoints<1)throw fail('Earn more stat points by exploring.');
  if(profile.character.statTraining[stat]>=14)throw fail('Attribute training limit reached.');
  profile.statPoints--;profile.character.statTraining[stat]++;
  message='Increased '+stat+' training.';
 }else if(action==='customize'){
  const name=compact(body.name);
  if(!/^[\p{L}\p{N} _-]{1,24}$/u.test(name))throw fail('PRISM name must contain 1–24 letters, numbers, spaces, _ or -.');
  const color=String(body.color||'').toLowerCase();
  if(!COLORS.includes(color))throw fail('Select an available PRISM color.');
  const movement=String(body.movement||'');
  if(!['follow','hover','stay'].includes(movement))throw fail('Choose Follow, Hover or Stay.');
  const frame=String(body.frame||'core');
  if(!['core','guardian','nova','android'].includes(frame))throw fail('Unknown PRISM body frame.');
  const size=Number(body.size??1);
  if(!Number.isFinite(size)||size<.8||size>1.3)throw fail('PRISM size must be between 0.8 and 1.3.');
  const eyeStyle=String(body.eyeStyle||'round');
  if(!['round','narrow','wide'].includes(eyeStyle))throw fail('Unknown eye style.');
  profile.character.name=name;
  profile.character.color=color;
  profile.character.movement=movement;
  profile.character.frame=frame;
  profile.character.size=Math.round(size*10)/10;
  profile.character.eyeStyle=eyeStyle;
  message='Your PRISM frame, anatomy and behavior were saved.';
 }else throw fail('Unsupported Genesis action.');
 profile.lastMessage=message;
 profile.updatedAt=nowString(now);
 return {ok:true,action,message};
}
