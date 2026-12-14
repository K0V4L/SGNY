// Lista spółek w panelach przy włączonym „Panele: przypięte + okazje ze skanera”:
// najpierw spółki przypięte przez użytkownika (np. AAPL, NVDA), potem najlepsze okazje value ze skanu (kolejność rankingu),
// razem najwyżej MAX; gdy okazji jest mało — dopełnienie spółkami z najwyższym marginesem, żeby było co najmniej MIN (wymóg okna Spółki).
const MAX = 10, MIN = 3;
const SYM = /^[A-Z][A-Z0-9.\-]{0,9}$/;

function desired(scanList, pinned, { max = MAX } = {}) {
  const out = [], has = s => out.some(x => x.sym === s);
  const by = Object.fromEntries((scanList || []).map(e => [e.sym, e]));
  for (const s of pinned || []) if (SYM.test(s) && !has(s) && out.length < max) out.push({ sym: s, name: (by[s] && by[s].name) || s, px: (by[s] && by[s].price) || 0 });
  for (const e of scanList || []) { if (out.length >= max) break; if (e.pick && SYM.test(e.sym) && !has(e.sym)) out.push({ sym: e.sym, name: e.name || e.sym, px: e.price || 0 }); }
  const rest = (scanList || []).filter(e => !has(e.sym) && e.margin != null && SYM.test(e.sym)).sort((a, b) => b.margin - a.margin);
  for (const e of rest) { if (out.length >= MIN) break; out.push({ sym: e.sym, name: e.name || e.sym, px: e.price || 0 }); }
  return out;
}
const same = (a, b) => a.length === b.length && a.every((s, i) => s === b[i]);

module.exports = { desired, same, MAX, MIN };
