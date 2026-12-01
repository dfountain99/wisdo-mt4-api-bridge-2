import { genesisMotion,genesisTurn } from './genesisMotion.js?v=1';
import { createGenesisTerrain } from './genesisTerrain.js?v=13';
import { loadGenesisArtLibrary } from './genesisArtLibrary.js?v=19';
import { loadGenesisPhotoSurfaces,genesisSceneDisposed }
  from './genesisPhotoSurfaces.js?v=6';
import { buildGenesisHybrid } from './genesisCreatureVisuals.js?v=7';
import {genesisGraphicsPreset} from './genesisGraphicsQuality.js?v=12';
import {drawGenesisStructure} from './genesisStructureVisuals.js?v=9';
import {
 GENESIS_SNAP_SIDES,genesisIsModular,genesisResolvePlacement,
 genesisBuildOverlap,genesisNearbySnapTargets,
} from './genesisConstruction.js?v=9';
import {genesisWildlifePose} from './genesisWildlifeBehavior.js?v=7';
import {applyGenesisWoodDetail} from './genesisMaterialDetail.js?v=7';
import {
 genesisInputSettings,genesisStickInput,genesisLookDelta,genesisOrbitClamp,genesisGamepadFrame
} from './genesisInputController.js?v=9';
import { terrainHeight,biomeAt,WORLD_LIMIT,WAYSTONES,CHUNK_SIZE,worldChunk,nearestWaystone } from './genesisWorldMap.js';
/* WISDO Genesis v2 streaming open-world browser renderer: third-person Babylon world, no fake resources.
   All harvesting, crafting, construction and morph changes are validated by the server. */
