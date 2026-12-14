// Automat value investing — WYŁĄCZNIE konto papierowe Alpaca, osobny od automatu sygnałów minutowych (broker/auto.js).
// Raz dziennie w trakcie sesji regularnej:
//   1. skan spółek (value/data.js, wynik ważny kilka godzin),
//   2. SPRZEDAJ trzymane spółki, które osiągnęły wartość godziwą albo straciły jakość (value/model.js → exitReason),
//   3. KUP najlepsze okazje (margines bezpieczeństwa i ocena jakości od progów) za stałą kwotę, całe akcje, zlecenie rynkowe DAY,
//      do limitu liczby spółek w portfelu wartości.
// Bez stop-lossa i take-profitu: to inwestycja na miesiące, wyjściem jest osiągnięcie wycen, nie ruch ceny o 1–2%.
// Spółki kupione przez ten automat są zapamiętane (held); automat sygnałów minutowych ich nie rusza, a ten nie kupuje spółek,
// w których jest już inna pozycja albo czekające zlecenie.
const model = require('./model');
const DEFAULTS = { on: false, usd: 1000, maxPositions: 10, minMargin: 0.25, minScore: 6, sellMargin: 0, exitScore: 4 };
const OPEN = new Set(['new', 'accepted', 'pending_new', 'partially_filled', 'held', 'accepted_for_bidding']);
const opt = s => ({ minMargin: s.minMargin, minScore: s.minScore, sellMargin: s.sellMargin, exitScore: s.exitScore });

function createValueAuto({ settings, mode, keys, api, scan, held, setHeld, lastRun, setLastRun, now = () => Date.now(), onEvent = () => {} }) {
  const log = [];
  let busy = false;
  const S = () => ({ ...DEFAULTS, ...(settings() || {}) });
  function push(e) { const x = { t: now(), ...e }; log.unshift(x); if (log.length > 50) log.pop(); onEvent(x); return x; }
  const day = () => new Date(now()).toISOString().slice(0, 10);

  // force: uruchomienie ręczne (pomija „raz dziennie”, ale nie wymogi konta papierowego i otwartego rynku)
  async function run({ force = false } = {}) {
    const s = S();
    if (!s.on && !force) return { skipped: 'automat wartości wyłączony' };
    if (mode() !== 'paper') return { skipped: 'automat wartości działa tylko na koncie papierowym' };
    if (!force && lastRun() === day()) return { skipped: 'dzisiaj już działał' };
    const k = keys('paper'); if (!k) return { skipped: 'brak kluczy konta papierowego' };
    if (busy) return { skipped: 'skan w toku' };
    busy = true;
    const done = [];
    try {
      const c = await api.clock('paper', k);
      if (!c.open) return { skipped: 'rynek zamknięty' };
      let H = { ...(held() || {}) };
      const [positions, orders] = await Promise.all([api.positions('paper', k), api.orders('paper', k)]);
      const pos = Object.fromEntries(positions.map(p => [p.sym, p]));
      // spółki sprzedane ręcznie (albo inaczej) znikają z portfela wartości
      for (const sym of Object.keys(H)) if (!pos[sym] && !orders.some(o => o.sym === sym && OPEN.has(o.status))) delete H[sym];
      const r = await scan(Object.keys(H));
      const by = Object.fromEntries(r.list.map(e => [e.sym, model.evaluate(e, opt(s))]));
      // 1) wyjścia
      for (const sym of Object.keys(H)) {
        const e = by[sym], why = model.exitReason(e, opt(s));
        if (!why || !pos[sym] || pos[sym].side !== 'long') continue;
        try { const o = await api.close('paper', k, sym); delete H[sym]; done.push(push({ sym, side: 'SELL', action: 'close', why, price: e.price, fair: e.fair, order: { id: o.id, status: o.status } })); }
        catch (x) { done.push(push({ sym, side: 'SELL', action: 'error', why: String(x && x.message || x).slice(0, 200) })); }
      }
      // 2) wejścia
      const free = s.maxPositions - Object.keys(H).length;
      const picks = r.list.map(e => by[e.sym]).filter(e => e.pick && !H[e.sym] && !pos[e.sym] && !orders.some(o => o.sym === e.sym && OPEN.has(o.status)));
      for (const e of picks.slice(0, Math.max(0, free))) {
        const qty = Math.floor(s.usd / e.price);
        if (qty < 1) { done.push(push({ sym: e.sym, side: 'BUY', action: 'skip', why: `jedna akcja ($${e.price.toFixed(2)}) droższa niż kwota $${s.usd}` })); continue; }
        try {
          const o = await api.place('paper', k, api.buildOrder({ sym: e.sym, side: 'buy', by: 'qty', qty, type: 'market', tif: 'day', auto: true, tag: 'val' }));
          H[e.sym] = { t: now(), price: e.price, fair: e.fair, margin: e.margin, score: e.score };
          done.push(push({ sym: e.sym, side: 'BUY', action: 'buy', why: `margines ${Math.round(e.margin * 100)}%, ocena ${e.score}/10`, price: e.price, fair: e.fair, order: { id: o.id, status: o.status, qty: o.qty } }));
        } catch (x) { done.push(push({ sym: e.sym, side: 'BUY', action: 'error', why: String(x && x.message || x).slice(0, 200) })); }
      }
      setHeld(H); setLastRun(day());
      return { done, held: H, picks: picks.length };
    } catch (x) {
      return { error: String(x && x.message || x).slice(0, 200), done };
    } finally { busy = false; }
  }
  return { run, log, get busy() { return busy; } };
}

module.exports = { createValueAuto, DEFAULTS };
