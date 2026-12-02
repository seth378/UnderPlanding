const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('planlineDesktop', {
  platform: process.platform,
  isDesktop: true,
});
