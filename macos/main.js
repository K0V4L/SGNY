// Signal Grid US — aplikacja macOS (Electron) opakowująca dashboard sygnałów dla akcji USA.
// Notowania i historię pobiera proces główny (feed.js + providers/: Yahoo, EODHD, Twelve Data, Stooq) i przekazuje stronie przez preload.js.
const { app, BrowserWindow, Menu, shell, Notification, ipcMain, screen, dialog, safeStorage } = require('electron');
const NAME = 'Signal Grid US';
const updater = require('./updater');
const feed = require('./feed');
const alpaca = require('./broker/alpaca');
const valueData = require('./value/data');
const { createValueAuto, DEFAULTS: VALUE_DEFAULTS } = require('./value/auto');
const valueList = require('./value/list');
const sec = require('./security');
const path = require('path'), fs = require('fs');
const { fileURLToPath } = require('url');

const SOURCES = [['auto', 'Auto (pierwsze działające)'], ['yahoo', 'Yahoo Finance'], ['alpaca', 'Alpaca (IEX)'], ['twelvedata', 'Twelve Data'], ['eodhd', 'EODHD'], ['stooq', 'Stooq.pl'], ['symulacja', 'Symulacja']];
const POLL = [2, 5, 10, 15, 30]; // co ile sekund odpytywać (dostawcy z limitami mogą wymusić rzadziej)
const cfgFile = () => path.join(app.getPath('userData'), 'ustawienia.json');
let cfg = { bounds: { width: 1600, height: 1000 }, source: 'auto', notify: true, minConf: 0.6, autoUpdate: true, pollSec: 5, limits: {}, usage: null, broker: 'paper' };
try { Object.assign(cfg, JSON.parse(fs.readFileSync(cfgFile(), 'utf8'))); } catch {}
if (!SOURCES.some(s => s[0] === cfg.source)) cfg.source = 'auto';
if (!POLL.includes(cfg.pollSec)) cfg.pollSec = 5;
if (cfg.broker !== 'live') cfg.broker = 'paper'; // domyślnie zawsze konto papierowe
delete cfg.auto; // dawny automat sygnałów minutowych (do v1.0.x) — zastąpiony automatem value investing
// value investing: ustawienia automatu wartości, spółki kupione przez niego (valueHeld) i dzień ostatniego przebiegu
// autoList: lista spółek w panelach = przypięte (pinned) + najlepsze okazje ze skanera (value/list.js); applied = ostatnio ustawiona przez aplikację
cfg.value = { autoList: true, pinned: [], applied: [], ...VALUE_DEFAULTS, ...(cfg.value || {}) };
// 12.2026: użytkownik chce w panelach TYLKO najlepsze okazje ze skanera — jednorazowo zdejmujemy dawne domyślne przypięcia (AAPL, NVDA)
if (cfg.value.listV !== 2) cfg.value = { ...cfg.value, pinned: [], autoList: true, applied: [], listV: 2 };
if (!cfg.valueHeld || typeof cfg.valueHeld !== 'object') cfg.valueHeld = {};
const save = () => { try { fs.writeFileSync(cfgFile(), JSON.stringify(cfg), { mode: 0o600 }); } catch {} };

// klucze API (EODHD, Twelve Data, Stooq, Alpaca) — zaszyfrowane safeStorage w pęku kluczy, nigdy nie trafiają do strony
const keysFile = () => path.join(app.getPath('userData'), 'klucze.bin');
let keysCache = null;
function getKeys() {
  if (keysCache) return keysCache;
  try { keysCache = safeStorage.isEncryptionAvailable() ? JSON.parse(safeStorage.decryptString(fs.readFileSync(keysFile()))) : {}; } catch { keysCache = {}; }
  return keysCache;
}
function setKeys(upd) {
  const k = { ...getKeys() };
  for (const [id, v] of Object.entries(upd || {})) { if (v === null) delete k[id]; else if (typeof v === 'string' && v.trim()) k[id] = v.trim().slice(0, 200); }
  try { if (!safeStorage.isEncryptionAvailable()) return false; fs.writeFileSync(keysFile(), safeStorage.encryptString(JSON.stringify(k)), { mode: 0o600 }); keysCache = k; return true; } catch { return false; }
}
// Alpaca: osobna para kluczy dla konta papierowego i prawdziwego (alpaca_paper_id/secret, alpaca_live_id/secret)
function alpacaKeys(mode) { const k = getKeys(); const id = k[`alpaca_${mode}_id`], secret = k[`alpaca_${mode}_secret`]; return id && secret ? { id, secret } : null; }
// notowania Alpaca: klucze bieżącego trybu konta, a gdy ich brak — drugiej pary (dane rynkowe są te same)
const alpacaDataKeys = () => alpacaKeys(cfg.broker) || alpacaKeys(cfg.broker === 'live' ? 'paper' : 'live');
feed.configure({ keys: () => ({ ...getKeys(), alpaca: alpacaDataKeys() }), limits: () => cfg.limits, usage: { ...(cfg.usage || {}), save: u => { cfg.usage = { day: u.day, calls: u.calls }; save(); } } });
feed.setEvery(cfg.pollSec * 1000);
// notowania z procesu głównego → strona
feed.onRound(r => { if (win && !win.isDestroyed()) win.webContents.send('sg:data:quotes', r); });
// każdy kanał IPC przyjmuje wywołania tylko z okna, dla którego powstał, i tylko gdy jest w nim strona aplikacji
const PAGE = path.join(__dirname, 'app', 'index.html'), local = f => path.join(__dirname, f);
const fromPage = e => sec.trustedSender(e, win, PAGE);
const fromKeys = e => sec.trustedSender(e, keysWin, local('keys.html'));
const fromToken = e => sec.trustedSender(e, tokenWin, local('token.html'));
const guard = (ok, fn) => (e, ...a) => { if (!ok(e)) throw new Error('brak dostępu'); return fn(e, ...a); };
ipcMain.handle('sg:data:start', guard(fromPage, (e, syms, provider) => feed.start(syms, provider)));
ipcMain.handle('sg:data:chart', guard(fromPage, (e, sym, iv, opts) => feed.chart(sym, iv, opts || {})));
ipcMain.handle('sg:data:search', guard(fromPage, (e, q) => feed.search(q)));
ipcMain.handle('sg:data:poll', guard(fromPage, () => { feed.pollNow(); return true; }));
ipcMain.handle('sg:data:keys', guard(fromPage, () => feed.info().map(p => ({ id: p.id, label: p.label, needsKey: p.needsKey, hasKey: p.hasKey }))));
ipcMain.handle('sg:keys:info', guard(fromKeys, () => [...feed.info(), ...['paper', 'live'].map(m => ({ id: 'alpaca_' + m, hasKey: !!alpacaKeys(m) }))]));
ipcMain.handle('sg:keys:set', guard(fromKeys, (e, d) => {
  const ok = d && d.keys && Object.keys(d.keys).length ? setKeys(d.keys) : true;
  if (d && d.limits) { for (const [id, L] of Object.entries(d.limits)) if (Object.hasOwn(feed.PROVIDERS, id)) cfg.limits[id] = { ...(cfg.limits[id] || {}), ...sec.cleanLimits(L) }; save(); }
  if (ok && win) setTimeout(load, 300); // przeładuj, żeby nowy klucz od razu zadziałał
  if (ok && brokerWin) brokerWin.webContents.send('sg:broker:changed');
  if (ok) setTimeout(pushAccount, 1500);
  return ok;
}));
ipcMain.handle('sg:keys:open', guard(fromKeys, (e, url) => { if (sec.externalAllowed(url)) shell.openExternal(url); }));

