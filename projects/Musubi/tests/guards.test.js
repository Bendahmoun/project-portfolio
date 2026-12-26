import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { inspectSelection, checkedPath, IGNORE_LINES } from '../src/paths.js';
import { createDashboard } from '../src/http.js';

const scratch = path.resolve(process.env.BRIDGE_TEST_ROOT ?? path.join(import.meta.dirname,'../test-work'));
const fixture = t => { fs.mkdirSync(scratch,{recursive:true}); const directory=fs.mkdtempSync(path.join(scratch,'guard-')); t.after(()=>{ assert.ok(fs.realpathSync(directory).startsWith(fs.realpathSync(scratch)+path.sep)); fs.rmSync(directory,{recursive:true,force:true}); }); return directory; };
test('folder review preserves files and detects Obsidian/OneDrive context', t => {
  const root=fixture(t); const selected=path.join(root,'OneDrive','Notes'); fs.mkdirSync(selected,{recursive:true});
  fs.writeFileSync(path.join(selected,'Note.md'),'# unchanged'); const before=fs.readFileSync(path.join(selected,'Note.md'));
  const review=inspectSelection(selected); assert.equal(review.files,1); assert.equal(review.existingSync,true);
  assert.deepEqual(fs.readFileSync(path.join(selected,'Note.md')),before); assert.deepEqual(fs.readdirSync(selected),['Note.md']);
});
test('sealed files, folder seals, and registered seals refuse selection', t => {
  const root=fixture(t); fs.writeFileSync(path.join(root,'note.md'),'AI-SEAL: SEALED\n# protected');
  assert.throws(()=>inspectSelection(root),/sealed file/); fs.unlinkSync(path.join(root,'note.md'));
  fs.writeFileSync(path.join(root,'.AI-SEALED.json'),JSON.stringify({state:'SEALED'})); assert.throws(()=>inspectSelection(root),/sealed/);
  fs.unlinkSync(path.join(root,'.AI-SEALED.json'));
  assert.throws(()=>inspectSelection(root,{registry:[{Path:path.join(root,'frozen.zip'),State:'SEALED',Scope:'ExactFile'}]}),/registered sealed/);
});
test('reserved projects, bridge private state and existing sync folders refuse selection', t => {
  const root=fixture(t); const appRoot=path.join(root,'Application'); fs.mkdirSync(appRoot);
  assert.throws(()=>inspectSelection(appRoot,{appRoot}),/private state/);
  const identity=path.join(root,'SeparateEngineIdentity');fs.mkdirSync(identity);
  assert.throws(()=>inspectSelection(identity,{appRoot,protectedRoots:[identity]}),/private state/);
  assert.throws(()=>inspectSelection(root,{protectedRoots:[identity]}),/private state/);
  assert.throws(()=>checkedPath(path.join(root,'Second Brain')),/outside/);
  assert.throws(()=>checkedPath(path.join(root,'Ayoub-OS')),/outside/);
  const folder=path.join(root,'Notes');fs.mkdirSync(folder);fs.mkdirSync(path.join(folder,'.stfolder'));
  assert.throws(()=>inspectSelection(folder),/already has Syncthing/);
  if(process.platform==='win32')assert.throws(()=>checkedPath('E:\\Notes'),/C:/);
});
test('hard links and redirected folders are rejected', t => {
  const root=fixture(t);fs.writeFileSync(path.join(root,'one.md'),'one');fs.linkSync(path.join(root,'one.md'),path.join(root,'two.md'));
  assert.throws(()=>inspectSelection(root),/hard-linked/);
  const target=path.join(root,'target');fs.mkdirSync(target);const linked=path.join(root,'redirected');fs.symlinkSync(target,linked,process.platform==='win32'?'junction':'dir');
  assert.throws(()=>inspectSelection(linked),/Linked or redirected/);
});
test('default ignores cover app databases, Obsidian settings and keys', () => {
  for(const name of ['(?i).obsidian','(?i)*.sqlite','(?i)*.db','(?i)*.pem','(?i).env','(?i)Second Brain'])assert.ok(IGNORE_LINES.includes(name));
});
test('dashboard rejects foreign origins, invalid Host, and missing tokens before mutations', async t => {
  let mutations=0;const fake={ snapshot:async()=>({ok:true}),addDevice:async()=>{mutations++;return{};} };
  const server=createDashboard(fake,path.join(import.meta.dirname,'../public'));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(base+'/api/bootstrap',{headers:{origin:'https://evil.example'}})).status,403);
  const foreignHost = await new Promise((resolve,reject) => { const request=http.get(base+'/api/bootstrap',{headers:{host:'evil.example'}},response=>{response.resume();resolve(response.statusCode);});request.on('error',reject); });
  assert.equal(foreignHost,403);
  assert.equal((await fetch(base+'/api/status')).status,401);
  const {token}=await fetch(base+'/api/bootstrap').then(response=>response.json());
  assert.equal((await fetch(base+'/api/status',{headers:{'X-Bridge-Token':token}})).status,200);
  assert.equal((await fetch(base+'/api/devices',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,401);
  assert.equal(mutations,0);
  assert.equal((await fetch(base+'/api/status',{headers:{'X-Bridge-Token':'é'.repeat(64)}})).status,401);
  for(const body of ['null','[]','"text"'])assert.equal((await fetch(base+'/api/devices',{method:'POST',headers:{'X-Bridge-Token':token,'content-type':'application/json'},body})).status,400);
  assert.equal(mutations,0);
});
