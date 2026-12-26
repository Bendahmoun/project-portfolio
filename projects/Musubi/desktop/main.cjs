const { app, BrowserWindow, Menu, Tray, nativeImage, session, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
function argument(name) {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error('Missing value for ' + name);
  return value;
}

// The window is an isolated local view. Files and engine control stay in main.
const root = path.resolve(__dirname, '..');
const home = argument('--engine-home') ?? process.env.BRIDGE_ENGINE_HOME ?? path.join(app.getPath('home'), 'Musubi', 'private-state', 'engine');
if (argument('--seal-registry')) process.env.BRIDGE_SEAL_REGISTRY = argument('--seal-registry');
process.env.BRIDGE_ENGINE_HOME = home;
process.env.MUSUBI_DESKTOP = 'true';
const background = process.argv.includes('--background');
const testMode = process.argv.includes('--desktop-smoke');
const icon = nativeImage.createFromPath(path.join(__dirname, 'knot.png'));
let bridge, window, tray, quitting = false, quitStarted = false;
const androidRelease = 'https://github.com/researchxxl/syncthing-android/releases/tag/v2.1.6.0';

async function showWindow() {
  if (quitting || !bridge) return;
  if (window && !window.isDestroyed()) { window.show(); window.restore(); window.focus(); return; }
  const controls = session.fromPartition('musubi-controls');
  controls.setPermissionRequestHandler((contents, permission, callback) => {
    callback(contents === window?.webContents && contents.getURL() === bridge.url + '/' && permission === 'clipboard-sanitized-write');
  });
  controls.setPermissionCheckHandler((contents, permission, origin) =>
    contents === window?.webContents && origin === bridge.url && permission === 'clipboard-sanitized-write');
  controls.removeAllListeners('will-download');
  controls.on('will-download', event => event.preventDefault());
  controls.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !details.url.startsWith(bridge.url + '/') });
  });
  window = new BrowserWindow({ width: 1120, height: 820, minWidth: 520, minHeight: 580,
    title: 'Musubi 結び', backgroundColor: '#f5f2f8', icon, show: false,
    webPreferences: { partition: 'musubi-controls', preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, devTools: testMode, backgroundThrottling: !testMode },
  });
  window.removeMenu();
  window.webContents.on('will-navigate', (event, url) => { if (url !== bridge.url + '/') event.preventDefault(); });
  window.webContents.on('will-redirect', event => event.preventDefault());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url === androidRelease && !testMode) void shell.openExternal(androidRelease);
    return { action: 'deny' };
  });
  window.webContents.on('will-attach-webview', event => event.preventDefault());
  // Closing destroys the renderer and releases its memory; the tray owns sync.
  window.on('closed', () => { window = null; });
  await window.loadURL(bridge.url + '/');
  if (!testMode) window.show();
}

async function quit() {
  if (quitStarted) return;
  quitStarted = true; quitting = true;
  try { if (bridge) await bridge.stop(); }
  catch (error) { console.error('Musubi shutdown:', error.message); }
  finally { tray?.destroy(); window?.destroy(); app.quit(); }
}
app.on('window-all-closed', () => {});
app.on('before-quit', event => { if (!quitting) { event.preventDefault(); void quit(); } });
app.on('second-instance', () => { void showWindow(); });
app.on('activate', () => { void showWindow(); });

