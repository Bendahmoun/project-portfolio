import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const testFile = fileURLToPath(import.meta.url);
const projectRoot = path.resolve(path.dirname(testFile), "..", "..");
const modulePath = path.join(projectRoot, "tools", "windows", "AyoubOS.Launcher.psm1");
const startScriptPath = path.join(projectRoot, "tools", "windows", "Start-AyoubOS.ps1");
const stopScriptPath = path.join(projectRoot, "tools", "windows", "Stop-AyoubOS.ps1");
const isWindows = process.platform === "win32";

function psQuote(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function runPowerShell(script, { cwd = projectRoot, timeout = 30_000 } = {}) {
  const scriptDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "ayoub launcher script "));
  const scriptPath = path.join(scriptDirectory, "test.ps1");
  fs.writeFileSync(scriptPath, `$ErrorActionPreference = 'Stop'\n${script}\n`, "utf8");
  try {
    const result = spawnSync(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
      { cwd, encoding: "utf8", timeout },
    );
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return result.stdout.trim();
  } finally {
    fs.rmSync(scriptDirectory, { recursive: true, force: true });
  }
}

function makeFakeProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "Ayoub OS launcher path with spaces "));
  fs.mkdirSync(path.join(root, "server", "src"), { recursive: true });
  fs.writeFileSync(path.join(root, "server", ".env"), "PORT=18787\n", "utf8");
  fs.writeFileSync(
    path.join(root, "server", "src", "server.js"),
    "setInterval(() => {}, 1000);\n",
    "utf8",
  );
  return root;
}

