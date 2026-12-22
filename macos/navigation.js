// Okna aplikacji mają mosty do procesu głównego (zlecenia, klucze), więc mogą wyświetlać tylko własne strony aplikacji.
const path = require('path');
const { fileURLToPath } = require('url');

// Czy adres (z dowolnym #hash i ?query) wskazuje dokładnie na podany plik aplikacji
function isAppPage(url, file) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'file:' || u.host) return false;
    u.hash = ''; u.search = '';
    return path.resolve(fileURLToPath(u)) === path.resolve(file);
  } catch { return false; }
}

// Domyślna blokada dla każdego okna: bez przejść na inne strony i bez nowych okien
function lockWebContents(app) {
  app.on('web-contents-created', (e, contents) => {
    contents.on('will-navigate', (ev, url) => { if (!isAppPage(url, currentFile(contents))) ev.preventDefault(); });
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
}
function currentFile(contents) { try { return fileURLToPath(contents.getURL().split(/[?#]/)[0]); } catch { return ''; } }

module.exports = { isAppPage, lockWebContents };
