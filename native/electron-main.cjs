const { app, BrowserWindow } = require('electron');
const { fork } = require('node:child_process');
const path = require('node:path');

let bridgeProc = null;

function maybeStartLocalBridge() {
  const room = (process.env.AD_RUSTY_ROOM || '').trim();
  const token = (process.env.AD_RUSTY_TOKEN || '').trim();
  if (!room || !token || bridgeProc) return;
  const bridgeScript = path.join(__dirname, 'pc-bridge.cjs');
  bridgeProc = fork(
    bridgeScript,
    [
      `--url=${process.env.AD_RUSTY_URL || 'http://localhost:3000'}`,
      `--room=${room}`,
      `--token=${token}`,
    ],
    { silent: true }
  );
  bridgeProc.on('exit', () => {
    bridgeProc = null;
  });
}

function createMainWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#09090B',
    title: 'AD Rusty',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const remoteUrl = process.env.AD_RUSTY_URL;
  if (remoteUrl && /^https?:\/\//i.test(remoteUrl)) {
    win.loadURL(remoteUrl);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  maybeStartLocalBridge();
}

app.whenReady().then(createMainWindow);

app.on('will-quit', () => {
  if (bridgeProc) {
    bridgeProc.kill();
    bridgeProc = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
