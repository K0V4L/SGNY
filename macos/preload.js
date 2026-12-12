// Most między stroną a procesem głównym: notowania Yahoo pobiera proces główny (yahoo.js), strona tylko je odbiera.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('sgYahoo', {
  start: symbols => ipcRenderer.invoke('sg:yahoo:start', symbols),
  chart: (sym, iv) => ipcRenderer.invoke('sg:yahoo:chart', sym, iv),
  search: q => ipcRenderer.invoke('sg:yahoo:search', q),
  poll: () => ipcRenderer.invoke('sg:yahoo:poll'),
  onQuotes: fn => {
    const h = (e, r) => fn(r);
    ipcRenderer.on('sg:yahoo:quotes', h);
    return () => ipcRenderer.removeListener('sg:yahoo:quotes', h);
  }
});
