const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const SESSION_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseStartupResult(text, sessionId) {
  let result;
  try { result = JSON.parse(text); } catch {
    throw Error('Emma launcher returned an invalid session receipt.');
  }
  if (!result || result.schemaVersion !== 1 || result.sessionId !== sessionId ||
      typeof result.serverStarted !== 'boolean' || typeof result.botStarted !== 'boolean' ||
      result.status !== (result.serverStarted || result.botStarted ? 'STARTED_NEW' : 'ALREADY_RUNNING')) {
    throw Error('Emma launcher session receipt did not match this launch.');
  }
  let url;
  try { url = new URL(result.browserUrl); } catch { throw Error('Emma launcher returned an invalid dashboard URL.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw Error('Emma launcher returned an unsafe dashboard URL.');
  }
  return result;
}

function createPowerShellRunner({ spawnProcess = spawn, timeoutMs = 300_000 } = {}) {
  return function run(script, args, projectRoot) {
    if (!path.isAbsolute(script) || !path.isAbsolute(projectRoot)) {
      return Promise.reject(Error('Emma requires absolute launcher and project paths.'));
    }
    return new Promise((resolve, reject) => {
      const launchError = () => Error('Emma could not launch Windows PowerShell. No unscoped cleanup will be attempted.');
      let child;
      try {
        child = spawnProcess('powershell.exe', [
          '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
          '-WindowStyle', 'Hidden', '-File', script, '-LauncherDirectory', projectRoot, ...args,
        ], { cwd: projectRoot, windowsHide: true, shell: false, stdio: ['ignore', 'ignore', 'ignore'] });
      } catch { reject(launchError()); return; }
      // Descendants may inherit stdio handles. No pipes are created, and completion
      // follows this PowerShell parent's exit, never descendant-driven stream EOF.
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
      child.once('error', () => {
        clearTimeout(timer);
        reject(launchError());
      });
      child.once('exit', code => {
        clearTimeout(timer);
        if (timedOut || code !== 0) {
          reject(Error(`${path.basename(script)} ${timedOut ? 'timed out' : `failed (exit ${code})`}. Check the existing AyoubOS launcher logs in Local AppData.`));
        } else resolve();
      });
    });
  };
}

function createLauncherClient(project, { run = createPowerShellRunner(), sessionId = randomUUID(), temporaryRoot = os.tmpdir() } = {}) {
  if (!SESSION_PATTERN.test(sessionId)) throw Error('Invalid Emma session ID.');
  return {
    async start() {
      let directory;
      try {
        if (!path.isAbsolute(temporaryRoot)) throw Error('relative temporary folder');
        directory = fs.mkdtempSync(path.join(temporaryRoot, 'emma-launch-'));
      } catch { throw Error('Emma could not create its temporary startup receipt. Check Windows temporary-folder permissions.'); }
      const resultPath = path.join(directory, 'startup.json');
      try {
        await run(project.startScript, ['-NoBrowser', '-SessionId', sessionId, '-ResultPath', resultPath], project.projectRoot);
        let text;
        try {
          const stat = fs.lstatSync(resultPath);
          if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16_384) throw Error('invalid receipt file');
          text = fs.readFileSync(resultPath, 'utf8');
        } catch { throw Error('Emma launcher did not return a readable session receipt. Check the existing launcher logs.'); }
        return parseStartupResult(text, sessionId);
      } finally {
        try { fs.rmSync(directory, { recursive: true, force: true }); }
        catch { throw Error('Emma could not remove its temporary startup receipt. Check Windows temporary-folder permissions.'); }
      }
    },
    async stop() {
      // An unscoped Stop belongs only to the user's manual launcher.
      await run(project.stopScript, ['-SessionId', sessionId], project.projectRoot);
    },
  };
}

module.exports = { parseStartupResult, createPowerShellRunner, createLauncherClient };
