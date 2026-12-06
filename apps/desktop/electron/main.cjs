// Cura desktop shell. Opens the Control Center window and keeps Cura in the
// system tray when the window is closed, so sessions and renders keep running.
const { app, BrowserWindow, Tray, Menu, nativeImage, shell } = require('electron');
const path = require('node:path');

let win = null;
let tray = null;
let quitting = false;

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#0A0A0A',
    title: 'Cura',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  const devUrl = process.env.CURA_DEV_URL;
  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  // Links open in the normal browser, never inside Cura.
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
}

function createTray() {
  // 16x16 red dot, drawn in code so no binary asset is needed.
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    const inside = (x - 7.5) ** 2 + (y - 7.5) ** 2 <= 36;
    buf[i] = 0x2F; buf[i + 1] = 0x26; buf[i + 2] = 0xE3; buf[i + 3] = inside ? 255 : 0; // BGRA
  }
  tray = new Tray(nativeImage.createFromBitmap(buf, { width: size, height: size }));
  tray.setToolTip('Cura');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Cura', click: () => { win.show(); win.focus(); } },
    { type: 'separator' },
    { label: 'Quit Cura', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', () => { win.show(); win.focus(); });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { win.show(); win.focus(); } });
  app.whenReady().then(() => { createWindow(); createTray(); });
  app.on('before-quit', () => { quitting = true; });
}
