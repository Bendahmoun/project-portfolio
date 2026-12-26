import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

test('fresh dashboard starts empty and authorized shutdown releases its controller', { timeout: 45000 }, async t => {
  const scratch = path.resolve(process.env.BRIDGE_TEST_ROOT ?? path.join(import.meta.dirname, '../test-work'));
  fs.mkdirSync(scratch, { recursive: true });
  const home = fs.mkdtempSync(path.join(scratch, 'server-'));
  const base = 'http://127.0.0.1:19790';
  const child = spawn(process.execPath, ['server.js'], { cwd: path.resolve(import.meta.dirname, '..'), windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore'], env: { ...process.env, BRIDGE_PORT: '19790', BRIDGE_SYNC_PORT: '23790', BRIDGE_SYNC_HOST: '127.0.0.1', BRIDGE_ENGINE_HOME: home, BRIDGE_LOCAL_DISCOVERY:'false' } });
  const exited = new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject); });
  t.after(async () => {
    if (child.exitCode !== null) return;
    try {
      const { token } = await fetch(base + '/api/bootstrap').then(r => r.json());
      await fetch(base + '/api/shutdown', { method: 'POST', headers: { 'X-Bridge-Token': token, 'content-type': 'application/json' }, body: '{}' });
      await exited;
    } catch { child.kill(); }
  });
  let token;
  for (let i = 0; i < 120; i++) {
    assert.equal(child.exitCode, null, 'server exited before startup');
    try { ({ token } = await fetch(base + '/api/bootstrap').then(r => r.json())); break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.ok(token, 'dashboard did not start');
  const status = await fetch(base + '/api/status', { headers: { 'X-Bridge-Token': token } }).then(r => r.json());
  assert.equal(status.ready, true); assert.equal(status.lanOnly, true);
  assert.equal(status.folders.length, 0); assert.equal(status.peers.length, 0);
  assert.equal((await fetch(base + '/api/shutdown', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
  assert.equal((await fetch(base + '/api/shutdown', { method: 'POST', headers: { 'X-Bridge-Token': token, 'content-type': 'application/json' }, body: '{}' })).status, 200);
  assert.equal(await exited, 0);
  assert.equal(fs.existsSync(path.join(home, 'bridge-controller.lock.json')), false);
  await assert.rejects(fetch(base));
  await assert.rejects(fetch('http://127.0.0.1:19791/rest/system/ping'));
});
