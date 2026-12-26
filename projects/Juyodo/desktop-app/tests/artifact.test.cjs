const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { inspectArtifact, assertSafeName, assertNoSecrets } = require('../scripts/inspect-artifact.cjs');
const { shellFiles } = require('../packaging-policy.cjs');
const source = path.resolve(__dirname, '..');

async function fixture(t, mutate = () => {}) {
  const asar = await import('@electron/asar');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'emma-artifact-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const payload = path.join(root, 'payload'), output = path.join(root, 'win-unpacked');
  for (const file of shellFiles) {
    fs.mkdirSync(path.dirname(path.join(payload, file)), { recursive: true });
    fs.copyFileSync(path.join(source, file), path.join(payload, file));
  }
  const metadata = JSON.parse(fs.readFileSync(path.join(payload, 'package.json'), 'utf8'));
  delete metadata.devDependencies; delete metadata.scripts;
  fs.writeFileSync(path.join(payload, 'package.json'), JSON.stringify(metadata));
  fs.mkdirSync(path.join(output, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(output, 'Juyodo.exe'), 'fixture only; not an executable');
  fs.writeFileSync(path.join(output, 'emma-project.json'), JSON.stringify({ schemaVersion: 1, projectRoot: '../../..' }));
  await mutate(payload, output);
  await asar.createPackage(payload, path.join(output, 'resources/app.asar'));
  return output;
}

test('builder configuration contains only explicit shell files and only dir output', () => {
  const config = require('../electron-builder.config.cjs');
  assert.deepEqual(config.files, [...shellFiles]);
  assert.deepEqual(config.extraFiles, []); assert.deepEqual(config.extraResources, []);
  assert.equal(config.appId, 'local.ayoub.emma'); assert.equal(config.productName, 'Juyodo');
  assert.deepEqual(config.win.target, [{ target: 'dir', arch: ['x64'] }]);
  assert.equal(config.win.executableName, 'Juyodo');
  assert.equal(config.win.signExecutable, false); assert.equal(config.publish, null);
});

test('a real fixture ASAR passes inspection and hashes every included shell file', async t => {
  const report = await inspectArtifact(await fixture(t));
  assert.equal(report.status, 'passed'); assert.equal(report.executableWasRun, false);
  assert.equal(report.shellFiles.length, shellFiles.length);
  assert.ok(report.shellFiles.every(file => /^[a-f0-9]{64}$/.test(file.sha256)));
});

test('forbidden filename checks cover secrets, databases, backups and user documents', () => {
  for (const name of ['.env', 'x/.env.example', 'a.sqlite', 'a.sqlite3', 'a.db', 'a.db-wal', 'a.db-shm', 'x.pdf',
    'books/title.txt', 'logs/a.txt', 'runtime/record.json', 'ayoub-os.pid.json', 'upgrade-backups/a.js', 'server/config.js',
    'private-config.json', 'token.txt', '.git/config', 'dist/a.exe', 'coverage/a.json', 'data/x.json']) {
    assert.throws(() => assertSafeName(name), /Forbidden/);
  }
});

test('unexpected ASAR payload fails, even if it has an innocent filename', async t => {
  const output = await fixture(t, payload => fs.writeFileSync(path.join(payload, 'notes.txt'), 'private'));
  await assert.rejects(inspectArtifact(output), /Unexpected ASAR/);
});

test('forbidden private files inside ASAR fail inspection', async t => {
  const output = await fixture(t, payload => fs.writeFileSync(path.join(payload, 'private.db'), 'fixture'));
  await assert.rejects(inspectArtifact(output), /Forbidden/);
});

test('outer artifact leaks are caught outside ASAR too', async t => {
  const output = await fixture(t, (_, out) => fs.writeFileSync(path.join(out, '.env'), 'placeholder'));
  await assert.rejects(inspectArtifact(output), /Forbidden/);
});

test('a token embedded in an allowlisted source file fails without printing its value', async t => {
  const credential = 'sk-' + 'x'.repeat(40);
  const output = await fixture(t, payload => fs.appendFileSync(path.join(payload, 'index.js'), '\n// ' + credential));
  await assert.rejects(inspectArtifact(output), error => {
    assert.match(error.message, /credential/); assert.equal(error.message.includes(credential), false); return true;
  });
  assert.throws(() => assertNoSecrets(Buffer.from('DISCORD_TOKEN=' + 'a'.repeat(40)), 'example'), /credential/);
});

test('an allowlisted file with unexpected bytes fails the source hash check', async t => {
  const output = await fixture(t, payload => fs.appendFileSync(path.join(payload, 'index.js'), '\n// unreviewed change'));
  await assert.rejects(inspectArtifact(output), /differs from reviewed source/);
});

test('missing shell file, development dependencies and absolute locator fail', async t => {
  const missing = await fixture(t, payload => fs.unlinkSync(path.join(payload, 'lifecycle.cjs')));
  await assert.rejects(inspectArtifact(missing), /missing required/);
  const dev = await fixture(t, payload => {
    const p = path.join(payload, 'package.json'); const m = JSON.parse(fs.readFileSync(p));
    m.devDependencies = { electron: '44.4.1' }; fs.writeFileSync(p, JSON.stringify(m));
  });
  await assert.rejects(inspectArtifact(dev), /metadata/);
  const locator = await fixture(t, (_, out) => fs.writeFileSync(path.join(out, 'emma-project.json'),
    JSON.stringify({ schemaVersion: 1, projectRoot: path.resolve('private-location') })));
  await assert.rejects(inspectArtifact(locator), /relative project locator/);
});
