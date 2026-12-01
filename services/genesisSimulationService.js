// Server-authoritative Genesis progression. No client supplied rewards or elapsed time.
export const AGES=Object.freeze(['Survival','Metallurgy','Industrialization','Energy','Intelligence','Interplanetary','Cosmic Civilization']);
export const RESEARCH=Object.freeze([
 {id:'metallurgy',cost:{iron:4,stone:8},station:'workbench'},
 {id:'industry',cost:{iron_ingot:4,engine_parts:2},station:'kiln'},
 {id:'energy',cost:{energy_core:3,circuit:4},station:'mining_drill'},
 {id:'intelligence',cost:{energy_core:4,circuit:8},station:'particle_collector'},
 {id:'interplanetary',cost:{flight_control:2,airframe:2,energy_core:8},station:'aircraft'},
 {id:'cosmic',cost:{energy_core:20,aether_shard:20,flight_control:4},station:'spacecraft'}
]);
export const ENGINEERING_RECIPES=Object.freeze({
 engine_parts:{label:'Machine Engine',requires:{iron_ingot:2,iron:2},grants:{engine_parts:1},needs:'workbench',age:2},
 fuel_cell:{label:'Fuel Cell',requires:{wood:3,crystal:1},grants:{fuel_cell:2},needs:'kiln',age:2},
 airframe:{label:'Alloy Airframe',requires:{iron_ingot:4,aether_shard:2},grants:{airframe:1},needs:'titan_forge',age:4},
 flight_control:{label:'Flight Control Module',requires:{circuit:3,energy_core:1},grants:{flight_control:1},needs:'neon_lab',age:4}
});
export const ENGINEERING_BUILDINGS=Object.freeze({
 mining_drill:{label:'Mining Drill',cost:{iron_ingot:4,engine_parts:2,nails:4},width:3,height:3,needs:'workbench',age:2},
 particle_collector:{label:'Particle Collector',cost:{iron_ingot:4,energy_core:3,circuit:3},width:3,height:3,needs:'workbench',age:3},
 motorboat:{label:'Motorboat',cost:{planks:10,engine_parts:2,iron_ingot:2},width:5,height:2,needs:'workbench',age:2},
 aircraft:{label:'Aircraft',cost:{airframe:2,flight_control:1,engine_parts:4},width:6,height:3,needs:'sky_dock',age:4},
 spacecraft:{label:'Spacecraft',cost:{airframe:4,flight_control:3,energy_core:8},width:7,height:4,needs:'sky_dock',age:5}
});
export const PRISM_MODES=Object.freeze(['explorer','engineer','guardian','evolution','overseer']);
export const PROFESSIONS=Object.freeze(['farmer','miner','engineer','architect','scientist','merchant','energy','explorer']);
export const MACHINE_SPECS=Object.freeze({mining_drill:{input:'fuel_cell',output:'iron',duration:120000,amount:2},particle_collector:{input:'fuel_cell',output:'energy_core',duration:180000,amount:1}});
export function ensureSimulation(p){p.simulation ||= {age:0,research:[],machines:{},prismMode:'explorer',profession:'explorer',experience:{},discoveries:[]};return p.simulation;}
export function simulationSnapshot(p,now){const s=ensureSimulation(p);return {...s,ageName:AGES[s.age],ages:AGES,researchNext:RESEARCH[s.age]||null,machines:Object.fromEntries(Object.entries(s.machines).map(([id,m])=>[id,{...m,ready:now>=m.readyAt}])),modes:PRISM_MODES,professions:PROFESSIONS};}
export function requireAge(p,age,fail){if(ensureSimulation(p).age<(age||0))throw fail('Research '+AGES[age]+' first.');}
export function simulationAction(p,body,pos,now,{take,fail,award}){
 const s=ensureSimulation(p),a=body.action;
 if(p.homeIslandId&&p.currentIslandId!==p.homeIslandId)throw fail('Return to your home island for engineering operations.',403);
 if(a==='researchAge'){const q=RESEARCH[s.age];if(!q)throw fail('All ages researched.');if(!p.structures.some(x=>x.kind===q.station))throw fail('Build '+q.station+' first.');take(p,q.cost);s.research.push(q.id);s.age++;award(p,12);return 'Researched '+AGES[s.age]+'.';}
 if(a==='prismMode'){if(!PRISM_MODES.includes(body.mode))throw fail('Unknown PRISM mode.');if(body.mode==='overseer')requireAge(p,4,fail);s.prismMode=body.mode;return 'PRISM mode: '+body.mode;}
 if(a==='profession'){if(!PROFESSIONS.includes(body.profession))throw fail('Unknown profession.');s.profession=body.profession;return 'Specialization: '+body.profession;}
 if(a==='machineStart'||a==='machineCollect'){const x=p.structures.find(x=>x.id===body.structureId);const spec=x&&Object.hasOwn(MACHINE_SPECS,x.kind)&&MACHINE_SPECS[x.kind];if(!spec||!Number.isFinite(pos?.x)||!Number.isFinite(pos?.z)||Math.hypot(x.x-pos.x,x.z-pos.z)>6)throw fail('Approach your own working machine.');const m=s.machines[x.id];if(a==='machineStart'){if(m)throw fail('Collect the existing batch first.');take(p,{[spec.input]:1});s.machines[x.id]={readyAt:now+spec.duration,output:spec.output,amount:spec.amount};return 'Machine batch started.';}if(!m||now<m.readyAt)throw fail('Batch is not ready.');p.inventory[m.output]=(p.inventory[m.output]||0)+m.amount;delete s.machines[x.id];award(p,2);return 'Collected '+m.amount+' '+m.output+'.';}
 throw fail('Unknown simulation action.');
}
