// preload.js
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  navigate: (page) => ipcRenderer.send('navigate', page),
  setStore: (key, value) => {
    ipcRenderer.send('store-set', { key, value });
  },
});

contextBridge.exposeInMainWorld('platform', {
  isElectron: true,
});