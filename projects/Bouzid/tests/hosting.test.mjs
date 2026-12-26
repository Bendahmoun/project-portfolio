import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import express from '../backend/node_modules/express/index.js';
import {installHostedFrontend} from '../backend/.test-build/hosted-frontend.js';
async function setup(t) {
  const dir=mkdtempSync(path.join(tmpdir(),'bouzid-hosting-'));
  mkdirSync(path.join(dir,'assets'));
  writeFileSync(path.join(dir,'index.html'),'<html>BOUZID LOGIN</html>');
  writeFileSync(path.join(dir,'assets','app.js'),'console.log("BOUZID")');
  writeFileSync(path.join(dir,'.env'),'SYNTHETIC_SECRET');
  const app=express();
  app.use('/api',(req,res,next)=>req.headers.authorization==='Bearer synthetic'?next():res.status(401).json({error:'Unauthorized'}));
  app.get('/api/me',(_req,res)=>res.json({id:'synthetic'}));
  installHostedFrontend(app,dir);
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise(resolve=>server.close(()=>{rmSync(dir,{recursive:true,force:true});resolve()})));
  return (p,opts)=>fetch(`http://127.0.0.1:${server.address().port}${p}`,opts);
}
test('hosted dashboard and SPA navigation work without a session',async t=>{
 const get=await setup(t);for(const p of ['/','/inventory']){const r=await get(p);assert.equal(r.status,200);assert.match(await r.text(),/BOUZID LOGIN/);assert.equal(r.headers.get('cache-control'),'no-cache');assert.equal(r.headers.get('x-frame-options'),'DENY')}
});
test('frontend routing preserves API authentication and JSON misses',async t=>{
 const get=await setup(t);assert.equal((await get('/api/me')).status,401);
 const opts={headers:{authorization:'Bearer synthetic'}};
 assert.deepEqual(await (await get('/api/me',opts)).json(),{id:'synthetic'});
 const missing=await get('/api/missing',opts);assert.equal(missing.status,404);assert.deepEqual(await missing.json(),{error:'API route not found'});
});
test('missing assets, dotfiles and POSTs never receive SPA HTML',async t=>{
 const get=await setup(t);assert.equal((await get('/assets/app.js')).status,200);
 for(const [p,opts] of [['/assets/missing.js'],['/.env'],['/inventory',{method:'POST'}]]){const r=await get(p,opts);assert.equal(r.status,404);const text=await r.text();assert.doesNotMatch(text,/BOUZID LOGIN|SYNTHETIC_SECRET/)}
});
test('production startup fails clearly when frontend build is missing',()=>{
 assert.throws(()=>installHostedFrontend(express(),'/missing/bouzid/build'),/Frontend build missing/);
});

