const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { EventEmitter } = require('node:events');
const { createLauncherClient, createPowerShellRunner, parseStartupResult } = require('../launcher-client.cjs');
const { createLifecycle } = require('../lifecycle.cjs');
const sessionId = 'd32e9d42-349a-45d3-b7cb-cfef4a3409c3';
const receipt = { schemaVersion: 1, sessionId, status: 'STARTED_NEW', serverStarted: true, botStarted: false, browserUrl: 'http://127.0.0.1:8787/' };

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "Emma receipt (Ayoub's) العربية "));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { projectRoot: root, startScript: path.join(root, 'Start.ps1'), stopScript: path.join(root, 'Stop.ps1') };
}

test('receipt must be unique, well-formed and belong to this session', () => {
  assert.deepEqual(parseStartupResult(JSON.stringify(receipt), sessionId), receipt);
  for (const data of ['ok', '{', JSON.stringify({ ...receipt, sessionId: 'wrong' }),
    JSON.stringify({ ...receipt, status: 'ALREADY_RUNNING' }),
    [JSON.stringify(receipt), JSON.stringify(receipt)].join('\n')]) {
    assert.throws(() => parseStartupResult(data, sessionId), /receipt/);
  }
});

test('receipt rejects file URLs and URLs embedding credentials', () => {
  for (const browserUrl of ['file:///private', 'javascript:alert(1)', 'http://private:token@localhost/']) {
    assert.throws(() => parseStartupResult(JSON.stringify({ ...receipt, browserUrl }), sessionId), /URL/);
  }
});

test('both launcher calls carry the same session; the complete receipt file is removed after parent exit', async t => {
  const project = fixture(t), root = project.projectRoot;
  const calls = [];
  let resultPath;
  const client = createLauncherClient(project, { sessionId, temporaryRoot: root, run: async (...args) => {
    calls.push(args);
    if (args[0] === project.startScript) {
      resultPath = args[1][args[1].indexOf('-ResultPath') + 1];
      assert.ok(path.isAbsolute(resultPath));
      assert.equal(fs.existsSync(resultPath), false);
      fs.writeFileSync(resultPath, '{');
      // Completion must be based on the parent, not merely on the file appearing.
      await new Promise(resolve => setImmediate(resolve));
      fs.writeFileSync(resultPath, JSON.stringify(receipt));
    }
  } });
  assert.deepEqual(await client.start(), receipt);
  assert.equal(fs.existsSync(path.dirname(resultPath)), false);
  await client.stop();
  assert.deepEqual(calls, [
    [project.startScript, ['-NoBrowser', '-SessionId', sessionId, '-ResultPath', resultPath], root],
    [project.stopScript, ['-SessionId', sessionId], root],
  ]);
});

test('PowerShell stays hidden, ignores stdio and resolves on parent exit without waiting for close', async () => {
  const root = path.resolve("Ayoub's (Emma) $example & العربية");
  const script = path.join(root, 'Start.ps1');
  const run = createPowerShellRunner({ spawnProcess(command, args, options) {
    assert.equal(command, 'powershell.exe');
    assert.ok(args.includes('-File')); assert.equal(args.includes('-Command'), false);
    assert.equal(args[args.indexOf('-File') + 1], script);
    assert.equal(args[args.indexOf('-LauncherDirectory') + 1], root);
    assert.equal(args[args.indexOf('-WindowStyle') + 1], 'Hidden');
    assert.equal(options.windowsHide, true); assert.equal(options.shell, false);
    assert.equal(options.cwd, root);
    assert.deepEqual(options.stdio, ['ignore', 'ignore', 'ignore']);
    const child = new EventEmitter();
    child.stdout = null; child.stderr = null;
    queueMicrotask(() => child.emit('exit', 0)); // Deliberately never emit close.
    return child;
  } });
  assert.equal(await run(script, [], root), undefined);
});

test('PowerShell rejects relative scripts before spawning and redacts failure output', async () => {
  let spawned = 0;
  const run = createPowerShellRunner({ spawnProcess() {
    spawned++;
    const child = new EventEmitter();
    child.stdout = null; child.stderr = null;
    queueMicrotask(() => child.emit('error', Error('a-private-credential')));
    return child;
  } });
  await assert.rejects(run('relative.ps1', [], path.resolve('.')), /absolute/);
  assert.equal(spawned, 0);
  await assert.rejects(run(path.resolve('Start.ps1'), [], path.resolve('.')), error => {
    assert.doesNotMatch(error.message, /a-private-credential/); return true;
  });
});

test('a stalled PowerShell child is bounded and reports a failure for scoped cleanup', async () => {
  let killed = 0;
  const run = createPowerShellRunner({ timeoutMs: 5, spawnProcess() {
    const child = new EventEmitter();
    child.stdout = null; child.stderr = null;
    child.kill = () => { killed++; queueMicrotask(() => child.emit('exit', null)); };
    return child;
  } });
  await assert.rejects(run(path.resolve('Start.ps1'), [], path.resolve('.')), /timed out/);
  assert.equal(killed, 1);
});

test('missing, partial, oversized or mismatched receipts fail closed and clean only this session', async t => {
  const project = fixture(t);
  for (const mode of ['missing', 'partial', 'oversized', 'mismatch', 'parent-failed']) {
    let resultPath;
    const calls = [];
    const client = createLauncherClient(project, { sessionId, temporaryRoot: project.projectRoot,
      run: async (script, args) => {
        calls.push({ script, args });
        if (script === project.stopScript) return;
        resultPath = args[args.indexOf('-ResultPath') + 1];
        if (mode !== 'missing') fs.writeFileSync(resultPath,
          mode === 'partial' ? '{' : mode === 'oversized' ? ' '.repeat(16_385) :
            JSON.stringify({ ...receipt, sessionId: mode === 'mismatch' ? 'wrong' : sessionId }));
        if (mode === 'parent-failed') throw Error('parent failed');
      } });
    let loaded = false;
    const lifecycle = createLifecycle({ resolveProject: () => project, createLauncher: () => client,
      loadDashboard: async () => { loaded = true; } });
    await assert.rejects(lifecycle.start(), /receipt|parent failed/);
    await lifecycle.stop();
    assert.equal(loaded, false);
    assert.equal(fs.existsSync(path.dirname(resultPath)), false);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1], { script: project.stopScript, args: ['-SessionId', sessionId] });
  }
});

test('PowerShell parent failure rejects before close, including signal termination', async () => {
  const root = path.resolve('Emma parent failure');
  for (const [code, signal] of [[23, null], [null, 'SIGTERM']]) {
    const child = new EventEmitter();
    child.stdout = null; child.stderr = null;
    const run = createPowerShellRunner({ timeoutMs: 5000, spawnProcess: () => child });
    let outcome;
    const completion = run(path.join(root, 'Start.ps1'), [], root).then(
      () => { outcome = { state: 'resolved' }; },
      error => { outcome = { state: 'rejected', error }; },
    );
    try {
      child.emit('exit', code, signal);
      // Flush the promise reaction before any close event: no clocks or OS PIDs.
      await Promise.resolve();
      assert.equal(outcome?.state, 'rejected', 'Parent failure must reject before close.');
      assert.ok(outcome.error.message.includes(`failed (exit ${code})`));
    } finally {
      // Also release a regressed close-based runner after the assertion fails,
      // so its timeout cannot keep this test process alive.
      child.emit('close', code, signal);
      await completion;
    }
  }
});
