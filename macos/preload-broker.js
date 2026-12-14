// Okno „Konto Alpaca”: strona tylko prosi proces główny o dane i zlecenia; klucze zostają w procesie głównym.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('broker', {
  state: () => ipcRenderer.invoke('sg:broker:state'),
  symbols: () => ipcRenderer.invoke('sg:broker:symbols'),
  order: f => ipcRenderer.invoke('sg:broker:order', f),
  cancel: id => ipcRenderer.invoke('sg:broker:cancel', id),
  close: sym => ipcRenderer.invoke('sg:broker:close', sym),
  keys: () => ipcRenderer.invoke('sg:broker:keys'),
  auto: on => ipcRenderer.invoke('sg:broker:auto', on),
  mode: m => ipcRenderer.invoke('sg:broker:mode', m),
  onChanged: fn => ipcRenderer.on('sg:broker:changed', () => fn())
});
