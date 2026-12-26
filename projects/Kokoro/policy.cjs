const path = require('node:path');
const READS = new Set(['overview','notes','note','source','search','connections','backups','proposals','proposal']);
const WRITES = new Set(['save-note','edit-note','import-preview','import-files','review-proposal','create-backup']);
function allowedOperation(op) { return READS.has(op) || WRITES.has(op); }
function trustedSender(event, win, entry) {
  return !!win && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame && event.senderFrame.url === entry;
}
function allowedNetwork(url, origin) {
  try { const u = new URL(url); return u.origin === origin && !u.username && !u.password; } catch { return false; }
}
function assetPath(url, origin, root) {
  const u = new URL(url); if (!allowedNetwork(url, origin)) return null;
  const files = {'/kokoro/':'index.html','/kokoro/index.html':'index.html','/kokoro/renderer.js':'renderer.js','/kokoro/style.css':'style.css','/kokoro/symbol.svg':'symbol.svg'};
  files['/kokoro/solar/graph.js']='solar/graph.js';files['/kokoro/solar/graph.css']='solar/graph.css';
  return files[u.pathname] ? path.join(root, files[u.pathname]) : null;
}
module.exports = {allowedOperation, trustedSender, allowedNetwork, assetPath};
