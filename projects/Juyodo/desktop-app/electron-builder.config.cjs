const policy = require('./packaging-policy.cjs');

module.exports = {
  appId: policy.appId,
  productName: 'Juyodo',
  directories: { app: '.', output: 'dist', buildResources: 'assets' },
  files: [...policy.shellFiles],
  extraFiles: [],
  extraResources: [],
  asar: true,
  npmRebuild: false,
  removePackageScripts: true,
  forceCodeSigning: false,
  publish: null,
  win: {
    target: [{ target: 'dir', arch: ['x64'] }],
    executableName: 'Juyodo',
    icon: 'assets/juyodo.ico',
    signAndEditExecutable: true, // Embed name/icon metadata.
    signExecutable: false, // Signing is deliberately postponed.
  },
  afterPack: './scripts/after-pack.cjs',
};
