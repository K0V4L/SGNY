// Zabezpieczenia wspólne dla procesu głównego: kto może wołać IPC, dokąd wolno nawigować, co wolno otworzyć i pobrać.
// Bez zależności od Electron, żeby dało się to testować w zwykłym Node.
const path = require('path'), crypto = require('crypto');
const { fileURLToPath } = require('url');

// Czy adres to dokładnie ten lokalny plik aplikacji (hash i query dozwolone)?
function isAppPage(url, file) {
  try { const u = new URL(url); if (u.protocol !== 'file:' || u.host) return false; u.hash = ''; u.search = ''; return path.resolve(fileURLToPath(u)) === path.resolve(file); } catch { return false; }
}
// Czy wywołanie IPC przyszło z głównej ramki danego okna i czy jest w nim nadal strona aplikacji?
function trustedSender(e, win, file) {
  if (!e || !win || win.isDestroyed() || e.sender !== win.webContents) return false;
  const f = e.senderFrame;
  return !!f && f === e.sender.mainFrame && isAppPage(f.url, file);
}

// jedyne strony, które aplikacja otwiera w przeglądarce (rejestracja i klucze dostawców)
const HOSTS = new Set(['eodhd.com', 'twelvedata.com', 'stooq.com', 'app.alpaca.markets', 'alpaca.markets']);
function externalAllowed(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && !u.port && !u.username && !u.password && HOSTS.has(u.hostname); } catch { return false; }
}

// Paczka aktualizacji: tylko plik wydania z API GitHuba (tam idzie token). Nazwa repozytorium może się różnić po zmianie nazwy, właściciel nie.
function assetUrlAllowed(url, owner) {
  try { const u = new URL(url), m = /^\/repos\/([^/]+)\/[^/]+\/releases\/assets\/\d+$/.exec(u.pathname);
    return u.origin === 'https://api.github.com' && !u.username && !u.password && !!m && m[1].toLowerCase() === owner.toLowerCase(); } catch { return false; }
}
// suma SHA-256 z API wydania („sha256:…”) musi istnieć i zgadzać się z pobranymi danymi
function digestOk(buf, digest) {
  const m = /^sha256:([0-9a-f]{64})$/i.exec(String(digest || ''));
  return !!m && crypto.createHash('sha256').update(buf).digest('hex') === m[1].toLowerCase();
}

// nazwy układów przychodzą ze strony (konsola) i trafiają do menu
const cleanLayouts = l => Array.isArray(l) ? l.filter(x => typeof x === 'string' && x).slice(0, 50).map(x => x.slice(0, 40)) : [];
// limity zapytań z okna kluczy: tylko znane pola i dodatnie liczby całkowite
function cleanLimits(L) {
  const o = {}; for (const k of ['perDay', 'perMin']) { const v = L && L[k]; if (Number.isInteger(v) && v > 0 && v <= 1e7) o[k] = v; } return o;
}

module.exports = { isAppPage, trustedSender, externalAllowed, assetUrlAllowed, digestOk, cleanLayouts, cleanLimits };
