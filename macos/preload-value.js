// Okno „Skaner wartości”: strona tylko prosi proces główny o skan, ustawienia i zlecenia; klucze zostają w procesie głównym.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('value', {
  state: () => ipcRenderer.invoke('sg:value:state'),
  scan: force => ipcRenderer.invoke('sg:value:scan', !!force),
  set: upd => ipcRenderer.invoke('sg:value:set', upd),
  run: () => ipcRenderer.invoke('sg:value:run'),
  pin: (sym, on) => ipcRenderer.invoke('sg:value:pin', sym, !!on),
  watch: (sym, name) => ipcRenderer.invoke('sg:value:watch', sym, name),
  buy: (sym, qty) => ipcRenderer.invoke('sg:value:buy', sym, qty),
  broker: () => ipcRenderer.invoke('sg:value:broker'),
  keys: () => ipcRenderer.invoke('sg:value:keys'),
  onChanged: fn => ipcRenderer.on('sg:value:changed', () => fn())
});
