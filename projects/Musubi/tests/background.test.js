import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BackgroundSettings } from '../src/background.js';
import { claimController } from '../src/controller.js';

const exec=promisify(execFile);
const scratch=path.resolve(process.env.BRIDGE_TEST_ROOT ?? path.join(import.meta.dirname,'../test-work'));
const fixture=()=>{fs.mkdirSync(scratch,{recursive:true});return fs.mkdtempSync(path.join(scratch,'background-'));};
const fakeEngine=home=>({home,registry:[],serialize:task=>task(),api:async()=>[]});

test('background permission gates startup and power settings validate before changes', async()=>{
  const home=fixture();const engine=fakeEngine(home);const settings=new BackgroundSettings({engine,root:path.resolve(import.meta.dirname,'..'),basePort:19890,syncPort:23890,listenHost:'127.0.0.1',localDiscovery:false});
  await assert.rejects(settings.set({startAtLogin:true}),/Allow Musubi/);
  assert.equal(await settings.registeredCommand(),null);
  for(const powerMode of ['__proto__','constructor','unknown',{}])await assert.rejects(settings.set({powerMode}),/Choose Balanced or Quiet/);
  assert.equal(fs.existsSync(settings.file),false);
  const changes=[];engine.api=async(route,method,body)=>method==='PATCH'?(changes.push({route,body}),{}):[{id:'synthetic-notes'}];
  await settings.set({powerMode:'quiet'});
  assert.deepEqual(changes[0].body,{fsWatcherEnabled:true,fsWatcherDelayS:10,rescanIntervalS:21600});
  assert.equal(settings.load().powerMode,'quiet');assert.equal(engine.powerMode,'quiet');
});

test('Windows claim recovers a dead own controller but keeps a live claim intact',{skip:process.platform!=='win32'},async()=>{
  const home=fixture();const lock=path.join(home,'bridge-controller.lock.json');
  const stale={pid:2147483647,id:'synthetic-stale-controller',startedAt:new Date().toISOString()};fs.writeFileSync(lock,JSON.stringify(stale));
  const own=JSON.stringify({pid:process.pid,id:'synthetic-current-controller',startedAt:new Date().toISOString()});
  await claimController(lock,own);assert.equal(fs.readFileSync(lock,'utf8'),own);
  await assert.rejects(claimController(lock,'another record'),/controller claim/);assert.equal(fs.readFileSync(lock,'utf8'),own);
});

test('Windows startup registration launches a hidden real server and can be removed',{skip:process.platform!=='win32',timeout:60000},async t=>{
  const home=fixture();const root=path.resolve(import.meta.dirname,'..');
  const settings=new BackgroundSettings({engine:fakeEngine(home),root,basePort:19890,syncPort:23890,listenHost:'127.0.0.1',localDiscovery:false});
  const base='http://127.0.0.1:19890';let started=false;
  const stop=async()=>{if(!started)return;const {token}=await fetch(base+'/api/bootstrap').then(r=>r.json());await fetch(base+'/api/shutdown',{method:'POST',headers:{'X-Bridge-Token':token,'content-type':'application/json'},body:'{}'});for(let i=0;i<100;i++){if(!fs.existsSync(path.join(home,'bridge-controller.lock.json')))return;await new Promise(resolve=>setTimeout(resolve,100));}throw new Error('Background controller did not stop.');};
  t.after(async()=>{await settings.set({startAtLogin:false});await stop();});
  await settings.set({startAtLogin:true,consent:true});assert.equal((await settings.snapshot()).startAtLogin,true);
  await exec(settings.wscript,['//B','//Nologo',settings.launcher],{windowsHide:true,timeout:10000});
  let token;for(let i=0;i<150;i++){try{({token}=await fetch(base+'/api/bootstrap').then(r=>r.json()));started=true;break;}catch{}await new Promise(resolve=>setTimeout(resolve,200));}
  assert.ok(token,'Windows launcher did not start the dashboard');
  const status=await fetch(base+'/api/status',{headers:{'X-Bridge-Token':token}}).then(r=>r.json());assert.equal(status.ready,true);assert.equal(status.folders.length,0);assert.equal(status.lanOnly,true);
  await settings.set({startAtLogin:false});assert.equal(await settings.registeredCommand(),null);
  await stop();started=false;
  await assert.rejects(fetch('http://127.0.0.1:19891/rest/system/ping'));
});
