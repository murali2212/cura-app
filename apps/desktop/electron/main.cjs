// Cura desktop shell. Opens the Control Center window and keeps Cura in the
// system tray when the window is closed, so sessions and renders keep running.
const { app, BrowserWindow, Tray, Menu, nativeImage, shell, ipcMain, powerMonitor, safeStorage, screen } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readFile, rename, rm, writeFile } = require('node:fs/promises');

const rendererFile = path.join(__dirname, '..', 'dist', 'index.html');
const rendererUrl = pathToFileURL(rendererFile).href;
const devUrl = process.env.CURA_DEV_URL ? new URL(process.env.CURA_DEV_URL) : null;
if (devUrl && (devUrl.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(devUrl.hostname) ||
    devUrl.username || devUrl.password || devUrl.pathname !== '/' || devUrl.search || devUrl.hash)) {
  throw new Error('CURA_DEV_URL must be a loopback HTTP origin.');
}

let win = null;
let tray = null;
let overlay = null;
let overlayOn = false; // off by default; the page turns it on from Settings
let session = null;    // { app, project, startedAt, cost, ratePerHour } from the page
let quitting = false;
const startedHidden = process.argv.includes('--hidden'); // started with Windows

function showWin() { if (!win) return; win.show(); win.focus(); }

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: !startedHidden,
    backgroundColor: '#0A0A0A',
    title: 'Reanderly',
    autoHideMenuBar: true,
    // No grey Windows title bar: Cura's own dark top bar goes to the top edge and
    // the minimise / maximise / close buttons sit on it.
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'darwin' ? true : { color: '#00000000', symbolColor: '#F5F5F5', height: 32 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false // keep heartbeats going while in the tray
    }
  });
  if (devUrl) win.loadURL(devUrl.href);
  else win.loadFile(rendererFile);
  win.webContents.on('will-redirect', (event) => event.preventDefault());

  // Links open in the normal browser, never inside Cura. Never delegate
  // arbitrary schemes (file:, shell custom handlers, etc.) to the OS.
  win.webContents.setWindowOpenHandler(({ url }) => { openWebLink(url).catch(() => {}); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) { e.preventDefault(); openWebLink(url).catch(() => {}); } });
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
}

