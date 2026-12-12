const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('sg', {
  info: () => ipcRenderer.invoke('sg:keys:info'),
  saveKeys: d => ipcRenderer.invoke('sg:keys:set', d),
  open: url => ipcRenderer.invoke('sg:keys:open', url)
});
