'use strict';
/*
 * YANTRA · AI Studio - Electron desktop shell (Windows, macOS, Linux).
 *
 * Starts the bundled dependency-free Node server (server.js) as a child
 * process on a free local port, waits for /api/health, then opens the app
 * in a native window. User data (accounts, credits, models, sessions) is
 * stored in the OS app-data folder so it survives updates.
 */
const { app, BrowserWindow, Menu, shell, dialog } = require('electron');
const { fork } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');

const isDev = !app.isPackaged;
let serverProcess = null;
let mainWindow = null;
let serverUrl = '';

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function startServer(port) {
  const serverEntry = path.join(app.getAppPath(), 'server.js');
  const dataDir = path.join(app.getPath('userData'), 'data');
  const child = fork(serverEntry, [], {
    cwd: app.getPath('userData'),
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      YANTRA_DATA_DIR: dataDir,
      ELECTRON_RUN_AS_NODE: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  child.stdout?.on('data', chunk => process.stdout.write(`[yantra] ${chunk}`));
  child.stderr?.on('data', chunk => process.stderr.write(`[yantra] ${chunk}`));
  child.on('exit', code => {
    if (code && code !== 0 && !app.isQuitting) {
      dialog.showErrorBox('YANTRA server stopped', `The local server exited with code ${code}.`);
    }
  });
  return child;
}

async function waitForServer(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return true;
    } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 200));
  }
  return false;
}

function buildMenu() {
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Open data folder', click: () => shell.openPath(path.join(app.getPath('userData'), 'data')) },
        { label: 'About YANTRA', click: () => dialog.showMessageBox(mainWindow, { type: 'info', title: 'YANTRA · AI Studio', message: `YANTRA · AI Studio ${app.getVersion()}`, detail: `Local server: ${serverUrl}` }) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createWindow() {
  const port = await freePort();
  serverUrl = `http://127.0.0.1:${port}`;
  serverProcess = startServer(port);
  const ready = await waitForServer(serverUrl);
  if (!ready) {
    dialog.showErrorBox('YANTRA failed to start', 'The local server did not respond in time.');
    app.quit();
    return;
  }
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 620,
    title: 'YANTRA · AI Studio',
    backgroundColor: '#101214',
    icon: path.join(app.getAppPath(), 'build', 'icon.png'),
    autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(serverUrl)) return { action: 'allow' };
    shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(serverUrl) && !url.startsWith('http://127.0.0.1')) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  await mainWindow.loadURL(serverUrl);
  if (isDev && process.env.YANTRA_DEVTOOLS === '1') mainWindow.webContents.openDevTools();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(() => {
    buildMenu();
    createWindow();
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', () => {
    app.isQuitting = true;
    if (serverProcess && !serverProcess.killed) {
      try { serverProcess.kill(); } catch { /* already gone */ }
      serverProcess = null;
    }
  });
}
