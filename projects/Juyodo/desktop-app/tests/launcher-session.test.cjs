const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { parseStartupResult, createLauncherClient, createPowerShellRunner } = require('../launcher-client.cjs');
const root = path.resolve(__dirname, '../..');
const tools = path.join(root, 'tools/windows');
const windows = { skip: process.platform !== 'win32' };
const psQuote = text => `'${String(text).replaceAll("'", "''")}'`;

function ps(script, cwd, extraEnv = {}) {
  const file = path.join(cwd, 'session-test.ps1');
  fs.writeFileSync(file, '\uFEFF$ErrorActionPreference = "Stop"\n' + script);
  return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file],
    { cwd, encoding: 'utf8', windowsHide: true, timeout: 45_000, env: { ...process.env, ...extraEnv } });
}

function fixtureEnv(fixture, extra = {}) {
  return { ...process.env, PORT: String(fixture.port), HOST: '127.0.0.1',
    AYOUB_OS_DATA_DIR: path.join(fixture.root, 'server/data'),
    AYOUB_OS_BOOKS_DIR: path.join(fixture.root, 'server/data/books'), ...extra };
}

function launch(name, fixture, sessionId, args = [], env = {}) {
  const directory = fs.mkdtempSync(path.join(fixture.root, 'receipt-'));
  const resultPath = name === 'Start' && sessionId ? path.join(directory, 'startup.json') : null;
  try {
    const began = performance.now();
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-WindowStyle', 'Hidden', '-File', path.join(tools, name + '-AyoubOS.ps1'), '-LauncherDirectory', fixture.root,
      ...(sessionId ? ['-SessionId', sessionId] : []), ...(resultPath ? ['-ResultPath', resultPath] : []), ...args],
    { cwd: os.tmpdir(), windowsHide: true, shell: false, stdio: ['ignore', 'ignore', 'ignore'],
      timeout: 45_000, env: fixtureEnv(fixture, env) });
    if (name === 'Start' && result.status === 0) {
      assert.ok(performance.now() - began < 30_000, 'Successful fixture startup must return promptly while services remain alive.');
    }
    result.receiptText = resultPath && fs.existsSync(resultPath) ? fs.readFileSync(resultPath, 'utf8') : null;
    return result;
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
}

function productionClient(fixture, sessionId, env = {}) {
  return createLauncherClient({ projectRoot: fixture.root,
    startScript: path.join(tools, 'Start-AyoubOS.ps1'), stopScript: path.join(tools, 'Stop-AyoubOS.ps1') }, {
    sessionId, temporaryRoot: fixture.root,
    run: createPowerShellRunner({ timeoutMs: 45_000,
      spawnProcess: (command, args, options) => spawn(command, args, { ...options, env: fixtureEnv(fixture, env) }) }),
  });
}

function success(result) {
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr || result.stdout || 'Launcher failed; inspect the fixture launcher logs.');
  return result.receiptText ?? result.stdout;
}

async function freePort() {
  const net = require('node:net');
  const socket = net.createServer();
  await new Promise((resolve, reject) => { socket.once('error', reject); socket.listen(0, '127.0.0.1', resolve); });
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  return port;
}

async function killChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const done = new Promise(resolve => child.once('exit', resolve));
  child.kill(); await done;
}

