const { app, BrowserWindow } = require('electron');
const { fork } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

let bridgeProc = null;
let staticServer = null;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

function startDistServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const safeRel = path.normalize(decodeURIComponent(urlPath)).replace(/^(\.\.(\/|\\|$))+/, '');
      let filePath = path.join(distDir, safeRel === '/' || safeRel === '\\' ? 'index.html' : safeRel);
      if (!filePath.startsWith(distDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      staticServer = server;
      resolve(`http://127.0.0.1:${addr.port}`);
    });
  });
}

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

async function createMainWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#08080C',
    title: 'AD Rusty',
    icon: path.join(__dirname, 'assets', 'icon.png'),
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
    const distDir = path.join(__dirname, '..', 'dist');
    const localUrl = await startDistServer(distDir);
    win.loadURL(localUrl);
  }

  maybeStartLocalBridge();
}

app.whenReady().then(() => {
  void createMainWindow();
});

app.on('will-quit', () => {
  if (bridgeProc) {
    bridgeProc.kill();
    bridgeProc = null;
  }
  if (staticServer) {
    staticServer.close();
    staticServer = null;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
