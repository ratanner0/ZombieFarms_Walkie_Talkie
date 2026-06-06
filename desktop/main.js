// main.js
const { app, BrowserWindow, ipcMain, session } = require('electron');
const path = require('path');

let mainWindow;

app.whenReady().then(() => {

  // Grant microphone permissions
  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback) => {
      const allowed = ['media', 'microphone', 'audioCapture'];
      callback(allowed.includes(permission));
    }
  );

  session.defaultSession.setPermissionCheckHandler(
    (webContents, permission) => {
      const allowed = ['media', 'microphone', 'audioCapture'];
      return allowed.includes(permission);
    }
  );

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 600,
    title: 'Zombie Farms Admin',
    backgroundColor: '#1a1a2e',
    icon: path.join(__dirname, 'ZFLogo.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false,
    },
  });

  // After window is ready, grant mic access at the OS level
  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow.webContents.session.setPermissionRequestHandler(
      (webContents, permission, callback) => {
        callback(true); // allow everything for this trusted app
      }
    );
  });

  mainWindow.loadFile('renderer/index.html');
  mainWindow.setMenuBarVisibility(false);
});

app.on('window-all-closed', () => {
  app.quit();
});

ipcMain.on('navigate', (event, page) => {
  if (page === 'app') {
    mainWindow.loadFile('renderer/app.html');
  } else if (page === 'login') {
    mainWindow.loadFile('renderer/index.html');
  }
});