function dotIcon() {
  // 16x16 red dot, drawn in code so no binary asset is needed.
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const inside = (x - 7.5) ** 2 + (y - 7.5) ** 2 <= 36;
    buf[i] = 0x2F; buf[i + 1] = 0x26; buf[i + 2] = 0xE3; buf[i + 3] = inside ? 255 : 0; // BGRA
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

const fmtTime = (iso) => {
  const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  return [s / 3600 | 0, (s / 60 | 0) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');
};

function updateTray() {
  if (!tray) return;
  const items = [{ label: 'Open Reanderly', click: showWin }, { type: 'separator' }];
  if (session) {
    items.push(
      { label: `${session.app}${session.project ? ' · ' + session.project : ''}`, enabled: false },
      { label: `${fmtTime(session.startedAt)} · ₹${(session.cost / 100).toFixed(2)} · ₹${session.ratePerHour / 100}/h`, enabled: false },
      { label: 'Stop session', click: () => win && win.webContents.send('cura:stop') },
      { type: 'separator' }
    );
  } else items.push({ label: 'No app running', enabled: false }, { type: 'separator' });
  items.push({ label: 'Quit Reanderly', click: () => { quitting = true; app.quit(); } });
  tray.setContextMenu(Menu.buildFromTemplate(items));
  tray.setToolTip(session ? `Reanderly · ${session.app} running · ₹${(session.cost / 100).toFixed(2)}` : 'Reanderly');
}

function createTray() {
  tray = new Tray(dotIcon());
  tray.on('click', showWin);
  updateTray();
  setInterval(() => { if (session) updateTray(); }, 15000); // keep the time in the menu fresh
}

function syncOverlay() {
  const want = overlayOn && !!session;
  if (!want) { if (overlay) { overlay.destroy(); overlay = null; } return; }
  if (!overlay) {
    const area = screen.getPrimaryDisplay().workArea;
    overlay = new BrowserWindow({
      width: 300, height: 44, x: area.x + area.width - 320, y: area.y + 20,
      frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    overlay.setAlwaysOnTop(true, 'screen-saver');
    overlay.loadFile(path.join(__dirname, 'overlay.html'));
    overlay.once('ready-to-show', () => overlay && overlay.showInactive());
    overlay.webContents.once('did-finish-load', () => pushOverlay());
  } else pushOverlay();
}
function pushOverlay() { if (overlay && session) overlay.webContents.executeJavaScript(`render(${JSON.stringify(session)})`).catch(() => {}); }

async function openWebLink(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Unsupported web link');
  return shell.openExternal(url.href);
}
const trustedSender = (event) => {
  const frame = event.senderFrame;
  return win && event.sender === win.webContents && frame && frame === win.webContents.mainFrame &&
    frame.url.split('#')[0] === (devUrl?.href || rendererUrl);
};

let sessionWrites = Promise.resolve();
const sessionFile = () => path.join(app.getPath('userData'), devUrl ? 'session-dev.bin' : 'session.bin');
const validToken = (value) => typeof value === 'string' && /^[a-f0-9]{48}$/.test(value);
const canPersistSession = () => process.platform === 'win32' && safeStorage.isAsyncEncryptionAvailable();

ipcMain.handle('cura:session-load', async (event) => {
  if (!trustedSender(event)) throw new Error('Untrusted renderer');
  await sessionWrites;
  if (!await canPersistSession()) return null;
  try {
    const data = await readFile(sessionFile());
    const { result } = await safeStorage.decryptStringAsync(data);
    return validToken(result) ? result : null;
  } catch { return null; }
});

ipcMain.handle('cura:session-save', (event, value) => {
  if (!trustedSender(event) || (value !== null && !validToken(value))) throw new Error('Invalid session request');
  const task = sessionWrites.then(async () => {
    const file = sessionFile();
    if (value === null) return rm(file, { force: true });
    if (!await canPersistSession()) return;
    const pending = file + '.tmp';
    try {
      await writeFile(pending, await safeStorage.encryptStringAsync(value), { mode: 0o600, flush: true });
      await rename(pending, file);
    } finally {
      await rm(pending, { force: true });
    }
  });
  sessionWrites = task.catch(() => {});
  return task;
});

ipcMain.handle('cura:google-auth', async (event, value) => {
  if (!trustedSender(event)) throw new Error('Untrusted renderer');
  const url = new URL(value);
  if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth' || url.username || url.password) throw new Error('Invalid Google sign-in link');
  return shell.openExternal(url.href);
});
ipcMain.handle('cura:cashfree-checkout', async (event, value) => {
  if (!trustedSender(event)) throw new Error('Untrusted renderer');
  const url = new URL(value);
  if (url.origin !== 'https://payments-test.cashfree.com' || !url.pathname.startsWith('/links/') || url.username || url.password) throw new Error('Invalid Cashfree checkout link');
  return shell.openExternal(url.href);
});
ipcMain.handle('cura:idle-seconds', (event) => {
  if (!trustedSender(event)) throw new Error('Untrusted renderer');
  return powerMonitor.getSystemIdleTime();
});
ipcMain.on('cura:session', (event, value) => {
  if (!trustedSender(event)) return;
  if (value !== null && (!value || typeof value.app !== 'string' ||
    (value.project !== null && typeof value.project !== 'string') || !Number.isFinite(Date.parse(value.startedAt)) ||
    !Number.isSafeInteger(value.cost) || !Number.isSafeInteger(value.ratePerHour))) return;
  session = value;
  updateTray();
  syncOverlay();
});
ipcMain.on('cura:overlay', (event, on) => { if (trustedSender(event)) { overlayOn = on === true; syncOverlay(); } });
ipcMain.on('cura:boot', (event, on) => {
  if (!trustedSender(event)) return;
  // Start with Windows, quietly in the tray.
  if (process.platform === 'win32' || process.platform === 'darwin') app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] });
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', showWin);
  app.whenReady().then(() => { createWindow(); createTray(); });
  app.on('before-quit', () => { quitting = true; });
}
