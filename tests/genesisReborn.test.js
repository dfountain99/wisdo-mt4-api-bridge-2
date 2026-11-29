import test from 'node:test';
import assert from 'node:assert/strict';
import {genesisMotion,genesisTurn} from '../public/js/genesisMotion.js';
import {genesisStarterWreck,genesisWreckWithinReach} from '../public/js/genesisWrecks.js';
import {genesisInputSettings} from '../public/js/genesisInputController.js';
const initial=()=>({vx:0,vz:0,height:0,vy:0});
test('REBORN diagonal movement stays within server speed cap and decelerates',()=>{
 let s=initial();for(let i=0;i<120;i++)s=genesisMotion(s,{x:1,z:1,speed:5,dt:1/60});
 assert.ok(Math.hypot(s.vx,s.vz)<=5.00001);
 for(let i=0;i<60;i++)s=genesisMotion(s,{dt:1/60});
 assert.ok(Math.hypot(s.vx,s.vz)<.01);
});
test('REBORN jump lands and cannot double jump',()=>{
 let s=genesisMotion(initial(),{jump:true,dt:1/60});assert.ok(s.height>0);
 let next=genesisMotion(s,{jump:true,dt:1/60});assert.ok(next.vy<s.vy);
 for(let i=0;i<120;i++)next=genesisMotion(next,{dt:1/60});
 assert.equal(next.height,0);assert.equal(next.vy,0);
});
test('REBORN shortest angle turning',()=>{assert.ok(genesisTurn(3.1,-3.1,.016)>3.1);});
test('REBORN aircraft spawn lies within salvage range on every home island',()=>{
 for(let i=1;i<20;i++){let w=genesisStarterWreck('island-'+i);assert.equal(w.kind,'transport_plane');assert.ok(genesisWreckWithinReach({x:w.x,z:w.z+5},w));}
});
test('REBORN close camera range',()=>{assert.equal(genesisInputSettings().cameraDistance,7);assert.equal(genesisInputSettings({cameraDistance:0}).cameraDistance,4);assert.equal(genesisInputSettings({cameraDistance:99}).cameraDistance,18);});