async function freePort() {
  const net = await import("node:net");
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

function runLauncherScript(scriptPath, launcherDirectory, extraArguments = []) {
  return spawnSync(
    "powershell.exe",
    [
      "-NoLogo",
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      scriptPath,
      "-LauncherDirectory",
      launcherDirectory,
      ...extraArguments,
    ],
    { cwd: projectRoot, encoding: "utf8", timeout: 30_000 },
  );
}

test("Windows launcher resolves its project root when the path contains spaces", { skip: !isWindows }, () => {
  const fakeRoot = makeFakeProject();
  try {
    const output = runPowerShell(`
Import-Module ${psQuote(modulePath)} -Force
$resolved = Resolve-AyoubProjectRoot -LauncherDirectory ${psQuote(`${fakeRoot}${path.sep}`)}
[System.IO.Path]::GetFullPath($resolved)
`);
    assert.equal(path.normalize(output), path.normalize(fakeRoot));
  } finally {
    fs.rmSync(fakeRoot, { recursive: true, force: true });
  }
});

test("Windows launcher prevents duplicates and identifies an occupied non-Ayoub port", { skip: !isWindows }, () => {
  const output = runPowerShell(`
Import-Module ${psQuote(modulePath)} -Force
[pscustomobject]@{
  healthy = Get-AyoubStartDecision -HealthIsReady $true -PortIsOpen $true
  occupied = Get-AyoubStartDecision -HealthIsReady $false -PortIsOpen $true
  clear = Get-AyoubStartDecision -HealthIsReady $false -PortIsOpen $false
} | ConvertTo-Json -Compress
`);
  assert.deepEqual(JSON.parse(output), {
    healthy: "AlreadyHealthy",
    occupied: "PortOccupied",
    clear: "StartServer",
  });
});

test("Windows launcher removes a stale PID record without stopping a process", { skip: !isWindows }, () => {
  const fakeRoot = makeFakeProject();
  const pidPath = path.join(fakeRoot, "runtime", "ayoub-os.pid.json");
  fs.mkdirSync(path.dirname(pidPath), { recursive: true });
  fs.writeFileSync(
    pidPath,
    JSON.stringify({
      schemaVersion: 1,
      processId: 2_147_483_000,
      processStartTimeUtc: new Date(0).toISOString(),
      executablePath: process.execPath,
      projectRoot: fakeRoot,
    }),
    "utf8",
  );
  try {
    const output = runPowerShell(`
Import-Module ${psQuote(modulePath)} -Force
$result = Stop-AyoubOwnedProcess -ProjectRoot ${psQuote(fakeRoot)} -PidPath ${psQuote(pidPath)}
[pscustomobject]@{ status = $result.Status; recordExists = Test-Path -LiteralPath ${psQuote(pidPath)} } | ConvertTo-Json -Compress
`);
    assert.deepEqual(JSON.parse(output), {
      status: "StaleRecordRemoved",
      recordExists: false,
    });
  } finally {
    fs.rmSync(fakeRoot, { recursive: true, force: true });
  }
});

test("Windows launcher stops only a process proven to be launcher-owned", { skip: !isWindows }, () => {
  const fakeRoot = makeFakeProject();
  const pidPath = path.join(fakeRoot, "runtime", "ayoub-os.pid.json");
  try {
    const output = runPowerShell(`
Import-Module ${psQuote(modulePath)} -Force
$node = (Get-Command node.exe).Source
$child = Start-Process -FilePath $node -ArgumentList @('--env-file=server/.env', 'server/src/server.js') -WorkingDirectory ${psQuote(fakeRoot)} -WindowStyle Hidden -PassThru
try {
  Start-Sleep -Milliseconds 400
  Write-AyoubPidRecord -ProcessId $child.Id -ProjectRoot ${psQuote(fakeRoot)} -PidPath ${psQuote(pidPath)} | Out-Null
  $result = Stop-AyoubOwnedProcess -ProjectRoot ${psQuote(fakeRoot)} -PidPath ${psQuote(pidPath)}
  Start-Sleep -Milliseconds 200
  $stillRunning = $null -ne (Get-Process -Id $child.Id -ErrorAction SilentlyContinue)
  [pscustomobject]@{
    status = $result.Status
    stoppedPid = $result.ProcessId
    expectedPid = $child.Id
    stillRunning = $stillRunning
    recordExists = Test-Path -LiteralPath ${psQuote(pidPath)}
  } | ConvertTo-Json -Compress
}
finally {
  if ($null -ne (Get-Process -Id $child.Id -ErrorAction SilentlyContinue)) {
    Stop-Process -Id $child.Id -Force -ErrorAction SilentlyContinue
  }
}
`, { timeout: 30_000 });
    const result = JSON.parse(output);
    assert.equal(result.status, "Stopped");
    assert.equal(result.stoppedPid, result.expectedPid);
    assert.equal(result.stillRunning, false);
    assert.equal(result.recordExists, false);
  } finally {
    fs.rmSync(fakeRoot, { recursive: true, force: true });
  }
});

test("Windows launcher rejects a PID record for an unrelated Node process", { skip: !isWindows }, async () => {
  const fakeRoot = makeFakeProject();
  const pidPath = path.join(fakeRoot, "runtime", "ayoub-os.pid.json");
  fs.mkdirSync(path.dirname(pidPath), { recursive: true });
  const unrelated = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    windowsHide: true,
    stdio: "ignore",
  });

  try {
    await new Promise((resolve) => setTimeout(resolve, 350));
    const output = runPowerShell(`
Import-Module ${psQuote(modulePath)} -Force
$info = Get-AyoubProcessInfo -ProcessId ${unrelated.pid}
$record = [ordered]@{
  schemaVersion = 1
  processId = ${unrelated.pid}
  processStartTimeUtc = $info.StartTimeUtc
  executablePath = $info.ExecutablePath
  projectRoot = ${psQuote(fakeRoot)}
}
$record | ConvertTo-Json | Set-Content -LiteralPath ${psQuote(pidPath)} -Encoding UTF8
$result = Stop-AyoubOwnedProcess -ProjectRoot ${psQuote(fakeRoot)} -PidPath ${psQuote(pidPath)}
[pscustomobject]@{
  status = $result.Status
  unrelatedStillRunning = $null -ne (Get-Process -Id ${unrelated.pid} -ErrorAction SilentlyContinue)
  recordExists = Test-Path -LiteralPath ${psQuote(pidPath)}
} | ConvertTo-Json -Compress
`);
    assert.deepEqual(JSON.parse(output), {
      status: "StaleRecordRemoved",
      unrelatedStillRunning: true,
      recordExists: false,
    });
  } finally {
    unrelated.kill();
    await new Promise((resolve) => unrelated.once("exit", resolve));
    fs.rmSync(fakeRoot, { recursive: true, force: true });
  }
});

