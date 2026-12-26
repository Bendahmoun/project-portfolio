import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BridgeError, checkAncestry } from './paths.js';

const exec = promisify(execFile);
const runKey = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const vbsString = value => '"' + String(value).replaceAll('"', '""') + '"';
export const POWER_MODES = {
  balanced: { fsWatcherDelayS: 5, rescanIntervalS: 3600 },
  quiet: { fsWatcherDelayS: 10, rescanIntervalS: 21600 },
};
export class BackgroundSettings {
  constructor({ engine, root, basePort, syncPort, listenHost, sealRegistry, localDiscovery = true }) {
    this.engine = engine; this.root = root;
    this.file = path.join(engine.home, 'musubi-settings.json');
    this.launcher = path.join(engine.home, 'musubi-at-login.vbs');
    this.entry = 'Musubi-' + createHash('sha256').update(engine.home.toLowerCase()).digest('hex').slice(0,12);
    this.wscript = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'wscript.exe');
    this.command = `"${this.wscript}" //B //Nologo "${this.launcher}"`;
    this.environment = { BRIDGE_PORT: basePort, BRIDGE_SYNC_PORT: syncPort, BRIDGE_SYNC_HOST: listenHost,
      BRIDGE_MOBILE_PORT: process.env.BRIDGE_MOBILE_PORT ?? 22041, BRIDGE_ENGINE_HOME: engine.home, BRIDGE_SEAL_REGISTRY: sealRegistry ?? '', BRIDGE_LOCAL_DISCOVERY: String(localDiscovery) };
  }
  load() {
    checkAncestry(this.file, { registry: this.engine.registry });
    if (!fs.existsSync(this.file)) return { powerMode: 'balanced' };
    const value = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    if (typeof value?.powerMode !== 'string' || !Object.hasOwn(POWER_MODES,value.powerMode)) throw new BridgeError('Musubi settings need inspection before they can be changed.', 409);
    return { powerMode: value.powerMode };
  }
  async registeredCommand() {
    if (process.platform !== 'win32') return null;
    try { const { stdout } = await exec('reg.exe', ['query', runKey, '/v', this.entry], { windowsHide: true, timeout: 10000 }); return stdout.match(/REG_SZ\s+([^\r\n]+)/u)?.[1] ?? null; }
    catch (error) { if (error.code === 1) return null; throw error; }
  }
  async snapshot() {
    const current = await this.registeredCommand();
    return { ...this.load(), startupSupported: process.platform === 'win32' && fs.existsSync(this.wscript),
      startAtLogin: current === this.command, startupConflict: current !== null && current !== this.command };
  }
  async set({ powerMode, startAtLogin, consent = false }) {
    return this.engine.serialize(async () => {
      if (powerMode !== undefined && (typeof powerMode !== 'string' || !Object.hasOwn(POWER_MODES,powerMode))) throw new BridgeError('Choose Balanced or Quiet.');
      if (startAtLogin !== undefined && typeof startAtLogin !== 'boolean') throw new BridgeError('Startup must be enabled or disabled.');
      const before = await this.snapshot();
      if (startAtLogin && !before.startAtLogin && consent !== true) throw new BridgeError('Allow Musubi to start at Windows sign-in before enabling this setting.', 403);
      if (startAtLogin !== undefined && !before.startupSupported) throw new BridgeError('Windows Script Host is unavailable; start Musubi manually on this PC.');
      if (startAtLogin !== undefined && before.startupConflict) throw new BridgeError('This startup entry was changed outside Musubi. Inspect it before changing it.', 409);
      checkAncestry(this.launcher, { registry: this.engine.registry });
      if (startAtLogin === true) {
        if (this.command.length > 260) throw new BridgeError('Install Musubi in a shorter C: path to enable Windows startup.');
        const command = process.env.MUSUBI_DESKTOP === 'true'
          ? `"${process.execPath}" --background`
          : `"${process.execPath}" "${path.join(this.root, 'server.js')}"`;
        const lines = ['Option Explicit', 'Dim shell', 'Set shell = CreateObject("WScript.Shell")', `shell.CurrentDirectory = ${vbsString(this.root)}`,
          ...Object.entries(this.environment).map(([key,value]) => `shell.Environment("Process")(${vbsString(key)}) = ${vbsString(value)}`),
          `shell.Run ${vbsString(command)}, 0, False`];
        fs.writeFileSync(this.launcher, '\uFEFF' + lines.join('\r\n') + '\r\n', 'utf16le');
        if (!before.startAtLogin) await exec('reg.exe', ['add', runKey, '/v', this.entry, '/t', 'REG_SZ', '/d', this.command, '/f'], { windowsHide: true, timeout: 10000 });
      } else if (startAtLogin === false && before.startAtLogin) {
        // Only remove this installation's exact, still-owned registry value.
        if (await this.registeredCommand() !== this.command) throw new BridgeError('Startup changed during review.', 409);
        await exec('reg.exe', ['delete', runKey, '/v', this.entry, '/f'], { windowsHide: true, timeout: 10000 });
      }
      const chosen = powerMode ?? before.powerMode;
      if (powerMode !== undefined) {
        const folders = await this.engine.api('/rest/config/folders');
        for (const folder of folders) await this.engine.api('/rest/config/folders/' + encodeURIComponent(folder.id), 'PATCH', { fsWatcherEnabled: true, ...POWER_MODES[chosen] });
      }
      checkAncestry(this.file, { registry: this.engine.registry });
      fs.writeFileSync(this.file, JSON.stringify({ powerMode: chosen }, null, 2) + '\n');
      this.engine.powerMode = chosen;
      return this.snapshot();
    });
  }
}