async function fixture(t, { bot = false, brokenBot = false, existingServer = false } = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "Emma session (Ayoub's) العربية "));
  const children = [];
  const f = { root: directory };
  // Cleanup remains specific to this temporary project and its own test children.
  t.after(async () => {
    launch('Stop', f, null);
    for (const child of children) await killChild(child);
    const cleanup = ps(`Import-Module ${psQuote(path.join(tools, 'AyoubOS.Launcher.psm1'))} -Force
$paths = Get-AyoubLauncherPaths -ProjectRoot ${psQuote(directory)}
if (Test-Path -LiteralPath $paths.RuntimeDirectory) { Remove-Item -LiteralPath $paths.RuntimeDirectory -Recurse -Force }
`, directory);
    success(cleanup);
    fs.rmSync(directory, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(directory, 'server/src'), { recursive: true });
  fs.writeFileSync(path.join(directory, 'server/package.json'), '{"type":"module"}');
  fs.copyFileSync(path.join(root, 'server/src/config.js'), path.join(directory, 'server/src/config.js'));
  fs.mkdirSync(path.join(directory, 'server/data/books'), { recursive: true });
  const { DatabaseSync } = require('node:sqlite');
  const database = new DatabaseSync(path.join(directory, 'server/data/ayoub-os.sqlite'));
  database.exec('CREATE TABLE preserved(value TEXT); INSERT INTO preserved VALUES (\'fixture\')'); database.close();
  f.port = await freePort(); const ollamaPort = await freePort();
  fs.writeFileSync(path.join(directory, 'server/.env'),
    `HOST=127.0.0.1\nPORT=${f.port}\nOLLAMA_URL=http://127.0.0.1:${ollamaPort}\nOLLAMA_MODEL=fixture:latest\n`);
  fs.writeFileSync(path.join(directory, 'server/src/server.js'),
    "import http from 'node:http'; http.createServer((req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({ok:true,localFirst:true}))}).listen(Number(process.env.PORT),'127.0.0.1');");
  const ollama = path.join(directory, 'fake-ollama.cjs');
  fs.writeFileSync(ollama,
    "require('node:http').createServer((req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({models:[{name:'fixture:latest'}]}))}).listen(Number(process.argv[2]),'127.0.0.1');");
  children.push(spawn(process.execPath, [ollama, String(ollamaPort)], { windowsHide: true, stdio: 'ignore' }));
  if (existingServer) {
    const child = spawn(process.execPath, ['--env-file=server/.env', 'server/src/server.js'],
      { cwd: directory, windowsHide: true, stdio: 'ignore', env: { ...process.env, PORT: String(f.port) } });
    children.push(child); f.existingPid = child.pid;
  }
  if (bot) {
    fs.mkdirSync(path.join(directory, 'discord-bot/src'), { recursive: true });
    fs.mkdirSync(path.join(directory, 'discord-bot/node_modules/discord.js'), { recursive: true });
    fs.writeFileSync(path.join(directory, 'discord-bot/.env'), 'DISCORD_TOKEN=fixture-not-a-token\n');
    fs.writeFileSync(path.join(directory, 'discord-bot/node_modules/discord.js/package.json'), '{"name":"discord.js"}');
    fs.writeFileSync(path.join(directory, 'discord-bot/src/index.js'), brokenBot ? 'process.exit(1)' :
      "console.log('Ayoub OS bot is ready.');setInterval(()=>{},1000);");
  }
  for (const port of [ollamaPort, ...(existingServer ? [f.port] : [])]) {
    let ready = false;
    for (let n = 0; n < 100; n++) {
      try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) { ready = true; break; } } catch {}
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.ok(ready, 'fixture HTTP service did not become ready');
  }
  return f;
}

function records(f) {
  return JSON.parse(success(ps(`Import-Module ${psQuote(path.join(tools, 'AyoubOS.Launcher.psm1'))} -Force
$paths = Get-AyoubLauncherPaths -ProjectRoot ${psQuote(f.root)}
@{server = Read-AyoubPidRecord -PidPath $paths.PidPath; bot = Read-AyoubPidRecord -PidPath $paths.BotPidPath} | ConvertTo-Json -Depth 5 -Compress
`, f.root)));
}

test('Windows session receipt: own server/bot stop, attached and wrong sessions cannot stop them', windows, async t => {
  const f = await fixture(t, { bot: true });
  const owner = randomUUID(), attached = randomUUID();
  const ownerClient = productionClient(f, owner), attachedClient = productionClient(f, attached);
  const before = fs.readFileSync(path.join(f.root, 'server/data/ayoub-os.sqlite'));
  const began = performance.now();
  const own = await ownerClient.start();
  assert.ok(performance.now() - began < 30_000, 'Production server + bot startup must return promptly.');
  assert.deepEqual(own, { schemaVersion: 1, sessionId: owner, status: 'STARTED_NEW',
    serverStarted: true, botStarted: true, browserUrl: `http://127.0.0.1:${f.port}/` });
  const adopted = await attachedClient.start();
  assert.equal(adopted.status, 'ALREADY_RUNNING');
  const r = records(f); assert.equal(r.server.sessionId, owner); assert.equal(r.bot.sessionId, owner);
  await attachedClient.stop();
  assert.ok(process.kill(r.server.processId, 0)); assert.ok(process.kill(r.bot.processId, 0));
  await ownerClient.stop();
  assert.throws(() => process.kill(r.server.processId, 0)); assert.throws(() => process.kill(r.bot.processId, 0));
  assert.deepEqual(fs.readFileSync(path.join(f.root, 'server/data/ayoub-os.sqlite')), before);
});

