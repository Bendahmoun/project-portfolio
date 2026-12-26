const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { resolveProject, REQUIRED_FILES } = require('../project-root.cjs');

function fixture(t) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "Emma (test) Ayoub's Ø§Ù„Ø¹Ø±Ø¨ÙŠØ© "));
  const root = path.join(parent, 'Ayoub-OS');
  for (const file of REQUIRED_FILES) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, 'fixture');
  }
  const exe = path.join(root, 'desktop-app', 'dist', 'win-unpacked', 'Juyodo.exe');
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  fs.writeFileSync(exe, 'fixture');
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  return { parent, root, exe, sidecar: path.join(path.dirname(exe), 'emma-project.json') };
}

function locate(f, data = { schemaVersion: 1, projectRoot: '../../..' }) {
  fs.writeFileSync(f.sidecar, JSON.stringify(data));
  return resolveProject({ isPackaged: true, executablePath: f.exe });
}

test('development resolves only its own parent and returns absolute launcher paths', t => {
  const f = fixture(t);
  const result = resolveProject({ isPackaged: false, shellDirectory: path.join(f.root, 'desktop-app') });
  assert.equal(result.projectRoot, fs.realpathSync(f.root));
  assert.equal(result.startScript, path.join(result.projectRoot, 'tools/windows/Start-AyoubOS.ps1'));
  assert.ok(path.isAbsolute(result.stopScript));
});

test('packaged locator handles spaces, punctuation and Unicode without using cwd', t => {
  const f = fixture(t);
  const previous = process.cwd();
  try {
    process.chdir(os.tmpdir());
    assert.equal(locate(f).projectRoot, fs.realpathSync(f.root));
  } finally { process.chdir(previous); }
});

test('an explicit absolute projectRoot is supported', t => {
  const f = fixture(t);
  assert.equal(locate(f, { schemaVersion: 1, projectRoot: f.root }).projectRoot, fs.realpathSync(f.root));
});

test('relative locator follows the entire project when it moves', t => {
  const f = fixture(t);
  locate(f);
  const moved = path.join(f.parent, 'Moved Emma');
  fs.renameSync(f.root, moved);
  const result = resolveProject({ isPackaged: true, executablePath: path.join(moved, path.relative(f.root, f.exe)) });
  assert.equal(result.projectRoot, fs.realpathSync(moved));
});

test('missing sidecar never searches siblings or selects a clean baseline', t => {
  const f = fixture(t);
  fs.cpSync(f.root, path.join(f.parent, 'Ayoub-OS-Clean-Baseline-2026-09-17'), { recursive: true });
  assert.throws(() => resolveProject({ isPackaged: true, executablePath: f.exe }), /emma-project.json/);
  assert.equal(fs.existsSync(path.join(f.root, 'server/data')), false);
});

test('resolution performs no directory search and reads only the explicit locator and markers', t => {
  const f = fixture(t);
  fs.writeFileSync(f.sidecar, JSON.stringify({ schemaVersion: 1, projectRoot: '../../..' }));
  const allowed = new Set([f.root, f.sidecar, ...REQUIRED_FILES.map(file => path.join(f.root, file))]);
  const observed = [];
  const limitedFs = new Proxy({}, { get(_target, name) {
    assert.ok(['lstatSync', 'realpathSync', 'readFileSync', 'statSync'].includes(name), `unexpected filesystem operation ${name}`);
    return file => {
      assert.ok(allowed.has(file), `unexpected lookup ${file}`);
      observed.push(file);
      return name === 'readFileSync' ? fs.readFileSync(file, 'utf8') : fs[name](file);
    };
  } });
  const sandbox = { module: { exports: {} }, require: name => name === 'node:fs' ? limitedFs : require(name) };
  require('node:vm').runInNewContext(fs.readFileSync(require.resolve('../project-root.cjs'), 'utf8'), sandbox);
  assert.equal(sandbox.module.exports.resolveProject({ isPackaged: true, executablePath: f.exe }).projectRoot, fs.realpathSync(f.root));
  assert.ok(observed.includes(f.sidecar));
});

test('malformed locator, wrong schema, extra fields and empty root fail closed', t => {
  const f = fixture(t);
  fs.writeFileSync(f.sidecar, '{broken');
  assert.throws(() => resolveProject({ isPackaged: true, executablePath: f.exe }), /locator/i);
  for (const data of [null, [], { schemaVersion: 2, projectRoot: '../../..' },
    { schemaVersion: 1, projectRoot: '' }, { schemaVersion: 1, projectRoot: 'C:Ayoub-OS' },
    { schemaVersion: 1, projectRoot: '../../..', token: 'forbidden' }]) {
    assert.throws(() => locate(f, data), /locator/i);
  }
});

test('an invalid explicit root does not fall back to the valid adjacent project', t => {
  const f = fixture(t);
  assert.throws(() => locate(f, { schemaVersion: 1, projectRoot: 'missing' }), /project/i);
  assert.equal(fs.existsSync(path.join(path.dirname(f.exe), 'missing')), false);
});

test('every independent source marker is required and validation creates no data', t => {
  const f = fixture(t);
  for (const file of REQUIRED_FILES) {
    const target = path.join(f.root, file);
    fs.renameSync(target, target + '.hold');
    assert.throws(() => locate(f), /missing/i);
    fs.renameSync(target + '.hold', target);
  }
  assert.equal(fs.existsSync(path.join(f.root, 'server/data/ayoub-os.sqlite')), false);
});

test('root aliases are canonicalized; source markers may not escape the root', t => {
  const f = fixture(t);
  const alias = path.join(f.parent, 'alias');
  fs.symlinkSync(f.root, alias, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(locate(f, { schemaVersion: 1, projectRoot: alias }).projectRoot, fs.realpathSync(f.root));
  const marker = path.join(f.root, 'tools');
  const outside = path.join(f.parent, 'external-tools');
  fs.renameSync(marker, outside);
  fs.symlinkSync(outside, marker, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => locate(f), /outside/i);
});

test('explicitly pointing at a frozen baseline is rejected too', t => {
  const f = fixture(t);
  const frozen = path.join(f.parent, 'Ayoub-OS-Clean-Baseline-2026-09-17');
  fs.cpSync(f.root, frozen, { recursive: true });
  assert.throws(() => locate(f, { schemaVersion: 1, projectRoot: frozen }), /frozen baseline/);
});
