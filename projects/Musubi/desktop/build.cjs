const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);
const version = '44.7.0';
const digest = 'eee30dc8fa1f5ea95490e59f44e46ea68dd24c6e93d22facf70fe5c2d4c2665c';
const root = path.resolve(__dirname, '..');

async function build() {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Build on Windows x64 with Node.js 24+.');
  const { checkAncestry } = await import('../src/paths.js');
  const destination = path.join(root, 'dist', 'Musubi');
  const cache = path.join(root, '.download-cache');
  checkAncestry(destination); checkAncestry(cache);
  if (fs.existsSync(destination)) throw new Error('dist/Musubi already exists. Preserve it and choose a fresh build location.');
  fs.mkdirSync(cache,{recursive:true});
  const archive = path.join(cache, `electron-v${version}-win32-x64.zip`);
  if (!fs.existsSync(archive)) {
    const response = await fetch(`https://github.com/electron/electron/releases/download/v${version}/electron-v${version}-win32-x64.zip`);
    if (!response.ok) throw new Error('Electron runtime download failed: ' + response.status);
    fs.writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
  }
  if (crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex') !== digest) throw new Error('Electron runtime checksum does not match the official pinned asset.');
  await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command','Expand-Archive -LiteralPath $env:MUSUBI_RUNTIME_ARCHIVE -DestinationPath $env:MUSUBI_RUNTIME_DESTINATION'],{
    windowsHide:true,env:{...process.env,MUSUBI_RUNTIME_ARCHIVE:archive,MUSUBI_RUNTIME_DESTINATION:destination},timeout:60000,
  });
  fs.renameSync(path.join(destination,'electron.exe'),path.join(destination,'Musubi.exe'));
  const appRoot = path.join(destination,'resources','app');
  fs.mkdirSync(appRoot,{recursive:true});
  for(const item of ['package.json','server.js','src','public','desktop','vendor']) fs.cpSync(path.join(root,item),path.join(appRoot,item),{recursive:true,errorOnExist:true,force:false});
  for(const item of fs.readdirSync(root)) if(item.endsWith('.md')) fs.copyFileSync(path.join(root,item),path.join(appRoot,item));
  fs.writeFileSync(path.join(destination,'START-HERE.txt'),'Musubi 結び\r\nOpen Musubi.exe. Keep all files in this folder together.\r\nClose the window to keep syncing in the tray. Quit from the tray to stop.\r\nNo separate Node.js install is required.\r\n');
  console.log('Portable desktop app built: ' + destination);
}
build().catch(error=>{console.error(error.message);process.exitCode=1;});
