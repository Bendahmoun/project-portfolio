// Build-time policy only. None of the build scripts are part of app.asar.
module.exports = Object.freeze({
  appId: 'local.ayoub.emma',
  shellFiles: Object.freeze([
    'index.js', 'project-root.cjs', 'launcher-client.cjs', 'lifecycle.cjs',
    'assets/juyodo.ico', 'package.json',
  ]),
  runtimeFiles: Object.freeze([
    'Juyodo.exe', 'chrome_100_percent.pak', 'chrome_200_percent.pak',
    'd3dcompiler_47.dll', 'dxcompiler.dll', 'dxil.dll', 'ffmpeg.dll',
    'icudtl.dat', 'libEGL.dll', 'libGLESv2.dll', 'LICENSE', 'LICENSE.electron.txt',
    'LICENSES.chromium.html', 'resources.pak', 'snapshot_blob.bin',
    'v8_context_snapshot.bin', 'vk_swiftshader.dll', 'vk_swiftshader_icd.json',
    'vulkan-1.dll', 'resources/app.asar', 'emma-project.json',
  ]),
});
