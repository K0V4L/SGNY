// Okno „Skaner wartości”: ranking spółek z wyceną, ustawienia i przełącznik automatu value investing.
// Dane i zlecenia przez proces główny (window.value → ipc).
window.__errs = []; window.addEventListener('error', e => window.__errs.push(String(e.message)));
const $ = id => document.getElementById(id);
const usd = v => v === null || v === undefined || isNaN(v) ? '—' : '$' + (+v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pc = (v, d = 0) => v === null || v === undefined || isNaN(v) ? '—' : (v * 100).toFixed(d) + '%';
const x2 = v => v === null || v === undefined || isNaN(v) ? '—' : (+v).toFixed(1);
let S = null, sortK = null, sortDir = -1, busy = false;

function msg(t, kind) { $('msg').textContent = t || ''; $('msg').className = kind || ''; }
function cell(tr, text, c) { const td = document.createElement('td'); if (text instanceof Node) td.appendChild(text); else td.textContent = text; if (c) td.className = c; tr.appendChild(td); return td; }
function btn(text, fn, title) { const b = document.createElement('button'); b.textContent = text; b.onclick = fn; if (title) b.title = title; return b; }

function render() {
  if (!S) return;
  const paper = S.mode === 'paper', st = S.settings, on = !!st.on && paper;
  $('mode').textContent = paper ? 'PAPIEROWE' : 'NA ŻYWO · PRAWDZIWE PIENIĄDZE'; $('mode').className = 'badge ' + (paper ? 'paper' : 'live');
  $('auto').className = 'auto' + (on ? ' on' : ''); $('auto-sw').className = 'sw' + (on ? ' on' : ''); $('auto-sw').disabled = !paper;
  $('auto-t').textContent = !paper ? 'Automat działa tylko na koncie papierowym' : on ? 'Automat value investing włączony' : 'Automat value investing wyłączony';
  const nHeld = Object.keys(S.held || {}).length;
  $('auto-d').textContent = paper ? `raz dziennie w sesji · portfel ${nHeld}/${st.maxPositions} spółek${S.lastRun ? ' · ostatni przebieg ' + S.lastRun : ''}${S.hasKeys ? '' : ' · brak kluczy konta papierowego (⌘K)'}` : '';
  $('run').disabled = !paper || !S.hasKeys || busy;
  $('s-margin').value = String(st.minMargin); $('s-score').value = String(st.minScore); $('s-usd').value = String(st.usd); $('s-max').value = String(st.maxPositions);
  $('autolist').checked = !!st.autoList;
  $('s-sell').value = String(st.sellMargin); $('s-exit').value = String(st.exitScore);
  $('scan').disabled = S.busy || busy; $('scan').textContent = S.busy ? 'Skanuję…' : 'Skanuj teraz';
  if (S.busy && S.msg) msg('Skanuję: ' + S.msg + '…');
  const sc = S.scan;
  $('when').textContent = sc ? `${sc.source} · ${new Date(sc.t).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${sc.count} spółek, szczegóły ${sc.detailed}` : '';
  const q = $('q').value.trim().toLowerCase(), only = $('only').checked;
  let list = sc ? sc.list.map(e => ({ ...e, fcfYield: e.fcf > 0 && e.shares > 0 && e.price > 0 ? e.fcf / e.shares / e.price : e.fcf < 0 ? -1 : null })) : [];
  const picks = list.filter(e => e.pick).length;
  if (only) list = list.filter(e => e.pick || (S.held || {})[e.sym] || (st.pinned || []).includes(e.sym));
  if (q) list = list.filter(e => (e.sym + ' ' + (e.name || '')).toLowerCase().includes(q));
  if (sortK) list.sort((a, b) => { const x = a[sortK], y = b[sortK]; if (x == null) return 1; if (y == null) return -1; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sortDir; });
  $('cnt').textContent = sc ? `${picks} okazji z ${sc.list.length}` : '';
  const tb = $('rows'); tb.textContent = '';
  for (const e of list.slice(0, 250)) {
    const tr = tb.insertRow(); tr.className = (e.pick ? 'pick' : '') + ((S.held || {})[e.sym] ? ' held' : '');
    const b = document.createElement('b'); b.textContent = e.sym; cell(tr, b); cell(tr, e.name || '', 'nm').title = e.sector ? `${e.name} · ${e.sector}` : e.name;
    cell(tr, usd(e.price), 'r');
    const fv = cell(tr, usd(e.fair), 'r'); const m = e.methods || {};
    fv.title = `Graham: ${usd(m.graham)} · Graham ze wzrostem (${x2(e.growth)}%): ${usd(m.grahamGrowth)} · DCF: ${usd(m.dcf)}`;
    cell(tr, pc(e.margin), 'r ' + (e.margin >= st.minMargin ? 'up' : e.margin > 0 ? 'mid' : e.margin != null ? 'dn' : ''));
    const sb = document.createElement('span');
    if (e.score != null) { const bar = document.createElement('span'); bar.className = 'bar'; const i = document.createElement('i'); i.style.width = e.score * 10 + '%'; i.style.background = e.score >= st.minScore ? '#37e2a6' : e.score >= st.exitScore ? '#f5c451' : '#ff5d73'; bar.appendChild(i); sb.appendChild(bar); }
    sb.appendChild(document.createTextNode(e.score != null ? e.score.toFixed(1) : '—'));
    const sct = cell(tr, sb); sct.title = (e.passed && e.passed.length ? '✓ ' + e.passed.join('\n✓ ') : '') + (e.failed && e.failed.length ? '\n✗ ' + e.failed.join('\n✗ ') : '') + (e.detail ? '' : '\n(bez szczegółów finansowych)');
    cell(tr, e.pe > 0 ? x2(e.pe) : e.eps < 0 ? 'strata' : '—', 'r'); cell(tr, x2(e.pb), 'r'); cell(tr, pc(e.roe), 'r');
    cell(tr, e.debtToEquity != null ? e.debtToEquity.toFixed(0) + '%' : '—', 'r'); cell(tr, e.fcfYield === -1 ? 'ujemne' : pc(e.fcfYield, 1), 'r'); cell(tr, e.drawdown != null ? '−' + pc(e.drawdown) : '—', 'r' + (e.drawdown >= 0.2 ? ' mid' : ''));
    const act = document.createElement('span');
    const pinned = (st.pinned || []).includes(e.sym);
    if (st.autoList) { const pb = btn(pinned ? '📌 Odepnij' : '📌 Przypnij', () => pin(e, !pinned), pinned ? 'Zdejmij z paneli (zostanie, jeśli jest okazją)' : 'Zawsze pokazuj w panelach, obok okazji'); if (pinned) pb.className = 'pri'; act.appendChild(pb); }
    else if (!(S.watch || []).includes(e.sym)) act.appendChild(btn('+ Lista', () => watch(e), 'Dodaj do śledzonych spółek (przeładuje główne okno)'));
    act.appendChild(document.createTextNode(' '));
    act.appendChild(btn('Kup', () => buy(e), `Kup ${Math.max(1, Math.floor(st.usd / e.price))} szt. po cenie rynkowej (${paper ? 'konto papierowe' : 'PRAWDZIWE pieniądze'})`));
    cell(tr, act);
  }
  $('empty').hidden = !!list.length;
  $('empty').textContent = !sc ? (S.busy ? 'Skanuję spółki — pierwszy skan trwa ok. minuty…' : 'Brak skanu — kliknij „Skanuj teraz”.') : only ? 'Brak okazji przy obecnych progach — obniż margines lub ocenę albo odznacz „tylko okazje”.' : 'Brak spółek.';
  const log = S.log || [], lt = $('log'); $('log-w').hidden = !log.length; lt.textContent = '';
  for (const x of log) {
    const tr = lt.insertRow();
    cell(tr, new Date(x.t).toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })); cell(tr, x.sym);
    cell(tr, x.side === 'BUY' ? 'KUP' : 'SPRZEDAJ', x.side === 'BUY' ? 'up' : 'dn');
    cell(tr, x.action === 'buy' ? `zakup ${x.order && x.order.qty || ''} szt. · ${x.why}` : x.action === 'close' ? `zamknięcie · ${x.why}` : x.action === 'skip' ? 'pominięte: ' + x.why : 'błąd: ' + x.why, x.action === 'error' ? 'dn' : '');
  }
}