async function smoke() {
  const { token } = await fetch(bridge.url + '/api/bootstrap').then(r => r.json());
  const status = await fetch(bridge.url + '/api/status', { headers: { 'X-Bridge-Token': token } }).then(r => r.json());
  const waitFor = async predicate => { for (let n = 0; n < 100; n++) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 100)); } throw new Error('Desktop smoke timed out'); };
  await showWindow();
  window.showInactive();
  await waitFor(() => window.webContents.executeJavaScript("document.querySelector('#connection').textContent.includes('ready')"));
  const prefs = window.webContents.getLastWebPreferences();
  const page = await window.webContents.executeJavaScript("({title:document.title,folderPicker:typeof window.musubiDesktop.chooseFolder,require:typeof require,process:typeof process,overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth})");
  const showDialog = dialog.showOpenDialog;
  let folderPickerCancelled;
  try {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
    folderPickerCancelled = await window.webContents.executeJavaScript('window.musubiDesktop.chooseFolder()') === null;
  } finally { dialog.showOpenDialog = showDialog; }
  await window.webContents.executeJavaScript("window.open('https://example.com/')");
  const externalWindowBlocked = BrowserWindow.getAllWindows().length === 1;
  const screenshot = await window.webContents.capturePage();
  fs.writeFileSync(path.join(home, 'desktop-smoke.png'), screenshot.toPNG());
  await window.webContents.executeJavaScript("document.querySelector('#open-mobile').click()");
  await waitFor(() => window.webContents.executeJavaScript("document.querySelector('#mobile-health').textContent.includes('Phone connection')"));
  await window.webContents.executeJavaScript("document.querySelector('#mobile-enabled').checked=true;document.querySelector('#mobile-config').requestSubmit(document.querySelector('#mobile-config button[type=submit]'))");
  await waitFor(() => window.webContents.executeJavaScript("document.querySelector('#mobile-feedback').textContent.includes('Allow encrypted')"));
  const phoneConsentEnforced = !bridge.mobile.server;
  await window.webContents.executeJavaScript("document.querySelector('#mobile-consent').checked=true;document.querySelector('#mobile-config').requestSubmit(document.querySelector('#mobile-config button[type=submit]'))");
  await waitFor(() => Boolean(bridge.mobile.server));
  await waitFor(() => window.webContents.executeJavaScript("document.querySelector('#mobile-feedback').textContent.includes('Phone permission saved') && document.querySelector('#mobile-health').textContent.includes('enabled')"));
  await waitFor(() => window.webContents.executeJavaScript("!document.querySelector('#mobile-create-pair').disabled"));
  await window.webContents.executeJavaScript("document.querySelector('#mobile-pair-consent').checked=true;document.querySelector('#mobile-create-pair').click()");
  await waitFor(() => window.webContents.executeJavaScript("document.querySelector('#mobile-pair-link').value.startsWith('musubi://pair?')"));
  const pairLink = await window.webContents.executeJavaScript("document.querySelector('#mobile-pair-link').value");
  const qrData = await window.webContents.executeJavaScript("document.querySelector('#mobile-qr').toDataURL('image/png')");
  fs.writeFileSync(path.join(home,'desktop-qr.png'),Buffer.from(qrData.split(',')[1],'base64'));
  fs.writeFileSync(path.join(home,'desktop-qr-link.txt'),pairLink);
  await window.webContents.executeJavaScript("document.querySelector('#mobile-qr').scrollIntoView({block:'center'})");
  await new Promise(resolve => setTimeout(resolve, 300));
  fs.writeFileSync(path.join(home,'desktop-phone.png'),(await window.webContents.capturePage()).toPNG());
  const phoneDialogFits = await window.webContents.executeJavaScript("document.querySelector('#mobile-dialog').scrollWidth<=document.querySelector('#mobile-dialog').clientWidth");
  window.setSize(520,820);
  await new Promise(resolve=>setTimeout(resolve,300));
  const narrowPhoneDialogFits = await window.webContents.executeJavaScript("document.querySelector('#mobile-dialog').scrollWidth<=document.querySelector('#mobile-dialog').clientWidth && document.documentElement.scrollWidth<=document.documentElement.clientWidth");
  fs.writeFileSync(path.join(home,'desktop-phone-narrow.png'),(await window.webContents.capturePage()).toPNG());
  await bridge.mobile.configure({enabled:false});
  await window.webContents.executeJavaScript("document.querySelector('#mobile-dialog').close()");
  window.close();
  await new Promise(resolve => setTimeout(resolve, 250));
  const hidden = BrowserWindow.getAllWindows().length === 0;
  const alive = await fetch(bridge.url + '/api/status', { headers: { 'X-Bridge-Token': token } }).then(r => r.json());
  await showWindow();
  await waitFor(() => window.webContents.executeJavaScript("document.querySelector('#connection').textContent.includes('ready')"));
  const reopened = !window.isDestroyed();
  const result = { electron: process.versions.electron, node: process.versions.node, ready: status.ready, emptyFolders: status.folders.length === 0,
    tray: !tray.isDestroyed(), sandbox: prefs.sandbox, contextIsolation: prefs.contextIsolation, nodeIntegration: prefs.nodeIntegration,
    ...page, folderPickerCancelled, externalWindowBlocked, phoneConsentEnforced, phoneQrCreated:pairLink.startsWith('musubi://pair?'),phoneDialogFits,narrowPhoneDialogFits, closedReleasesWindow: hidden, engineSurvivesClosing: alive.ready, reopened };
  if (!result.ready || !result.emptyFolders || !result.tray || !result.sandbox || !result.contextIsolation || result.nodeIntegration || page.require !== 'undefined' || page.process !== 'undefined' || page.folderPicker !== 'function' || !folderPickerCancelled || !externalWindowBlocked || !phoneConsentEnforced || !phoneDialogFits || !narrowPhoneDialogFits || page.overflow || !hidden || !alive.ready || !reopened) throw new Error('Desktop checks failed');
  fs.writeFileSync(path.join(home, 'desktop-smoke.json'), JSON.stringify(result, null, 2));
  await quit();
}