// ---- security headers, SEO files and indexing rules ----
import http from 'node:http';
async function setupSeo(t,options={supabaseUrl:'https://abcdefgh.supabase.co/'}) {
  const dir=mkdtempSync(path.join(tmpdir(),'bouzid-seo-'));
  mkdirSync(path.join(dir,'assets'));
  writeFileSync(path.join(dir,'index.html'),'<!doctype html><html><head><title>Shop title</title><meta name="description" content="Shop description"></head><body>BOUZID APP</body></html>');
  writeFileSync(path.join(dir,'assets','app-abc123.js'),'console.log("BOUZID")');
  const app=express();app.set('trust proxy',1);
  installHostedFrontend(app,dir,options);
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise(resolve=>server.close(()=>{rmSync(dir,{recursive:true,force:true});resolve()})));
  // fetch() cannot override Host, so use http.request to simulate bouzid.online behind a proxy.
  return (p,{host='bouzid.online',headers={}}={})=>new Promise((resolve,reject)=>{
    const req=http.request({host:'127.0.0.1',port:server.address().port,path:p,headers:{host,...headers}},res=>{
      let body='';res.setEncoding('utf8');res.on('data',c=>body+=c);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));
    });req.on('error',reject);req.end();
  });
}
test('security headers include a strict CSP built from the Supabase origin',async t=>{
 const get=await setupSeo(t);const r=await get('/');
 const csp=r.headers['content-security-policy'];
 assert.match(csp,/script-src 'self'(;|$)/);assert.doesNotMatch(csp,/script-src[^;]*unsafe-inline/);
 assert.match(csp,/connect-src 'self' https:\/\/abcdefgh\.supabase\.co(;|$)/);
 assert.match(csp,/img-src[^;]*https:\/\/abcdefgh\.supabase\.co/);
 assert.match(csp,/frame-ancestors 'none'/);assert.match(csp,/object-src 'none'/);assert.match(csp,/base-uri 'self'/);
 assert.equal(r.headers['x-frame-options'],'DENY');assert.equal(r.headers['x-content-type-options'],'nosniff');
 assert.match(r.headers['permissions-policy'],/geolocation=\(\)/);
});
test('HSTS is sent only on HTTPS requests',async t=>{
 const get=await setupSeo(t);
 assert.equal((await get('/')).headers['strict-transport-security'],undefined);
 const secure=await get('/',{headers:{'x-forwarded-proto':'https'}});
 assert.equal(secure.headers['strict-transport-security'],'max-age=31536000');
});
test('storefront host gets SEO tags, sitemap and an indexable robots.txt',async t=>{
 const get=await setupSeo(t);const home=await get('/');
 assert.equal(home.status,200);assert.equal(home.headers['x-robots-tag'],undefined);
 assert.match(home.body,/<link rel="canonical" href="https:\/\/bouzid\.online\/"/);
 assert.match(home.body,/property="og:title"/);assert.match(home.body,/application\/ld\+json/);
 assert.match(home.body,/"@type":"ShoeStore"/);assert.match(home.body,/index,follow/);
 const robots=await get('/robots.txt');assert.equal(robots.status,200);
 assert.match(robots.body,/Allow: \//);assert.match(robots.body,/Disallow: \/api\//);assert.match(robots.body,/Sitemap: https:\/\/bouzid\.online\/sitemap\.xml/);
 const map=await get('/sitemap.xml');assert.equal(map.status,200);assert.match(map.headers['content-type'],/xml/);assert.match(map.body,/<loc>https:\/\/bouzid\.online\/<\/loc>/);
});
test('staff pages and non-public addresses are kept out of search results',async t=>{
 const get=await setupSeo(t);
 const admin=await get('/admin');assert.equal(admin.headers['x-robots-tag'],'noindex, nofollow');
 assert.match(admin.body,/noindex,nofollow/);assert.match(admin.body,/<title>BOUZID · Staff<\/title>/);assert.doesNotMatch(admin.body,/ld\+json|canonical|Shop description/);
 assert.equal((await get('/api/me')).headers['x-robots-tag'],'noindex, nofollow');
 const copy=await get('/',{host:'bouzid.onrender.com'});assert.equal(copy.headers['x-robots-tag'],'noindex, nofollow');assert.doesNotMatch(copy.body,/canonical/);
 assert.match((await get('/robots.txt',{host:'bouzid.onrender.com'})).body,/Disallow: \/\n/);
 assert.equal((await get('/sitemap.xml',{host:'bouzid.onrender.com'})).status,404);
 const shopOnCopy=await get('/shop',{host:'bouzid.onrender.com'});assert.equal(shopOnCopy.headers['x-robots-tag'],'noindex, nofollow');
});
test('hashed assets are cached long-term while pages are always revalidated',async t=>{
 const get=await setupSeo(t);
 assert.equal((await get('/assets/app-abc123.js')).headers['cache-control'],'public, max-age=31536000, immutable');
 assert.equal((await get('/')).headers['cache-control'],'no-cache');
});
test('CSP omits the Supabase origin cleanly when no URL is configured',async t=>{
 const get=await setupSeo(t,{});const csp=(await get('/')).headers['content-security-policy'];
 assert.match(csp,/connect-src 'self'(;|$)/);assert.doesNotMatch(csp,/undefined|supabase/);
});
