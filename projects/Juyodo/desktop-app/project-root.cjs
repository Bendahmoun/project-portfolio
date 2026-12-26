const fs = require('node:fs');
const path = require('node:path');

const REQUIRED_FILES = Object.freeze([
  'tools/windows/AyoubOS.Launcher.psm1',
  'tools/windows/Start-AyoubOS.ps1',
  'tools/windows/Stop-AyoubOS.ps1',
  'server/src/server.js',
  'server/src/config.js',
  'dashboard/index.html',
]);

function parseLocator(text) {
  let data;
  try { data = JSON.parse(text.replace(/^\uFEFF/, '')); } catch {
    throw Error('Emma project locator is not valid JSON. Repair emma-project.json beside Emma.exe.');
  }
  if (!data || Array.isArray(data) || data.schemaVersion !== 1 ||
      typeof data.projectRoot !== 'string' || !data.projectRoot.trim() ||
      data.projectRoot.includes('\0') ||
      /^[a-z]:(?:$|[^\\/])/i.test(data.projectRoot) || // Drive-relative paths depend on per-drive cwd.
      Object.keys(data).some(key => !['schemaVersion', 'projectRoot'].includes(key))) {
    throw Error('Emma project locator must contain only schemaVersion: 1 and a non-empty projectRoot.');
  }
  return data;
}

function validateProject(candidate) {
  let root;
  try { root = fs.realpathSync(candidate); } catch {
    throw Error('The configured Emma project folder is unavailable. Repair the project locator; no fallback was used.');
  }
  if (/^Ayoub-OS-(?:Clean-Baseline|Stable)-/i.test(path.basename(root))) {
    throw Error('A frozen baseline cannot be used as the live Emma project. Select the live project instead.');
  }
  for (const relative of REQUIRED_FILES) {
    const file = path.join(root, relative);
    let actual;
    try {
      if (!fs.statSync(file).isFile()) throw Error('not a file');
      actual = fs.realpathSync(file);
    } catch { throw Error(`Emma project marker is missing: ${relative}. Nothing was started.`); }
    const distance = path.relative(root, actual);
    if (distance === '..' || distance.startsWith('..' + path.sep) || path.isAbsolute(distance)) {
      throw Error(`Emma project marker points outside the selected root: ${relative}.`);
    }
  }
  return {
    projectRoot: root,
    startScript: path.join(root, 'tools/windows/Start-AyoubOS.ps1'),
    stopScript: path.join(root, 'tools/windows/Stop-AyoubOS.ps1'),
  };
}

function resolveProject({ isPackaged, executablePath, shellDirectory }) {
  let candidate;
  if (isPackaged) {
    if (!path.isAbsolute(executablePath || '')) throw Error('Emma executable path must be absolute.');
    const locator = path.join(path.dirname(executablePath), 'emma-project.json');
    let text;
    try {
      const stat = fs.lstatSync(locator);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 8192) throw Error('invalid file');
      text = fs.readFileSync(locator, 'utf8');
    } catch {
      throw Error('Emma needs a readable emma-project.json beside Emma.exe. No project was selected or started.');
    }
    candidate = path.resolve(path.dirname(locator), parseLocator(text).projectRoot);
  } else {
    if (!path.isAbsolute(shellDirectory || '')) throw Error('Emma development directory must be absolute.');
    candidate = path.resolve(shellDirectory, '..');
  }
  return validateProject(candidate);
}

module.exports = { REQUIRED_FILES, parseLocator, validateProject, resolveProject };