async function main() {
  const { checkAncestry } = await import('../src/paths.js');
  const registry = process.env.BRIDGE_SEAL_REGISTRY ? JSON.parse(fs.readFileSync(process.env.BRIDGE_SEAL_REGISTRY, 'utf8')).Seals : [];
  checkAncestry(home, { registry });
  const cache = path.join(path.dirname(home), 'desktop-cache');
  checkAncestry(cache, { registry });
  fs.mkdirSync(cache, { recursive: true });
  app.setPath('userData', cache);
  // Separate homes can run in isolation; one home always has one desktop owner.
  const instance = createHash('sha256').update(home.toLowerCase()).digest('hex').slice(0, 12);
  app.setName('Musubi-' + instance);
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
  await app.whenReady();
  app.setAppUserModelId('Musubi.Bridge');
  Menu.setApplicationMenu(null);
  bridge = await (await import('../server.js')).startBridge({ onShutdown: quit });
  // Retain a previously granted startup preference while adopting this app.
  if ((await bridge.settings.snapshot()).startAtLogin) await bridge.settings.set({ startAtLogin: true });
  tray = new Tray(icon);
  tray.setToolTip('Musubi 結び · Your local bridge');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Musubi', click: () => { void showWindow(); } },
    { label: 'Close window · keep syncing', click: () => { window?.close(); } },
    { type: 'separator' },
    { label: 'Quit Musubi and stop syncing', click: () => { void quit(); } },
  ]));
  tray.on('double-click', () => { void showWindow(); });
  ipcMain.handle('musubi:choose-folder', async event => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== bridge.url + '/') throw new Error('Only Musubi can choose its folder.');
    const chosen = await dialog.showOpenDialog(window, { title: 'Choose a folder to sync', properties: ['openDirectory'] });
    return chosen.canceled ? null : chosen.filePaths[0];
  });
  if (testMode) await smoke();
  else if (!background) await showWindow();
}
main().catch(async error => {
  console.error(error.stack ?? error.message);
  if (testMode) { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(path.join(home, 'desktop-smoke-error.txt'), error.stack ?? error.message); }
  else { await app.whenReady(); dialog.showErrorBox('Musubi could not start', error.message + '\n\nIf the older browser version is running, use its Stop Musubi button first, then reopen this app.'); }
  await quit();
});
