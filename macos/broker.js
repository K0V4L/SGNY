// Okno „Konto Alpaca”: stan konta, pozycje, zlecenia i formularz nowego zlecenia.
// Wszystkie zapytania wykonuje proces główny (window.broker → ipc), zlecenia na koncie na żywo potwierdza okno systemowe.
const $ = id => document.getElementById(id);
const money = v => v === null || v === undefined || isNaN(v) ? '—' : (v < 0 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtyTxt = v => v === null || v === undefined ? '—' : (+v).toLocaleString('pl-PL', { maximumFractionDigits: 6 });
const pct = v => v === null || v === undefined || isNaN(v) ? '' : (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
const cls = v => v > 0 ? 'up' : v < 0 ? 'dn' : '';
const STATUS = { new: 'przyjęte', accepted: 'przyjęte', pending_new: 'wysyłane', partially_filled: 'częściowo', filled: 'wykonane', canceled: 'anulowane',
  expired: 'wygasłe', rejected: 'odrzucone', pending_cancel: 'anulowanie…', replaced: 'zastąpione', held: 'wstrzymane', done_for_day: 'koniec dnia', stopped: 'zatrzymane', suspended: 'zawieszone' };
const OPEN = new Set(['new', 'accepted', 'pending_new', 'partially_filled', 'held', 'accepted_for_bidding']);
const GONE = new Set(['canceled', 'expired', 'replaced']);
let lastState = null, side = 'buy', mode = 'paper', prices = {}, busy = false, timer = null;

function msg(t, kind) { $('msg').textContent = t || ''; $('msg').className = kind || ''; }
function cell(tr, text, c) { const td = document.createElement('td'); td.textContent = text; if (c) td.className = c; tr.appendChild(td); return td; }

function render(s) {
  mode = s.mode;
  $('mode').textContent = mode === 'live' ? 'NA ŻYWO · PRAWDZIWE PIENIĄDZE' : 'PAPIEROWE';
  $('mode').className = 'badge ' + mode;
  $('m-paper').className = mode === 'paper' ? 'on' : ''; $('m-live').className = mode === 'live' ? 'on' : '';
  $('setup').hidden = !!s.account; $('main').hidden = !s.account;
  updGo();
  if (!s.account) { $('acct').textContent = ''; $('clock').textContent = ''; return; }
  const a = s.account;
  $('acct').textContent = `konto ${a.id || ''} · ${a.status || ''}${a.blocked ? ' · HANDEL ZABLOKOWANY' : ''}`;
  $('k-eq').textContent = money(a.equity);
  const day = a.equity - a.lastEquity; $('k-day').textContent = a.lastEquity ? `${money(day)} ${pct(day / a.lastEquity * 100)}` : '—'; $('k-day').className = cls(day);
  $('k-cash').textContent = money(a.cash); $('k-bp').textContent = money(a.buyingPower); $('k-pos').textContent = s.positions.length;
  if (s.clock) {
    const t = new Date(s.clock.open ? s.clock.next_close : s.clock.next_open);
    const hm = t.toLocaleString('pl-PL', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    $('clock').textContent = s.clock.open ? `Rynek otwarty · zamknięcie ${hm}` : `Rynek zamknięty · otwarcie ${hm}`;
  }
  const pos = $('pos'); pos.textContent = '';
  if (!s.positions.length) { const tr = pos.insertRow(); const td = cell(tr, 'Brak otwartych pozycji.', 'empty'); td.colSpan = 7; }
  for (const p of s.positions) {
    const tr = pos.insertRow();
    cell(tr, p.sym); cell(tr, qtyTxt(p.qty) + (p.side === 'short' ? ' (krótka)' : ''), 'r'); cell(tr, money(p.avg), 'r'); cell(tr, money(p.price), 'r'); cell(tr, money(p.value), 'r');
    cell(tr, `${money(p.pl)} ${pct(p.plPct)}`, 'r ' + cls(p.pl));
    const b = document.createElement('button'); b.textContent = 'Zamknij'; b.onclick = () => act(() => window.broker.close(p.sym), `Zlecenie zamknięcia ${p.sym} wysłane.`);
    cell(tr, '').appendChild(b);
    if (p.price) prices[p.sym] = p.price;
  }
  renderAuto(s.auto || {});
  const ord = $('ord'); ord.textContent = '';
  // filtr: Alpaca nie pozwala usuwać zleceń z historii, więc anulowane i wygasłe można tylko ukryć
  const hide = $('hide-canceled').checked, list = hide ? s.orders.filter(o => !GONE.has(o.status)) : s.orders;
  const nHidden = s.orders.length - list.length; $('hidden-n').textContent = nHidden ? `(ukryto ${nHidden})` : '';
  if (!list.length) { const tr = ord.insertRow(); const td = cell(tr, nHidden ? 'Brak innych zleceń.' : 'Brak zleceń.', 'empty'); td.colSpan = 8; }
  for (const o of list) {
    const tr = ord.insertRow();
    cell(tr, new Date(o.created).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }));
    const sc = cell(tr, o.sym); if (o.auto) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = 'AUTO'; t.title = 'złożone przez automat'; sc.appendChild(t); }
    cell(tr, o.side === 'buy' ? 'kupno' : 'sprzedaż', o.side === 'buy' ? 'up' : 'dn');
    cell(tr, o.qty !== null ? qtyTxt(o.qty) : money(o.notional), 'r');
    cell(tr, (o.type === 'limit' ? 'limit ' + money(o.limit) : o.type === 'market' ? 'rynkowe' : o.type === 'stop' ? 'stop ' + money(o.stop) : o.type) + (o.cls === 'bracket' ? ' + SL/TP' : '') + ' · ' + o.tif.toUpperCase());
    cell(tr, o.filled ? `${qtyTxt(o.filled)} @ ${money(o.avgFill)}` : '—', 'r');
    cell(tr, STATUS[o.status] || o.status);
    const td = cell(tr, '');
    if (OPEN.has(o.status)) { const b = document.createElement('button'); b.textContent = 'Anuluj'; b.onclick = () => act(() => window.broker.cancel(o.id), 'Zlecenie anulowane.'); td.appendChild(b); }
  }
  est();
}

