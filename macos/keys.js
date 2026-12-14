const $ = id => document.getElementById(id);
const IDS = ['alpaca', 'eodhd', 'twelvedata', 'stooq'];
const ALPACA = ['alpaca_paper_id', 'alpaca_paper_secret', 'alpaca_live_id', 'alpaca_live_secret'];
let info = [];
function show() {
  for (const m of ['paper', 'live']) {
    const p = info.find(x => x.id === 'alpaca_' + m) || {}, s = $('s-alpaca_' + m);
    s.innerHTML = p.hasKey ? '<b>Klucze zapisane.</b>' : 'Brak kluczy.';
    if (p.hasKey) { const x = document.createElement('button'); x.className = 'x'; x.textContent = 'Usuń klucze'; x.onclick = async () => { await window.sg.saveKeys({ keys: { ['alpaca_' + m + '_id']: null, ['alpaca_' + m + '_secret']: null } }); load(); }; s.appendChild(x); }
  }
  for (const id of IDS) {
    const p = info.find(x => x.id === id) || {};
    if (id === 'alpaca') { const L = p.limits || {}; $('m-alpaca').value = L.perMin || ''; continue; }
    const s = $('s-' + id);
    s.innerHTML = '';
    const b = document.createElement('span');
    b.innerHTML = p.hasKey ? '<b>Klucz zapisany.</b>' : 'Brak klucza.';
    s.appendChild(b);
    if (p.limits && p.limits.perDay) s.appendChild(document.createTextNode(` Dziś zużyto ${p.used} z ${p.limits.perDay}.`));
    if (p.hasKey) { const x = document.createElement('button'); x.className = 'x'; x.textContent = 'Usuń klucz'; x.onclick = async () => { await window.sg.saveKeys({ keys: { [id]: null } }); load(); }; s.appendChild(x); }
    const L = p.limits || {};
    if ($('d-' + id)) $('d-' + id).value = L.perDay || '';
    if ($('m-' + id)) $('m-' + id).value = L.perMin || '';
  }
}
async function load() { info = await window.sg.info(); show(); }
document.querySelectorAll('a[data-url]').forEach(a => a.onclick = () => window.sg.open(a.dataset.url));
$('ok').onclick = async () => {
  const keys = {}, limits = {};
  for (const id of ALPACA) { const v = $('k-' + id).value.trim(); if (v) keys[id] = v; }
  for (const m of ['paper', 'live']) if (!keys[`alpaca_${m}_id`] !== !keys[`alpaca_${m}_secret`]) { $('msg').textContent = 'Alpaca: wpisz razem Key ID i Secret.'; return; }
  for (const id of IDS) {
    const v = $('k-' + id) && $('k-' + id).value.trim(); if (v) keys[id] = v;
    const L = {}; const d = $('d-' + id), m = $('m-' + id);
    if (d && +d.value > 0) L.perDay = Math.round(+d.value);
    if (m && +m.value > 0) L.perMin = Math.round(+m.value);
    limits[id] = L;
  }
  const ok = await window.sg.saveKeys({ keys, limits });
  $('msg').textContent = ok ? 'Zapisano.' : 'Nie udało się zapisać kluczy (szyfrowanie niedostępne).';
  if (ok) window.close();
};
$('cancel').onclick = () => window.close();
load();