async function refresh() { const r = await window.value.state(); if (r && r.ok) { S = r; render(); } else msg(r && r.error || 'brak odpowiedzi', 'err'); }
async function act(fn, ok) { busy = true; render(); try { const r = await fn(); if (r && !r.ok) msg(r.error, 'err'); else if (ok) msg(typeof ok === 'function' ? ok(r) : ok, 'ok'); return r; } finally { busy = false; await refresh(); } }
async function watch(e) { await act(() => window.value.watch(e.sym, e.name), r => r.added ? `${e.sym} dodana do śledzonych spółek.` : `${e.sym} już jest na liście.`); }
async function pin(e, on) { await act(() => window.value.pin(e.sym, on), on ? `${e.sym} przypięta do paneli.` : `${e.sym} odpięta.`); }
async function buy(e) {
  const qty = Math.max(1, Math.floor(S.settings.usd / e.price));
  await act(() => window.value.buy(e.sym, qty), r => `Zlecenie kupna ${qty} szt. ${e.sym} złożone (${r.mode === 'live' ? 'konto na żywo' : 'konto papierowe'}).`);
}
const setNum = (k, el) => $(el).onchange = () => act(() => window.value.set({ [k]: Number($(el).value) }));
setNum('minMargin', 's-margin'); setNum('minScore', 's-score'); setNum('usd', 's-usd'); setNum('maxPositions', 's-max'); setNum('sellMargin', 's-sell'); setNum('exitScore', 's-exit');
$('auto-sw').onclick = () => act(() => window.value.set({ on: !$('auto-sw').classList.contains('on') }));
$('run').onclick = () => act(() => window.value.run(), r => r.skipped ? 'Automat: ' + r.skipped : r.error ? 'Błąd: ' + r.error : `Automat: ${r.done.filter(x => x.action === 'buy').length} zakupów, ${r.done.filter(x => x.action === 'close').length} sprzedaży, ${r.picks} okazji.`);
$('scan').onclick = () => act(() => window.value.scan(true), 'Skan zakończony.');
$('openBroker').onclick = () => window.value.broker();
$('autolist').onchange = () => act(() => window.value.set({ autoList: $('autolist').checked }), $('autolist').checked ? 'Panele: przypięte spółki + okazje ze skanera.' : 'Panele: Twoja lista z okna Spółki.');
$('q').oninput = render; $('only').onchange = render;
for (const th of document.querySelectorAll('th[data-k]')) th.onclick = () => { const k = th.dataset.k; sortDir = sortK === k ? -sortDir : (k === 'sym' || k === 'name' || k === 'pe' || k === 'pb' || k === 'debtToEquity' ? 1 : -1); sortK = k; render(); };
window.value.onChanged(() => refresh());
refresh().then(() => { if (S && !S.scan && !S.busy) $('scan').click(); });
