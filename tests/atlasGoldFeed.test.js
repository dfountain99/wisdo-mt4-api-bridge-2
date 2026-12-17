import test from 'node:test';
import assert from 'node:assert/strict';
import {GOLD_SOURCES,parseOfficialRSS,createGoldFeed,registerAtlasGoldFeed} from '../server/atlasGoldFeed.js';
const now=Date.parse('2026-11-29T12:00:00Z');
const item=(link,title='Monetary policy &amp; outlook',date='Sun, 29 Nov 2026 10:00:00 GMT')=>'<item><title>'+title+'</title><link>'+link+'</link><pubDate>'+date+'</pubDate></item>';
const xml=(...items)=>'<rss version="2.0"><channel>'+items.join('')+'</channel></rss>';
test('feed parser accepts only dated official HTTPS links and deduplicates',()=>{
 const u='https://www.federalreserve.gov/newsevents/test.htm';
 const rows=parseOfficialRSS(xml(item(u),item(u),item('https://evil.test/news'),item('https://www.federalreserve.gov:123/news'),item(u+'?future','Future','Tue, 1 Dec 2026 10:00:00 GMT')),GOLD_SOURCES[0],now);
 assert.equal(rows.length,1);assert.equal(rows[0].headline,'Monetary policy & outlook');
 assert.throws(()=>parseOfficialRSS('<!DOCTYPE rss>'+xml(item(u)),GOLD_SOURCES[0],now),/Unsupported/);
});
test('concurrent requests share a bounded cached fetch and expose failures',async()=>{
 let calls=0;const feed=createGoldFeed({clock:()=>now,fetchImpl:async(url,opts)=>{calls++;assert.equal(opts.redirect,'error');if(url===GOLD_SOURCES[1].url)throw Error('unavailable');return new Response(xml(item('https://www.federalreserve.gov/news/test.htm')));}});
 const [a,b]=await Promise.all([feed(),feed()]);assert.deepEqual(a,b);assert.equal(calls,2);assert.equal(a.items.length,1);assert.equal(a.sources[1].status,'unavailable');await feed();assert.equal(calls,2);
});
test('official feed rejects guests and cross-site access',async()=>{
 let handler,id='';registerAtlasGoldFeed({get(path,fn){handler=fn;}},{currentUserId:()=>id,env:{NODE_ENV:'production'},fetchImpl:()=>{throw Error('network forbidden')}});
 const invoke=async(site)=>{const res={code:200,set(){},status(n){this.code=n;return this},json(v){this.data=v;return this}};await handler({get:()=>site},res);return res.code};
 assert.equal(await invoke('same-origin'),401);id='123456789012345678';assert.equal(await invoke('cross-site'),403);
});