test('Windows new bot cleanup preserves an externally started server', windows, async t => {
  const f = await fixture(t, { bot: true, existingServer: true });
  const session = randomUUID();
  const result = parseStartupResult(success(launch('Start', f, session, ['-NoBrowser'])), session);
  assert.equal(result.serverStarted, false); assert.equal(result.botStarted, true);
  const r = records(f); success(launch('Stop', f, session));
  assert.ok(process.kill(f.existingPid, 0)); assert.throws(() => process.kill(r.bot.processId, 0));
});

test('Windows failed bot startup cleans this attempt while preserving an existing server', windows, async t => {
  const f = await fixture(t, { bot: true, brokenBot: true, existingServer: true });
  const failed = launch('Start', f, randomUUID(), ['-NoBrowser', '-DiscordWaitSeconds', '5']);
  assert.equal(failed.status, 1); assert.ok(process.kill(f.existingPid, 0));
  assert.equal(failed.receiptText, null);
  assert.equal(records(f).bot, null);
});

test('Windows failed bot startup also cleans a server created by the same attempt', windows, async t => {
  const f = await fixture(t, { bot: true, brokenBot: true });
  const failed = launch('Start', f, randomUUID(), ['-NoBrowser', '-DiscordWaitSeconds', '5']);
  assert.equal(failed.status, 1);
  assert.equal(failed.receiptText, null);
  assert.equal(records(f).server, null); assert.equal(records(f).bot, null);
  await assert.rejects(fetch(`http://127.0.0.1:${f.port}/api/health`));
});

test('Windows desktop startup refuses missing database and honors explicit data-directory overrides', windows, async t => {
  const f = await fixture(t);
  const database = path.join(f.root, 'server/data/ayoub-os.sqlite');
  fs.renameSync(database, database + '.hold');
  const failed = launch('Start', f, randomUUID(), ['-NoBrowser']);
  assert.equal(failed.status, 1); assert.equal(fs.existsSync(database), false);
  assert.equal(records(f).server, null);
  fs.renameSync(database + '.hold', database);
  const missing = path.join(f.root, 'not-created');
  const overridden = launch('Start', f, randomUUID(), ['-NoBrowser'], { AYOUB_OS_DATA_DIR: missing });
  assert.equal(overridden.status, 1); assert.equal(fs.existsSync(missing), false);
});

test('Windows session cleanup never adopts an untagged manual-launch record', windows, async t => {
  const f = await fixture(t);
  success(launch('Start', f, null, ['-NoBrowser']));
  const before = records(f).server;
  assert.equal(before.sessionId, undefined);
  const session = randomUUID();
  const result = parseStartupResult(success(launch('Start', f, session, ['-NoBrowser'])), session);
  assert.equal(result.status, 'ALREADY_RUNNING');
  success(launch('Stop', f, session));
  assert.ok(process.kill(before.processId, 0)); assert.deepEqual(records(f).server, before);
});

test('Windows data preflight follows Node dotenv comments and rejects invalid existing database headers', windows, async t => {
  const f = await fixture(t);
  fs.appendFileSync(path.join(f.root, 'server/.env'), '\nAYOUB_OS_DATA_DIR=server/data#Node treats this as a comment\n');
  const session = randomUUID();
  const client = productionClient(f, session, { AYOUB_OS_DATA_DIR: undefined, AYOUB_OS_BOOKS_DIR: undefined });
  const began = performance.now();
  const result = await client.start();
  assert.ok(performance.now() - began < 30_000, 'Production server-only startup must return promptly.');
  assert.deepEqual(result, { schemaVersion: 1, sessionId: session, status: 'STARTED_NEW',
    serverStarted: true, botStarted: false, browserUrl: `http://127.0.0.1:${f.port}/` });
  assert.ok(process.kill(records(f).server.processId, 0), 'Server must still be alive after the receipt returns.');
  await client.stop();
  const database = path.join(f.root, 'server/data/ayoub-os.sqlite');
  fs.writeFileSync(database, 'not a SQLite database');
  const failed = launch('Start', f, randomUUID(), ['-NoBrowser']);
  assert.equal(failed.status, 1); assert.equal(records(f).server, null);
  assert.equal(fs.readFileSync(database, 'utf8'), 'not a SQLite database');
});

test('Windows an old session cannot stop a replacement session after manual restart', windows, async t => {
  const f = await fixture(t);
  const old = randomUUID(), replacement = randomUUID();
  success(launch('Start', f, old, ['-NoBrowser']));
  success(launch('Stop', f, null));
  success(launch('Start', f, replacement, ['-NoBrowser']));
  const before = records(f).server;
  success(launch('Stop', f, old));
  assert.ok(process.kill(before.processId, 0)); assert.deepEqual(records(f).server, before);
});
