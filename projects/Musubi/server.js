import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SyncEngine } from './src/engine.js';
import { createDashboard } from './src/http.js';
import { checkAncestry } from './src/paths.js';
import { BackgroundSettings } from './src/background.js';
import { MobileBridge } from './src/mobile-bridge.js';

const root = path.dirname(fileURLToPath(import.meta.url));
export async function startBridge({ onShutdown = () => process.exit(0) } = {}) {
const basePort = Number(process.env.BRIDGE_PORT ?? 8790);
if (!Number.isInteger(basePort) || basePort < 1024 || basePort > 65533) throw new Error('Choose BRIDGE_PORT from 1024 through 65533.');
const syncPort = Number(process.env.BRIDGE_SYNC_PORT ?? 22040);
if (!Number.isInteger(syncPort) || syncPort < 1024 || syncPort > 65535) throw new Error('Choose BRIDGE_SYNC_PORT from 1024 through 65535.');
const registry = process.env.BRIDGE_SEAL_REGISTRY ? JSON.parse(fs.readFileSync(process.env.BRIDGE_SEAL_REGISTRY, 'utf8')).Seals : [];
const localDiscovery = process.env.BRIDGE_LOCAL_DISCOVERY !== 'false';
const listenHost = process.env.BRIDGE_SYNC_HOST ?? '0.0.0.0';
if (!['0.0.0.0','127.0.0.1'].includes(listenHost)) throw new Error('BRIDGE_SYNC_HOST must be 0.0.0.0 or 127.0.0.1.');
const engine = new SyncEngine({ binary: path.join(root, 'vendor/syncthing-windows-amd64-v2.1.6/syncthing.exe'),
  home: process.env.BRIDGE_ENGINE_HOME ?? path.join(root, 'private-state/engine'), guiPort: basePort + 1, syncPort, listenHost, appRoot: root, registry, localDiscovery });
const settings = new BackgroundSettings({ engine, root, basePort, syncPort, listenHost, sealRegistry: process.env.BRIDGE_SEAL_REGISTRY, localDiscovery });
engine.powerMode = settings.load().powerMode;
const mobilePort = Number(process.env.BRIDGE_MOBILE_PORT ?? 22041);
if (!Number.isInteger(mobilePort) || mobilePort < 1024 || mobilePort > 65535 || [basePort,basePort+1,syncPort].includes(mobilePort)) throw new Error('Choose a separate valid phone port.');
const mobile = new MobileBridge({ home: engine.home, engine, registry, port: mobilePort, host: listenHost });
const dashboard = createDashboard(engine, path.join(root, 'public'), () => stop().then(onShutdown), settings, mobile);
let closing = false;
const stop = async () => {
  if (closing) return; closing = true;
  dashboard.close(); dashboard.closeAllConnections(); await mobile.stop(); await engine.stop();
};
try {
  checkAncestry(root, { registry });
  await engine.start();
  try { await mobile.start(); } catch (error) { mobile.startError = error.message; }
  await new Promise((resolve, reject) => {
    dashboard.once('error', reject);
    dashboard.listen(basePort, '127.0.0.1', resolve);
  });
  return { stop, engine, settings, mobile, dashboard, url: 'http://127.0.0.1:' + basePort };
} catch (error) { await stop(); throw error; }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const bridge = await startBridge();
    console.log('Musubi: ' + bridge.url);
    console.log('Separate LAN-only sync engine started. Use Stop Musubi for a clean shutdown.');
    for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => bridge.stop().then(() => process.exit(0)));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
