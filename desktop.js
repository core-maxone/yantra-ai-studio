'use strict';
/*
 * YANTRA desktop launcher (cross-platform, no dependencies).
 *
 * Starts the dependency-free Node server on a local port, waits until
 * /api/health answers, opens the app in the system browser, and exits
 * (stopping the server) when the browser process exits.
 *
 * Usage:  npm run desktop
 *         node desktop.js [--port 4173] [--no-open]
 */
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const args = process.argv.slice(2);
const portFlag = args.indexOf('--port');
const PORT = Number(portFlag >= 0 ? args[portFlag + 1] : (process.env.PORT || 4173)) || 4173;
const NO_OPEN = args.includes('--no-open');
const HOST = '127.0.0.1';
const URL = `http://${HOST}:${PORT}/`;

function openBrowser(url) {
  const platform = process.platform;
  if (platform === 'win32') {
    spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore' }).unref();
  } else if (platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

async function waitForHealth(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${URL}api/health`);
      if (res.ok) return true;
    } catch { /* not up yet */ }
    await delay(200);
  }
  return false;
}

async function main() {
  const dataDir = process.env.YANTRA_DATA_DIR || path.join(os.homedir(), '.yantra');
  fs.mkdirSync(dataDir, { recursive: true });
  const child = spawn(process.execPath, ['server.js'], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(PORT), HOST, YANTRA_DATA_DIR: dataDir },
    stdio: 'inherit',
  });
  child.on('exit', (code) => process.exit(code ?? 0));
  const up = await waitForHealth();
  if (!up) {
    console.error('YANTRA server did not become ready in time.');
    child.kill();
    process.exit(1);
  }
  console.log(`YANTRA desktop running at ${URL}`);
  if (!NO_OPEN) {
    openBrowser(`${URL}?desktop=1`);
    // The browser opened for the app is not tracked across platforms;
    // keep the server running until Ctrl+C / window close signal.
    process.on('SIGINT', () => { child.kill(); process.exit(0); });
    process.on('SIGTERM', () => { child.kill(); process.exit(0); });
  }
  await new Promise(() => {});
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
