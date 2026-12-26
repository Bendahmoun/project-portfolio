import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { createHash, randomBytes } from 'node:crypto';
import { SyncEngine } from '../src/engine.js';
import { BackgroundSettings } from '../src/background.js';
import { IGNORE_LINES } from '../src/paths.js';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const waitFor = async (check, message, timeout=45_000) => {
  const deadline=Date.now()+timeout;let last;
  while(Date.now()<deadline){try{const value=await check();if(value)return value;}catch(error){last=error;}await new Promise(resolve=>setTimeout(resolve,250));}
  throw new Error(`${message}${last ? ': '+last.message : ''}`);
};
const port = () => new Promise((resolve,reject)=>{const server=net.createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const value=server.address().port;server.close(()=>resolve(value));});});
const allFiles = root => fs.existsSync(root) ? fs.readdirSync(root,{withFileTypes:true}).flatMap(item=>item.isDirectory()?allFiles(path.join(root,item.name)):[path.join(root,item.name)]) : [];

test('real engine transfers, reconnects, preserves conflicts and recovery versions', { timeout: 180_000 }, async t => {
  const scratch=path.resolve(process.env.BRIDGE_TEST_ROOT ?? path.join(import.meta.dirname,'../test-work'));fs.mkdirSync(scratch,{recursive:true});
  const root=fs.mkdtempSync(path.join(scratch,'real-engine-'));
  const binary=path.resolve(import.meta.dirname,'../vendor/syncthing-windows-amd64-v2.1.6/syncthing.exe');
  const ports=await Promise.all([port(),port(),port(),port()]);
  assert.equal(new Set(ports).size,4);
  const a=new SyncEngine({binary,home:path.join(root,'engine-a'),guiPort:ports[0],syncPort:ports[1],listenHost:'127.0.0.1',localDiscovery:false});
  const b=new SyncEngine({binary,home:path.join(root,'engine-b'),guiPort:ports[2],syncPort:ports[3],listenHost:'127.0.0.1',localDiscovery:false});
  t.after(async()=>{await Promise.allSettled([a.stop(),b.stop()]);});
  await Promise.all([a.start(),b.start()]);
  const aId=(await a.snapshot()).deviceId,bId=(await b.snapshot()).deviceId;
  const folderA=path.join(root,'PC-files'),folderB=path.join(root,'Device-files');fs.mkdirSync(folderA);fs.mkdirSync(folderB);
  const original='# My notes\n\nهذه ملاحظة عربية محفوظة على الجهاز.\n';fs.writeFileSync(path.join(folderA,'note.md'),original);
  // A minimal valid PCM WAV verifies ordinary audio-file bytes, not playback.
  const wav=Buffer.alloc(44+8000);wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(8000,40);fs.writeFileSync(path.join(folderA,'audio.wav'),wav);
  fs.writeFileSync(path.join(folderA,'do-not-copy.sqlite'),'synthetic database excluded');fs.writeFileSync(path.join(folderA,'.env'),'SYNTHETIC=excluded');
  await a.addDevice({id:bId,name:'Synthetic second device'});await b.addDevice({id:aId,name:'Synthetic PC'});
  await a.api('/rest/config/devices/'+bId,'PATCH',{addresses:[`tcp://127.0.0.1:${ports[3]}`]});
  await b.api('/rest/config/devices/'+aId,'PATCH',{addresses:[`tcp://127.0.0.1:${ports[1]}`]});
  for(const engine of [a,b])await engine.api('/rest/config/options','PATCH',{reconnectionIntervalS:1});
  const folder=await a.addFolder({path:folderA,label:'Synthetic selected files',deviceIds:[bId],acknowledge:true});
  const defaults=await b.api('/rest/config/defaults/folder');fs.writeFileSync(path.join(folderB,'.stignore'),IGNORE_LINES.join('\n'));
  await b.api('/rest/config/folders','POST',{...defaults,id:folder.id,path:folderB,label:'Synthetic selected files',devices:[{deviceID:aId}],rescanIntervalS:60,fsWatcherDelayS:2,
    versioning:{type:'simple',params:{keep:'10',cleanoutDays:'30'},cleanupIntervalS:3600}});
  const noteB=path.join(folderB,'note.md'),noteA=path.join(folderA,'note.md');
  await t.test('Quiet and Balanced profiles persist in the actual engine configuration',async()=>{
    const settings=new BackgroundSettings({engine:a,root:path.resolve(import.meta.dirname,'..'),basePort:ports[0]-1,syncPort:ports[1],listenHost:'127.0.0.1',localDiscovery:false});
    await settings.set({powerMode:'quiet'});let configured=await a.api('/rest/config/folders/'+folder.id);
    assert.equal(configured.fsWatcherEnabled,true);assert.equal(configured.fsWatcherDelayS,10);assert.equal(configured.rescanIntervalS,21600);
    assert.equal(settings.load().powerMode,'quiet');
    await settings.set({powerMode:'balanced'});configured=await a.api('/rest/config/folders/'+folder.id);
    assert.equal(configured.fsWatcherDelayS,5);assert.equal(configured.rescanIntervalS,3600);
  });
  await t.test('LAN-only configuration and explicit peer network restrictions',async()=>{
    for(const engine of [a,b]){
      const config=await engine.api('/rest/config');
      for(const name of ['globalAnnounceEnabled','relaysEnabled','natEnabled','crashReportingEnabled'])assert.equal(config.options[name],false);
      assert.equal(config.options.localAnnounceEnabled,false);assert.equal(config.options.autoUpgradeIntervalH,0);assert.equal(config.options.urAccepted,-1);
      assert.ok(config.devices.filter(device=>device.deviceID!==(engine===a?aId:bId)).every(device=>device.allowedNetworks.includes('192.168.0.0/16')));
    }
  });
  await t.test('a second controller cannot claim or shut down the running engine',async()=>{
    const duplicate=new SyncEngine({binary,home:a.home,guiPort:ports[0],syncPort:ports[1],listenHost:'127.0.0.1',localDiscovery:false});
    await assert.rejects(()=>duplicate.start(),/controller claim/);await duplicate.stop();
    assert.equal((await a.api('/rest/system/ping')).ping,'pong');
  });
  await t.test('PC-to-device Markdown and audio transfer, private-state exclusions',async()=>{
    await waitFor(()=>fs.existsSync(noteB)&&fs.readFileSync(noteB,'utf8')===original,'Markdown did not arrive');
    await waitFor(()=>fs.existsSync(path.join(folderB,'audio.wav')),'Audio did not arrive');
    assert.equal(digest(fs.readFileSync(path.join(folderB,'audio.wav'))),digest(wav));
    assert.equal(fs.existsSync(path.join(folderB,'do-not-copy.sqlite')),false);assert.equal(fs.existsSync(path.join(folderB,'.env')),false);
  });
  await t.test('device-to-PC update and reopened recovery version',async()=>{
    const next=original+'\nWritten on the second device.\n';fs.writeFileSync(noteB,next);
    await b.api('/rest/db/scan?folder='+folder.id,'POST');
    await waitFor(()=>fs.readFileSync(noteA,'utf8')===next,'Return edit did not arrive');
    const archived=allFiles(path.join(folderA,'.stversions')).find(file=>fs.readFileSync(file,'utf8')===original);
    assert.ok(archived,'Pre-edit source bytes were not retained by remote-change versioning');
  });
  await t.test('pause retains files and resume catches up',async()=>{
    await a.changeFolder({id:folder.id,paused:true});const before=fs.readFileSync(noteA,'utf8');
    const next=before+'\nEdit made while the PC folder was paused.\n';fs.writeFileSync(noteB,next);await b.api('/rest/db/scan?folder='+folder.id,'POST');
    await new Promise(resolve=>setTimeout(resolve,1300));assert.equal(fs.readFileSync(noteA,'utf8'),before);
    await a.changeFolder({id:folder.id,paused:false});await waitFor(()=>fs.readFileSync(noteA,'utf8')===next,'Resume did not catch up');
  });
  await t.test('interrupted 8 MiB video-named binary transfer resumes with exact bytes',async()=>{
    const video=randomBytes(8*1024*1024);const destination=path.join(folderB,'video-fixture.mp4');
    await a.api('/rest/config/options','PATCH',{limitBandwidthInLan:true,maxSendKbps:512});
    const initial=(await a.api('/rest/system/connections')).total.outBytesTotal;
    fs.writeFileSync(path.join(folderA,'video-fixture.mp4'),video);await a.api('/rest/db/scan?folder='+folder.id,'POST');
    await waitFor(async()=>{const total=(await a.api('/rest/system/connections')).total.outBytesTotal;return total>initial+65536&&!fs.existsSync(destination);},'Transfer did not begin before interruption',20_000);
    await b.stop();assert.equal(fs.existsSync(destination),false);
    await a.api('/rest/config/options','PATCH',{limitBandwidthInLan:false,maxSendKbps:0});await b.start();
    await waitFor(()=>fs.existsSync(destination)&&digest(fs.readFileSync(destination))===digest(video),'Resumed binary bytes differed',60_000);
  });
  await t.test('concurrent offline edits preserve both versions in conflict files',async()=>{
    await a.api('/rest/config/devices/'+bId,'PATCH',{paused:true});await b.api('/rest/config/devices/'+aId,'PATCH',{paused:true});
    await waitFor(async()=>!(await a.api('/rest/system/connections')).connections[bId]?.connected,'Devices did not pause');
    const pc='# Independent PC edit\n\nThis version must survive.\n';const phone='# Independent second-device edit\n\nThat version must also survive.\n';
    fs.writeFileSync(noteA,pc);fs.writeFileSync(noteB,phone);
    await a.api('/rest/db/scan?folder='+folder.id,'POST');await b.api('/rest/db/scan?folder='+folder.id,'POST');
    await a.api('/rest/config/devices/'+bId,'PATCH',{paused:false});await b.api('/rest/config/devices/'+aId,'PATCH',{paused:false});
    await waitFor(()=>{
      const versions=[...allFiles(folderA),...allFiles(folderB)].filter(file=>file.endsWith('.md')&&(!file.includes('.stversions'))).map(file=>fs.readFileSync(file,'utf8'));
      return versions.includes(pc)&&versions.includes(phone)&&[...allFiles(folderA),...allFiles(folderB)].some(file=>file.includes('sync-conflict'));
    },'The two divergent edits were not both retained');
  });
  await t.test('explicit folder sharing can be removed without deleting files',async()=>{
    const before=fs.readFileSync(noteA);await a.changeFolder({id:folder.id,deviceIds:[]});
    const config=await a.api('/rest/config/folders/'+folder.id);assert.ok(!config.devices.some(item=>item.deviceID===bId));assert.deepEqual(fs.readFileSync(noteA),before);
  });
  await t.test('a missing selected folder reports a real error and recovers when restored',async()=>{
    const moved=folderA+'-temporarily-moved';
    assert.ok(path.resolve(moved).startsWith(path.resolve(root)+path.sep));
    fs.renameSync(folderA,moved);
    try {
      await a.api('/rest/db/scan?folder='+folder.id,'POST').catch(()=>{});
      const status=await waitFor(async()=>{const snapshot=await a.snapshot();const result=snapshot.folders.find(item=>item.id===folder.id);return result?.error ? result : null;},'Missing folder was not reported');
      assert.match(status.error,/missing|does not exist|not found|path/i);
    } finally { fs.renameSync(moved,folderA); }
    await a.api('/rest/db/scan?folder='+folder.id,'POST');
    await waitFor(async()=>!(await a.snapshot()).folders.find(item=>item.id===folder.id)?.error,'Restored folder did not recover');
  });
  await t.test('device revocation requires confirmation, disconnects access and retains files',async()=>{
    await assert.rejects(a.removeDevice({id:bId}),/Confirm/);
    await a.changeFolder({id:folder.id,deviceIds:[bId]});const before=fs.readFileSync(noteA);
    await a.removeDevice({id:bId,acknowledge:true});
    const config=await a.api('/rest/config');assert.ok(!config.devices.some(item=>item.deviceID===bId));
    assert.ok(config.folders.every(item=>!item.devices.some(device=>device.deviceID===bId)));
    assert.deepEqual(fs.readFileSync(noteA),before);assert.ok(fs.existsSync(noteB));
  });
  fs.writeFileSync(path.join(root,'evidence.json'),JSON.stringify({observedAt:new Date().toISOString(),engine:'2.1.6',pcInstances:2,realAndroidTest:false,
    checks:['LAN policy','Markdown/audio bytes','private exclusions','reverse edit','recovery bytes','pause/resume','interrupted binary reconnect','conflicting edits','unshare preserves source']},null,2));
});
