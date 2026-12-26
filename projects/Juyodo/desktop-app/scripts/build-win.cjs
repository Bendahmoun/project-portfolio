const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const { assertSourceSafe, assertReplaceableOutput } = require('./inspect-artifact.cjs');

// Only this wrapper is the supported build entrypoint. No arbitrary target arguments.
if (process.platform !== 'win32') {
  console.error('Build on Windows with npm.cmd --prefix desktop-app run build:win. No Windows GUI/build validation is claimed on Linux.');
  process.exitCode = 1;
} else if (process.argv.length > 2) {
  console.error('No build target overrides are supported for this unpacked milestone.');
  process.exitCode = 1;
} else {
  const directory = path.resolve(__dirname, '..');
  const output = path.join(directory, 'dist');
  // Builder cleans its output. Refuse links/junctions before it can follow one.
  for (const candidate of [output, path.join(output, 'win-unpacked')]) {
    if (fs.existsSync(candidate) && fs.lstatSync(candidate).isSymbolicLink()) {
      throw Error('Build output must not be a symbolic link or junction.');
    }
  }
  assertSourceSafe(directory);
  if (fs.existsSync(path.join(output, 'win-unpacked'))) assertReplaceableOutput(path.join(output, 'win-unpacked'));
  const tests = spawnSync(process.execPath, ['--test', path.join(directory, 'tests/*.test.cjs')],
    { cwd: directory, stdio: 'inherit', windowsHide: true, shell: false });
  if (tests.error) throw tests.error;
  if (tests.status !== 0) process.exitCode = tests.status || 1;
  else {
    const build = spawnSync(process.execPath, [require.resolve('electron-builder/cli.js'),
      '--win', '--x64', '--dir', '--publish', 'never', '--config', path.join(directory, 'electron-builder.config.cjs')],
    { cwd: directory, stdio: 'inherit', windowsHide: true, shell: false,
      env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } });
    if (build.error) throw build.error;
    if (build.status !== 0) process.exitCode = build.status || 1;
    else {
      const check = spawnSync(process.execPath, [path.join(__dirname, 'inspect-artifact.cjs')],
        { cwd: directory, stdio: 'inherit', windowsHide: true, shell: false });
      if (check.error) throw check.error;
      process.exitCode = check.status === 0 ? 0 : check.status || 1;
    }
  }
}
