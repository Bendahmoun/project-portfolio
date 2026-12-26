import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomBytes, randomUUID } from 'node:crypto';
import { BridgeError, checkAncestry, checkedPath, inspectSelection, IGNORE_LINES } from './paths.js';
import { claimController } from './controller.js';
import { POWER_MODES } from './background.js';

const exec = promisify(execFile);
export const LAN_NETWORKS = ['127.0.0.0/8', '::1/128', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'];
const tag = (text, name, value) => {
  const regex = new RegExp(`<${name}>[\\s\\S]*?<\\/${name}>`, 'u');
  if (!regex.test(text)) throw new Error(`Generated engine configuration has no ${name} field.`);
  return text.replace(regex, `<${name}>${value}</${name}>`);
};

export class SyncEngine {
  constructor({ binary, home, guiPort = 8791, syncPort = 22040, listenHost = '0.0.0.0', appRoot, registry = [], localDiscovery = true }) {
    this.binary = path.resolve(binary); this.home = checkedPath(home); this.appRoot = appRoot; this.registry = registry;
    this.guiPort = guiPort; this.syncPort = syncPort; this.listenHost = listenHost; this.localDiscovery = localDiscovery;
    this.url = `http://127.0.0.1:${guiPort}`;
    this.queue = Promise.resolve(); this.child = null; this.stopping = false;
  }
  async start() {
    if (this.child) throw new BridgeError('The bridge engine is already running.', 409);
    checkAncestry(this.home, { registry: this.registry });
    fs.mkdirSync(this.home, { recursive: true });
    this.lockPath = path.join(this.home, 'bridge-controller.lock.json');
    this.lockRecord = JSON.stringify({ pid: process.pid, id: randomUUID(), startedAt: new Date().toISOString() });
    checkAncestry(this.lockPath, { registry: this.registry });
    await claimController(this.lockPath, this.lockRecord); this.ownsLock = true;
    try {
    const configPath = path.join(this.home, 'config.xml');
    if (!fs.existsSync(configPath)) {
      await exec(this.binary, ['generate', `--home=${this.home}`, '--no-port-probing'], { windowsHide: true, timeout: 30_000 });
      let xml = fs.readFileSync(configPath, 'utf8');
      xml = xml.replace(/\s*<folder\b[^>]*id="default"[^>]*>[\s\S]*?<\/folder>/gu, '');
      xml = xml.replace(/<gui\b[^>]*>[\s\S]*?<\/gui>/u, gui => tag(gui, 'address', `127.0.0.1:${this.guiPort}`));
      xml = tag(xml, 'listenAddress', `tcp://${this.listenHost}:${this.syncPort}`);
      for (const [name, value] of Object.entries({ globalAnnounceEnabled: false, localAnnounceEnabled: this.localDiscovery,
        relaysEnabled: false, natEnabled: false, crashReportingEnabled: false, startBrowser: false, urAccepted: -1, autoUpgradeIntervalH: 0 })) xml = tag(xml, name, value);
      xml = tag(xml, 'apikey', randomBytes(32).toString('hex'));
      checkAncestry(configPath, { registry: this.registry }); fs.writeFileSync(configPath, xml);
    }
    const xml = fs.readFileSync(configPath, 'utf8');
    for (const name of ['globalAnnounceEnabled','relaysEnabled','natEnabled','crashReportingEnabled']) if (!xml.includes(`<${name}>false</${name}>`)) throw new BridgeError('This engine configuration is not LAN-only. Restore its reviewed bridge configuration before starting.', 409);
    if (!xml.includes(`<address>127.0.0.1:${this.guiPort}</address>`) || !xml.includes(`<listenAddress>tcp://${this.listenHost}:${this.syncPort}</listenAddress>`)) throw new BridgeError('The engine ports differ from this bridge’s configuration.', 409);
    this.apiKey = xml.match(/<apikey>([^<]+)<\/apikey>/u)?.[1];
    if (!this.apiKey) throw new Error('Engine API key is missing.');
    let alreadyRunning = false;
    try { await this.api('/rest/system/ping'); alreadyRunning = true; } catch {}
    if (alreadyRunning) throw new BridgeError('An engine is already answering on this separate bridge’s management port. Close its owning application before starting another controller.', 409);
    const logPath = path.join(this.home, 'engine.log');
    checkAncestry(logPath, { registry: this.registry });
    const log = fs.openSync(logPath, 'a');
    this.child = spawn(this.binary, ['serve', `--home=${this.home}`, '--no-browser', '--no-restart', '--no-upgrade', '--no-port-probing'],
      { windowsHide: true, stdio: ['ignore', log, log], env: { ...process.env, STNOUPGRADE: '1' } });
    fs.closeSync(log);
    let startupError;
    this.child.once('error', error => { startupError = error; });
    this.child.once('exit', () => { this.child = null; });
    for (let i = 0; i < 150; i++) {
      if (startupError) throw startupError;
      if (!this.child) throw new Error('Engine stopped during startup. Inspect its separate engine.log.');
      try { await this.api('/rest/system/ping'); this.ready = true; return; } catch {}
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    throw new Error('The separate sync engine did not become ready.');
    } catch (error) { await this.stop(); throw error; }
  }
  async api(route, method = 'GET', body) {
    const response = await fetch(this.url + route, { method, headers: { 'X-API-Key': this.apiKey, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
    const text = await response.text();
    if (!response.ok) throw new BridgeError(`Engine refused the request (${response.status}): ${text.slice(0,200)}`, response.status >= 500 ? 502 : 400);
    if (!text) return {};
    try { return JSON.parse(text); } catch { return { text }; }
  }
  serialize(task) {
    const run = this.queue.then(task); this.queue = run.catch(() => {}); return run;
  }
  async snapshot() {
    const [status, config, connections, errors] = await Promise.all([this.api('/rest/system/status'), this.api('/rest/config'), this.api('/rest/system/connections'), this.api('/rest/system/error')]);
    const folders = await Promise.all(config.folders.map(async folder => {
      let progress;
      try { progress = await this.api(`/rest/db/status?folder=${encodeURIComponent(folder.id)}`); }
      catch (error) { progress = { state: 'error', error: error.message }; }
      const peers = folder.devices.map(item => item.deviceID).filter(id => id !== status.myID);
      const completions = await Promise.all(peers.filter(id => connections.connections?.[id]?.connected).map(async device => {
        try { return await this.api(`/rest/db/completion?folder=${encodeURIComponent(folder.id)}&device=${encodeURIComponent(device)}`); }
        catch { return { completion: null }; }
      }));
      return { id: folder.id, label: folder.label, path: folder.path, type: folder.type, paused: folder.paused,
        peers, state: folder.paused ? 'paused' : progress.state, localFiles: progress.localFiles ?? 0,
        localBytes: progress.localBytes ?? 0, pendingFiles: (progress.needFiles ?? 0) + completions.reduce((sum,item)=>sum+(item.needItems??0),0),
        completionKnown: completions.every(item=>typeof item.completion==='number'), errors: progress.pullErrors ?? 0,
        connectedPeers: peers.filter(id => connections.connections?.[id]?.connected).length, error: progress.error || progress.invalid || progress.watchError || progress.errorString || null };
    }));
    const peers = config.devices.filter(device => device.deviceID !== status.myID).map(device => ({ id: device.deviceID, name: device.name,
      connected: Boolean(connections.connections?.[device.deviceID]?.connected), paused: device.paused }));
    return { deviceId: status.myID, folders, peers, errors: errors.errors ?? [], lanOnly: !config.options.globalAnnounceEnabled && !config.options.relaysEnabled && !config.options.natEnabled,
      engineVersion: '2.1.6', ready: true };
  }
  async addDevice({ id, name }) {
    return this.serialize(async () => {
      const normalized = String(id ?? '').trim().toUpperCase();
      const valid = await this.api('/rest/svc/deviceid?id=' + encodeURIComponent(normalized));
      if (valid.error || !valid.id) throw new BridgeError('Enter a valid Android Syncthing Device ID.');
      const status = await this.api('/rest/system/status');
      if (valid.id === status.myID) throw new BridgeError('That is this PC’s ID. Enter the phone’s ID.');
      const label = String(name ?? 'My Android').trim();
      if (!label || label.length > 80) throw new BridgeError('Use a device name of 1–80 characters.');
      const existing = await this.api('/rest/config/devices');
      if (existing.some(device => device.deviceID === valid.id)) throw new BridgeError('This device is already paired on the PC.', 409);
      const defaults = await this.api('/rest/config/defaults/device');
      await this.api('/rest/config/devices', 'POST', { ...defaults, deviceID: valid.id, name: label, addresses: ['dynamic'], allowedNetworks: LAN_NETWORKS,
        autoAcceptFolders: false, introducer: false, paused: false });
      return { id: valid.id, name: label };
    });
  }
  async removeDevice({ id, acknowledge = false }) {
    return this.serialize(async () => {
      if (acknowledge !== true) throw new BridgeError('Confirm that this device should lose access.', 403);
      const config = await this.api('/rest/config');
      const status = await this.api('/rest/system/status');
      if (id === status.myID || !config.devices.some(device => device.deviceID === id)) throw new BridgeError('Choose an existing paired device.');
      config.devices = config.devices.filter(device => device.deviceID !== id);
      config.folders = config.folders.map(folder => ({ ...folder, devices: folder.devices.filter(device => device.deviceID !== id) }));
      await this.api('/rest/config', 'PUT', config);
      return { removed: true };
    });
  }
  inspect(value) { return inspectSelection(value, { appRoot: this.appRoot, protectedRoots: [this.home], registry: this.registry }); }
  async addFolder({ path: selected, label, type = 'sendreceive', deviceIds = [], acknowledge = false, acknowledgeExistingSync = false }) {
    return this.serialize(async () => {
      if (!acknowledge) throw new BridgeError('Confirm that changes and deletions will sync in the chosen direction.');
      if (!['sendreceive','sendonly','receiveonly'].includes(type)) throw new BridgeError('Choose a supported synchronization direction.');
      const reviewed = this.inspect(selected);
      if (reviewed.existingSync && !acknowledgeExistingSync) throw new BridgeError('Review the existing OneDrive sync and acknowledge it before registering this folder.');
      const name = String(label ?? path.basename(reviewed.path)).trim();
      if (!name || name.length > 100) throw new BridgeError('Use a folder label of 1–100 characters.');
      const config = await this.api('/rest/config');
      if (config.folders.some(folder => {
        const a = path.resolve(folder.path).toLowerCase(), b = reviewed.path.toLowerCase();
        return a === b || a.startsWith(b + path.sep) || b.startsWith(a + path.sep);
      })) throw new BridgeError('This selection overlaps another folder already managed by the bridge.');
      if (!Array.isArray(deviceIds) || deviceIds.some(id => !config.devices.some(device => device.deviceID === id))) throw new BridgeError('Select existing paired devices.');
      const id = 'bridge-' + randomUUID().slice(0,8);
      const defaults = await this.api('/rest/config/defaults/folder');
      const ignorePath = path.join(reviewed.path, '.stignore');
      // Create exclusions before activation; no initial unsafe scan or sharing window.
      checkAncestry(ignorePath, { registry: this.registry });
      fs.writeFileSync(ignorePath, IGNORE_LINES.join('\n') + '\n', { flag: 'wx' });
      await this.api('/rest/config/folders', 'POST', { ...defaults, id, label: name, path: reviewed.path, type,
        devices: [...new Set(deviceIds)].map(deviceID => ({ deviceID })), paused: false,
        fsWatcherEnabled: true, ...POWER_MODES[this.powerMode ?? 'balanced'], maxConflicts: 10, junctionsAsDirs: false,
        versioning: { type: 'simple', params: { keep: '10', cleanoutDays: '30' }, cleanupIntervalS: 3600 } });
      return { id, label: name, path: reviewed.path };
    });
  }
  async changeFolder({ id, paused, deviceIds }) {
    return this.serialize(async () => {
      const current = await this.api('/rest/config/folders/' + encodeURIComponent(id));
      checkAncestry(current.path, { registry: this.registry });
      const patch = {};
      if (paused !== undefined) { if (typeof paused !== 'boolean') throw new BridgeError('paused must be true or false.'); patch.paused = paused; }
      if (deviceIds !== undefined) {
        const devices = await this.api('/rest/config/devices');
        if (!Array.isArray(deviceIds) || deviceIds.some(value => !devices.some(device => device.deviceID === value))) throw new BridgeError('Select existing paired devices.');
        patch.devices = [...new Set(deviceIds)].map(deviceID => ({ deviceID }));
      }
      await this.api('/rest/config/folders/' + encodeURIComponent(id), 'PATCH', patch);
      return { updated: true };
    });
  }
  async stop() {
    if (this.stopping) return; this.stopping = true;
    const child = this.child;
    if (child && this.ownsLock) {
      try { await this.api('/rest/system/shutdown', 'POST'); } catch {}
      for (let i = 0; i < 30 && this.child; i++) await new Promise(resolve => setTimeout(resolve, 100));
      if (this.child === child) child.kill();
    }
    if (this.ownsLock && fs.existsSync(this.lockPath) && fs.readFileSync(this.lockPath, 'utf8') === this.lockRecord) {
      checkAncestry(this.lockPath, { registry: this.registry }); fs.unlinkSync(this.lockPath);
    }
    this.ownsLock = false;
    this.ready = false; this.stopping = false;
  }
}
