const test = require('node:test');
const assert = require('node:assert/strict');
const { createLifecycle } = require('../lifecycle.cjs');

function fixture(overrides = {}) {
  const calls = [];
  const lifecycle = createLifecycle({
    resolveProject: () => { calls.push('resolve'); return {}; },
    createLauncher: () => ({
      start: async () => { calls.push('start'); return { browserUrl: 'http://127.0.0.1:8787/', serverStarted: true, botStarted: false }; },
      stop: async () => { calls.push('stop'); },
    }),
    loadDashboard: async () => { calls.push('load'); },
    ...overrides,
  });
  return { lifecycle, calls };
}

test('stopped backend becomes owned and clean quit stops it exactly once', async () => {
  const f = fixture();
  await f.lifecycle.start();
  await Promise.all([f.lifecycle.stop(), f.lifecycle.stop()]);
  assert.deepEqual(f.calls, ['resolve', 'start', 'load', 'stop']);
});

test('attached backend survives closing Emma without even invoking Stop', async () => {
  let stops = 0;
  const f = fixture({ createLauncher: () => ({
    start: async () => ({ browserUrl: 'http://localhost/', serverStarted: false, botStarted: false }),
    stop: async () => { stops++; },
  }) });
  await f.lifecycle.start();
  await f.lifecycle.stop();
  assert.equal(stops, 0);
});

test('a new bot with a pre-existing backend still receives scoped cleanup', async () => {
  let stops = 0;
  const f = fixture({ createLauncher: () => ({
    start: async () => ({ browserUrl: 'http://localhost/', serverStarted: false, botStarted: true }),
    stop: async () => { stops++; },
  }) });
  await f.lifecycle.start(); await f.lifecycle.stop();
  assert.equal(stops, 1);
});

test('invalid project starts no launcher and writes no database', async () => {
  let created = false;
  const f = fixture({
    resolveProject: () => { throw Error('invalid root'); },
    createLauncher: () => { created = true; throw Error('must not run'); },
  });
  await assert.rejects(f.lifecycle.start(), /invalid root/);
  await f.lifecycle.stop();
  assert.equal(created, false);
});

test('failed partial startup calls only the supplied session-scoped cleanup once', async () => {
  let starts = 0, stops = 0;
  const f = fixture({ createLauncher: () => ({
    start: async () => { starts++; throw Error('startup failed'); },
    stop: async () => { stops++; },
  }) });
  await assert.rejects(f.lifecycle.start(), /startup failed/);
  await f.lifecycle.stop();
  assert.equal(starts, 1); assert.equal(stops, 1);
});

test('failed dashboard load releases only processes started by this session', async () => {
  const f = fixture({ loadDashboard: async () => { throw Error('load failed'); } });
  await assert.rejects(f.lifecycle.start(), /load failed/);
  await f.lifecycle.stop();
  assert.deepEqual(f.calls, ['resolve', 'start', 'stop']);
});

test('closing during startup waits for its result before stopping; never loads a closed window', async () => {
  let release, stops = 0, loads = 0;
  const ready = new Promise(resolve => { release = resolve; });
  const f = fixture({
    createLauncher: () => ({ start: () => ready, stop: async () => { stops++; } }),
    loadDashboard: async () => { loads++; },
  });
  const start = f.lifecycle.start();
  await Promise.resolve();
  const stop = f.lifecycle.stop();
  assert.equal(stops, 0);
  release({ browserUrl: 'http://localhost/', serverStarted: true, botStarted: false });
  await Promise.all([start, stop]);
  assert.equal(stops, 1); assert.equal(loads, 0);
});

test('repeated starts do not create a second launcher lifecycle', async () => {
  const f = fixture();
  await Promise.all([f.lifecycle.start(), f.lifecycle.start()]);
  assert.deepEqual(f.calls, ['resolve', 'start', 'load']);
  await f.lifecycle.stop();
});

test('cleanup failure is surfaced and never escalates to unscoped Stop', async () => {
  let stops = 0;
  const f = fixture({ createLauncher: () => ({
    start: async () => { throw Error('partial startup'); },
    stop: async () => { stops++; throw Error('mutex busy'); },
  }) });
  await assert.rejects(f.lifecycle.start(), /cleanup/i);
  await assert.rejects(f.lifecycle.stop(), /mutex busy/);
  assert.equal(stops, 1);
});
