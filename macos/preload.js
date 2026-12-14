// Most między stroną a procesem głównym: notowania pobiera proces główny (feed.js + providers/), strona tylko je odbiera.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('sgData', {
  start: (symbols, provider) => ipcRenderer.invoke('sg:data:start', symbols, provider),
  chart: (sym, iv, opts) => ipcRenderer.invoke('sg:data:chart', sym, iv, opts || {}),
  search: q => ipcRenderer.invoke('sg:data:search', q),
  poll: () => ipcRenderer.invoke('sg:data:poll'),
  keys: () => ipcRenderer.invoke('sg:data:keys'),
  value: syms => ipcRenderer.invoke('sg:value:page', syms),
  onAccount: fn => { ipcRenderer.on('sg:broker:account', (e, a) => fn(a)); },
  onQuotes: fn => {
    const h = (e, r) => fn(r);
    ipcRenderer.on('sg:data:quotes', h);
    return () => ipcRenderer.removeListener('sg:data:quotes', h);
  }
});
// natywne okienko potwierdzenia przed przejściem na symulację (główny proces, dialog.showMessageBoxSync)
contextBridge.exposeInMainWorld('sgConfirmSim', () => ipcRenderer.sendSync('sg:confirm-sim'));
