import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Campaign Academy appears in desktop and mobile workspace navigation behind member auth',()=>{
 const routes=read('server/majorUpgradeRoutes.js');
 assert.ok(routes.includes("['campaign-academy','Campaign Academy']"));
 assert.ok(routes.includes("app.get('/app/campaign-academy', requireUser, (_req, res) => res.redirect('/platforms/campaign-mentor.html'))"));
 assert.ok(routes.includes('id="mobile-page-nav"'));
});
test('PRISM chamber opens read-only academy separately from execution controls',()=>{
 const runtime=read('public/app/world/command/command-center-runtime.js');
 const link=runtime.match(/<a class="ap-academy-link"[^>]*>/)?.[0];
 assert.ok(link);assert.match(link,/href="\/app\/campaign-academy"/);
 assert.match(link,/target="_blank"/);assert.match(link,/rel="noopener noreferrer"/);
 assert.match(runtime,/id="apDrawdownAdd"/);
 assert.ok(read('public/js/workspace.js').includes('command-center-runtime.js?v=20261129-campaign-academy'));
 assert.ok(read('public/app/world/command/aether-prism-v1.css').includes('.ap-academy-link:focus-visible'));
});
