const $ = id => document.getElementById(id);
const IDS = ['eodhd', 'twelvedata', 'stooq'];
let info = [];
function show() {
  for (const id of IDS) {
    const p = info.find(x => x.id === id) || {};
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
  for (const id of IDS) {
    const v = $('k-' + id).value.trim(); if (v) keys[id] = v;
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
