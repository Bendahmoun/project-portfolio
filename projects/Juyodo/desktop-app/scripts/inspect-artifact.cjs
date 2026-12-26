const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { shellFiles, runtimeFiles } = require('../packaging-policy.cjs');
const { parseLocator } = require('../project-root.cjs');

function assertSafeName(name) {
  const parts = name.replaceAll('\\', '/').toLowerCase().split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || p.startsWith('.env') ||
      /^(?:books|data|logs?|runtime|models|upgrade-backups|backups?|tests?|coverage|node_modules|server|discord-bot|\.git|dist|out)$/.test(p) ||
      /(?:baseline|private[-_]?config|secrets?|tokens?)/.test(p)) ||
      /(?:\.(?:sqlite\d*|db|pdf|log|pid|zip|bak)|-wal|-shm|-journal)(?:$|[./])/.test(name.toLowerCase())) {
    throw Error(`Forbidden artifact path: ${name}`);
  }
}

function assertNoSecrets(bytes, name) {
  const text = bytes.toString('utf8');
  const patterns = [
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    /\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{24,}|mfa\.[A-Za-z0-9_-]{30,})\b/,
    /\b[A-Za-z\d_-]{24,30}\.[A-Za-z\d_-]{6}\.[A-Za-z\d_-]{27,110}\b/,
    /(?:DISCORD_TOKEN|MOBILE_API_TOKEN|OPENAI_API_KEY|api[_-]?key|client[_-]?secret)\s*["']?\s*[:=]\s*["']?[A-Za-z0-9_-]{16,}/i,
  ];
  if (patterns.some(pattern => pattern.test(text))) {
    throw Error(`Possible credential material in ${name}; values are deliberately not printed.`);
  }
}

function walk(directory, prefix = '') {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const relative = prefix + entry.name;
    assertSafeName(relative);
    if (entry.isSymbolicLink()) throw Error(`Artifact links are not allowed: ${relative}`);
    if (entry.isDirectory()) {
      if (!['resources', 'locales'].includes(relative)) throw Error(`Unexpected artifact directory: ${relative}`);
      files.push(...walk(path.join(directory, entry.name), relative + '/'));
    } else if (entry.isFile()) files.push(relative);
    else throw Error(`Unexpected artifact entry: ${relative}`);
  }
  return files.sort();
}

function sha256(bytes) { return createHash('sha256').update(bytes).digest('hex'); }

function assertReplaceableOutput(directory) {
  const files = walk(directory);
  for (const relative of files) {
    if (!runtimeFiles.includes(relative) && !/^locales\/[a-zA-Z0-9_-]+\.pak$/.test(relative)) {
      throw Error(`Unexpected artifact file: ${relative}`);
    }
  }
  return files;
}

function assertSourceSafe(sourceDirectory = path.resolve(__dirname, '..')) {
  for (const relative of shellFiles) {
    const file = path.join(sourceDirectory, relative);
    const actual = fs.realpathSync(file);
    const distance = path.relative(fs.realpathSync(sourceDirectory), actual);
    if (path.isAbsolute(distance) || distance === '..' || distance.startsWith('..' + path.sep)) {
      throw Error(`Shell source points outside desktop-app: ${relative}`);
    }
    if (relative !== 'assets/juyodo.ico') assertNoSecrets(fs.readFileSync(file), relative);
  }
  const metadata = JSON.parse(fs.readFileSync(path.join(sourceDirectory, 'package.json'), 'utf8'));
  if (Object.keys(metadata.dependencies || {}).length) throw Error('This shell requires no production npm dependencies. Review packaging before adding any.');
}

async function inspectArtifact(directory, { sourceDirectory = path.resolve(__dirname, '..') } = {}) {
  const asar = await import('@electron/asar');
  const files = assertReplaceableOutput(directory);
  for (const required of ['Juyodo.exe', 'resources/app.asar', 'emma-project.json']) {
    if (!files.includes(required)) throw Error(`Artifact is missing ${required}`);
  }
  const locatorBytes = fs.readFileSync(path.join(directory, 'emma-project.json'));
  const locator = parseLocator(locatorBytes.toString('utf8'));
  assertNoSecrets(locatorBytes, 'emma-project.json');
  if (locator.projectRoot !== '../../..') throw Error('This unpacked build requires the relative project locator to be "../../..".');

  const archive = path.join(directory, 'resources/app.asar');
  asar.uncache(archive);
  const innerFiles = [];
  for (const entry of asar.listPackage(archive)) {
    const relative = entry.replaceAll('\\', '/').replace(/^\/+/, '');
    assertSafeName(relative);
    const stat = asar.statFile(archive, relative, false);
    if (stat.link || stat.unpacked) throw Error(`ASAR links/unpacked entries are forbidden: ${relative}`);
    if (stat.files) {
      if (relative !== 'assets') throw Error(`Unexpected ASAR directory: ${relative}`);
      continue;
    }
    if (!shellFiles.includes(relative)) throw Error(`Unexpected ASAR file: ${relative}`);
    const content = asar.extractFile(archive, relative);
    if (relative !== 'assets/juyodo.ico') assertNoSecrets(content, relative);
    if (relative === 'package.json') {
      const metadata = JSON.parse(content);
      const expected = JSON.parse(fs.readFileSync(path.join(sourceDirectory, 'package.json'), 'utf8'));
      if (metadata.name !== expected.name || metadata.version !== expected.version ||
          metadata.main !== 'index.js' || metadata.type !== 'commonjs' ||
          metadata.devDependencies || metadata.scripts || metadata.build ||
          Object.keys(metadata.dependencies || {}).length) {
        throw Error('Packaged metadata does not match the shell-only package contract.');
      }
    } else if (sha256(content) !== sha256(fs.readFileSync(path.join(sourceDirectory, relative)))) {
      throw Error(`Packaged content differs from reviewed source: ${relative}`);
    }
    innerFiles.push({ path: relative, bytes: content.length, sha256: sha256(content) });
  }
  if (innerFiles.length !== shellFiles.length) throw Error('ASAR is missing required desktop shell files.');
  const inventory = [];
  for (const relative of files) {
    const absolute = path.join(directory, relative);
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(absolute)) hash.update(chunk);
    if (relative.endsWith('.json')) assertNoSecrets(fs.readFileSync(absolute), relative);
    inventory.push({ path: relative, bytes: fs.statSync(absolute).size, sha256: hash.digest('hex') });
  }
  return { schemaVersion: 1, status: 'passed', scope: 'file allowlist, ASAR payload, source hashes and credential patterns',
    executableWasRun: false, files: inventory, shellFiles: innerFiles };
}

if (require.main === module) {
  const directory = path.resolve(__dirname, '../dist/win-unpacked');
  inspectArtifact(directory).then(report => {
    fs.writeFileSync(path.resolve(__dirname, '../dist/artifact-audit.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(`Artifact inspection passed: ${report.files.length} outer files, ${report.shellFiles.length} ASAR files. See dist/artifact-audit.json.`);
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { inspectArtifact, assertSafeName, assertNoSecrets, assertSourceSafe, assertReplaceableOutput };
