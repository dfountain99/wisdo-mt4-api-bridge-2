import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prismVisualState,prismPose,prismMesh} from '../public/app/world/command/prism-ascension-rc4.js';
test('PRISM animation prioritizes unavailable link and elevated risk over celebration',()=>{
 assert.equal(prismVisualState({link:'offline',mode:'prism',mood:'celebrating'}).gesture,'standby');
 assert.equal(prismVisualState({link:'live',mode:'guardian',mood:'celebrating'}).gesture,'shield');
 assert.equal(prismVisualState({link:'live',mode:'prism',mood:'sick'}).gesture,'shield');
 assert.equal(prismVisualState({link:'live',mode:'prism',mood:'watching'}).gesture,'project');
 assert.equal(prismVisualState({link:'live',mode:'sentinel',mood:'resting'}).gesture,'rest');
});
test('articulated mesh has finite bounded XYZ geometry and changes between poses',()=>{
 const sentinel=prismVisualState({link:'live',mode:'sentinel',mood:'watching'});
 const guardian=prismVisualState({link:'live',mode:'guardian',mood:'sick'});
 const first=prismMesh(prismPose(sentinel,0,0),sentinel.color);
 const second=prismMesh(prismPose(guardian,1,.8),guardian.color);
 assert.ok(first.length>200);assert.equal(first.length,second.length);
 assert.ok(first.every(f=>f.points.every(p=>p.length===3&&p.every(n=>Number.isFinite(n)&&Math.abs(n)<3))));
 assert.notDeepEqual(first,second);
 assert.deepEqual(prismPose(sentinel,999,1,true),prismPose(sentinel,0,0,true));
});
test('renderer has no network or order command access and is stopped by chamber lifecycle',()=>{
 const read=name=>readFileSync(new URL('../public/app/world/command/'+name,import.meta.url),'utf8');
 const code=read('prism-ascension-rc4.js'),runtime=read('command-center-runtime.js');
 assert.doesNotMatch(code,/fetch\s*\(|WebSocket|XMLHttpRequest|\/api\/|localStorage|sessionStorage/);
 assert.match(code,/prefers-reduced-motion/);assert.match(code,/document\.hidden/);assert.match(code,/cancelAnimationFrame/);
 assert.match(runtime,/prismRenderer\.setActive\(true\)/);assert.match(runtime,/prismRenderer\.setActive\(false\)/);assert.match(runtime,/prismRenderer\.destroy\(\)/);
 assert.match(runtime,/id="apRendererToggle"/);assert.match(runtime,/aether-prism-character-v1\.png/);
});
