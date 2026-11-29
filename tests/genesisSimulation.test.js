import test from 'node:test';
import assert from 'node:assert/strict';
import {createGenesisProfile,applyGenesisAction,profileSnapshot} from '../services/genesisGameService.js';
const pos={x:0,z:0};
test('research requires a station and consumes resources',()=>{
 const p=createGenesisProfile('test',0);
 p.inventory.iron=4;p.inventory.stone=8;
 assert.throws(()=>applyGenesisAction(p,{action:'researchAge'},pos,1000));
 p.structures.push({id:'workbench',kind:'workbench',...pos});
 applyGenesisAction(p,{action:'researchAge'},pos,1000);
 assert.equal(p.simulation.age,1);assert.equal(p.inventory.iron,0);
});
test('machine batches consume fuel and cannot be collected early or twice',()=>{
 const p=createGenesisProfile('test',0);
 p.structures.push({id:'drill',kind:'mining_drill',...pos});
 p.inventory.fuel_cell=1;
 assert.throws(()=>applyGenesisAction(p,{action:'machineStart',structureId:'drill'},{x:50,z:0},1000));
 applyGenesisAction(p,{action:'machineStart',structureId:'drill'},pos,1000);
 assert.equal(p.inventory.fuel_cell,0);
 assert.throws(()=>applyGenesisAction(p,{action:'machineCollect',structureId:'drill'},pos,2000));
 assert.throws(()=>applyGenesisAction(p,{action:'dismantle',structureId:'drill'},pos,2000));
 applyGenesisAction(p,{action:'machineCollect',structureId:'drill'},pos,121000);
 assert.equal(p.inventory.iron,2);
 assert.throws(()=>applyGenesisAction(p,{action:'machineCollect',structureId:'drill'},pos,122000));
});
test('advanced blueprints and PRISM oversight require research',()=>{
 const p=createGenesisProfile('test',0);
 assert.throws(()=>applyGenesisAction(p,{action:'build',kind:'spacecraft',...pos},pos,1000));
 assert.throws(()=>applyGenesisAction(p,{action:'prismMode',mode:'overseer'},pos,1000));
 applyGenesisAction(p,{action:'profession',profession:'miner'},pos,1000);
 assert.equal(profileSnapshot(p,pos,1000).simulation.profession,'miner');
});
