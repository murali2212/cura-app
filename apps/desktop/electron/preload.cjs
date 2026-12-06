const { contextBridge } = require('electron');
contextBridge.exposeInMainWorld('cura', { desktop: true, platform: process.platform });