test("launcher-owned Node and Ollama persist after the Start window exits", { skip: !isWindows }, async () => {
  const fakeRoot = makeFakeProject();
  const serverPort = await freePort();
  const ollamaPort = await freePort();
  const fakeOllamaPath = path.join(fakeRoot, "fake-ollama.cjs");
  fs.writeFileSync(
    path.join(fakeRoot, "server", "src", "server.js"),
    `const http = require("node:http");
const port = Number(process.env.PORT);
http.createServer((request, response) => {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ ok: true, localFirst: true }));
}).listen(port, "127.0.0.1");
`,
    "utf8",
  );
  fs.writeFileSync(
    fakeOllamaPath,
    `const http = require("node:http");
const port = Number(process.argv[2]);
http.createServer((request, response) => {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ models: [{ name: "fixture:latest" }] }));
}).listen(port, "127.0.0.1");
`,
    "utf8",
  );
  fs.writeFileSync(
    path.join(fakeRoot, "server", ".env"),
    `HOST=127.0.0.1\nPORT=${serverPort}\nOLLAMA_URL=http://127.0.0.1:${ollamaPort}\nOLLAMA_MODEL=fixture:latest\n`,
    "utf8",
  );
  const fakeOllama = spawn(process.execPath, [fakeOllamaPath, String(ollamaPort)], {
    windowsHide: true,
    stdio: "ignore",
  });
  let ownedPid = null;

  try {
    await new Promise((resolve) => setTimeout(resolve, 350));
    const started = runLauncherScript(startScriptPath, fakeRoot, ["-NoBrowser"]);
    assert.equal(started.status, 0, started.stderr || started.stdout);
    const recordOutput = runPowerShell(`
Import-Module ${psQuote(modulePath)} -Force
$paths = Get-AyoubLauncherPaths -ProjectRoot ${psQuote(fakeRoot)}
Get-Content -LiteralPath $paths.PidPath -Raw
`);
    const record = JSON.parse(recordOutput);
    ownedPid = record.processId;
    assert.ok(process.kill(ownedPid, 0));
    assert.ok(process.kill(fakeOllama.pid, 0));

    const health = await fetch(`http://127.0.0.1:${serverPort}/api/health`).then(
      (response) => response.json(),
    );
    assert.deepEqual(health, { ok: true, localFirst: true });

    const stopped = runLauncherScript(stopScriptPath, fakeRoot);
    assert.equal(stopped.status, 0, stopped.stderr || stopped.stdout);
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.throws(() => process.kill(ownedPid, 0));
    assert.ok(process.kill(fakeOllama.pid, 0));
  } finally {
    runLauncherScript(stopScriptPath, fakeRoot);
    if (ownedPid) {
      try {
        process.kill(ownedPid);
      } catch {
        // Already stopped by the ownership-checked launcher.
      }
    }
    fakeOllama.kill();
    await new Promise((resolve) => fakeOllama.once("exit", resolve));
    fs.rmSync(fakeRoot, { recursive: true, force: true });
  }
});

test("Windows launcher starts and safely stops the optional Discord Gateway bot", { skip: !isWindows }, async () => {
  const fakeRoot = makeFakeProject();
  const serverPort = await freePort();
  const healthServerPath = path.join(fakeRoot, "healthy-server.cjs");
  const botEntryPath = path.join(fakeRoot, "discord-bot", "src", "index.js");
  const discordDependencyDirectory = path.join(
    fakeRoot,
    "discord-bot",
    "node_modules",
    "discord.js",
  );
  fs.mkdirSync(path.dirname(botEntryPath), { recursive: true });
  fs.mkdirSync(discordDependencyDirectory, { recursive: true });
  fs.writeFileSync(
    path.join(fakeRoot, "server", ".env"),
    `HOST=127.0.0.1\nPORT=${serverPort}\n`,
    "utf8",
  );
  fs.writeFileSync(
    healthServerPath,
    `const http = require("node:http");
http.createServer((request, response) => {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ ok: true, localFirst: true }));
}).listen(Number(process.argv[2]), "127.0.0.1");
`,
    "utf8",
  );
  fs.writeFileSync(
    path.join(fakeRoot, "discord-bot", ".env"),
    "DISCORD_TOKEN=private-test-placeholder\n",
    "utf8",
  );
  fs.writeFileSync(
    botEntryPath,
    "console.log('Ayoub OS bot is ready. Discord Gateway connected.'); setInterval(() => {}, 1000);\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(discordDependencyDirectory, "package.json"),
    '{"name":"discord.js"}\n',
    "utf8",
  );

  const healthServer = spawn(process.execPath, [healthServerPath, String(serverPort)], {
    windowsHide: true,
    stdio: "ignore",
  });
  let botPid = null;
  try {
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline) {
      try {
        const response = await fetch(`http://127.0.0.1:${serverPort}/api/health`);
        if (response.ok) break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }

    const started = runLauncherScript(startScriptPath, fakeRoot, [
      "-NoBrowser",
      "-DiscordWaitSeconds",
      "5",
    ]);
    assert.equal(started.status, 0, started.stderr || started.stdout);
    assert.match(started.stdout, /Discord bot are ready/iu);

    const recordOutput = runPowerShell(`
Import-Module ${psQuote(modulePath)} -Force
$paths = Get-AyoubLauncherPaths -ProjectRoot ${psQuote(fakeRoot)}
Get-Content -LiteralPath $paths.BotPidPath -Raw
`);
    const record = JSON.parse(recordOutput);
    botPid = record.processId;
    assert.equal(record.processKind, "discord-bot");
    assert.ok(process.kill(botPid, 0));

    const stopped = runLauncherScript(stopScriptPath, fakeRoot);
    assert.equal(stopped.status, 0, stopped.stderr || stopped.stdout);
    await new Promise((resolve) => setTimeout(resolve, 250));
    assert.throws(() => process.kill(botPid, 0));
    assert.ok(process.kill(healthServer.pid, 0));
  } finally {
    runLauncherScript(stopScriptPath, fakeRoot);
    if (botPid) {
      try {
        process.kill(botPid);
      } catch {
        // Already stopped by the ownership-checked launcher.
      }
    }
    healthServer.kill();
    await new Promise((resolve) => healthServer.once("exit", resolve));
    fs.rmSync(fakeRoot, { recursive: true, force: true });
  }
});
