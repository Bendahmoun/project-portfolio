const fs = require('node:fs');
const path = require('node:path');
const { inspectArtifact } = require('./inspect-artifact.cjs');

module.exports = async context => {
  if (context.electronPlatformName !== 'win32') throw Error('Only the unpacked Windows milestone is approved.');
  if ((context.targets || []).some(target => target.name !== 'dir')) throw Error('Installer/archive targets are not approved.');
  const expected = path.resolve(__dirname, '../dist/win-unpacked');
  if (path.resolve(context.appOutDir) !== expected) throw Error('Unexpected packaging output directory.');
  // This file remains outside ASAR. It contains no username, absolute path or secret.
  fs.writeFileSync(path.join(expected, 'emma-project.json'),
    JSON.stringify({ schemaVersion: 1, projectRoot: '../../..' }, null, 2) + '\n');
  await inspectArtifact(expected);
};
