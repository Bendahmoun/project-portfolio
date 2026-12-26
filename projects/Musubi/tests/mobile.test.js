import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { X509Certificate, randomUUID } from 'node:crypto';
import { MobileBridge, upstreamAddress, privateAddress } from '../src/mobile-bridge.js';
import { createTlsIdentity } from '../src/tls-identity.js';

const root=path.resolve(process.env.BRIDGE_TEST_ROOT??'test-work');
const fixture=()=>{fs.mkdirSync(root,{recursive:true});return fs.mkdtempSync(path.join(root,'mobile-'));};
const engine={snapshot:async()=>({ready:true,folders:[{id:'notes',label:'Notes',path:'C:\\private-path',state:'idle',paused:false,pendingFiles:0,connectedPeers:1}]})};
const certificates=new Map();
function request(port,route,{body,token,origin,host,pin}={}) {
  return new Promise((resolve,reject)=>{
    const req=https.request({hostname:'127.0.0.1',port,path:route,method:body?'POST':'GET',agent:false,ca:certificates.get(port),
      checkServerIdentity:(_host,certificate)=>{if(pin&&new X509Certificate(certificate.raw).fingerprint256.replaceAll(':','').toLowerCase()!==pin)return new Error('Certificate pin mismatch');},
      headers:{...(body?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{}),...(origin?{origin}:{}),...(host?{Host:host}:{})}},res=>{
      const chunks=[];res.on('data',part=>chunks.push(part));res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(Buffer.concat(chunks))}));
    });req.on('error',reject);req.end(body?JSON.stringify(body):undefined);
  });
}
test('TLS identity is valid, self-signed and stable; partial or changed state is preserved',()=>{
  const home=fixture(),identity=createTlsIdentity(home);const cert=new X509Certificate(identity.cert);
  assert.equal(cert.verify(cert.publicKey),true);assert.equal(identity.fingerprint.length,64);
  assert.equal(createTlsIdentity(home).fingerprint,identity.fingerprint);
  fs.renameSync(path.join(home,'mobile-private-key.pem'),path.join(home,'saved-key.pem'));
  assert.throws(()=>createTlsIdentity(home),/incomplete/);assert.ok(fs.existsSync(path.join(home,'saved-key.pem')));
});
test('upstream and network allow only selected loopback service and private IPv4',()=>{
  assert.equal(upstreamAddress('http://127.0.0.1:8787'),'http://127.0.0.1:8787');
  for(const input of ['http://example.com:8787','http://127.0.0.1:8787/api','http://127.0.0.1:8787/?a=1','http://user:pass@127.0.0.1:8787','https://127.0.0.1:8787'])assert.throws(()=>upstreamAddress(input));
  for(const value of ['192.168.1.3','10.0.0.2','172.16.1.1'])assert.equal(privateAddress(value),true);
  for(const value of ['8.8.8.8','172.32.1.1','192.168.1.999','192.168.1.3.evil'])assert.equal(privateAddress(value),false);
});
test('real TLS pairing, phone scope, isolated conversations, deduplication and revocation',{timeout:40000},async t=>{
  const home=fixture();let chats=0;let created=0;const history=new Map();
  const upstream=http.createServer(async(req,res)=>{
    res.setHeader('content-type','application/json');const parts=[];for await(const part of req)parts.push(part);const body=parts.length?JSON.parse(Buffer.concat(parts)):null;
    if(req.url==='/api/health')return res.end(JSON.stringify({ok:true}));
    if(req.url==='/api/conversations'){const id=++created;history.set(id,[]);return res.end(JSON.stringify({id}));}
    if(req.url==='/api/assistant/chat'){chats++;history.get(body.conversationId).push({role:'user',content:body.message});return res.end(JSON.stringify({answer:'Synthetic reply '+body.conversationId,source:'fixture'}));}
    const matched=req.url.match(/^\/api\/conversations\/(\d+)\/messages/);if(matched)return res.end(JSON.stringify(history.get(Number(matched[1]))));
    res.statusCode=404;res.end('{}');
  });await new Promise(resolve=>upstream.listen(0,'127.0.0.1',resolve));t.after(()=>upstream.close());
  const bridge=new MobileBridge({home,engine,port:19960,host:'127.0.0.1'});t.after(()=>bridge.stop());
  await assert.rejects(bridge.configure({enabled:true}),/Allow encrypted/);assert.equal(bridge.server,null);
  await bridge.configure({enabled:true,acknowledge:true,upstream:'http://127.0.0.1:'+upstream.address().port});
  const pin=bridge.identity.fingerprint;
  certificates.set(19960,bridge.identity.cert);
  const joinPhone=async name=>{const link=new URL(bridge.pair({address:'127.0.0.1',acknowledge:true}).link);const result=await request(19960,'/v1/pair',{body:{code:link.searchParams.get('code'),name},pin});assert.equal(result.status,201);return {...result.body,code:link.searchParams.get('code')};};
  const a=await joinPhone('A');assert.equal((await request(19960,'/v1/pair',{body:{code:a.code,name:'Duplicate'}})).status,401);
  const b=await joinPhone('B');
  assert.equal((await request(19960,'/v1/status')).status,401);
  assert.equal((await request(19960,'/v1/status',{token:a.token,origin:'http://evil.example'})).status,403);
  assert.equal((await request(19960,'/v1/status',{token:a.token,host:'evil.example:19960'})).status,403);
  const status=await request(19960,'/v1/status',{token:a.token,pin});assert.equal(status.body.sync.folders[0].path,undefined);assert.equal(status.body.juyodo.available,true);
  await assert.rejects(request(19960,'/v1/status',{token:a.token,pin:'0'.repeat(64)}),/pin mismatch/);
  const id=randomUUID();const reply=await request(19960,'/v1/chat',{token:a.token,body:{message:'hello',requestId:id}});assert.equal(reply.status,200);assert.equal(reply.body.answer,'Synthetic reply 1');
  assert.equal((await request(19960,'/v1/chat',{token:a.token,body:{message:'hello',requestId:id}})).status,409);assert.equal(chats,1);
  await request(19960,'/v1/chat',{token:b.token,body:{message:'other',requestId:randomUUID()}});
  assert.equal((await request(19960,'/v1/history',{token:a.token})).body.messages[0].content,'hello');
  assert.equal((await request(19960,'/v1/history?conversationId=1',{token:b.token})).body.messages[0].content,'other');
  for(const route of ['/api/export','/v1/folders','/v1/shutdown'])assert.equal((await request(19960,route,{token:a.token,body:{path:'arbitrary'}})).status,404);
  const state=fs.readFileSync(bridge.file,'utf8');assert.ok(!state.includes(a.token));assert.ok(!state.includes('Synthetic reply'));
  await assert.rejects(bridge.revoke({id:a.id}),/Confirm/);await bridge.revoke({id:a.id,acknowledge:true});
  assert.equal((await request(19960,'/v1/status',{token:a.token})).status,401);
  await assert.rejects(bridge.configure({enabled:true,upstream:'http://127.0.0.1:8788'}),/Remove paired/);
  await bridge.stop();await bridge.start();assert.equal(bridge.identity.fingerprint,pin);assert.equal((await request(19960,'/v1/status',{token:b.token})).status,200);
  await bridge.configure({enabled:false});assert.equal(bridge.server,null);assert.equal(bridge.state.devices.length,1);
});
test('expiry, persistent concurrency protection and offline errors',{timeout:20000},async t=>{
  let now=Date.now();const home=fixture();const bridge=new MobileBridge({home,engine,port:19961,host:'127.0.0.1',now:()=>now,fetchImpl:async()=>{throw new Error('isolated offline fixture');}});t.after(()=>bridge.stop());
  await bridge.configure({enabled:true,acknowledge:true});certificates.set(19961,bridge.identity.cert);const link=new URL(bridge.pair({address:'127.0.0.1',acknowledge:true}).link);now+=300001;
  assert.equal((await request(19961,'/v1/pair',{body:{code:link.searchParams.get('code'),name:'Expired'}})).status,401);
  assert.equal((await bridge.health()).available,false);
  fs.appendFileSync(bridge.file,' ');assert.throws(()=>bridge.save(),/changed in another/);
});