let win;
function load() { win.loadFile(PAGE, { hash: cfg.source }); }

// Przejście na symulację przeładowuje stronę i czyści dane bieżącej sesji z pamięci — najpierw pytamy.
const SIM_MSG = 'Przejść na symulację?';
const SIM_DETAIL = 'Sygnały, transakcje papierowe, PnL i świece z bieżącej sesji (trzymane w pamięci) zostaną wyczyszczone.\n\nNic nie zniknie z: układu okien, listy spółek, kluczy API, ustawień ani konta Alpaca (pozycje i zlecenia są u brokera). Automat nie składa zleceń z symulacji.';
function confirmSim() {
  return dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Przejdź do symulacji', 'Zostań przy notowaniach'], defaultId: 1, cancelId: 1, message: SIM_MSG, detail: SIM_DETAIL }) === 0;
}
ipcMain.on('sg:confirm-sim', e => { e.returnValue = fromPage(e) && confirmSim(); });

function setSource(id) {
  if (id === 'symulacja' && cfg.source !== 'symulacja' && !confirmSim()) { buildMenu(); return; }
  cfg.source = id; save(); load(); buildMenu();
}

// Powiadomienia systemowe o sygnałach (max 1 na 20 s, tylko pewność >= minConf)
const HOOK = `(()=>{ if(window.__sgHook) return; window.__sgHook=1; let last=0;
  const wait=()=>{ if(!window.SIM||!SIM.on) return setTimeout(wait,500);
    SIM.on('signal',s=>{ const now=Date.now(); if(now-last<20000) return; last=now;
      console.log('SG_SIGNAL '+JSON.stringify({side:s.side,sym:s.sym,price:s.price,conf:s.conf,reasons:s.reasons.map(r=>r.name)})); }); };
  wait(); })()`;

function notifySignal(s) {
  if (!cfg.notify || s.conf < cfg.minConf || !Notification.isSupported()) return;
  const buy = s.side === 'BUY';
  const n = new Notification({
    title: `${buy ? '▲ KUP' : '▼ SPRZEDAJ'} ${s.sym}`,
    body: `Cena ${s.price < 10 ? s.price.toFixed(4) : s.price.toFixed(2)} · pewność ${Math.round(s.conf * 100)}% · ${s.reasons.join(', ')}`,
    silent: false
  });
  n.on('click', () => { win.show(); win.focus(); });
  n.show();
}

