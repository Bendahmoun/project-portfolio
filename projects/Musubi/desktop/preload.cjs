const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('musubiDesktop', Object.freeze({
  chooseFolder: () => ipcRenderer.invoke('musubi:choose-folder'),
}));