(() => {
  'use strict';
  const $=(id)=>document.getElementById(id);
  const esc=(s)=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
  const clean=(s)=>String(s||'').replace(/_/g,' ');
  let game=null,scene=null,engine=null,camera=null,player=null,prism=null,lighting=null,sunLight=null,terrainSystem=null,shadowGenerator=null;
  let loadedArt=null;
  let motion={vx:0,vz:0,height:0,vy:0},jumpRequested=false,wreckRoot=null,wreckSignature='';
  // Low-poly remote avatars use a separate render budget from wildlife.
  const remotePlayers=new Map();
  let nearbyPromise=null,lastNearbyAt=0;
  let buildSelection=null,buildRotation=0,buildGhost=null,buildGhostMaterial=null;
  let snapAnchorId='',snapSide='north',petInstance=null;
  let graphicsMode='balanced',lastFpsDisplay=0,qualitySamples=0,lowFpsSamples=0,lastAutoQualityAt=0;
  let autoQualityEnabled=true;
  let mats={},prismPieces={},nodeMeshes=new Map(),structureMeshes=new Map(),echoMeshes=new Map(),playerAnimation=null;
  const hybridEchoVisuals=new Map();
  let prismHybridVisual=null,prismHybridId='';
  let ready=false,pending=false,movePromise=null,refreshPromise=null,lastMoveAt=0,lastRefreshAt=0,lastHintAt=0,lastFrame=0,toastTimeout=0;
  let lastConfirmedPosition=null, movementWarnings=0;
  const held=new Set(),joystick={x:0,y:0,active:false};
  let inputSettings=genesisInputSettings(),lastPad={interact:false,build:false,cancel:false,power:false};
  let lookPointer=null;
  let lookAt=null,stayAnchor=null;
  const panelNames=['journey','craft','evolution','build','echoes','prism'];
  const iconFor=(k)=>({
    wood:'🌲',stone:'🪨',iron:'⛏',crystal:'💎',circuit:'🔋',obsidian:'🖤',
    aether_shard:'✨',moonleaf:'🌿',planks:'🪵',pickaxe:'⚒',energy_core:'⚡',
    rope:'🪢',stone_bricks:'🧱',nails:'🔩',iron_ingot:'⚙️',
    crystal_glass:'🔷',resonance_bait:'🦴',stone_axe:'🪓',reinforced_pickaxe:'⛏️'
  })[k]||'•';
  function announce(message,alert=false){
    $('message').textContent=message;
    $('toast').textContent=message;
    $('toast').style.borderColor=alert?'#e7a875':'#69cada';
    $('toast').classList.add('show');
    clearTimeout(toastTimeout);
    toastTimeout=setTimeout(()=>$('toast').classList.remove('show'),3400);
  }
  async function api(path,body){
    const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12000);
    try {
      const options={credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{Accept:'application/json'}};
      if(body){options.method='POST';options.headers['Content-Type']='application/json';options.headers['X-Wisdo-Genesis']='1';options.body=JSON.stringify(body);}
      const res=await fetch(path,options);
      const json=await res.json().catch(()=>({}));
      if(res.status===401){location.href='/login?returnTo=%2Fapp%2Fgenesis';throw Error('Login required.');}
      if(!res.ok||json.ok===false){const err=new Error(json.error||'World request failed.');err.position=json.position;throw err;}
      return json;
    } finally{clearTimeout(timer);}
  }
  function renderInventory(){
    const items=['wood','stone','iron','crystal','obsidian','circuit','aether_shard','moonleaf',
      'planks','pickaxe','rope','stone_bricks','resonance_bait'];
    $('resources').innerHTML=items.map(k=>'<span>'+iconFor(k)+' '+esc(k)+' <b>'+Number(game.inventory[k]||0)+'</b></span>').join('');
  }
  function hasCost(cost){return Object.entries(cost||{}).every(([k,v])=>(game.inventory[k]||0)>=v);}
  function costText(cost){return Object.entries(cost||{}).map(([k,v])=>iconFor(k)+' '+esc(k)+' ×'+v).join(' · ');}
  function rebuildPanels(){
    $('craft-items').innerHTML=Object.entries(game.recipes).map(([id,r])=>{
      const stationReady=!r.needs||game.structures.some(s=>s.kind===r.needs);
      const owned=['pickaxe','stone_axe','reinforced_pickaxe'].includes(id)&&game.inventory[id]>0;
      return `<div class="option"><div class="row"><strong>${esc(r.label)}</strong>
        <button type="button" data-craft="${esc(id)}" ${hasCost(r.requires)&&stationReady&&!owned?'':'disabled'}>Craft</button></div>
        <div class="cost">Materials: ${costText(r.requires)}</div>
        <small>Creates: ${costText(r.grants)}${r.needs?' · Station: '+esc(r.needs):''}</small></div>`;
    }).join('');
    const sim=game.simulation;
    if(sim){
      const panel=$('craft-items');
      const q=sim.researchNext;
      const age=Number(sim.age||0);
      const home=game.island?.isHome!==false;
      const machines=game.structures.filter(s=>home&&['mining_drill','particle_collector'].includes(s.kind));
      const controls=document.createElement('div');
      controls.className='option';
      controls.innerHTML='<strong>Civilization · '+esc(sim.ageName)+'</strong><div class="cost">Age '+(age+1)+' / 7</div>'+
        (q?'<small>Research: '+esc(q.id)+' · '+costText(q.cost)+' · Station: '+esc(q.station)+'</small><button data-sim-action="researchAge" '+(home&&hasCost(q.cost)&&game.structures.some(s=>s.kind===q.station)?'':'disabled')+'>Research next age</button>':'<small>Maximum age achieved.</small>')+
        '<div class="cost">PRISM role: '+esc(sim.prismMode)+'</div>'+
        (sim.modes||[]).map(m=>'<button data-sim-action="prismMode" data-mode="'+esc(m)+'" '+(home&&(m!=='overseer'||age>=4)?'':'disabled')+'>'+esc(m)+'</button>').join(' ')+
        '<div class="cost">Profession: '+esc(sim.profession)+'</div>'+
        (sim.professions||[]).map(m=>'<button data-sim-action="profession" data-profession="'+esc(m)+'" '+(home?'':'disabled')+'>'+esc(m)+'</button>').join(' ')+
        machines.map(s=>{const m=sim.machines?.[s.id];return '<div class="cost">'+esc(s.kind)+' · '+(m?(m.ready?'Ready to collect':'Processing'):'Idle')+'</div><button data-sim-action="'+(m?'machineCollect':'machineStart')+'" data-machine="'+esc(s.id)+'" '+(m&&!m.ready?'disabled':'')+'>'+(m?'Collect':'Start (1 fuel cell)')+'</button>';}).join('');
      controls.addEventListener('click',e=>{const btn=e.target.closest('[data-sim-action]');if(btn)action({action:btn.dataset.simAction,mode:btn.dataset.mode,profession:btn.dataset.profession,structureId:btn.dataset.machine});});
      panel.prepend(controls);
      for(const btn of panel.querySelectorAll('[data-craft]'))if(Number(game.recipes[btn.dataset.craft]?.age||0)>age)btn.disabled=true;
    }
    const evolution=game.evolution;
    if(evolution&&$('evolution-items')){
      const credits=Number(evolution.researchPoints||0);
      $('evolution-points').textContent=credits+' point'+(credits===1?'':'s');
      $('evolution-items').innerHTML=(evolution.tracks||[]).map(track=>{
        const level=Number(track.level||0);
        const next=Number(track.nextCost||0);
        const tenCost=Array.from({length:10},(_,i)=>Math.ceil((level+i+1)/10))
          .reduce((sum,n)=>sum+n,0);
        const capped=level>=100;
        const canTen=level+10<=100&&credits>=tenCost;
        return `<div class="option"><div class="row"><strong>${esc(track.label)}</strong>
          <span class="pill">Tier ${level}/100</span></div>
          <small>${esc(track.detail)}</small>
          <div class="cost">Current modifier: ${Number(track.bonusPercent||0).toFixed(2)}%
            ${track.id==='architecture'?' · Settlement capacity '+Number(evolution.settlementLimit||160):''}</div>
          <div class="row" style="display:flex;flex-wrap:wrap;gap:6px">
            <button type="button" data-evolve="${esc(track.id)}" data-steps="1"
              ${capped||credits<next?'disabled':''}>Upgrade +1 · ${capped?'MAX':next+' pts'}</button>
            <button type="button" data-evolve="${esc(track.id)}" data-steps="10"
              ${canTen?'':'disabled'}>Upgrade +10 · ${level+10>100?'MAX':tenCost+' pts'}</button>
          </div></div>`;
      }).join('');
    }
    const ownsIsland=game.island?.isHome!==false;
    const nearbyBuilds=ownsIsland?genesisNearbySnapTargets(game.structures,
      player?.position||game.position,12):[];
    const snapTarget=$('snap-target');
    snapTarget.innerHTML='<option value="">Free placement</option>'+
      nearbyBuilds.map(s=>'<option value="'+esc(s.id)+'">'+
        esc(game.buildings[s.kind]?.label||s.kind)+' ('+
        Math.round(s.x)+', '+Math.round(s.z)+')</option>').join('');
    if(!nearbyBuilds.some(s=>s.id===snapAnchorId))snapAnchorId='';
    snapTarget.value=snapAnchorId;
    $('snap-side').value=snapSide;
    $('snap-tools').hidden=Boolean(buildSelection&&!genesisIsModular(buildSelection));
    $('snap-next').hidden=!Boolean(buildSelection&&snapAnchorId);
    $('build-items').innerHTML=Object.entries(game.buildings).map(([id,b])=>{
      const ready=ownsIsland&&Number(b.age||0)<=Number(game.simulation?.age||0)&&(!b.needs||game.structures.some(s=>s.kind===b.needs));
      return `<div class="option"><div class="row"><strong>${esc(b.label)}</strong>
        <button type="button" data-build="${esc(id)}" ${hasCost(b.cost)&&ready?'':'disabled'}>
        ${buildSelection===id?'Selected':'Preview'}</button></div>
        <div class="cost">Cost: ${costText(b.cost)}</div>
        <small>Footprint: ${Number(b.width)}m · ${Number(b.height)}m tall
          ${b.needs?' · Needs '+esc(b.needs):''}</small></div>`;
    }).join('');
    const chests=ownsIsland?game.structures.filter(s=>s.kind==='storage_chest'):[];
    const chestSelect=$('chest-select'),lastChest=chestSelect.value;
    chestSelect.innerHTML=chests.map(s=>
      '<option value="'+esc(s.id)+'">Supply Chest · '+Math.round(s.x)+', '+Math.round(s.z)+'</option>').join('');
    if(chests.some(s=>s.id===lastChest))chestSelect.value=lastChest;
    $('chest-controls').hidden=!chests.length;
    const box=game.storage?.[chestSelect.value]||{};
    const stored=Object.entries(box).filter(([,v])=>v>0);
    $('chest-inventory').textContent=chests.length?
      'Stored ('+stored.reduce((n,[,v])=>n+v,0)+'/60): '+
      (stored.map(([k,v])=>clean(k)+' ×'+v).join(' · ')||'Empty'):
      'Build a Supply Chest to store materials. Approach within 5 meters to use it.';
    $('craft-inventory').textContent=Object.entries(game.inventory)
      .filter(([,n])=>n>0).map(([k,n])=>clean(k)+' ×'+n).join(' · ')||'No materials yet.';
    const closeStructures=game.structures.filter(s=>ownsIsland&&Math.hypot(
      s.x-(player?.position.x??game.position.x),
      s.z-(player?.position.z??game.position.z))<=6);
    $('settlement-list').innerHTML=closeStructures.length?
      closeStructures.map(piece=>'<div class="option"><span>'+
        esc(game.buildings[piece.kind]?.label||piece.kind)+' · ('+
        Math.round(piece.x)+', '+Math.round(piece.z)+')</span> '+
        '<button type="button" data-dismantle="'+esc(piece.id)+'">Dismantle</button></div>').join(''):
      '<small>'+(ownsIsland?'Approach a structure to manage or dismantle it.':'You can explore this settlement, but only the island owner can edit it.')+'</small>';
    $('echo-items').innerHTML=game.echoes.map(e=>{
      const pet=game.tamedCreatures?.find(p=>p.id===e.id);
      const activePet=game.creatureCompanion===e.id;
      const power=e.power;
      const cooldown=Number(game.resonance?.cooldowns?.[e.id]||0);
      return `<div class="option"><div class="row"><strong>${esc(e.name)}</strong><span class="pill">${e.bonded?'BONDED':e.discovered?'SCANNED':'WILD'}</span></div>
      ${e.hybrid?'<small>'+esc(e.biome?.toUpperCase())+' · '+esc(e.hybrid)+'</small>':''}
      <small>${esc(e.description)}</small><div class="cost">Bond: ${costText(e.cost)}</div>
      ${power?'<div class="cost">⚡ '+esc(power.name)+' · '+Math.ceil(power.durationMs/1000)+'s active · '+Math.ceil(power.cooldownMs/1000)+'s recharge</div>':''}
      ${e.hybrid?'<small>Temperament: '+(e.trust>=2?'Friendly':e.trust===1?'Curious':'Wild')+
        ' · Trust '+Number(e.trust||0)+'/3 · Each trust level extends PRISM power by 3s</small>':''}
      ${e.bonded?'<button type="button" data-equip="'+esc(e.id)+'">'+(game.character.equipped===e.id?'Equipped':'Morph into '+esc(e.name))+'</button>':
       '<small>Find, scan, and bond this Echoform in its biome.</small>'}
      ${e.bonded&&power&&game.character.equipped===e.id?'<button type="button" data-power="'+esc(e.id)+'" '+(cooldown>0?'disabled':'')+'>'+
       (cooldown>0?'Charging '+Math.ceil(cooldown/1000)+'s':'Activate '+esc(power.name))+'</button>':''}
      ${e.hybrid&&e.discovered&&e.trust<3?'<button type="button" data-feed="'+esc(e.id)+'" '+
        (game.inventory.resonance_bait>0&&Number(e.canFeedAt||0)<=Date.now()?'':'disabled')+
        '>Feed Resonance Bait</button>':''}
      ${e.hybrid&&e.discovered&&!pet?'<div class="cost">Tame: Trust 2/3 + resonance bait ×2 + rope ×1</div>'+
        '<button type="button" data-tame="'+esc(e.id)+'" '+
        (e.trust>=2&&game.inventory.resonance_bait>=2&&game.inventory.rope>=1?'':'disabled')+
        '>Tame '+esc(e.name)+'</button>':''}
      ${pet?'<div class="option"><strong>🐾 Tamed: '+esc(pet.name)+'</strong>'+
        '<small>'+esc(activePet?pet.mode==='stay'?'Staying':'Following':'In stable')+'</small>'+
        '<div class="pet-actions"><button type="button" data-pet-command="follow" data-pet-id="'+esc(e.id)+'">'+
        (activePet?'Follow':'Summon / Follow')+'</button>'+
        '<button type="button" data-pet-command="stay" data-pet-id="'+esc(e.id)+'" '+(!activePet?'disabled':'')+'>Stay</button>'+
        '<button type="button" data-pet-command="dismiss" data-pet-id="'+esc(e.id)+'" '+(!activePet?'disabled':'')+'>Stable</button></div>'+
        '<div class="pet-name-row"><input aria-label="Rename '+esc(e.name)+'" data-pet-name="'+esc(e.id)+
        '" maxlength="24" value="'+esc(pet.name)+'" />'+
        '<button type="button" data-pet-rename="'+esc(e.id)+'">Rename</button></div></div>':''}</div>`;
    }).join('')+'<button type="button" data-equip="core">Return to PRISM Core</button>';
    const equipped=game.echoes.find(e=>e.id===game.character.equipped);
    const ability=equipped?.power;
    const cooldown=Number(game.resonance?.cooldowns?.[equipped?.id]||0);
    const quick=$('power-quick');
    quick.hidden=!ability||!equipped.bonded;
    if(ability){quick.textContent=cooldown>0?'⚡ Charging '+Math.ceil(cooldown/1000)+'s':'⚡ '+ability.name;quick.disabled=cooldown>0;}
    $('resonance-status').textContent=game.resonance?.active?
      'Active: '+game.resonance.active.name:'Bond a hybrid creature to unlock its PRISM power.';
    const currentPet=game.tamedCreatures?.find(p=>p.id===game.creatureCompanion);
    $('companion-status').textContent=currentPet?
      '🐾 '+currentPet.name+' · '+(currentPet.mode==='stay'?'Staying':'Following')+
      ' · '+game.tamedCreatures.length+' / 12 in stable':
      'No active companion · '+(game.tamedCreatures?.length||0)+' / 12 tamed.';
    $('points').textContent=game.statPoints+' point'+(game.statPoints===1?'':'s');
    $('stat-items').innerHTML=Object.entries(game.stats).map(([key,val])=>`
      <div class="stat"><span>${esc(key)}</span><div class="bar"><div style="width:${Math.min(100,Number(val))}%"></div></div>
      <b>${Number(val)}</b><button type="button" data-train="${esc(key)}" ${game.statPoints>0?'':'disabled'}>+</button></div>`).join('');
    $('goal').textContent=!game.inventory.pickaxe?'Gather wood and stone, then craft a stone pickaxe.':
      !game.structures.some(s=>s.kind==='hut')?'Build your first hut.':
      !game.echoes.some(e=>e.bonded)?'Find and bond your first Echoform.':
      'Build a Morph Station and keep evolving.';
    $('weather').textContent=game.world.timeOfDay+' · '+game.world.weather+(game.world.event!=='No regional event'?' · '+game.world.event:'');
    $('region').textContent=(game.map?.biomeName||'GENESIS FOREST').toUpperCase()+' · XP '+game.xp+' · '+game.structures.length+' BUILT';
    renderInventory();
  }
  function syncInputs(){
    $('prism-name').value=game.character.name;
    $('prism-color').value=game.character.color;
    $('prism-movement').value=game.character.movement;
    $('prism-frame').value=game.character.frame||'core';
    $('prism-size').value=String(game.character.size||1);
    $('prism-eyes').value=game.character.eyeStyle||'round';
  }
  function material(name,hex,emissive=false){
    const m=new BABYLON.StandardMaterial(name,scene);
    m.diffuseColor=BABYLON.Color3.FromHexString(hex);
    m.specularColor=BABYLON.Color3.FromHexString('#1a3443');
    if(emissive)m.emissiveColor=BABYLON.Color3.FromHexString(hex).scale(.35);
    mats[name]=m;
    return m;
  }
  function ball(parent,name,size,mat,x=0,y=0,z=0){
    const mesh=BABYLON.MeshBuilder.CreateSphere(name,{diameter:1,segments:10},scene);
    mesh.parent=parent;mesh.position.set(x,y,z);mesh.scaling.set(...size);mesh.material=mat;mesh.isPickable=false;return mesh;
  }
  function block(parent,name,size,mat,x=0,y=0,z=0){
    const mesh=BABYLON.MeshBuilder.CreateBox(name,{width:size[0],height:size[1],depth:size[2]},scene);
    mesh.parent=parent;mesh.position.set(x,y,z);mesh.material=mat;mesh.isPickable=false;return mesh;
  }
  function trunk(parent,mat,x,z,height=2){
    const mesh=BABYLON.MeshBuilder.CreateCylinder('tree-trunk',{height,diameterTop:.37,diameterBottom:.5,tessellation:6},scene);
    mesh.parent=parent;mesh.material=mat;mesh.position.set(x,height/2,z);mesh.isPickable=false;return mesh;
  }
  function rootAt(name,x,z){const root=new BABYLON.TransformNode(name,scene);root.position.set(x,terrainHeight(x,z),z);return root;}
  // Irregular resource geometry is cosmetic; resource IDs and rewards are unchanged.
  function mineralRock(parent,name,size,mat,x,y,z){
    const mesh=BABYLON.MeshBuilder.CreateIcoSphere(name,{radius:.5,subdivisions:2,flat:false},scene);
    const p=mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind),n=[];
    for(let i=0;i<p.length;i+=3){
      const factor=1+.17*Math.sin(p[i]*13+p[i+1]*9+p[i+2]*7);
      for(let j=0;j<3;j++)p[i+j]*=factor;
    }
    BABYLON.VertexData.ComputeNormals(p,mesh.getIndices(),n);
    mesh.setVerticesData(BABYLON.VertexBuffer.PositionKind,p);
    mesh.setVerticesData(BABYLON.VertexBuffer.NormalKind,n);
    mesh.parent=parent;mesh.position.set(x,y,z);mesh.scaling.set(...size);
    mesh.material=mat;mesh.isPickable=false;return mesh;
  }
  function syncWreck(){
    const w=game.wreck;
    const sig=w?String(w.id)+':'+Boolean(w.restored)+':'+Boolean(w.salvaged):'';
    if(sig===wreckSignature)return;
    wreckRoot?.dispose(false,false);wreckRoot=null;wreckSignature=sig;
    if(!w)return;
    const root=wreckRoot=rootAt('starter-aircraft:'+w.id,w.x,w.z);
    const B=BABYLON;
    const shell=(name,from,to,r1,r2,mat,open=false)=>{
      const a=new B.Vector3(...from),b=new B.Vector3(...to),d=b.subtract(a);
      const m=B.MeshBuilder.CreateCylinder(name,{height:d.length(),diameterBottom:r1*2,diameterTop:r2*2,tessellation:32,cap:open?B.Mesh.NO_CAP:B.Mesh.CAP_ALL},scene);
      m.parent=root;m.position=a.add(b).scale(.5);const axis=B.Vector3.Cross(B.Axis.Y,d.normalize());m.rotationQuaternion=axis.lengthSquared()>.000001?B.Quaternion.RotationAxis(axis.normalize(),Math.acos(Math.max(-1,Math.min(1,B.Vector3.Dot(B.Axis.Y,d.normalize()))))):B.Quaternion.Identity();
      m.material=mat;m.isPickable=false;return m;
    };
    const metal=mats.iron,dark=mats.dark;
    shell('fuselage-forward',[0,2.25,-4],[0,2.25,4],1.55,1.55,metal,true);
    shell('nose',[0,2.25,4],[0,2.1,6.4],1.55,.22,metal);
    shell('broken-aft',[.8,1.85,-7.8],[.4,2.1,-5.1],.75,1.48,metal,true);
    for(let i=0;i<9;i++)for(const side of [-1,1])
      block(root,'cabin-window',[.06,.45,.66],dark,side*1.52,2.7,-3.4+i*.85);
    block(root,'cockpit-glass',[1.8,.55,.12],dark,0,2.85,4.9);
    const wing=(side,broken)=>{
      const x=side*4.1,z=broken?-1.8:0;
      const m=block(root,'damaged-wing',[5.5,.25,2.2],metal,x,1.5,z);
      m.rotation.y=side*.24;m.rotation.z=side*(broken?.22:.05);
      shell('engine-nacelle',[side*3.3,.9,-.85],[side*3.3,.9,1.15],.61,.57,dark,true);
    };
    wing(-1,false);wing(1,!w.restored);
    for(let i=0;i<5;i++){
      const m=block(root,'scattered-wreckage',[.6+i*.11,.3,.8],i%2?dark:metal,-3+i*1.4,.35,5.5+Math.sin(i*2)*2);
      m.rotation.y=i*.9;
    }
    if(!w.salvaged)for(let i=0;i<3;i++)block(root,'emergency-supply-case',[.75,.55,.6],mats.wood,-2+i*.9,.35,4.5);
  }
  function drawResource(node){
    const p=rootAt('resource:'+node.id,node.x,node.z);
    if(node.type==='wood'||node.type==='moonleaf'){
      let rendered=false;
      if(loadedArt?.available?.some(n=>n.startsWith('tree'))){
        const trees=loadedArt.available.filter(n=>n.startsWith('tree'));
        let hash=0;for(const ch of node.id)hash=(Math.imul(hash,31)+ch.charCodeAt(0))|0;
        const selected=trees[(hash>>>0)%trees.length];
        rendered=loadedArt.place(selected,p,0,0,0,{scale:node.type==='moonleaf'?.75:1});
        if(rendered&&node.type==='moonleaf')
          ball(p,'moonleaf-glow',[.45,.45,.4],mats.moonleaf,.7,4.0,0);
      }
      if(!rendered){
        trunk(p,mats.wood,0,0,node.type==='moonleaf'?3.6:2.9);
        ball(p,'canopy',[3.0,2.3,2.9],node.type==='moonleaf'?mats.moonleaf:mats.leaves,0,3.3,0);
        ball(p,'canopy2',[1.8,1.4,2.1],mats.leavesLight,.7,4.05,.2);
      }
    }else if(node.type==='stone'||node.type==='obsidian'){
      mineralRock(p,'stone',[2.35,1.55,1.9],node.type==='obsidian'?mats.obsidian:mats.rock,0,.78,0);
      mineralRock(p,'stone-detail',[.65,.4,.65],mats.rockLight,.5,1.43,.3);
    }else if(node.type==='iron'||node.type==='circuit'){
      mineralRock(p,'ore-rock',[2.05,1.3,2.1],mats.rock,0,.65,0);
      for(const [x,z] of [[-.55,.3],[.4,.4],[.1,-.5]]){
        mineralRock(p,'iron-ore',[.6,.65,.5],node.type==='circuit'?mats.circuit:mats.iron,x,.95,z);
      }
    }else{
      for(const [x,z,h] of [[0,0,2.3],[.6,.4,1.4],[-.5,-.3,1.2]]){
        const c=BABYLON.MeshBuilder.CreateCylinder('energy-crystal',{height:h,diameterTop:0,diameterBottom:.8,tessellation:6},scene);
        c.material=node.type==='aether_shard'?mats.aether_shard:mats.crystal;c.parent=p;c.position.set(x,h/2,z);c.isPickable=false;
      }
    }
    nodeMeshes.set(node.id,p);p.setEnabled(Boolean(node.ready));
  }
  function drawEcho(e){
    if(echoMeshes.has(e.id))return;
    const p=rootAt('wild-echo:'+e.id,e.x,e.z);
    if(e.silhouette){
      const visual=authoredWildlife(p,e)||buildGenesisHybrid(scene,p,e,{mobile:matchMedia('(max-width:950px)').matches});
      if(visual){hybridEchoVisuals.set(e.id,visual);echoMeshes.set(e.id,p);return;}
    }
    const body=material('echo-'+e.id,e.color,true);
    ball(p,'body',[1.3,.9,1.9],body,0,1.4,0);
    ball(p,'head',[1.15,1.1,1.0],body,0,1.9,1.0);
    ball(p,'muzzle',[.84,.63,.38],mats.dark,0,1.85,1.52);
    for(const x of [-.25,.25])ball(p,'eye',[.16,.18,.13],mats.eye,x,2.02,1.73);
    if(e.id==='voltfang'||e.id==='circuit-lynx'){
      for(const x of [-.35,.35])block(p,'ear',[.24,.75,.24],body,x,2.65,1.05);
      ball(p,'tail',[.45,.4,1.5],body,0,1.5,-1.4);
    }else if(e.id==='terrakron'||e.id==='embermaw'){
      for(const x of [-.7,.7])ball(p,'rock-arm',[.8,1.05,.9],mats.rock,x,1.25,.15);
      for(const x of [-.44,.44])block(p,'horn',[.27,.7,.3],mats.iron,x,2.57,1.1);
    }else{
      for(const x of [-.65,.65])ball(p,'wing',[.7,1.7,.25],mats.echoWing,x,1.5,-.3);
      ball(p,'tail',[.3,.4,2],body,0,1.2,-1.25);
    }
    echoMeshes.set(e.id,p);
  }
  function drawBuilding(s){
    const p=rootAt('building:'+s.id,s.x,s.z);
    p.rotation.y=(s.rotation||0)*Math.PI/180;
    const authoredKind={hut:'cabin',workbench:'workbench_model',mining_drill:'mining_drill',particle_collector:'particle_collector',motorboat:'motorboat',aircraft:'aircraft',spacecraft:'spacecraft'}[s.kind];
    if(authoredKind&&loadedArt?.place(authoredKind,p,0,0,0,{scale:1})){
      structureMeshes.set(s.id,p);return;
    }
    if(drawGenesisStructure(scene,p,s,mats,{mobile:matchMedia('(max-width:950px)').matches})){
      structureMeshes.set(s.id,p);return;
    }
    const k=s.kind;
    if(k==='hut'){
      block(p,'hut', [4,2.9,4],mats.wood,0,1.45,0);
      const roof=BABYLON.MeshBuilder.CreateCylinder('roof',{height:1.7,diameterTop:0,diameterBottom:5.7,tessellation:4},scene);
      roof.parent=p;roof.material=mats.roof;roof.position.y=3.45;roof.rotation.y=Math.PI/4;
      block(p,'door',[1.2,2.1,.09],mats.dark,0,1.05,2.06);
    } else if(k==='workbench'){
      block(p,'table',[2.5,.27,1.3],mats.wood,0,1.1,0);
      for(const x of [-.8,.8])for(const z of [-.43,.43])block(p,'leg',[.18,1,.18],mats.wood,x,.52,z);
    }else if(k==='campfire'){
      ball(p,'stone-firepit',[2,.35,2],mats.rock,0,.18,0);
      ball(p,'ember',[.9,1,.9],mats.flame,0,.63,0);
    }else if(k==='watchtower'){
      for(const x of [-1.2,1.2])for(const z of [-1.2,1.2])
        block(p,'tower-leg',[.35,9,.35],mats.wood,x,4.6,z);
      block(p,'tower-top',[5,.5,5],mats.wood,0,9.2,0);
      block(p,'tower-roof',[5,.8,5],mats.roof,0,11.1,0);
    }else if(k==='neon_lab'||k==='titan_forge'||k==='sky_dock'){
      const metal=k==='titan_forge'?mats.obsidian:k==='sky_dock'?mats.aether_shard:mats.armor;
      block(p,'facility',[6,4,6],metal,0,2.2,0);
      block(p,'facility-cap',[7,.4,7],mats.iron,0,4.3,0);
      ball(p,'reactor',[1.4,2.4,1.4],k==='titan_forge'?mats.flame:mats.crystal,0,5.4,0);
    }else if(k==='floor')block(p,'floor',[3,.27,3],mats.wood,0,.22,0);
    else if(k==='wall')block(p,'wall',[3,2.8,.25],mats.wood,0,1.5,0);
    else if(k==='morph_station'){
      block(p,'station',[3,.8,3],mats.iron,0,.48,0);
      block(p,'pillar',[.45,2,.45],mats.iron,0,1.8,0);
      ball(p,'resonance',[1.2,1.2,1.2],mats.crystal,0,2.9,0);
    }
    structureMeshes.set(s.id,p);
  }
  function makePlayer(){
    player=rootAt('player',game.position.x,game.position.z);
    block(player,'torso',[.85,1.3,.48],mats.armor,0,1.36,0);
    ball(player,'head',[.72,.76,.7],mats.skin,0,2.41,0);
    block(player,'visor',[.62,.2,.12],mats.eye,0,2.47,.36);
    for(const x of [-.59,.59])block(player,'arm',[.24,1.05,.32],mats.armor,x,1.34,0);
    for(const x of [-.23,.23])block(player,'leg',[.32,.78,.4],mats.dark,x,.40,0);
  }
  function drawRemoteExplorer(other){
    const root=rootAt('remote-explorer:'+other.id,other.x,other.z);
    block(root,'remote-torso',[.85,1.3,.48],mats.armor,0,1.36,0);
    ball(root,'remote-head',[.72,.76,.7],mats.skin,0,2.41,0);
    block(root,'remote-visor',[.62,.2,.12],mats.eye,0,2.47,.36);
    for(const x of [-.59,.59])block(root,'remote-arm',[.24,1.05,.32],mats.armor,x,1.34,0);
    for(const x of [-.23,.23])block(root,'remote-leg',[.32,.78,.4],mats.dark,x,.40,0);
    return {root,x:other.x,z:other.z,animation:attachExplorerAvatar(loadedArt,root)};
  }
  function syncNearbyPlayers(snapshot){
    if(!Array.isArray(snapshot?.players))return;
    const visible=new Set();
    for(const other of snapshot.players.slice(0,24)){
      const id=String(other.id||'');
      if(!/^[0-9a-f]{12}$/.test(id)||!Number.isFinite(other.x)||!Number.isFinite(other.z))continue;
      visible.add(id);
      let remote=remotePlayers.get(id);
      if(!remote){remote=drawRemoteExplorer({...other,id});remotePlayers.set(id,remote);}
      remote.x=other.x;remote.z=other.z;
    }
    for(const [id,remote] of remotePlayers){
      if(!visible.has(id)){disposeRemoteExplorer(remote);remotePlayers.delete(id);}
    }
    if($('online-count'))$('online-count').textContent=
      Number(snapshot.online||0)+' / '+Number(snapshot.capacity||100)+' explorers online';
  }
  function attachExplorerAvatar(assets,root){
    if(!root||!assets?.has('explorer'))return null;
    const oldMeshes=root.getChildMeshes(false);
    let instance;
    try{
      instance=assets.spawn('explorer',root,0,0,0,{scale:1.55,rotation:Math.PI});
      if(!instance)return null;
      const clips=instance.animationGroups||[];
      const pick=(pattern)=>clips.find(g=>pattern.test(g.name))||null;
      const animation={idle:pick(/idle|stand/i),walk:pick(/walk/i),
        run:pick(/run|jog|sprint/i),current:null,clips};
      for(const clip of clips)clip.stop();
      oldMeshes.forEach(mesh=>mesh.setEnabled(false));
      animateExplorer(animation,0);
      return animation;
    }catch(error){
      for(const clip of instance?.animationGroups||[])clip.dispose();
      instance?.root?.dispose(false,false);
      oldMeshes.forEach(mesh=>mesh.setEnabled(true));
      console.warn('Genesis explorer fallback retained:',error);
      return null;
    }
  }
  function animateExplorer(animation,movement){
    if(!animation)return;
    const target=movement>.8?(animation.run||animation.walk||animation.idle):
      movement>.04?(animation.walk||animation.run||animation.idle):animation.idle;
    if(target===animation.current)return;
    animation.current?.stop();
    animation.current=target;
    if(target)target.start(true,1,target.from,target.to);
  }
  function upgradePlayerAvatar(assets){
    if(playerAnimation)return false;
    playerAnimation=attachExplorerAvatar(assets,player);
    return Boolean(playerAnimation);
  }
  function updatePlayerAnimation(movement){animateExplorer(playerAnimation,movement);}
  function disposeRemoteExplorer(remote){
    for(const clip of remote.animation?.clips||[])clip.dispose();
    remote.root.dispose(false,false);
  }
  function makePrism(){
    prism=rootAt('prism',game.position.x-2,game.position.z-2);
    const body=material('prism-body',game.character.color,true);
    prismPieces.body=body;
    ball(prism,'bot-body',[.94,1.14,.8],body,0,1.17,0);
    ball(prism,'bot-head',[1.25,1.16,1.15],body,0,2.22,0);
    ball(prism,'bot-face',[.99,.65,.4],mats.dark,0,2.21,.52);
    for(const x of [-.31,.31])ball(prism,'bot-eye',[.19,.23,.10],mats.eye,x,2.33,.71);
    for(const x of [-.55,.55])ball(prism,'bot-hand',[.35,.7,.38],body,x,1.2,0);
    ball(prism,'bot-core',[.43,.44,.19],mats.eye,0,1.18,.43);
    trunk(prism,body,0,0,.28).position.set(0,2.94,0);
    ball(prism,'bot-antenna',[.22,.22,.22],mats.eye,0,3.18,0);
    prismPieces.eyes=[];for(const mesh of prism.getChildMeshes())if(mesh.name==='bot-eye')prismPieces.eyes.push(mesh);
    prismPieces.ears=[];
    for(const x of [-.36,.36])prismPieces.ears.push(block(prism,'morph-ear',[.18,.45,.18],body,x,2.96,.12));
    prismPieces.wings=[];
    for(const x of [-.66,.66])prismPieces.wings.push(ball(prism,'morph-wing',[.46,1.18,.25],mats.echoWing,x,1.73,-.3));
    prismPieces.armor=[];
    for(const x of [-.64,.64])prismPieces.armor.push(ball(prism,'morph-armor',[.48,.68,.5],mats.rock,x,1.38,0));
    prismPieces.baseMeshes=prism.getChildMeshes(false).slice();
    applyMorph();
  }
  function applyMorph(){
    if(!game||!prismPieces.body)return;
    const form=game.character.equipped;
    const echo=game.echoes.find(x=>x.id===form);
    prismPieces.body.diffuseColor=BABYLON.Color3.FromHexString(echo?.color||game.character.color);
    prismPieces.body.emissiveColor=prismPieces.body.diffuseColor.scale(.25);
    const frame=game.character.frame||'core';
    if(echo?.silhouette){
      if(prismHybridId!==form){
        prismHybridVisual?.dispose();
        prismHybridVisual=buildGenesisHybrid(scene,prism,echo,{companion:true,mobile:true});
        prismHybridId=form;
      }
      prismPieces.baseMeshes?.forEach(x=>x.setEnabled(false));
    }else{
      prismHybridVisual?.dispose();prismHybridVisual=null;prismHybridId='';
      prismPieces.baseMeshes?.forEach(x=>x.setEnabled(true));
      prismPieces.ears.forEach(x=>x.setEnabled(form==='voltfang'));
      prismPieces.wings.forEach(x=>x.setEnabled(form==='shadeveil'||frame==='nova'));
      prismPieces.armor.forEach(x=>x.setEnabled(form==='terrakron'||frame==='guardian'));
      prismPieces.eyes.forEach(x=>{
        const style=game.character.eyeStyle||'round';
        x.scaling.y=style==='narrow'?.12:style==='wide'?.30:.23;
        x.scaling.x=style==='wide'?.24:.19;
      });
    }
    prism.scaling.setAll(Number(game.character.size)||1);
    stayAnchor=null;
  }
  function drawTerrain(){
    terrainSystem=createGenesisTerrain(scene,{mobile:matchMedia('(max-width:950px)').matches});
    terrainSystem.update(game.position.x,game.position.z,{force:true});
    // Independent async imports: photo terrain and model art can each load
    // successfully even when the other source is unavailable on Safari.
    loadGenesisPhotoSurfaces(scene).then(photo=>{
      if(genesisSceneDisposed(scene)){photo.dispose();return;}
      if(!terrainSystem?.setPhotoSurfaces(photo)){photo.dispose();return;}
      terrainSystem.update(player?.position.x??game.position.x,
        player?.position.z??game.position.z,{force:true});
      const rock=photo.get('rock')||photo.get('dry');
      if(rock){
        for(const name of ['rock','rockLight','gravel']){
          mats[name].diffuseTexture=rock;
          mats[name].diffuseColor=new BABYLON.Color3(.85,.86,.87);
        }
      }
      announce('Photographic terrain textures loaded: '+photo.available.join(', ')+'.');
      if(photo.errors.length)console.warn('Genesis photo surface warnings:',photo.errors);
    }).catch(error=>{
      console.warn('Genesis photo maps unavailable:',error);
      announce('Terrain texture fallback: '+String(error?.message||error).slice(0,100),true);
    });
    loadGenesisArtLibrary(scene).then(library=>{
      // Babylon Scene.isDisposed is a boolean getter, not a method.
      if(genesisSceneDisposed(scene)){library.dispose();return;}
      if(terrainSystem?.setArtLibrary(library)){
        loadedArt=library;
        for(const s of game.structures){structureMeshes.get(s.id)?.dispose(false,false);structureMeshes.delete(s.id);drawBuilding(s);}
        for(const remote of remotePlayers.values())if(!remote.animation)
          remote.animation=attachExplorerAvatar(library,remote.root);
        terrainSystem.update(player?.position.x??game.position.x,
          player?.position.z??game.position.z,{force:true});
        // Collectible wood deposits used the legacy sphere trees even after
        // environment art loaded. Replace their render meshes, not save data.
        for(const node of game.resources){
          if(node.type!=='wood'&&node.type!=='moonleaf')continue;
          nodeMeshes.get(node.id)?.dispose(false,false);
          nodeMeshes.delete(node.id);
          drawResource(node);
        }
        try{upgradePlayerAvatar(library);}
        catch(error){console.warn('Genesis explorer animation unavailable:',error);}
        if(shadowGenerator)for(const mesh of player.getChildMeshes(false))
          if(mesh.getTotalVertices?.()>0&&!mesh.isDisposed())shadowGenerator.addShadowCaster(mesh);
        const loaded=['tree1','tree2','tree3','bush','explorer'].filter(key=>library.sources[key]==='reality');
        announce('Original/reality models: '+(loaded.join(', ')||'none')+' ('+loaded.length+'/5). Remaining models use fallback.');
        if(library.failures.length)console.warn('Some Genesis GLB assets failed:',library.failures);
      }else library.dispose();
    }).catch(error=>{
      console.warn('Genesis 3D art load failed; using safe built-in scenery:',error);
      announce('3D model loading error: '+String(error?.message||error).slice(0,130),true);
    });
  }
  function applyGraphicsMode(mode,{save=true}={}){
    if(!engine||!scene)return;
    const mobile=matchMedia('(max-width:950px)').matches;
    const preset=genesisGraphicsPreset(mode,mobile);
    graphicsMode=preset.mode;
    qualitySamples=0;lowFpsSamples=0;
    engine.setHardwareScalingLevel(preset.scale);
    terrainSystem?.setQuality(preset.mode);
    terrainSystem?.update(player?.position.x??game.position.x,
      player?.position.z??game.position.z,{force:true});
    if(preset.shadows&&!shadowGenerator&&sunLight){
      shadowGenerator=new BABYLON.ShadowGenerator(mobile?512:1024,sunLight);
      shadowGenerator.useBlurExponentialShadowMap=true;
      shadowGenerator.blurKernel=16;
      shadowGenerator.setDarkness(.28);
    }else if(!preset.shadows&&shadowGenerator){
      shadowGenerator.dispose();shadowGenerator=null;
    }
    if(shadowGenerator){
      for(const node of [player,prism]){
        if(!node)continue;
        for(const mesh of node.getChildMeshes(false)){
          if(mesh.getTotalVertices?.()>0&&!mesh.isDisposed())
            shadowGenerator.addShadowCaster(mesh);
        }
      }
    }
    scene.imageProcessingConfiguration.toneMappingEnabled=preset.mode==='cinematic';
    if(preset.mode==='cinematic')
      scene.imageProcessingConfiguration.toneMappingType=
        BABYLON.ImageProcessingConfiguration.TONEMAPPING_ACES;
    const select=$('graphics-quality');
    if(select)select.value=preset.mode;
    if(save)try{localStorage.setItem('wisdo:genesis:graphics',preset.mode);}catch{}
    return preset;
  }
  function setupScene(){
    if(!window.BABYLON){throw new Error('3D engine failed to load. Check internet or content restrictions.');}
    const canvas=$('renderCanvas');
    engine=new BABYLON.Engine(canvas,true,{antialias:true,preserveDrawingBuffer:false,stencil:false,alpha:true});
    if((window.devicePixelRatio||1)>1.7)engine.setHardwareScalingLevel(1.35);
    scene=new BABYLON.Scene(engine);
    scene.clearColor=new BABYLON.Color4(.05,.11,.18,1);
    scene.fogMode=BABYLON.Scene.FOGMODE_LINEAR;scene.fogStart=68;scene.fogEnd=window.innerWidth<950?340:490;
    scene.fogColor=new BABYLON.Color3(.12,.22,.27);
    lighting=new BABYLON.HemisphericLight('skylight',new BABYLON.Vector3(0,1,0),scene);
    lighting.intensity=1.05;
    lighting.groundColor=new BABYLON.Color3(.20,.28,.24);
    sunLight=new BABYLON.DirectionalLight('sun',new BABYLON.Vector3(-.5,-1,.55),scene);
    sunLight.intensity=.72;
    sunLight.diffuse=new BABYLON.Color3(1,.92,.79);
    // Subtle cinematic grading that does not require heavy post-processing on phones.
    scene.imageProcessingConfiguration.exposure=1.07;
    scene.imageProcessingConfiguration.contrast=1.08;
    scene.environmentIntensity=.7;
    material('soil','#315d4b');material('moss','#256c54');material('gravel','#5b5654');
    material('moon','#48416d');material('crystalGround','#294c61');
    material('wood','#7c543a');material('leaves','#1c8e70');material('leavesLight','#27aa80');
    material('rock','#737d82');material('rockLight','#a2b2b7');material('iron','#829dab',true);
    material('crystal','#68dcf4',true);material('dark','#142737');material('eye','#b5faff',true);
    material('armor','#2a7796');material('skin','#dfb993');material('roof','#3d6b79');
    material('flame','#ffa94b',true);material('echoWing','#805fc8',true);
    const glass=material('glass','#bceaff',true);
    glass.alpha=.42;glass.backFaceCulling=false;
    applyGenesisWoodDetail(scene,mats);
    material('obsidian','#252338',true);material('circuit','#61efff',true);
    material('aether_shard','#b6b5ff',true);material('moonleaf','#b1f5a3',true);
    drawTerrain();
    game.resources.forEach(drawResource);
    game.echoes.filter(e=>Math.hypot(e.x-game.position.x,e.z-game.position.z)<140).forEach(drawEcho);
    game.structures.forEach(drawBuilding);
    syncWreck();
    makePlayer();makePrism();
    syncCompanion();
    let preferred='balanced';
    try{preferred=localStorage.getItem('wisdo:genesis:graphics')||preferred;}catch{}
    applyGraphicsMode(preferred,{save:false});
    camera=new BABYLON.ArcRotateCamera('thirdperson',-Math.PI/2,1.14,7,
      new BABYLON.Vector3(player.position.x,1.5,player.position.z),scene);
    camera.lowerRadiusLimit=4;camera.upperRadiusLimit=18;camera.lowerBetaLimit=.38;camera.upperBetaLimit=1.48;
    camera.wheelDeltaPercentage=.018;camera.panningSensibility=0;
    camera.attachControl(canvas,true);
    if(matchMedia('(max-width:950px)').matches){
      // Right thumb owns the look area: do not also rotate from the left stick.
      camera.inputs.removeByType('ArcRotateCameraPointersInput');
    }
    canvas.style.touchAction='none';
    window.addEventListener('resize',()=>engine.resize());
    applyWeather();
    engine.runRenderLoop(tick);
  }
  function applyWeather(){
    if(!scene||!game)return;
    const dark=game.world.timeOfDay==='Night'||game.world.timeOfDay==='Dusk';
    const rainy=String(game.world.weather||'').toLowerCase().includes('rain');
    const dusk=game.world.timeOfDay==='Dusk';
    const dawn=game.world.timeOfDay==='Dawn';
    const twilight=dusk||dawn;
    lighting.intensity=twilight?.68:dark?.40:rainy?.78:.96;
    lighting.diffuse=new BABYLON.Color3(...(dark&&!dusk?[.65,.76,1]:rainy?[.78,.85,.93]:[.92,.96,1]));
    lighting.groundColor=dark
      ?new BABYLON.Color3(.15,.19,.29):new BABYLON.Color3(.22,.29,.24);
    if(sunLight){
      sunLight.intensity=twilight?.54:dark?.12:rainy?.32:.92;
      sunLight.diffuse=new BABYLON.Color3(...(twilight?[1,.64,.38]:dark?[.56,.70,1]:rainy?[.80,.85,.92]:[1,.95,.85]));
      sunLight.direction.set(-.5,twilight?-.30:dark?-.65:-1,.55);
    }
    const mobile=matchMedia('(max-width:950px)').matches;
    scene.fogStart=rainy?48:95;
    scene.fogEnd=rainy?(mobile?185:245):(mobile?340:490);
    const biome=biomeAt(player?.position.x??game.position.x,player?.position.z??game.position.z).id;
    const sky={
      forest:[.11,.30,.32],neon:[.055,.095,.20],titan:[.29,.16,.12],
      aether:[.19,.24,.38],crystal:[.10,.25,.32],marsh:[.09,.24,.23],
    }[biome]||[.09,.21,.26];
    // Transparent canvas makes the CSS sky gradient visible beyond the distant fog.
    const sceneCanvas=$('renderCanvas');
    const bright={
      forest:['#153b58','#70b8aa'],neon:['#131d42','#477b99'],
      titan:['#552e31','#c17957'],aether:['#3a3f79','#aabbea'],
      crystal:['#155063','#76c0bc'],marsh:['#264e4f','#7aa996'],
    }[biome]||['#1b4250','#79a9a1'];
    const stars='radial-gradient(circle at 13% 21%,#e9ffff 0 1px,transparent 2px),'+
      'radial-gradient(circle at 31% 12%,#e9ffff 0 1px,transparent 2px),'+
      'radial-gradient(circle at 58% 18%,#e9ffff 0 1px,transparent 2px),'+
      'radial-gradient(circle at 78% 27%,#e9ffff 0 1px,transparent 2px),';
    sceneCanvas.style.background=(dark?stars:'')+'linear-gradient(180deg,'+
      (dark?'#070c24':bright[0])+' 0%,'+(dark?'#28405b':bright[1])+' 70%,'+
      (dark?'#263e4e':'#325d55')+' 100%)';
    scene.clearColor=new BABYLON.Color4(0,0,0,0);
    const horizon=dark?[.12,.19,.28]:rainy?[.40,.46,.49]:[.48,.62,.68];
    const fogBlend=rainy?.82:.72;
    scene.fogColor=new BABYLON.Color3(...sky.map((x,i)=>x*(1-fogBlend)+horizon[i]*fogBlend));
  }
  function authoredWildlife(parent,echo,companion=false){
    const kind={feline:'wolf',horned:'stag',armored:'reptile',winged:'eagle'}[echo.silhouette];
    if(!kind||!loadedArt?.has(kind))return null;
    try{
      const instance=loadedArt.spawn(kind,parent,0,0,0,{scale:companion?.85:1.25});
      if(!instance)return null;
      const groups=instance.animationGroups||[];
      let current=null;
      return {root:instance.root,animate(pose){
        const moving=Math.abs(pose?.tailSway||0)>.25;
        const name=kind==='eagle'?'Running_A':moving?'Walking_A':'Idle';
        const next=groups.find(g=>g.name.endsWith(name));
        if(next&&next!==current){current?.stop();next.start(true);current=next;}
      },dispose(){groups.forEach(g=>{g.stop();g.dispose();});instance.root.dispose(false,false);}};
    }catch(error){console.warn('Authored wildlife fallback:',error);return null;}
  }
  function syncCompanion(){
    const id=game?.creatureCompanion;
    if(petInstance?.id===id)return;
    if(petInstance){
      petInstance.visual?.dispose();
      petInstance.root.dispose(false,false);
      petInstance=null;
    }
    if(!id||!scene||!player)return;
    const echo=game.echoes.find(e=>e.id===id&&e.silhouette);
    if(!echo)return;
    const root=rootAt('tamed-companion:'+id,player.position.x+2,player.position.z-2);
    const visual=authoredWildlife(root,echo,true)||buildGenesisHybrid(scene,root,echo,{
      companion:true,mobile:matchMedia('(max-width:950px)').matches
    });
    if(visual)petInstance={id,root,visual};
    else root.dispose(false,false);
  }
  function syncScene(){
    syncWreck();
    const desired=new Set(game.resources.map(node=>node.id));
    for(const [id,mesh] of nodeMeshes)if(!desired.has(id)){
      mesh.dispose(false,false);
      nodeMeshes.delete(id);
    }
    for(const node of game.resources){
      let mesh=nodeMeshes.get(node.id);
      if(!mesh){drawResource(node);mesh=nodeMeshes.get(node.id);}
      mesh.setEnabled(node.ready);
    }
    const builtIds=new Set(game.structures.map(s=>s.id));
    for(const [id,mesh] of structureMeshes)if(!builtIds.has(id)){
      mesh.dispose(false,false);structureMeshes.delete(id);
    }
    for(const s of game.structures)if(!structureMeshes.has(s.id))drawBuilding(s);
    syncCompanion();
    if(prism)applyMorph();
    applyWeather();
  }
  function cameraForward(){
    return {x:-Math.cos(camera.alpha),z:-Math.sin(camera.alpha)};
  }
  function aimCamera(dx,dy){
    if(!camera)return;
    const delta=genesisLookDelta(dx,dy,inputSettings);
    const orbit=genesisOrbitClamp(camera.alpha+delta.alpha,camera.beta+delta.beta);
    camera.alpha=orbit.alpha;camera.beta=orbit.beta;
  }
  function centerCamera(){
    if(!camera)return;
    camera.alpha=-Math.PI/2;
    camera.beta=1.14;
    camera.radius=inputSettings.cameraDistance;
  }
  function changeZoom(delta){
    inputSettings=genesisInputSettings({
      ...inputSettings,cameraDistance:inputSettings.cameraDistance+delta
    });
    if(camera)camera.radius=inputSettings.cameraDistance;
    saveCameraSettings();
  }
  function saveCameraSettings(){
    try{localStorage.setItem('wisdo:genesis:input-v9',JSON.stringify(inputSettings));}catch{}
  }
  function tick(){
    if(!ready||!engine||!scene)return;
    const now=performance.now(),dt=Math.min(.06,(now-lastFrame)/1000||0);
    lastFrame=now;
    const pad=(typeof navigator.getGamepads==='function'?
      Array.from(navigator.getGamepads()||[]).find(p=>p?.connected):null);
    const controller=genesisGamepadFrame(pad,inputSettings);
    if(pad){
      const orbit=genesisOrbitClamp(
        camera.alpha-controller.look.x*dt*2.7*inputSettings.sensitivity,
        camera.beta+controller.look.y*dt*2.1*inputSettings.sensitivity*
          (inputSettings.invertY?-1:1));
      camera.alpha=orbit.alpha;camera.beta=orbit.beta;
      if(controller.interact&&!lastPad.interact)interact();
      if(controller.build&&!lastPad.build){
        if(buildSelection)place(buildSelection);else selectBlueprint('hut');
      }
      if(controller.cancel&&!lastPad.cancel&&buildSelection)clearBuildPreview();
      if(controller.power&&!lastPad.power&&game.character.equipped!=='core')
        action({action:'activate',form:game.character.equipped});
    }
    lastPad={interact:controller.interact,build:controller.build,
      cancel:controller.cancel,power:controller.power};
    const stick=genesisStickInput(joystick.x,joystick.y,inputSettings);
    let lateral=(held.has('d')||held.has('arrowright')?1:0)-
      (held.has('a')||held.has('arrowleft')?1:0)+stick.x+controller.movement.x;
    let forward=(held.has('w')||held.has('arrowup')?1:0)-
      (held.has('s')||held.has('arrowdown')?1:0)-stick.y-controller.movement.y;
    const mag=Math.hypot(lateral,forward);
    if(mag>.04){
      lateral/=Math.max(1,mag);forward/=Math.max(1,mag);
    }
    const f=cameraForward();
    const speed=game.speed*(held.has('shift')?1:.68);
    const grounded=terrainHeight(player.position.x,player.position.z);
    motion=genesisMotion(motion,{x:f.x*forward+f.z*lateral,z:f.z*forward-f.x*lateral,speed,dt,jump:jumpRequested,ground:grounded});
    jumpRequested=false;
    const dx=motion.dx,dz=motion.dz;
    player.position.x=Math.max(-WORLD_LIMIT+5,Math.min(WORLD_LIMIT-5,player.position.x+dx));
    player.position.z=Math.max(-WORLD_LIMIT+5,Math.min(WORLD_LIMIT-5,player.position.z+dz));
    player.position.y=terrainHeight(player.position.x,player.position.z)+motion.height;
    if(Math.hypot(motion.vx,motion.vz)>.08)player.rotation.y=genesisTurn(player.rotation.y,Math.atan2(motion.vx,motion.vz),dt);
    updatePlayerAnimation(Math.min(1,Math.hypot(motion.vx,motion.vz)/Math.max(1,game.speed)));
    if(now-lastMoveAt>180&&(Math.hypot(dx,dz)>.0001||Math.hypot(player.position.x-(lastConfirmedPosition?.x??0),player.position.z-(lastConfirmedPosition?.z??0))>.05))sendPosition().catch(()=>{});
    for(const remote of remotePlayers.values()){
      const dx=remote.x-remote.root.position.x,dz=remote.z-remote.root.position.z;
      const blend=Math.min(1,dt*4);
      remote.root.position.x+=dx*blend;remote.root.position.z+=dz*blend;
      remote.root.position.y=terrainHeight(remote.root.position.x,remote.root.position.z);
      const distance=Math.hypot(dx,dz);
      animateExplorer(remote.animation,Math.min(1,distance*.8));
      if(distance>.02)remote.root.rotation.y=Math.atan2(dx,dz);
    }
    const cameraBlend=1-Math.exp(-12*dt);
    camera.target.x+=(player.position.x-camera.target.x)*cameraBlend;
    camera.target.y+=(player.position.y+1.55-camera.target.y)*cameraBlend;
    camera.target.z+=(player.position.z-camera.target.z)*cameraBlend;
    // Only regenerate when crossing an 80m terrain-chunk boundary.
    if(terrainSystem?.update(player.position.x,player.position.z)){
      lastRefreshAt=now;
      refreshWorld().catch(()=>{});
    }
    const mode=game.character.movement;
    if(mode==='stay'&&!stayAnchor)stayAnchor={x:prism.position.x,z:prism.position.z};
    const target=mode==='stay'?stayAnchor:{x:player.position.x-1.8,z:player.position.z-1.7};
    prism.position.x+=(target.x-prism.position.x)*Math.min(1,dt*3.5);
    prism.position.z+=(target.z-prism.position.z)*Math.min(1,dt*3.5);
    prism.position.y=terrainHeight(prism.position.x,prism.position.z)+(mode==='hover'||game.character.frame==='nova' ? .85 : 0)+Math.sin(now/440)*.09;
    prism.rotation.y=Math.atan2(player.position.x-prism.position.x,player.position.z-prism.position.z);
    for(const [id,mesh] of echoMeshes){
      const wild=game.echoes.find(e=>e.id===id);
      const visual=hybridEchoVisuals.get(id);
      if(wild?.silhouette&&visual){
        const pose=genesisWildlifePose(wild,Date.now(),player.position,game.world?.weather);
        mesh.position.set(pose.x,terrainHeight(pose.x,pose.z)+pose.y,pose.z);
        mesh.rotation.y=pose.facing;
        visual.animate?.(pose);
      }else{
        mesh.position.y=terrainHeight(mesh.position.x,mesh.position.z)+Math.sin(now/540+id.length)*.12;
        mesh.rotation.y=Math.sin(now/2200+id.length)*.20;
      }
    }
    if(petInstance){
      const pet=game.tamedCreatures?.find(p=>p.id===petInstance.id);
      const echo=game.echoes.find(e=>e.id===petInstance.id);
      if(pet&&echo){
        const f=cameraForward();
        const point=pet.mode==='stay'&&pet.stayAt?pet.stayAt:
          {x:player.position.x-f.z*2.6+f.x*1.1,
            z:player.position.z+f.x*2.6+f.z*1.1};
        const blend=Math.min(1,dt*(pet.mode==='stay'?5:3));
        petInstance.root.position.x+=(point.x-petInstance.root.position.x)*blend;
        petInstance.root.position.z+=(point.z-petInstance.root.position.z)*blend;
        const pose=genesisWildlifePose({...echo,trust:3},Date.now(),
          player.position,game.world?.weather);
        petInstance.root.position.y=terrainHeight(petInstance.root.position.x,
          petInstance.root.position.z)+pose.y;
        petInstance.root.rotation.y=Math.atan2(
          player.position.x-petInstance.root.position.x,
          player.position.z-petInstance.root.position.z);
        petInstance.visual.animate?.(pose);
      }
    }
    if(buildSelection)updateBuildPreview();
    if(now-lastHintAt>350){
      // Spawn/despawn expensive hybrid anatomy only around the player.
      for(const echo of game.echoes){
        const dist=Math.hypot(echo.x-player.position.x,echo.z-player.position.z);
        if(dist<135&&!echoMeshes.has(echo.id))drawEcho(echo);
        if(dist>170&&echoMeshes.has(echo.id)){
          hybridEchoVisuals.get(echo.id)?.dispose();
          hybridEchoVisuals.delete(echo.id);
          echoMeshes.get(echo.id)?.dispose(false,false);
          echoMeshes.delete(echo.id);
        }
      }
      showNearest();if($('world-map-dialog')?.open)updateMap();lastHintAt=now;
    }
    if(now-lastRefreshAt>17000){lastRefreshAt=now;refreshWorld().catch(()=>{});}
    if(now-lastNearbyAt>2800){lastNearbyAt=now;refreshNearbyPlayers().catch(()=>{});}
    if(now-lastFpsDisplay>1200){
      const fps=Math.max(0,Math.round(engine.getFps()));
      $('graphics-fps').textContent=fps+' FPS';
      // Hysteresis: degrade only after sustained low FPS, never oscillate every frame.
      if(autoQualityEnabled&&now>20000&&now-lastAutoQualityAt>45000){
        qualitySamples++;
        lowFpsSamples+=fps<24?1:0;
        if(qualitySamples>=8){
          if(lowFpsSamples>=6&&graphicsMode!=='performance'){
            applyGraphicsMode(graphicsMode==='cinematic'?'balanced':'performance',{save:false});
            lastAutoQualityAt=now;
            announce('Graphics automatically optimized for smoother gameplay.');
          }
          qualitySamples=0;lowFpsSamples=0;
        }
      }
      lastFpsDisplay=now;
    }
    scene.render();
  }
  async function sendPosition(){
    if(movePromise)return movePromise;
    lastMoveAt=performance.now();
    movePromise=(async()=>{
      try{
        const response=await api('/api/genesis/move',{x:Number(player.position.x.toFixed(3)),z:Number(player.position.z.toFixed(3))});
        if(response.position&&Number.isFinite(response.position.x)&&Number.isFinite(response.position.z))lastConfirmedPosition={...response.position};
        else lastConfirmedPosition={x:player.position.x,z:player.position.z};
        movementWarnings=0;
        return response;
      }catch(error){
        if(error.position&&Number.isFinite(error.position.x)&&Number.isFinite(error.position.z)){
          player.position.x=error.position.x;player.position.z=error.position.z;
          motion={vx:0,vz:0,height:0,vy:0};
          lastConfirmedPosition={...error.position};
          if(++movementWarnings===1)announce('Movement synchronized with server.',true);
        }
        throw error;
      }finally{movePromise=null;}
    })();
    return movePromise;
  }
  function getNearest(){
    const pos=player.position;
    const w=game.wreck;
    const wreckDistance=w?Math.hypot(w.x-pos.x,w.z-pos.z):Infinity;
    if(w&&game.island?.isHome!==false&&!w.salvaged&&wreckDistance<=7)return {kind:'wreck',item:w};
    const resource=game.resources.filter(n=>n.ready).map(n=>({...n,d:Math.hypot(n.x-pos.x,n.z-pos.z)}))
      .filter(n=>n.d<5).sort((a,b)=>a.d-b.d)[0];
    const echo=game.echoes.map(e=>({...e,d:Math.hypot(e.x-pos.x,e.z-pos.z)}))
      .filter(e=>e.d<6).sort((a,b)=>a.d-b.d)[0];
    if(w&&game.island?.isHome!==false&&w.salvaged&&!w.restored&&wreckDistance<=7&&Object.entries(w.repair||{}).every(([k,v])=>(game.inventory[k]||0)>=v)&&wreckDistance<Math.min(resource?.d??Infinity,echo?.d??Infinity))return {kind:'wreck',item:w};
    if(echo&&(!resource||echo.d<resource.d))return {kind:'echo',item:echo};
    if(resource)return {kind:'resource',item:resource};
    return null;
  }
  function showNearest(){
    const near=getNearest();
    if(!near){$('nearest').textContent=game.wreck?.salvaged&&!game.wreck?.restored?'Gather aircraft repair materials · explore nearby resources':'Move near resources';$('interact').textContent='Explore';$('interact').disabled=true;return;}
    $('interact').disabled=false;
    if(near.kind==='wreck'){
      $('nearest').textContent=near.item.label;
      $('interact').textContent=near.item.salvaged?'Repair aircraft':'Salvage aircraft';
    }else if(near.kind==='resource'){
      $('nearest').textContent=clean(near.item.type)+' deposit';
      $('interact').textContent=(['wood','moonleaf'].includes(near.item.type)?'Harvest ':'Mine ')+clean(near.item.type);
    } else {
      const animal=near.item;
      const canFeed=animal.bonded&&animal.hybrid&&animal.trust<3&&
        game.inventory.resonance_bait>0&&Number(animal.canFeedAt||0)<=Date.now();
      const pose=animal.hybrid?
        genesisWildlifePose(animal,Date.now(),player.position,game.world?.weather):null;
      $('nearest').textContent=animal.name+(pose?' · '+pose.mood:'');
      $('interact').textContent=canFeed?'Feed Creature':animal.bonded?'Bonded':
        animal.discovered?'Bond Echoform':'Scan Echoform';
      $('interact').disabled=animal.bonded&&!canFeed;
    }
  }
  async function action(body){
    if(pending)return false;
    pending=true;
    try{
      if(player)await sendPosition().catch(()=>{});
      const outcome=await api('/api/genesis/action',body);
      game=outcome.snapshot;
      rebuildPanels();syncScene();
      announce(outcome.message);
      return true;
    }catch(error){announce(error.message,true);return false;}
    finally{pending=false;}
  }
  async function interact(){
    const near=getNearest();if(!near)return announce('Walk closer to a resource or Echoform.');
    if(near.kind==='wreck')return action({action:near.item.salvaged?'restoreWreck':'salvageWreck'});
    if(near.kind==='resource')return action({action:'gather',nodeId:near.item.id});
    if(!near.item.bonded)return action({action:near.item.discovered?'bond':'scan',echoId:near.item.id});
    const e=near.item;
    if(e.hybrid&&e.trust<3&&game.inventory.resonance_bait>0&&
       Number(e.canFeedAt||0)<=Date.now())
      return action({action:'feed',echoId:e.id});
    announce('Already bonded. Feed resonance bait to improve trust, or open EchoDex.');
  }
  function buildCoordinates(){
    const f=cameraForward();
    const free={
      x:Math.round((player.position.x+f.x*4)/2)*2,
      z:Math.round((player.position.z+f.z*4)/2)*2
    };
    if(!snapAnchorId||!genesisIsModular(buildSelection))return free;
    try{
      return genesisResolvePlacement({
        kind:buildSelection,snapTo:snapAnchorId,snapSide,...free
      },game.structures);
    }catch(error){
      return {x:NaN,z:NaN,snapped:true,error:error.message};
    }
  }
  function clearBuildPreview(){
    buildGhost?.dispose(false,false);buildGhost=null;
    buildGhostMaterial?.dispose();buildGhostMaterial=null;
    buildSelection=null;buildRotation=0;snapAnchorId='';snapSide='north';
    $('build-shortcut').disabled=false;
    $('build-rotate').hidden=true;$('build-cancel').hidden=true;$('snap-next').hidden=true;
    $('build-shortcut').textContent='Build Hut';
    $('build-mode-status').textContent='Choose a blueprint to start construction.';
  }
  function updateBuildPreview(){
    if(!buildSelection||!buildGhost||!camera||!player)return;
    const blueprint=game.buildings[buildSelection];
    if(!blueprint)return;
    const point=buildCoordinates();
    const coordinatesValid=Number.isFinite(point.x)&&Number.isFinite(point.z);
    if(coordinatesValid)buildGhost.position.set(point.x,terrainHeight(point.x,point.z)+
      Math.min(blueprint.height,3.3)/2,point.z);
    buildGhost.rotation.y=buildRotation*Math.PI/180;
    const clearSpace=coordinatesValid&&!genesisBuildOverlap(game.structures,point);
    const waypointClear=!WAYSTONES.some(w=>w.id!=='arrival'&&
      Math.hypot(w.x-point.x,w.z-point.z)<9);
    const inBounds=coordinatesValid&&Math.abs(point.x)<WORLD_LIMIT-4&&Math.abs(point.z)<WORLD_LIMIT-4;
    const closeEnough=coordinatesValid&&Math.hypot(
      player.position.x-point.x,player.position.z-point.z)<=7;
    const canPlace=closeEnough&&clearSpace&&waypointClear&&inBounds&&
      !(Math.abs(point.x)<2.5&&Math.abs(point.z)<2.5)&&
      hasCost(blueprint.cost)&&(!blueprint.needs||
      game.structures.some(s=>s.kind===blueprint.needs));
    const color=BABYLON.Color3.FromHexString(canPlace?'#63f2b3':'#fa827e');
    buildGhostMaterial.diffuseColor=color;
    buildGhostMaterial.emissiveColor=color.scale(.25);
    $('build-mode-status').textContent=blueprint.label+' · '+
      (coordinatesValid?Math.round(point.x)+', '+Math.round(point.z):'Invalid anchor')+
      ' · '+buildRotation+'° · '+(point.snapped?'Snapped '+snapSide+' · ':'')+
      (canPlace?'Green preview: ready to place':
       'Red preview: out of range, overlap, invalid anchor, or missing materials');
    $('build-shortcut').disabled=!canPlace;
  }
  function selectBlueprint(kind){
    const blueprint=game.buildings[kind];
    if(!blueprint)return announce('Choose a valid blueprint.',true);
    clearBuildPreview();
    buildSelection=kind;
    if(genesisIsModular(kind)){
      const anchors=genesisNearbySnapTargets(game.structures,player.position,6);
      if(anchors.length){
        const closest=anchors.slice().sort((a,b)=>
          Math.hypot(a.x-player.position.x,a.z-player.position.z)-
          Math.hypot(b.x-player.position.x,b.z-player.position.z))[0];
        snapAnchorId=closest.id;
        const direction=cameraForward();
        snapSide=Math.abs(direction.x)>Math.abs(direction.z)?
          direction.x>0?'east':'west':direction.z>0?'south':'north';
      }
    }
    buildGhostMaterial=new BABYLON.StandardMaterial('genesis-build-preview',scene);
    buildGhostMaterial.alpha=.29;
    buildGhostMaterial.backFaceCulling=false;
    buildGhost=BABYLON.MeshBuilder.CreateBox('genesis-build-ghost',{
      width:blueprint.width,height:Math.min(blueprint.height,3.3),
      depth:blueprint.depth||blueprint.width,
    },scene);
    buildGhost.material=buildGhostMaterial;buildGhost.isPickable=false;
    $('build-rotate').hidden=false;$('build-cancel').hidden=false;
    $('snap-next').hidden=!Boolean(snapAnchorId);
    $('build-shortcut').textContent='Confirm Build';
    updateBuildPreview();
    rebuildPanels();
    if(matchMedia('(max-width:950px)').matches&&!$('field-kit').classList.contains('collapsed'))
      $('field-toggle').click();
    announce('Blueprint selected: '+blueprint.label+'. Rotate or confirm when green.');
  }
  async function place(kind){
    if(!game.buildings[kind])return announce('Unknown building type.',true);
    const point=buildCoordinates();
    if(!Number.isFinite(point.x)||!Number.isFinite(point.z))
      return announce('Snap anchor is no longer available.',true);
    const ok=await action({action:'build',kind,
      x:point.x,z:point.z,rotation:buildRotation,
      ...(point.snapped?{snapTo:snapAnchorId,snapSide}:{})});
    if(ok){clearBuildPreview();rebuildPanels();}
    return ok;
  }
  async function refreshNearbyPlayers(){
    if(!ready||nearbyPromise)return nearbyPromise;
    nearbyPromise=(async()=>{
      try{syncNearbyPlayers(await api('/api/genesis/players'));}
      catch{/* Multiplayer fetch failures must not interrupt solo exploration. */}
      finally{nearbyPromise=null;}
    })();
    return nearbyPromise;
  }
  async function refreshWorld(){
    if(pending||!ready||refreshPromise)return refreshPromise;
    refreshPromise=(async()=>{
      try{
        const response=await api('/api/genesis/state');
        // The server alone decides current resources, inventory and building state.
        game=response;rebuildPanels();syncScene();updateMap();
      }catch(error){announce('Could not refresh world state: '+error.message,true);}
      finally{refreshPromise=null;}
    })();
    return refreshPromise;
  }

  function mapPercent(x,z){
    return {
      left:((x+WORLD_LIMIT)/(WORLD_LIMIT*2)*100).toFixed(2)+'%',
      top:((WORLD_LIMIT-z)/(WORLD_LIMIT*2)*100).toFixed(2)+'%',
    };
  }
  async function refreshIslandDirectory(){
    const list=$('island-list'),status=$('island-status');
    if(!list||!status||!player)return;
    try{
      const result=await api('/api/genesis/islands');
      const atPortal=Boolean(nearestWaystone(player.position,13));
      status.textContent=atPortal?
        'Choose another island. Your own home always stays yours.':
        'Stand beside a Waystone to travel to another island.';
      list.innerHTML=(result.islands||[]).slice(0,200).map(island=>{
        const current=island.id===result.currentIslandId;
        const home=island.id===result.homeIslandId;
        return '<button type="button" data-island="'+esc(island.id)+'" '+
          (!current&&atPortal?'':'disabled')+'><strong>'+esc(island.name)+'</strong>'+
          '<span>'+(home?'YOUR HOME · ':'')+(current?'CURRENT':atPortal?'VISIT':'WAYSTONE REQUIRED')+
          '</span></button>';
      }).join('')||'<small>No other islands have been created yet.</small>';
    }catch(error){status.textContent='Island list unavailable: '+error.message;}
  }
  function updateMap(){
    if(!game||!player)return;
    if($('current-island'))$('current-island').textContent=game.island?.name||'GENESIS ISLAND';
    const stones=game.map?.waystones||WAYSTONES;
    const pos={x:player.position.x,z:player.position.z};
    const css=mapPercent(pos.x,pos.z);
    $('map-you').style.left=css.left;$('map-you').style.top=css.top;
    $('coords').textContent=(game.island?.name||'Genesis')+' · Your position: '+Math.round(pos.x)+', '+Math.round(pos.z)+
      ' · '+(biomeAt(pos.x,pos.z).name);
    const nearest=nearestWaystone(pos,13);
    $('waystone-status').textContent=nearest?
      'Connected to '+nearest.name+'. Choose a destination to fast-travel.':
      'Walk toward a glowing Waystone arch to unlock fast travel.';
    $('waystone-list').innerHTML=stones.map(w=>{
      const canTravel=Boolean(nearest&&w.id!==nearest.id);
      const distance=Math.round(Math.hypot(pos.x-w.x,pos.z-w.z));
      return '<button type="button" data-travel="'+esc(w.id)+'" '+(canTravel?'':'disabled')+'>'+
        '<strong>'+esc(w.name)+'</strong><span>'+distance+'m '+(w.id===nearest?.id?'· CURRENT':canTravel?'· TRAVEL':'· VISIT WAYSTONE')+'</span></button>';
    }).join('');
  }
  async function travel(destination){
    if(pending)return;
    pending=true;
    try{
      await sendPosition();
      const body=typeof destination==='string'?{destination}:{islandId:destination.islandId};
      const previousIsland=game.island?.id;
      const result=await api('/api/genesis/travel',body);
      game=result.snapshot;
      if(previousIsland!==game.island?.id){
        for(const remote of remotePlayers.values())disposeRemoteExplorer(remote);
        remotePlayers.clear();
      }
      motion={vx:0,vz:0,height:0,vy:0};
      player.position.x=game.position.x;player.position.z=game.position.z;
      player.position.y=terrainHeight(player.position.x,player.position.z);
      prism.position.x=player.position.x-2;prism.position.z=player.position.z-2;
      terrainSystem.update(player.position.x,player.position.z,{force:true});
      rebuildPanels();syncScene();updateMap();
      $('world-map-dialog').close();
      refreshIslandDirectory().catch(()=>{});
      announce(result.message);
    }catch(error){announce(error.message,true);}
    finally{pending=false;}
  }
  function setupUI(){
    const fieldKit=$('field-kit'),toggle=$('field-toggle');
    try{
      inputSettings=genesisInputSettings(
        JSON.parse(localStorage.getItem('wisdo:genesis:input-v9')||'{}'));
    }catch{inputSettings=genesisInputSettings();}
    $('look-sensitivity').value=String(inputSettings.sensitivity);
    $('look-invert-y').checked=inputSettings.invertY;
    if(camera)camera.radius=inputSettings.cameraDistance;
    $('look-sensitivity').addEventListener('change',event=>{
      inputSettings=genesisInputSettings({...inputSettings,
        sensitivity:Number(event.target.value)});
      saveCameraSettings();
    });
    $('look-invert-y').addEventListener('change',event=>{
      inputSettings=genesisInputSettings({...inputSettings,invertY:event.target.checked});
      saveCameraSettings();
    });
    $('camera-center').addEventListener('click',centerCamera);
    $('camera-zoom-in').addEventListener('click',()=>changeZoom(-2));
    $('camera-zoom-out').addEventListener('click',()=>changeZoom(2));
    const canvas=$('renderCanvas');
    canvas.addEventListener('dblclick',()=>{
      if(!matchMedia('(pointer:fine)').matches||document.pointerLockElement===canvas)return;
      try{Promise.resolve(canvas.requestPointerLock?.()).catch(()=>{});}catch{}
    });
    document.addEventListener('mousemove',event=>{
      if(document.pointerLockElement===canvas)aimCamera(event.movementX,event.movementY);
    });
    document.addEventListener('pointerlockchange',()=>{
      if(document.pointerLockElement!==canvas){held.clear();jumpRequested=false;}
    });
    const look=$('look-pad');
    let previous={x:0,y:0};
    look.addEventListener('pointerdown',event=>{
      if(lookPointer!==null)return;
      event.preventDefault();
      lookPointer=event.pointerId;
      previous={x:event.clientX,y:event.clientY};
      look.setPointerCapture(event.pointerId);
      look.classList.add('active');
    });
    look.addEventListener('pointermove',event=>{
      if(event.pointerId!==lookPointer)return;
      event.preventDefault();
      const dx=Math.min(75,Math.max(-75,event.clientX-previous.x));
      const dy=Math.min(75,Math.max(-75,event.clientY-previous.y));
      previous={x:event.clientX,y:event.clientY};
      aimCamera(dx,dy);
    });
    const endLook=event=>{
      if(event.pointerId!==lookPointer)return;
      lookPointer=null;look.classList.remove('active');
    };
    look.addEventListener('pointerup',endLook);
    look.addEventListener('pointercancel',endLook);
    look.addEventListener('lostpointercapture',endLook);
    $('graphics-quality').addEventListener('change',event=>{
      autoQualityEnabled=false;
      const preset=applyGraphicsMode(event.target.value);
      announce('Graphics mode: '+preset.mode+'. Terrain quality refreshed.');
    });
    if(matchMedia('(max-width:950px)').matches){
      fieldKit.classList.add('collapsed');document.body.classList.remove('field-open');
      toggle.textContent='Open Field Kit ▲';toggle.setAttribute('aria-expanded','false');
    }
    toggle.addEventListener('click',()=>{
      const collapsed=fieldKit.classList.toggle('collapsed');
      document.body.classList.toggle('field-open',!collapsed);
      toggle.textContent=collapsed?'Open Field Kit ▲':'Hide Field Kit ▼';
      toggle.setAttribute('aria-expanded',String(!collapsed));
    });
    $('map-open').addEventListener('click',()=>{updateMap();$('world-map-dialog').showModal();refreshIslandDirectory().catch(()=>{});});
    $('map-close').addEventListener('click',()=>$('world-map-dialog').close());
    $('map-done').addEventListener('click',()=>$('world-map-dialog').close());
    $('waystone-list').addEventListener('click',event=>{
      const button=event.target.closest('[data-travel]');
      if(button&&!button.disabled)travel(button.dataset.travel);
    });
    $('island-list').addEventListener('click',event=>{
      const button=event.target.closest('[data-island]');
      if(button&&!button.disabled)travel({islandId:button.dataset.island});
    });
    document.querySelectorAll('[data-tab]').forEach(button=>button.addEventListener('click',()=>{
      document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===button));
      for(const name of panelNames)$('panel-'+name).classList.toggle('active',name===button.dataset.tab);
    }));
    $('evolution-items').addEventListener('click',event=>{
      const button=event.target.closest('[data-evolve]');
      if(button&&!button.disabled)action({action:'evolve',track:button.dataset.evolve,steps:Number(button.dataset.steps)});
    });
    $('craft-items').addEventListener('click',event=>{
      const btn=event.target.closest('[data-craft]');if(btn)action({action:'craft',recipe:btn.dataset.craft});
    });
    $('build-items').addEventListener('click',event=>{
      const btn=event.target.closest('[data-build]');if(btn)selectBlueprint(btn.dataset.build);
    });
    $('build-rotate').addEventListener('click',()=>{
      if(!buildSelection)return;
      buildRotation=(buildRotation+90)%360;updateBuildPreview();
    });
    $('snap-target').addEventListener('change',event=>{
      snapAnchorId=event.target.value;
      $('snap-next').hidden=!Boolean(snapAnchorId);
      updateBuildPreview();
    });
    $('snap-side').addEventListener('change',event=>{
      snapSide=event.target.value;updateBuildPreview();
    });
    $('snap-next').addEventListener('click',()=>{
      const sides=Object.keys(GENESIS_SNAP_SIDES);
      snapSide=sides[(sides.indexOf(snapSide)+1)%sides.length];
      $('snap-side').value=snapSide;
      updateBuildPreview();
    });
    $('settlement-list').addEventListener('click',event=>{
      const button=event.target.closest('[data-dismantle]');
      if(!button)return;
      const piece=game.structures.find(s=>s.id===button.dataset.dismantle);
      if(!piece)return;
      const label=game.buildings[piece.kind]?.label||piece.kind;
      if(!window.confirm('Dismantle '+label+'? You get half the materials back.'))return;
      action({action:'dismantle',structureId:piece.id});
    });
    $('build-cancel').addEventListener('click',()=>{clearBuildPreview();rebuildPanels();});
    $('chest-select').addEventListener('change',rebuildPanels);
    for(const type of ['store','retrieve'])
      $('storage-'+type).addEventListener('click',()=>{
        const count=Number($('storage-count').value);
        action({action:type,chestId:$('chest-select').value,
          item:$('storage-item').value,count});
      });
    $('echo-items').addEventListener('click',event=>{
      const tame=event.target.closest('[data-tame]');
      if(tame){action({action:'tame',echoId:tame.dataset.tame});return;}
      const petCommand=event.target.closest('[data-pet-command]');
      if(petCommand){
        action({action:'commandCreature',echoId:petCommand.dataset.petId,
          command:petCommand.dataset.petCommand});return;
      }
      const petRename=event.target.closest('[data-pet-rename]');
      if(petRename){
        const input=$('echo-items').querySelector(
          '[data-pet-name="'+petRename.dataset.petRename+'"]');
        if(input)action({action:'nameCreature',echoId:petRename.dataset.petRename,
          name:input.value});
        return;
      }
      const feed=event.target.closest('[data-feed]');
      if(feed){action({action:'feed',echoId:feed.dataset.feed});return;}
      const power=event.target.closest('[data-power]');
      if(power){action({action:'activate',form:power.dataset.power});return;}
      const btn=event.target.closest('[data-equip]');if(btn)action({action:'equip',form:btn.dataset.equip});
    });
    $('power-quick').addEventListener('click',()=>{
      if(game.character.equipped!=='core')
        action({action:'activate',form:game.character.equipped});
    });
    $('stat-items').addEventListener('click',event=>{
      const btn=event.target.closest('[data-train]');if(btn)action({action:'train',stat:btn.dataset.train});
    });
    $('save-prism').addEventListener('click',async()=>{
      await action({action:'customize',name:$('prism-name').value,color:$('prism-color').value,movement:$('prism-movement').value,frame:$('prism-frame').value,size:Number($('prism-size').value),eyeStyle:$('prism-eyes').value});
    });
    $('interact').addEventListener('click',interact);
    $('build-shortcut').addEventListener('click',()=>{
      if(buildSelection)place(buildSelection);
      else selectBlueprint('hut');
    });
    const fieldFocused=()=>['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName);
    window.addEventListener('keydown',e=>{
      if(fieldFocused())return;
      const key=e.key.toLowerCase();
      if(['w','a','s','d','arrowup','arrowleft','arrowright','arrowdown'].includes(key)){
        held.add(key);e.preventDefault();
      }
      if(key==='shift'){held.add(key);e.preventDefault();}
      if(key===' '&&!e.repeat){e.preventDefault();jumpRequested=true;}
      if(key==='e'&&!e.repeat){e.preventDefault();interact();}
      if(key==='b'&&!e.repeat){e.preventDefault();document.querySelector('[data-tab="build"]').click();}
      if(key==='m'&&!e.repeat){e.preventDefault();$('map-open').click();}
      if(key==='r'&&!e.repeat){e.preventDefault();centerCamera();}
    });
    window.addEventListener('keyup',e=>held.delete(e.key.toLowerCase()));
    window.addEventListener('blur',()=>{
      motion={vx:0,vz:0,height:motion.height,vy:motion.vy};jumpRequested=false;
      held.clear();joystick.x=0;joystick.y=0;joystick.active=false;
      $('joystick-knob').style.transform='translate(0,0)';
    });
    const joy=$('joystick'),knob=$('joystick-knob');
    const center=()=>{joystick.x=0;joystick.y=0;joystick.active=false;knob.style.transform='translate(0,0)';};
    joy.addEventListener('pointerdown',e=>{joystick.active=true;joy.setPointerCapture(e.pointerId);moveJoy(e);});
    function moveJoy(e){
      if(!joystick.active)return;
      const box=joy.getBoundingClientRect(),x=e.clientX-(box.left+box.width/2),y=e.clientY-(box.top+box.height/2);
      const radius=box.width*.34,mag=Math.max(1,Math.hypot(x,y)),scale=Math.min(1,radius/mag);
      joystick.x=x*scale/radius;joystick.y=y*scale/radius;
      knob.style.transform='translate('+(x*scale)+'px,'+(y*scale)+'px)';
    }
    joy.addEventListener('pointermove',moveJoy);
    joy.addEventListener('pointerup',center);
    joy.addEventListener('pointercancel',center);
    joy.addEventListener('lostpointercapture',center);
  }
  async function boot(){
    try{
      const result=await api('/api/genesis/state');
      game=result;
      lastConfirmedPosition={...game.position};
      rebuildPanels();syncInputs();
      setupScene();
      setupUI();
      ready=true;lastFrame=performance.now();lastMoveAt=performance.now();lastRefreshAt=performance.now();
      $('loading').style.display='none';
      announce(game.wreck&&!game.wreck.salvaged?'Recover supplies from the wreck. Press E to salvage.':'Explore your island. WASD to move, Shift to sprint, Space to jump.');
    }catch(error){
      $('load-status').textContent=error.message;
      $('retry').hidden=false;
      $('retry').addEventListener('click',()=>location.reload(),{once:true});
    }
  }
  boot();
})();
