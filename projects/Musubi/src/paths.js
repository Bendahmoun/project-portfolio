import fs from 'node:fs';
import path from 'node:path';

export class BridgeError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
const reserved = /^(?:second[ -]?brain|Ayoub-OS|\.codex|\.aws|\.ssh|\.ollama|AppData|Windows|Program Files(?: \(x86\))?)$/iu;
export function checkedPath(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || value.includes('\0')) throw new BridgeError('Choose an absolute folder path.');
  const absolute = path.resolve(value);
  if (process.platform === 'win32' && path.parse(absolute).root.toUpperCase() !== 'C:\\') throw new BridgeError('Choose a folder on C:.');
  if (absolute.split(/[\\/]/u).some(part => reserved.test(part))) throw new BridgeError('This project, system, or credential folder is outside the bridge’s scope.', 403);
  return absolute;
}
export function checkAncestry(value, { registry = [], write = true } = {}) {
  const absolute = path.resolve(value);
  let cursor = absolute;
  while (cursor) {
    if (fs.existsSync(cursor)) {
      const stat = fs.lstatSync(cursor);
      if (stat.isSymbolicLink() || fs.realpathSync(cursor).toLowerCase() !== path.resolve(cursor).toLowerCase()) throw new BridgeError('Linked or redirected paths are not supported.', 403);
      if (stat.isFile() && stat.nlink !== 1) throw new BridgeError('Hard-linked files are not supported.', 403);
      if (write && stat.isDirectory()) {
        const seal = path.join(cursor, '.AI-SEALED.json');
        if (fs.existsSync(seal) && String(JSON.parse(fs.readFileSync(seal, 'utf8')).state).toUpperCase() === 'SEALED') throw new BridgeError('This folder or an ancestor is sealed.', 403);
      }
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  if (write) for (const item of registry) {
    if (String(item.State ?? item.state).toUpperCase() !== 'SEALED') continue;
    const sealed = path.resolve(item.Path ?? item.path).toLowerCase();
    const target = absolute.toLowerCase();
    if (sealed === target || sealed.startsWith(target + path.sep) || (item.Scope !== 'ExactFile' && target.startsWith(sealed + path.sep))) throw new BridgeError('This selection overlaps a registered sealed item.', 403);
  }
  return absolute;
}
export const IGNORE_LINES = [
  '// Phone-PC Bridge defaults: private state and volatile app files stay local.',
  '(?i).git', '(?i).obsidian', '(?i).trash', '(?i).codex', '(?i).aws', '(?i).ssh',
  '(?i)node_modules', '(?i).env', '(?i).env.*', '(?i)*.sqlite', '(?i)*.sqlite-*', '(?i)*.sqlite3',
  '(?i)*.jks', '(?i)*.keystore', '(?i)*.db', '(?i)*.db-*', '(?i)*.pem', '(?i)*.key', '(?i)*.pfx', '(?i)*.p12',
  '(?i).AI-SEALED.json', '(?i)AI-GOVERNANCE.json', '(?i)AI-WORK-LOG.md',
  '(?i)Second Brain', '(?i)Second-Brain', '(?i)SecondBrain', '(?i)Ayoub-OS',
];
const skipDirectory = /^(?:\.git|\.obsidian|\.trash|\.codex|\.aws|\.ssh|node_modules|\.stversions|\.stfolder)$/iu;

export function inspectSelection(value, { appRoot, protectedRoots = [], registry = [] } = {}) {
  const root = checkedPath(value);
  if (root === path.parse(root).root || /^C:\\Users(?:\\[^\\]+)?$/iu.test(root)
      || ['Documents','Downloads','Desktop'].includes(path.basename(root))) throw new BridgeError('Choose a specific folder, rather than a whole drive or profile.');
  for (const protectedRoot of [...protectedRoots, ...(appRoot ? [appRoot] : [])]) {
    const app = path.resolve(protectedRoot).toLowerCase(); const selected = root.toLowerCase();
    if (app === selected || app.startsWith(selected + path.sep) || selected.startsWith(app + path.sep)) throw new BridgeError('The bridge’s code, identity and private state cannot be synchronized.', 403);
  }
  checkAncestry(root, { registry });
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new BridgeError('Choose an existing folder. The bridge will preserve its location.');
  if (fs.existsSync(path.join(root, '.stfolder')) || fs.existsSync(path.join(root, '.stignore'))) throw new BridgeError('This folder already has Syncthing metadata. Use its existing setup or select a fresh folder.');
  let count = 0; let files = 0; let bytes = 0;
  const scan = (directory, depth = 0) => {
    if (depth > 20) throw new BridgeError('Folder nesting is too deep. Choose a smaller selection.');
    checkAncestry(directory, { registry });
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (++count > 10_000) throw new BridgeError('Initial review is limited to 10,000 entries. Choose a smaller folder.');
      const file = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new BridgeError('This folder contains a linked item. Choose a folder without links.', 403);
      if (reserved.test(entry.name) || /(?:^|[-_])(?:SEAL|SEALED|FINAL-MANIFEST)(?:[-_.]|$)/iu.test(entry.name)) throw new BridgeError('This selection contains a reserved project or frozen-release record.', 403);
      if (entry.name === '.AI-SEALED.json') {
        const marker = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (String(marker.state).toUpperCase() === 'SEALED') throw new BridgeError('This selection contains a sealed folder.', 403);
      }
      if (entry.isDirectory()) { if (!skipDirectory.test(entry.name)) scan(file, depth + 1); }
      else if (entry.isFile()) {
        const stat = fs.statSync(file);
        if (stat.nlink !== 1) throw new BridgeError('This selection contains a hard-linked file.', 403);
        if (/\.(?:md|txt|json|js|ts|ps1|py|html|css|ya?ml)$/iu.test(entry.name)) {
          const descriptor = fs.openSync(file, 'r');
          try { const buffer = Buffer.alloc(8192); const length = fs.readSync(descriptor, buffer, 0, buffer.length, 0);
            if (/AI-SEAL:\s*SEALED/iu.test(buffer.subarray(0,length).toString('utf8'))) throw new BridgeError('This selection contains a sealed file.', 403);
          } finally { fs.closeSync(descriptor); }
        }
        files++; bytes += stat.size;
      }
    }
  };
  scan(root);
  return { path: root, files, bytes, existingSync: /[\\/]OneDrive(?:[\\/]|$)/iu.test(root),
    warning: /[\\/]OneDrive(?:[\\/]|$)/iu.test(root) ? 'This folder is under OneDrive. Review the existing sync setup before enabling a second writer.' : null };
}
