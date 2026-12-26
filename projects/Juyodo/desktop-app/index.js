const { app, BrowserWindow, Menu, dialog } = require('electron');
const path = require('node:path');
const { resolveProject } = require('./project-root.cjs');
const { createLauncherClient } = require('./launcher-client.cjs');

const { createLifecycle } = require('./lifecycle.cjs');

function installNativeContextMenu(window) {
  const webContents = window?.webContents;

  if (
    !webContents?.on ||
    typeof Menu.buildFromTemplate !== 'function'
  ) {
    return;
  }

  webContents.on(
    'context-menu',
    (_event, params = {}) => {
      const editable =
        Boolean(params.isEditable);

      const hasSelection =
        Boolean(
          String(
            params.selectionText ?? '',
          ),
        );

      let template = [];

      if (editable) {
        template = [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { type: 'separator' },
          { role: 'selectAll' },
        ];
      } else if (hasSelection) {
        template = [
          { role: 'copy' },
          { type: 'separator' },
          { role: 'selectAll' },
        ];
      }

      if (!template.length) {
        return;
      }

      const menu =
        Menu.buildFromTemplate(
          template,
        );

      menu.popup({
        window,
      });
    },
  );
}

// Preserve the existing development shell's Chromium profile and preferences.
// This does not contain or relocate the backend database or uploaded books.
app.setPath('userData', path.join(app.getPath('appData'), 'desktop-app'));
app.setName('Juyodo');
app.setAppUserModelId('local.ayoub.emma');

if (!app.requestSingleInstanceLock()) {
  app.quit(); // No lifecycle/cleanup handler is registered by the second process.
} else {
  let mainWindow = null;
  let quitRequested = false;
  let canQuit = false;
  const lifecycle = createLifecycle({
    resolveProject: () => resolveProject({
      isPackaged: app.isPackaged,
      executablePath: app.getPath('exe'),
      shellDirectory: __dirname,
    }),
    createLauncher: createLauncherClient,
    loadDashboard: url => mainWindow.loadURL(url),
  });

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    if (quitRequested) return;
    Menu.setApplicationMenu(null);
    mainWindow = new BrowserWindow({
      width: 1280, height: 820, minWidth: 900, minHeight: 600,
      title: 'Juyodo - Hall of the Ten Luminaries', icon: path.join(__dirname, 'assets', 'emma-sakura.ico'),
      backgroundColor: '#0b080a',
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
    });
    installNativeContextMenu(mainWindow);
    mainWindow.on('closed', () => { mainWindow = null; });
    try {
      await mainWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
        `<!doctype html>
<meta charset="utf-8">
<title>Juyodo</title>

<body style="
  margin:0;
  height:100vh;
  overflow:hidden;
  display:grid;
  place-items:center;
  background:
    radial-gradient(circle at 50% 25%,rgba(217,106,158,.14),transparent 31%),
    radial-gradient(circle at 50% 115%,rgba(200,155,60,.09),transparent 42%),
    #0b080a;
  color:#f4eee8;
  font-family:Segoe UI,system-ui,sans-serif;
">

  <main style="
    width:min(680px,86vw);
    text-align:center;
  ">

    <div style="
      width:86px;
      height:86px;
      margin:0 auto 22px;
      display:grid;
      place-items:center;
      border-radius:24px;
      border:1px solid rgba(217,106,158,.60);
      background:
        linear-gradient(
          145deg,
          rgba(217,106,158,.25),
          rgba(200,155,60,.08)
        ),
        #160d12;
      box-shadow:
        0 0 34px rgba(217,106,158,.15);
      font-family:Yu Gothic UI,Meiryo,sans-serif;
      font-size:40px;
      font-weight:700;
    ">&#26332;</div>

    <div style="
      color:#d5ad68;
      font-size:13px;
      font-weight:800;
      letter-spacing:.26em;
      margin-bottom:10px;
    ">THE HALL</div>

    <h1 style="
      margin:0;
      font-family:Georgia,Yu Mincho,serif;
      font-size:43px;
      line-height:1.08;
      font-weight:700;
    ">
      &#24189;&#29572;
      <span style="color:#e4c997;">
        &#21313;&#26332;&#22530;
      </span>
    </h1>

    <div style="
      margin-top:9px;
      color:#cbbebc;
      font-size:17px;
    ">
      J&#363;y&#333;-d&#333; &middot;
      Hall of the Ten Luminaries
    </div>

    <div style="
      display:flex;
      justify-content:center;
      gap:11px;
      margin:30px 0 28px;
    ">
      <span style="width:10px;height:10px;border-radius:50%;background:#d96a9e;box-shadow:0 0 12px #d96a9e"></span>
      <span style="width:10px;height:10px;border-radius:50%;background:#4f8f72;box-shadow:0 0 12px #4f8f72"></span>
      <span style="width:10px;height:10px;border-radius:50%;background:#c89b3c;box-shadow:0 0 12px #c89b3c"></span>
      <span style="width:10px;height:10px;border-radius:50%;background:#a84a4a;box-shadow:0 0 12px #a84a4a"></span>
      <span style="width:10px;height:10px;border-radius:50%;background:#7096c8;box-shadow:0 0 12px #7096c8"></span>
      <span style="width:10px;height:10px;border-radius:50%;background:#c63232;box-shadow:0 0 12px #c63232"></span>
      <span style="width:10px;height:10px;border-radius:50%;background:#b18a68;box-shadow:0 0 12px #b18a68"></span>
      <span style="width:10px;height:10px;border-radius:50%;background:#78aebe;box-shadow:0 0 12px #78aebe"></span>
      <span style="width:10px;height:10px;border-radius:50%;background:#755478;box-shadow:0 0 12px #755478"></span>
      <span style="width:10px;height:10px;border-radius:50%;background:#d7c79a;box-shadow:0 0 12px #d7c79a"></span>
    </div>

    <div style="
      width:230px;
      height:1px;
      margin:0 auto 22px;
      background:
        linear-gradient(
          90deg,
          transparent,
          #b88b55,
          transparent
        );
    "></div>

    <p style="
      margin:0;
      font-size:16px;
      color:#e0d5d3;
    ">
      Opening your private local Hall...
    </p>

    <p style="
      margin:10px 0 0;
      font-size:11px;
      letter-spacing:.15em;
      color:#786d70;
    ">
      PRIVATE &middot; LOCAL &middot; COMPANION-DRIVEN
    </p>

  </main>

</body>`,
      ));
      if (!quitRequested) await lifecycle.start();
    } catch (error) {
      if (!quitRequested) dialog.showErrorBox('Emma could not start', error.message);
      app.quit();
    }
  }).catch(error => {
    dialog.showErrorBox('Emma could not open', error.message);
    app.quit();
  });

  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', event => {
    if (canQuit) return;
    event.preventDefault();
    if (quitRequested) return;
    quitRequested = true;
    lifecycle.stop().catch(() => {
      dialog.showErrorBox('Emma cleanup could not finish',
        'Some processes may still be running. Reopen Emma to attach safely, or use your existing Stop launcher. See the AyoubOS launcher logs.');
    }).finally(() => { canQuit = true; app.quit(); });
  });
}
