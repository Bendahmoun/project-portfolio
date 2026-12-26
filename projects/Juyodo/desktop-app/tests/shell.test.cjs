const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

function shell(primary) {
  const events = new EventEmitter(), calls = [], windows = [];
  const app = Object.assign(events, {
    isPackaged: true,
    setName: name => calls.push(['name', name]),
    setPath: (name, value) => calls.push(['profile', name, value]),
    getPath: key => path.resolve(key === 'appData' ? 'profile' : 'Juyodo.exe'),
    setAppUserModelId: value => calls.push(['id', value]),
    requestSingleInstanceLock: () => primary,
    quit: () => calls.push(['quit']),
    whenReady: async () => {},
  });
  class BrowserWindow extends EventEmitter {
    constructor(options) { super(); this.options = options; windows.push(this); }
    async loadURL(url) { calls.push(['url', url]); }
    isMinimized() { return true; }
    restore() { calls.push(['restore']); }
    show() { calls.push(['show']); }
    focus() { calls.push(['focus']); }
  }
  const modules = {
    electron: { app, BrowserWindow, Menu: { setApplicationMenu: value => calls.push(['menu', value]) }, dialog: { showErrorBox: (...args) => calls.push(['error', ...args]) } },
    'node:path': path,
    './project-root.cjs': { resolveProject: () => { calls.push(['resolve']); return {}; } },
    './launcher-client.cjs': { createLauncherClient: () => ({
      start: async () => { calls.push(['start']); return { serverStarted: true, botStarted: false, browserUrl: 'http://localhost/' }; },
      stop: async () => { calls.push(['stop']); },
    }) },
    './lifecycle.cjs': require('../lifecycle.cjs'),
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8'),
    { require: id => modules[id], __dirname: path.resolve('shell') });
  return { events, calls, windows };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('second Electron process never registers startup or cleanup', async () => {
  const f = shell(false); await flush();
  assert.equal(f.windows.length, 0);
  assert.equal(f.events.listenerCount('before-quit'), 0);
  assert.equal(f.calls.some(([kind]) => ['start', 'stop', 'resolve'].includes(kind)), false);
});

test('primary shell preserves sandbox/menu/profile and focuses on a second launch', async () => {
  const f = shell(true); await flush();
  const preferences = JSON.parse(JSON.stringify(f.windows[0].options.webPreferences));
  assert.deepEqual(preferences, { nodeIntegration: false, contextIsolation: true, sandbox: true });
  assert.ok(f.calls.some(call => call[0] === 'menu' && call[1] === null));
  assert.ok(f.calls.some(call => call[0] === 'profile' && call[2] === path.resolve('profile/desktop-app')));
  f.events.emit('second-instance');
  assert.deepEqual(f.calls.slice(-3), [['restore'], ['show'], ['focus']]);
  f.events.emit('before-quit', { preventDefault() {} }); await flush();
  assert.equal(f.calls.filter(([kind]) => kind === 'stop').length, 1);
});

test('renderer reload or crash does not trigger main-process cleanup', async () => {
  const f = shell(true); await flush();
  f.windows[0].emit('render-process-gone');
  await f.windows[0].loadURL('http://localhost/'); await flush();
  assert.equal(f.calls.filter(([kind]) => kind === 'stop').length, 0);
  f.events.emit('before-quit', { preventDefault() {} }); await flush();
});