function renderAuto(a) {
  const paper = mode === 'paper', on = !!a.on;
  $('auto').className = 'auto' + (on ? ' on' : ''); $('auto-sw').className = 'sw' + (on ? ' on' : ''); $('auto-sw').disabled = !paper;
  $('auto-t').textContent = !paper ? 'Automat działa tylko na koncie papierowym' : on ? 'Automat value investing włączony' : 'Automat value investing wyłączony';
  $('auto-d').textContent = paper ? `Raz dziennie w sesji · KUP: spółki z marginesem bezpieczeństwa od ${Math.round((a.minMargin || 0) * 100)}% i oceną od ${a.minScore}/10, po $${a.usd} · SPRZEDAJ: cena = wartość godziwa lub słabsze fundamenty · portfel ${a.held || 0}/${a.maxPositions} spółek${a.lastRun ? ' · ostatnio ' + a.lastRun : ''} · Skaner wartości: ⌘U` : '';
  const log = a.log || [], tb = $('autolog'); $('autolog-w').hidden = !log.length; tb.textContent = '';
  for (const e of log) {
    const tr = tb.insertRow();
    cell(tr, new Date(e.t).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' })); cell(tr, e.sym);
    cell(tr, e.side === 'BUY' ? 'KUP' : 'SPRZEDAJ', e.side === 'BUY' ? 'up' : 'dn');
    cell(tr, e.action === 'buy' ? `zakup ${qtyTxt(e.order.qty)} szt. · ${e.why}` : e.action === 'close' ? `zamknięcie pozycji · ${e.why}` : e.action === 'skip' ? 'pominięte: ' + e.why : 'błąd: ' + e.why, e.action === 'error' ? 'dn' : '');
  }
}
async function refresh(quiet) {
  if (busy) return;
  if (!quiet) msg('Pobieram dane konta…');
  const s = await window.broker.state();
  if (!s.ok) { msg(s.error, 'err'); return; }
  lastState = s; render(s);
  if (!quiet || $('msg').className === 'err') msg(s.account ? `Zaktualizowano ${new Date().toLocaleTimeString('pl-PL')}` : '');
}
async function symbols() {
  const r = await window.broker.symbols(); if (!r.ok) return;
  Object.assign(prices, r.prices);
  const dl = $('sym-list'); dl.textContent = '';
  for (const s of r.syms) { const o = document.createElement('option'); o.value = s; dl.appendChild(o); }
  if (!$('sym').value && r.syms.length) $('sym').value = r.syms[0];
  est();
}
async function act(fn, okText) {
  busy = true; msg('Wysyłam…');
  try { const r = await fn(); busy = false; if (!r.ok) { msg(r.error === 'anulowano' ? 'Anulowano.' : r.error, r.error === 'anulowano' ? '' : 'err'); return r; } await refresh(true); msg(okText, 'ok'); return r; }
  finally { busy = false; }
}

function form() {
  return { sym: $('sym').value.trim().toUpperCase(), side, by: $('by').value, qty: $('qty').value, notional: $('qty').value,
    type: $('type').value, limit: $('limit').value, tif: $('tif').value, ext: $('ext').checked };
}
function est() {
  const f = form(), px = f.type === 'limit' && +f.limit > 0 ? +f.limit : prices[f.sym], v = +f.qty;
  const frac = f.by === 'notional' || (v > 0 && !Number.isInteger(v));
  let t = '';
  if (px && v > 0) t = f.by === 'notional' ? `≈ ${qtyTxt(Math.floor(v / px * 1e4) / 1e4)} akcji przy cenie ${money(px)}` : `≈ ${money(v * px)} przy cenie ${money(px)}`;
  else if (!px && f.sym) t = 'Brak bieżącej ceny tej spółki w aplikacji.';
  if (frac) t += (t ? ' · ' : '') + 'ułamki akcji: tylko ważność do końca dnia';
  $('est').textContent = t;
}
function updGo() {
  const live = mode === 'live';
  $('go').textContent = (side === 'buy' ? 'Kup' : 'Sprzedaj') + (live ? ' — prawdziwe pieniądze' : ' (papierowe)');
  $('go').className = 'go ' + side;
}
function setSide(s) { side = s; $('buy').className = 'buy' + (s === 'buy' ? ' on' : ''); $('sell').className = 'sell' + (s === 'sell' ? ' on' : ''); updGo(); }

$('buy').onclick = () => setSide('buy'); $('sell').onclick = () => setSide('sell');
$('by').onchange = () => { $('qty-l').textContent = $('by').value === 'notional' ? 'Kwota (USD)' : 'Liczba akcji'; $('qty').value = $('by').value === 'notional' ? 100 : 1; est(); };
$('type').onchange = () => { const lim = $('type').value === 'limit'; $('limit').disabled = !lim; $('ext').disabled = !lim; if (!lim) $('ext').checked = false;
  if (lim && !$('limit').value && prices[form().sym]) $('limit').value = prices[form().sym].toFixed(2); est(); };
for (const id of ['sym', 'qty', 'limit']) $(id).oninput = est;
$('f').onsubmit = async e => {
  e.preventDefault();
  $('go').disabled = true;
  try {
    const r = await act(() => window.broker.order(form()), '');
    if (r && r.ok) msg(`Zlecenie ${r.order.side === 'buy' ? 'kupna' : 'sprzedaży'} ${r.order.sym} złożone (${STATUS[r.order.status] || r.order.status}).`, 'ok');
  } finally { $('go').disabled = false; }
};
$('hide-canceled').checked = localStorage.getItem('sg-hide-canceled') !== '0'; // domyślnie ukryte
$('hide-canceled').onchange = () => { localStorage.setItem('sg-hide-canceled', $('hide-canceled').checked ? '1' : '0'); if (lastState) render(lastState); };
$('refresh').onclick = () => { refresh(); symbols(); };
$('openKeys').onclick = () => window.broker.keys();
$('auto-sw').onclick = async () => { await window.broker.auto(!$('auto-sw').classList.contains('on')); refresh(true); };
$('m-paper').onclick = () => window.broker.mode('paper');
$('m-live').onclick = () => window.broker.mode('live');
window.broker.onChanged(() => refresh());

refresh(); symbols();
timer = setInterval(() => { if (!document.hidden) refresh(true); }, 10000);
