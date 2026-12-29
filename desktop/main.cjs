const { app, BrowserWindow, session, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

function resolveIndexHtml() {
  const packagedPath = path.join(__dirname, 'web-dist', 'index.html');
  if (fs.existsSync(packagedPath)) {
    return packagedPath;
  }
  return path.join(__dirname, '..', 'web', 'dist', 'index.html');
}

function createMainWindow() {
  const iconPath = path.join(__dirname, 'icon.png');
  const win = new BrowserWindow({
    title: '洁净小铺 · 干洗店管理系统',
    width: 1240,
    height: 820,
    minWidth: 920,
    minHeight: 620,
    autoHideMenuBar: true,
    backgroundColor: '#F6F8FB',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  // Allow camera and microphone inside the desktop app for watermark photos & voice intake
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'clipboard-read' || permission === 'notifications') {
      callback(true);
      return;
    }
    callback(false);
  });

  // Open external links in system browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.LAUNDRY_DESKTOP_DEV_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(resolveIndexHtml());
  }
}

app.whenReady().then(() => {
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