function buildMenu() {
  const t = [
    { label: NAME, submenu: [
      { role: 'about', label: `O aplikacji ${NAME}` },
      { type: 'separator' },
      { role: 'services', label: 'Usługi' },
      { type: 'separator' },
      { role: 'hide', label: `Ukryj ${NAME}` },
      { role: 'hideOthers', label: 'Ukryj pozostałe' },
      { role: 'unhide', label: 'Pokaż wszystkie' },
      { type: 'separator' },
      { role: 'quit', label: `Zakończ ${NAME}` }
    ] },
    { role: 'editMenu', label: 'Edycja' },
    { label: 'Dane', submenu: [
      ...SOURCES.map(([id, label]) => ({ label, type: 'radio', checked: cfg.source === id, click: () => setSource(id) })),
      { type: 'separator' },
      { label: 'Odświeżanie notowań', submenu: POLL.map(v => ({ label: `co ${v} s`, type: 'radio', checked: cfg.pollSec === v, click: () => { cfg.pollSec = v; save(); feed.setEvery(v * 1000); load(); } })) },
      { label: 'Klucze API i limity…', accelerator: 'CmdOrCtrl+K', click: openKeysWindow },
      { label: 'Panele: przypięte spółki + okazje ze skanera', type: 'checkbox', checked: !!cfg.value.autoList, click: m => setAutoList(m.checked) },
      { label: cfg.value.autoList ? 'Spółki do śledzenia… (ręczna zmiana wyłącza okazje)' : 'Spółki do śledzenia…', accelerator: 'CmdOrCtrl+E', click: () => page('Watch.open()') },
      { label: 'Pobierz notowania teraz', accelerator: 'Shift+CmdOrCtrl+R', click: () => feed.pollNow() },
      { type: 'separator' },
      { label: 'Poza sesją: Yahoo co 30 s, dostawcy z limitami czekają do otwarcia', enabled: false }
    ] },
    { label: 'Handel', submenu: [
      { label: 'Konto Alpaca…', accelerator: 'CmdOrCtrl+T', click: openBrokerWindow },
      { type: 'separator' },
      { label: 'Konto papierowe (wirtualne pieniądze)', type: 'radio', checked: cfg.broker === 'paper', click: () => setBroker('paper') },
      { label: 'Konto na żywo (prawdziwe pieniądze)…', type: 'radio', checked: cfg.broker === 'live', click: () => setBroker('live') },
      { type: 'separator' },
      { label: cfg.broker === 'paper' ? 'Automat value investing (raz dziennie)' : 'Automat value investing (tylko konto papierowe)', type: 'checkbox', enabled: cfg.broker === 'paper', checked: cfg.value.on && cfg.broker === 'paper', accelerator: 'Shift+CmdOrCtrl+T', click: m => setValue({ on: m.checked }) },
      { label: 'Kwota zakupu jednej spółki', submenu: [250, 500, 1000, 2500, 5000].map(v => ({ label: '$' + v, type: 'radio', checked: cfg.value.usd === v, click: () => setValue({ usd: v }) })) },
      { label: 'Maks. spółek w portfelu', submenu: [5, 10, 15, 20].map(v => ({ label: String(v), type: 'radio', checked: cfg.value.maxPositions === v, click: () => setValue({ maxPositions: v }) })) },
      { label: 'Minimalny margines bezpieczeństwa', submenu: [0.2, 0.25, 0.3, 0.4].map(v => ({ label: Math.round(v * 100) + '%', type: 'radio', checked: cfg.value.minMargin === v, click: () => setValue({ minMargin: v }) })) },
      { label: 'Minimalna ocena jakości', submenu: [5, 6, 7, 8].map(v => ({ label: v + '/10', type: 'radio', checked: cfg.value.minScore === v, click: () => setValue({ minScore: v }) })) },
      { type: 'separator' },
      { label: 'Skaner wartości (value investing)…', accelerator: 'CmdOrCtrl+U', click: openValueWindow },
      { type: 'separator' },
      { label: 'Klucze Alpaca: menu Dane → Klucze API (⌘K)', enabled: false }
    ] },
    { label: 'Sygnały', submenu: [
      { label: 'Powiadomienia systemowe', type: 'checkbox', checked: cfg.notify, click: m => { cfg.notify = m.checked; save(); } },
      { label: 'Minimalna pewność', submenu: [0.5, 0.6, 0.7, 0.8].map(v => ({ label: Math.round(v * 100) + '%', type: 'radio', checked: cfg.minConf === v, click: () => { cfg.minConf = v; save(); } })) }
    ] },
    { label: 'Widok', submenu: [
      { label: 'Przeładuj', accelerator: 'CmdOrCtrl+R', click: () => load() },
      { type: 'separator' }, { role: 'resetZoom', label: 'Rzeczywisty rozmiar' }, { role: 'zoomIn', label: 'Powiększ' }, { role: 'zoomOut', label: 'Pomniejsz' },
      { type: 'separator' },
      { label: 'Dopasuj okno do ekranu', accelerator: 'Alt+CmdOrCtrl+F', click: fitToScreen },
      { label: 'Dopasuj panele do wysokości okna', type: 'checkbox', checked: fitPanels, accelerator: 'Alt+CmdOrCtrl+H', click: m => page(`Layout.setFit(${m.checked})`) },
      { type: 'separator' },
      { label: 'Domyślne ustawienia okien', accelerator: 'Alt+CmdOrCtrl+0', click: () => page('Layout.reset()') },
      { label: 'Układ „Jeden ekran”', click: () => page('Layout.compact()') },
      { label: 'Zapisz układ okien…', accelerator: 'Alt+CmdOrCtrl+S', click: () => page('Layout.promptSave()') },
      { label: 'Moje układy', enabled: layouts.length > 0, submenu: layouts.length ? layouts.map((n, i) => ({ label: n, accelerator: i < 9 ? `Alt+CmdOrCtrl+${i + 1}` : undefined, click: () => page(`Layout.apply(${JSON.stringify(n)})`) })) : [{ label: 'Brak', enabled: false }] },
      { label: 'Usuń układ', enabled: layouts.length > 0, submenu: layouts.length ? layouts.map(n => ({ label: n, click: () => { const r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Usuń', 'Anuluj'], defaultId: 1, cancelId: 1, message: `Usunąć układ „${n}”?` }); if (r === 0) page(`Layout.remove(${JSON.stringify(n)})`); } })) : [{ label: 'Brak', enabled: false }] },
      { type: 'separator' },
      { role: 'toggleDevTools', label: 'Narzędzia deweloperskie' }
    ] },
    { label: 'Aktualizacje', submenu: [
      { label: `Wersja ${app.getVersion()}` + (updater.U.state === 'ready' ? ` → ${updater.U.staged.ver} (gotowa)` : ''), enabled: false },
      { label: updater.U.state === 'ready' ? 'Zainstaluj i uruchom ponownie' : 'Sprawdź aktualizacje…', click: () => updater.U.state === 'ready' ? updater.install(true) : updater.check({ manual: true }) },
      { label: 'Automatyczne aktualizacje', type: 'checkbox', checked: cfg.autoUpdate, click: m => { cfg.autoUpdate = m.checked; save(); } },
      { type: 'separator' },
      { label: 'Token GitHub…', click: openTokenWindow }
    ] },
    { role: 'windowMenu', label: 'Okno' },
    { role: 'help', label: 'Pomoc', submenu: [
      { label: 'Legenda okien', accelerator: 'CmdOrCtrl+/', click: () => shell.openPath(path.join(__dirname, 'LEGENDA.txt')) },
      { label: 'Instrukcja instalacji', click: () => shell.openPath(path.join(__dirname, 'INSTALACJA.txt')) }
    ] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

// Dopasuj okno do ekranu: rozciąga okno na cały obszar roboczy ekranu, na którym jest okno (bez paska menu i Docka).
// Zawsze wypełnia ekran i włącza dopasowanie paneli do wysokości okna (bez przełączania w tę i z powrotem).
let layouts = [], fitPanels = false; // nazwy zapisanych układów (strona wysyła je w konsoli: SG_LAYOUTS [...])
const page = js => win && win.webContents.executeJavaScript(js).catch(() => {});
function fitToScreen() {
  if (!win) return;
  if (win.isFullScreen()) { win.once('leave-full-screen', () => setTimeout(fitToScreen, 300)); win.setFullScreen(false); return; }
  if (win.isMaximized()) win.unmaximize();
  const area = screen.getDisplayMatching(win.getBounds()).workArea;
  win.setBounds(area);
  page('Layout.setFit(true)');
}

let keysWin;
function openKeysWindow() {
  if (keysWin) return keysWin.focus();
  keysWin = new BrowserWindow({ width: 560, height: 880, resizable: true, minimizable: false, parent: win, title: 'Klucze API i limity', backgroundColor: '#0c1019',
    webPreferences: { preload: path.join(__dirname, 'preload-keys.js'), contextIsolation: true, sandbox: true } });
  keysWin.setMenu(null); keysWin.loadFile(path.join(__dirname, 'keys.html'));
  keysWin.on('closed', () => { keysWin = null; });
}

// ===== Handel: konto Alpaca (zapytania wyłącznie tutaj, w procesie głównym) =====
let brokerWin;
function openBrokerWindow() {
  if (brokerWin) return brokerWin.focus();
  brokerWin = new BrowserWindow({ width: 900, height: 820, minWidth: 720, minHeight: 560, parent: win, title: brokerTitle(), backgroundColor: '#0c1019',
    webPreferences: { preload: path.join(__dirname, 'preload-broker.js'), contextIsolation: true, sandbox: true } });
  brokerWin.setMenu(null); brokerWin.loadFile(path.join(__dirname, 'broker.html'));
  brokerWin.on('page-title-updated', e => e.preventDefault());
  brokerWin.on('closed', () => { brokerWin = null; });
}
const brokerTitle = () => `Konto Alpaca — ${cfg.broker === 'live' ? 'NA ŻYWO (prawdziwe pieniądze)' : 'papierowe'}`;
function setBroker(mode) {
  if (mode === 'live' && cfg.broker !== 'live') {
    const r = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Przełącz na konto na żywo', 'Zostań na papierowym'], defaultId: 1, cancelId: 1,
      message: 'Przełączyć na prawdziwe konto Alpaca?', detail: 'Zlecenia będą wykonywane za prawdziwe pieniądze. Każde zlecenie trzeba będzie dodatkowo potwierdzić. Klucze konta na żywo ustawisz w menu Dane → Klucze API.' });
    if (r !== 0) mode = 'paper';
  }
  cfg.broker = mode; save(); buildMenu();
  if (brokerWin) { brokerWin.setTitle(brokerTitle()); brokerWin.webContents.send('sg:broker:changed'); }
  pushAccount();
}
// tylko okno „Konto Alpaca” może wołać te funkcje
const fromBroker = e => sec.trustedSender(e, brokerWin, local('broker.html'));
const err = e => ({ ok: false, error: String(e && e.message || e).slice(0, 240) });
async function brokerCall(e, fn) { if (!fromBroker(e)) return { ok: false, error: 'brak dostępu' }; try { return { ok: true, ...(await fn()) }; } catch (x) { return err(x); } }
const money = v => (v < 0 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// szacowana wartość zlecenia w okienku potwierdzenia (cena limitu albo ostatnia znana), żeby zła liczba akcji rzucała się w oczy
function worth(o) {
  if (!o.qty) return '';
  const sym = o.symbol.replace(/\./g, '-'), q = feed.last && feed.last.ok && feed.last.quotes.find(x => x.sym === sym), s = valueData.cached(), v = s && s.list.find(x => x.sym === sym);
  const px = +o.limit_price || (q && q.price) || (v && v.price);
  return px > 0 ? `\nSzacowana wartość: ok. ${money(o.qty * px)}` : '\nWartość nieznana: aplikacja nie ma ceny tej spółki.';
}
function confirmLive(message, detail) {
  if (cfg.broker !== 'live') return true;
  return dialog.showMessageBoxSync(brokerWin || win, { type: 'warning', buttons: ['Wykonaj (prawdziwe pieniądze)', 'Anuluj'], defaultId: 1, cancelId: 1, message, detail }) === 0;
}
ipcMain.handle('sg:broker:state', e => brokerCall(e, async () => {
  const mode = cfg.broker, k = alpacaKeys(mode);
  const base = { mode, hasKeys: { paper: !!alpacaKeys('paper'), live: !!alpacaKeys('live') }, auto: { ...cfg.value, on: cfg.value.on && mode === 'paper', held: Object.keys(cfg.valueHeld).length, lastRun: cfg.valueRun || '', log: valueAuto.log.slice(0, 20) } };
  if (!k) return { ...base, account: null };
  const [account, positions, orders, clock] = await Promise.all([alpaca.account(mode, k), alpaca.positions(mode, k), alpaca.orders(mode, k), alpaca.clock(mode, k).catch(() => null)]);
  return { ...base, account, positions, orders, clock };
}));
// lista śledzonych spółek i ostatnie ceny z bieżącego źródła danych (do formularza zlecenia)
ipcMain.handle('sg:broker:symbols', e => brokerCall(e, async () => {
  let syms = []; try { syms = JSON.parse(await win.webContents.executeJavaScript('JSON.stringify(typeof SYMBOLS!=="undefined"?SYMBOLS:[])')); } catch {}
  const last = feed.last, prices = {};
  if (last && last.ok) for (const q of last.quotes) prices[q.sym] = q.price;
  return { syms: Array.isArray(syms) ? syms.filter(s => typeof s === 'string').slice(0, 30) : [], prices };
}));
ipcMain.handle('sg:broker:order', (e, f) => brokerCall(e, async () => {
  const mode = cfg.broker, o = alpaca.buildOrder(f);
  const what = `${o.side === 'buy' ? 'KUP' : 'SPRZEDAJ'} ${o.qty ? o.qty + ' szt.' : money(+o.notional)} ${o.symbol} · ${o.type === 'limit' ? 'limit ' + o.limit_price : 'po cenie rynkowej'} · ${o.time_in_force.toUpperCase()}${o.extended_hours ? ' · poza sesją' : ''}${worth(o)}`;
  if (!confirmLive('Złożyć zlecenie na prawdziwym koncie?', what)) throw new Error('anulowano');
  const order = await alpaca.place(mode, alpacaKeys(mode), o);
  return { order, mode };
}));
ipcMain.handle('sg:broker:cancel', (e, id) => brokerCall(e, async () => { await alpaca.cancel(cfg.broker, alpacaKeys(cfg.broker), id); return {}; }));
ipcMain.handle('sg:broker:close', (e, sym) => brokerCall(e, async () => {
  sym = String(sym || '').toUpperCase(); if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(sym)) throw new Error('zły symbol'); // przed pokazaniem w okienku
  // konto papierowe: bez pytania; na żywo: potwierdzenie
  if (!confirmLive(`Zamknąć całą pozycję ${sym} na prawdziwym koncie?`, 'Alpaca złoży zlecenie rynkowe przeciwne do pozycji.')) throw new Error('anulowano');
  return { order: await alpaca.close(cfg.broker, alpacaKeys(cfg.broker), sym) };
}));
ipcMain.handle('sg:broker:keys', e => { if (fromBroker(e)) openKeysWindow(); });
// panel „Portfel” na stronie: kapitał konta Alpaca (gdy są klucze bieżącego trybu), odświeżany co 15 s
let acctBusy = false;
async function pushAccount() {
  if (!win || win.isDestroyed() || acctBusy) return;
  const mode = cfg.broker, k = alpacaKeys(mode);
  const send = x => { if (win && !win.isDestroyed()) win.webContents.send('sg:broker:account', x); };
  if (!k) return send(null);
  acctBusy = true;
  try { const [a, p] = await Promise.all([alpaca.account(mode, k), alpaca.positions(mode, k)]); const { id, ...acc } = a; send({ mode, ...acc, positions: p.length, // numer konta nie jest stronie potrzebny
     list: p.map(x => ({ sym: x.sym, qty: x.qty, avg: x.avg, side: x.side, value: mode === 'paper' && !!cfg.valueHeld[x.sym] })), auto: !!cfg.value.on && mode === 'paper', t: Date.now() }); }
  catch (e) { send({ mode, error: String(e && e.message || e).slice(0, 160), t: Date.now() }); }
  finally { acctBusy = false; }
}
app.whenReady().then(() => { const t = setInterval(pushAccount, 15000); t.unref && t.unref(); });
ipcMain.handle('sg:broker:auto', (e, on) => { if (fromBroker(e)) setValue({ on: !!on }); return cfg.value.on; });
// ===== Value investing: skaner spółek poniżej wartości i automat wartości (value/*.js) =====
let valueWin, valueMsg = '';
const watchSyms = async () => { try { const l = JSON.parse(await win.webContents.executeJavaScript('JSON.stringify(typeof SYMBOLS!=="undefined"?SYMBOLS:[])')); return Array.isArray(l) ? l.filter(x => typeof x === 'string') : []; } catch { return []; } };
const valueOpt = () => ({ minMargin: cfg.value.minMargin, minScore: cfg.value.minScore, sellMargin: cfg.value.sellMargin, exitScore: cfg.value.exitScore });
const valueChanged = () => { if (valueWin && !valueWin.isDestroyed()) valueWin.webContents.send('sg:value:changed'); };
async function valueScan(extra = [], force = false) {
  const r = await valueData.scan({ extra: [...new Set([...extra, ...(await watchSyms()), ...(cfg.value.pinned || []), ...Object.keys(cfg.valueHeld)])], opt: valueOpt(), force,
    onProgress: m => { valueMsg = m; valueChanged(); } });
  valueMsg = ''; valueChanged(); syncPanelList(); return r;
}
// panele pokazują przypięte spółki + najlepsze okazje ze skanu; zmiana listy przeładowuje stronę (jak zapis w oknie Spółki).
// Gdy użytkownik sam zmienił listę w oknie Spółki (lista ≠ ostatnio ustawiona przez aplikację), tryb wyłącza się i zostaje jego lista.
let listBusy = false;
async function syncPanelList() {
  if (!cfg.value.autoList || listBusy || !win || win.isDestroyed()) return;
  const last = valueData.cached(); if (!last) return;
  listBusy = true;
  try {
    const cur = await watchSyms(); if (!cur.length) return;
    const applied = cfg.value.applied || [];
    if (applied.length && !valueList.same(cur, applied)) {
      cfg.value = { ...cfg.value, autoList: false }; save(); buildMenu(); valueChanged();
      if (Notification.isSupported()) new Notification({ title: 'Lista spółek ustawiona ręcznie', body: 'Panele pokazują teraz Twoją listę. Powrót do okazji ze skanera: menu Dane albo okno Skaner wartości.', silent: true }).show();
      return;
    }
    const want = valueList.desired(last.list, cfg.value.pinned);
    if (want.length < valueList.MIN) return;
    const syms = want.map(x => x.sym);
    if (valueList.same(cur, syms)) { if (!valueList.same(applied, syms)) { cfg.value = { ...cfg.value, applied: syms }; save(); } return; }
    cfg.value = { ...cfg.value, applied: syms }; save();
    await page(`WATCH.save(${JSON.stringify(want)})&&location.reload()`);
  } finally { listBusy = false; }
}
function setAutoList(on) {
  cfg.value = { ...cfg.value, autoList: !!on, applied: [] }; save(); buildMenu(); valueChanged();
  if (on) { if (valueData.cached()) syncPanelList(); else valueScan().catch(() => {}); }
}
const valueAuto = createValueAuto({ settings: () => cfg.value, mode: () => cfg.broker, keys: alpacaKeys, api: alpaca, scan: extra => valueScan(extra),
  held: () => cfg.valueHeld, setHeld: h => { cfg.valueHeld = h; save(); }, lastRun: () => cfg.valueRun || '', setLastRun: d => { cfg.valueRun = d; save(); },
  onEvent: e => {
    valueChanged(); if (brokerWin) brokerWin.webContents.send('sg:broker:changed');
    if (!Notification.isSupported() || e.action === 'skip') return;
    const n = new Notification({ title: e.action === 'error' ? `Automat wartości: błąd ${e.sym}` : `Automat wartości (papierowe): ${e.action === 'buy' ? 'KUP' : 'SPRZEDAJ'} ${e.sym}`,
      body: e.action === 'error' ? e.why : `${e.why} · cena $${(+e.price).toFixed(2)}, wartość godziwa $${(+e.fair).toFixed(2)}`, silent: true });
    n.on('click', openValueWindow); n.show();
  } });
// raz dziennie w trakcie sesji (sprawdzane co 10 min; pierwszy raz 2 min po uruchomieniu)
const valueTick = () => { if (cfg.value.on && cfg.broker === 'paper') valueAuto.run().then(valueChanged).catch(() => {}); };
app.whenReady().then(() => {
  valueData.configure({ file: path.join(app.getPath('userData'), 'wartosc.json') });
  setTimeout(valueTick, 120000); const t = setInterval(valueTick, 600000); t.unref && t.unref();
});
function openValueWindow() {
  if (valueWin) return valueWin.focus();
  valueWin = new BrowserWindow({ width: 1180, height: 820, minWidth: 860, minHeight: 520, parent: win, title: 'Skaner wartości — value investing', backgroundColor: '#0c1019',
    webPreferences: { preload: path.join(__dirname, 'preload-value.js'), contextIsolation: true, sandbox: true } });
  valueWin.setMenu(null); valueWin.loadFile(path.join(__dirname, 'value.html'));
  valueWin.on('page-title-updated', e => e.preventDefault());
  valueWin.on('closed', () => { valueWin = null; });
}
function setValue(upd) {
  if (upd.on && cfg.broker !== 'paper') upd.on = false;
  if (upd.on && !cfg.value.on) {
    const v = cfg.value, r = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Włącz automat wartości', 'Anuluj'], defaultId: 0, cancelId: 1, message: 'Włączyć automat value investing?',
      detail: `Tylko konto papierowe Alpaca (wirtualne pieniądze). Raz dziennie w trakcie sesji:\nKUP spółki z marginesem bezpieczeństwa od ${Math.round(v.minMargin * 100)}% i oceną jakości od ${v.minScore}/10 — po $${v.usd}, najwyżej ${v.maxPositions} spółek.\nSPRZEDAJ, gdy cena dojdzie do wartości godziwej albo fundamenty się pogorszą.\nBez stop-lossa — to inwestycja długoterminowa. Sygnały minutowe w panelach są tylko podglądem i nie składają zleceń.` });
    if (r !== 0) upd.on = false;
  }
  cfg.value = { ...cfg.value, ...upd }; save(); buildMenu(); valueChanged(); pushAccount();
  if (brokerWin) brokerWin.webContents.send('sg:broker:changed');
  if (['minMargin', 'minScore', 'sellMargin', 'exitScore'].some(k => k in upd)) { valueData.rescore(valueOpt()); syncPanelList(); }
  if (upd.on) valueTick();
}
const fromValue = e => sec.trustedSender(e, valueWin, local('value.html'));
async function valueCall(e, fn) { if (!fromValue(e)) return { ok: false, error: 'brak dostępu' }; try { return { ok: true, ...(await fn()) }; } catch (x) { return err(x); } }
ipcMain.handle('sg:value:state', e => valueCall(e, async () => {
  const last = valueData.cached();
  return { mode: cfg.broker, hasKeys: !!alpacaKeys('paper'), settings: cfg.value, held: cfg.valueHeld, lastRun: cfg.valueRun || '', log: valueAuto.log.slice(0, 30), busy: !!valueMsg, msg: valueMsg,
    watch: await watchSyms(), scan: last ? { t: last.t, count: last.count, detailed: last.detailed, source: last.source, list: last.list.slice(0, 250) } : null };
}));
// strona (panele): wycena śledzonych spółek z ostatniego skanu, portfel automatu, progi i dziennik; bez skanu — skan w tle
ipcMain.handle('sg:value:page', (e, syms) => {
  if (!fromPage(e)) return { ok: false };
  const want = new Set((Array.isArray(syms) ? syms : []).filter(x => typeof x === 'string').slice(0, 30));
  const last = valueData.cached();
  if ((!last || want.size && [...want].some(s => !last.list.some(x => x.sym === s) && !last.missing?.includes(s))) && !valueMsg) valueScan([...want]).catch(() => {});
  return { ok: true, t: last ? last.t : 0, source: last ? last.source : '', busy: !!valueMsg, msg: valueMsg, on: !!cfg.value.on && cfg.broker === 'paper',
    opt: valueOpt(), held: cfg.valueHeld, log: valueAuto.log.slice(0, 20), list: last ? last.list.filter(x => want.has(x.sym)) : [] };
});
ipcMain.handle('sg:value:scan', (e, force) => valueCall(e, async () => { await valueScan([], !!force); return {}; }));
ipcMain.handle('sg:value:set', (e, upd) => valueCall(e, async () => {
  const ok = { on: v => typeof v === 'boolean', usd: v => v >= 50 && v <= 100000, maxPositions: v => Number.isInteger(v) && v >= 1 && v <= 50,
    minMargin: v => v >= 0 && v <= 0.8, minScore: v => v >= 0 && v <= 10, sellMargin: v => v >= -0.5 && v <= 0.5, exitScore: v => v >= 0 && v <= 10 };
  const u = {}; for (const [k, v] of Object.entries(upd || {})) if (ok[k] && ok[k](v)) u[k] = v;
  if ('autoList' in (upd || {})) setAutoList(!!upd.autoList);
  if (Object.keys(u).length) setValue(u); return { settings: cfg.value };
}));
// przypięcie spółki do paneli (zostaje na liście obok okazji ze skanera)
ipcMain.handle('sg:value:pin', (e, sym, on) => valueCall(e, async () => {
  sym = String(sym || '').toUpperCase(); if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(sym)) throw new Error('zły symbol');
  let p = (cfg.value.pinned || []).filter(s => s !== sym); if (on) p = [...p, sym].slice(0, valueList.MAX);
  cfg.value = { ...cfg.value, pinned: p }; save(); valueChanged(); syncPanelList();
  return { pinned: p };
}));
ipcMain.handle('sg:value:run', e => valueCall(e, async () => valueAuto.run({ force: true })));
// dodanie spółki do listy śledzonych na stronie (przeładowuje stronę jak okno „Spółki”)
ipcMain.handle('sg:value:watch', (e, sym, name) => valueCall(e, async () => {
  sym = String(sym || '').toUpperCase(); if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(sym)) throw new Error('zły symbol');
  const r = await win.webContents.executeJavaScript(`(()=>{const l=WATCH.list.slice();if(l.some(x=>x.sym===${JSON.stringify(sym)}))return 'jest';if(l.length>=WATCH.MAX)return 'limit';l.push({sym:${JSON.stringify(sym)},name:${JSON.stringify(String(name || sym).slice(0, 60))}});if(!WATCH.save(l))return 'błąd';setTimeout(()=>location.reload(),50);return 'ok'})()`);
  if (r === 'limit') throw new Error('lista śledzonych spółek jest pełna (12) — usuń którąś w oknie Spółki');
  if (r === 'błąd') throw new Error('nie udało się zapisać listy');
  return { added: r === 'ok' };
}));
// ręczny zakup z okna skanera: rynkowe, całe akcje, bieżący tryb konta (na żywo z potwierdzeniem)
ipcMain.handle('sg:value:buy', (e, sym, qty) => valueCall(e, async () => {
  const mode = cfg.broker, k = alpacaKeys(mode); if (!k) throw new Error('brak kluczy Alpaca dla konta ' + (mode === 'live' ? 'na żywo' : 'papierowego'));
  const o = alpaca.buildOrder({ sym, side: 'buy', by: 'qty', qty: Math.floor(+qty), type: 'market', tif: 'day' });
  if (!confirmLive('Złożyć zlecenie na prawdziwym koncie?', `KUP ${o.qty} szt. ${o.symbol} po cenie rynkowej · DAY${worth(o)}`)) throw new Error('anulowano');
  const order = await alpaca.place(mode, k, o); if (brokerWin) brokerWin.webContents.send('sg:broker:changed');
  return { order, mode };
}));
ipcMain.handle('sg:value:broker', e => { if (fromValue(e)) openBrokerWindow(); });
ipcMain.handle('sg:value:keys', e => { if (fromValue(e)) openKeysWindow(); });
ipcMain.handle('sg:broker:mode', (e, m) => { if (fromBroker(e)) setBroker(m === 'live' ? 'live' : 'paper'); return cfg.broker; });

let tokenWin;
function openTokenWindow() {
  if (tokenWin) return tokenWin.focus();
  tokenWin = new BrowserWindow({ width: 520, height: 330, resizable: false, minimizable: false, parent: win, modal: false, title: 'Token GitHub', backgroundColor: '#0c1019',
    webPreferences: { preload: path.join(__dirname, 'preload-token.js'), contextIsolation: true, sandbox: true } });
  tokenWin.setMenu(null); tokenWin.loadFile(path.join(__dirname, 'token.html'));
  tokenWin.on('closed', () => { tokenWin = null; });
}
ipcMain.handle('sg:token:has', guard(fromToken, () => !!updater.getToken()));
ipcMain.handle('sg:token:set', guard(fromToken, (e, t) => { const ok = updater.setToken(t); if (ok && t) setTimeout(() => updater.check({ manual: true }), 300); return ok; }));
// status aktualizacji widoczny w oknie (dymek w prawym dolnym rogu)
function showUpdate(U) {
  const v = app.getVersion(), q = JSON.stringify;
  const m = {
    checking: ['busy', 'Sprawdzam aktualizacje…', 0],
    current: ['ok', `Masz najnowszą wersję (${v})`, 5000],
    available: ['info', `Dostępna wersja ${U.latest && U.latest.ver} — menu Aktualizacje`, 15000],
    downloading: ['busy', `Pobieram wersję ${U.latest && U.latest.ver}…`, 0],
    ready: ['ok', `Wersja ${U.staged && U.staged.ver} gotowa — zainstaluje się przy ponownym uruchomieniu`, 20000],
    error: ['err', 'Aktualizacje: ' + U.error, 12000],
  }[U.state];
  if (m) page(`window.SG_UPD&&SG_UPD(${q(m[0])},${q(m[1])},${m[2]})`);
}
updater.U.onchange = U => { buildMenu(); showUpdate(U); };

function create() {
  win = new BrowserWindow({
    ...cfg.bounds, minWidth: 900, minHeight: 600, title: NAME, backgroundColor: '#07090f', icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  win.on('page-title-updated', e => e.preventDefault()); // tytuł okna zawsze „Signal Grid US”
  win.webContents.on('did-finish-load', () => { win.webContents.executeJavaScript(HOOK).catch(() => {}); setTimeout(pushAccount, 800); setTimeout(syncPanelList, 1500); });
  win.webContents.on('console-message', (...a) => {
    if (!sec.isAppPage(win.webContents.getURL(), PAGE)) return; // polecenia przyjmujemy tylko od własnej strony
    const msg = typeof a[0] === 'object' && a[0].message !== undefined ? a[0].message : a[2];
    if (typeof msg === 'string' && msg.startsWith('SG_SIGNAL ')) { try { notifySignal(JSON.parse(msg.slice(10))); } catch {} }
    else if (typeof msg === 'string' && msg.startsWith('SG_FIT ')) { const v = msg.slice(7) === '1'; if (v !== fitPanels) { fitPanels = v; buildMenu(); } }
    else if (typeof msg === 'string' && msg.startsWith('SG_LAYOUTS ')) { try { layouts = sec.cleanLayouts(JSON.parse(msg.slice(11))); buildMenu(); } catch {} }
  });
  // przełącznik źródła na stronie zmienia hash → zapamiętaj go
  win.webContents.on('did-navigate-in-page', (e, url) => { const h = new URL(url).hash.slice(1); if (SOURCES.some(s => s[0] === h) && h !== cfg.source) { cfg.source = h; save(); buildMenu(); } });
  win.on('close', () => { cfg.bounds = win.getBounds(); save(); });
  load();
  // test dymny: SG_SMOKE=plik.png → zrzut po 15 s, błędy na stdout, wyjście
  // test dymny listy spółek: zapisuje 8 spółek i przeładowuje stronę, potem zwykły test dymny
  if (process.env.SG_SMOKE_WATCH) win.webContents.once('did-finish-load', () => setTimeout(() => page(`WATCH.save(${JSON.stringify(['AAPL','AMD','KO','SPY','NVDA','JPM','XOM','PLTR'].map(sym => ({ sym })))});location.reload()`), 1500));
  if (process.env.SG_SMOKE) setTimeout(async () => {
    if (process.env.SG_SMOKE_LAYOUT) { await page("Layout.saveAs('Test A')"); await new Promise(r => setTimeout(r, 400)); const v = Menu.getApplicationMenu().items.find(i => i.label === 'Widok').submenu.items; console.log('LAYOUT_MENU', v.map(i => i.label + (i.submenu ? '[' + i.submenu.items.map(x => x.label).join(',') + ']' : '')).join(' | ')); }
    if (process.env.SG_SMOKE_FIT) { fitToScreen(); await new Promise(r => setTimeout(r, 800)); console.log('FIT', JSON.stringify(win.getBounds()), JSON.stringify(screen.getPrimaryDisplay().workArea), await win.webContents.executeJavaScript('JSON.stringify({fit:Layout.fit,docH:document.documentElement.scrollHeight,winH:innerHeight})')); await win.webContents.capturePage().then(i => fs.writeFileSync('/tmp/fit.png', i.toPNG())); fitToScreen(); await new Promise(r => setTimeout(r, 500)); console.log('UNFIT', JSON.stringify(win.getBounds())); }
    if (process.env.SG_SMOKE_KEYS) { openKeysWindow(); await new Promise(r => setTimeout(r, 2500)); fs.writeFileSync('/tmp/keys.png', (await keysWin.webContents.capturePage()).toPNG()); console.log('KEYS', await keysWin.webContents.executeJavaScript('document.getElementById("s-twelvedata").textContent+" | "+document.getElementById("d-twelvedata").value+"/"+document.getElementById("m-twelvedata").value')); }
    if (process.env.SG_SMOKE_ACCOUNT) { for (const [i, eq] of [100000, 100120.5, 100342.25].entries()) { win.webContents.send('sg:broker:account', { mode: 'paper', equity: eq, lastEquity: 100000, cash: 97500, buyingPower: 195000, positions: 2, t: Date.now() }); await new Promise(r => setTimeout(r, 700)); } await new Promise(r => setTimeout(r, 1500)); }
    if (process.env.SG_SMOKE_VALUE) { openValueWindow(); await new Promise(r => setTimeout(r, 1500)); await valueWin.webContents.executeJavaScript('document.getElementById("scan").click()'); await new Promise(r => setTimeout(r, 4000)); fs.writeFileSync('/tmp/value.png', (await valueWin.webContents.capturePage()).toPNG()); console.log('VALUE', await valueWin.webContents.executeJavaScript('document.getElementById("msg").textContent+" | rows="+document.querySelectorAll("#rows tr").length+" | picks="+document.querySelectorAll("#rows tr.pick").length+" | errs="+JSON.stringify(window.__errs||[])')); }
    if (process.env.SG_SMOKE_BROKER) { openBrokerWindow(); await new Promise(r => setTimeout(r, 2500)); fs.writeFileSync('/tmp/broker.png', (await brokerWin.webContents.capturePage()).toPNG()); console.log('BROKER', await brokerWin.webContents.executeJavaScript('document.getElementById("msg").textContent+" | "+document.getElementById("mode").textContent+" | "+document.getElementById("sym-list").children.length')); }
    if (process.env.SG_SMOKE_FOCUS) { await page("[...document.querySelectorAll('.mdTab')][3].click()"); await new Promise(r => setTimeout(r, 3000)); console.log('FOCUS', await page('JSON.stringify({focus:SIM.focus,hist:document.querySelector(".hs-root select").value})')); }
    if (process.env.SG_SMOKE_WATCH) { await page("Watch.open();document.querySelector('.wl input').value='am';document.querySelector('.wl input').dispatchEvent(new Event('input'))"); await new Promise(r => setTimeout(r, 1200)); }
    const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.SG_SMOKE, img.toPNG());
    const r = await win.webContents.executeJavaScript('JSON.stringify({errs:window.__errs||[],mode:document.getElementById("mode").textContent,mkt:document.getElementById("mkt").textContent,sub:document.getElementById("sub").textContent,sig:SIM.stats.signals,hook:!!window.__sgHook,hash:location.hash,px:SIM.assets.map(a=>a.sym+"="+a.price.toFixed(2)).join(" "),res:(document.querySelector(".wl .res")||{}).textContent,hist:document.querySelector(".hs-st").textContent})');
    console.log('SMOKE', r, 'menu:', Menu.getApplicationMenu().items.map(i => i.label).join('|')); app.quit();
  }, 15000);
}

app.setName(NAME);
// dotyczy każdego okna: żadnych nowych okien, webview ani uprawnień; nawigacja tylko w obrębie tej samej strony aplikacji (przeładowanie)
app.on('web-contents-created', (e, wc) => {
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-attach-webview', ev => ev.preventDefault());
  const stay = ev => { let cur = ''; try { cur = fileURLToPath(new URL(wc.getURL())); } catch {} if (!cur || !sec.isAppPage(ev.url, cur)) ev.preventDefault(); };
  wc.on('will-navigate', stay); wc.on('will-redirect', stay); wc.on('will-frame-navigate', stay);
  wc.session.setPermissionRequestHandler((w, p, cb) => cb(false));
  wc.session.setPermissionCheckHandler(() => false);
});
app.setAboutPanelOptions({ applicationName: NAME, applicationVersion: app.getVersion(), iconPath: path.join(__dirname, 'icon.png') });
// przy uruchomieniu ze źródeł (npm start) Dock pokazuje ikonę Electron — podmieniamy na naszą
app.whenReady().then(() => { if (!app.isPackaged && app.dock) { try { app.dock.setIcon(path.join(__dirname, 'icon.png')); } catch {} } });
app.whenReady().then(() => { buildMenu(); create(); app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) create(); }); });
app.on('window-all-closed', () => app.quit());
// pobrana aktualizacja instaluje się przy zamknięciu
app.on('before-quit', () => { if (updater.U.state === 'ready') updater.install(false); });
app.whenReady().then(() => {
  // sprawdzenie od razu przy uruchomieniu (gdy strona się wczyta), potem co 6 h;
  // bez automatycznych aktualizacji tylko informuje o nowej wersji, nie pobiera
  const tick = () => updater.check({ auto: !!cfg.autoUpdate });
  if (win) win.webContents.once('did-finish-load', () => setTimeout(tick, 800)); else setTimeout(tick, 1500);
  setInterval(tick, 6 * 3600 * 1000);
});
