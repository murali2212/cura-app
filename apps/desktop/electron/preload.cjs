// The only bridge between the Cura page and Windows. Keep it small.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cura', {
  desktop: true,
  loadSession: () => ipcRenderer.invoke('cura:session-load'),
  saveSession: (value) => ipcRenderer.invoke('cura:session-save', value),
  platform: process.platform,
  /** Seconds since the last mouse or keyboard input anywhere on the PC (for the 20-minute idle stop). */
  idleSeconds: () => ipcRenderer.invoke('cura:idle-seconds'),
  /** Running session for the tray menu and the overlay; null when none. */
  sessionUpdate: (s) => ipcRenderer.send('cura:session', s),
  /** The tray's "Stop session" item. Returns an unsubscribe function. */
  onStopRequest: (fn) => {
    const h = () => fn();
    ipcRenderer.on('cura:stop', h);
    return () => ipcRenderer.removeListener('cura:stop', h);
  },
  setStartWithWindows: (on) => ipcRenderer.send('cura:boot', !!on),
  setOverlay: (on) => ipcRenderer.send('cura:overlay', !!on),
  openGoogleAuth: (url) => ipcRenderer.invoke('cura:google-auth', url),
  openCashfreeCheckout: (url) => ipcRenderer.invoke('cura:cashfree-checkout', url)
});
