const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('laundryDesktop', {
  isDesktopApp: true,
  platform: process.platform,
});
