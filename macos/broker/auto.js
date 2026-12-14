// Automatyczne zlecenia z sygnałów — WYŁĄCZNIE konto papierowe Alpaca.
// Sygnał KUP: dokupuje akcje za stałą kwotę (zlecenie kwotowe, rynkowe, DAY), dopóki pozycja w spółce nie przekroczy limitu.
// Sygnał SPRZEDAJ: zamyka całą długą pozycję w spółce (bez krótkiej sprzedaży) — bez progu pewności, przerwy i limitu dziennego,
// bo to wyjście strategii (stop-loss, take-profit, powrót do średniej, koniec sesji).
// Działa tylko w trakcie sesji regularnej i tylko dla sygnałów z danych na żywo (nie z symulacji).
const DEFAULTS = { on: false, usd: 500, minConf: 0.7, maxPerSym: 2000, maxPerDay: 20, cooldownMin: 5 };
const OPEN = new Set(['new', 'accepted', 'pending_new', 'partially_filled', 'held', 'accepted_for_bidding']);

function createAuto({ settings, mode, keys, api, now = () => Date.now(), onEvent = () => {} }) {
  const last = {};               // sym → czas ostatniego zlecenia automatu
  const busy = new Set();
  const log = [];                // ostatnie zdarzenia (do okna Konto Alpaca)
  let day = '', count = 0, clock = null;

  const S = () => ({ ...DEFAULTS, ...(settings() || {}) });
  function push(e) { const x = { t: now(), ...e }; log.unshift(x); if (log.length > 50) log.pop(); onEvent(x); return x; }
  const skip = (sig, why) => ({ t: now(), sym: sig.sym, side: sig.side, action: 'skip', why });

  async function marketOpen(k) {
    if (clock && now() - clock.at < 60000) return clock.open;
    const c = await api.clock('paper', k); clock = { at: now(), open: c.open }; return c.open;
  }

  async function handle(sig) {
    const s = S();
    if (!s.on) return skip(sig, 'automat wyłączony');
    if (mode() !== 'paper') return skip(sig, 'automat działa tylko na koncie papierowym');
    if (!sig || !/^[A-Z][A-Z0-9.\-]{0,9}$/.test(sig.sym || '') || !['BUY', 'SELL'].includes(sig.side)) return skip(sig || {}, 'zły sygnał');
    if (sig.side === 'BUY' && !(sig.conf >= s.minConf)) return skip(sig, `pewność ${Math.round(sig.conf * 100)}% poniżej progu`);
    const k = keys('paper'); if (!k) return skip(sig, 'brak kluczy konta papierowego');
    const today = new Date(now()).toISOString().slice(0, 10); if (today !== day) { day = today; count = 0; }
    // limity dotyczą zakupów; zamknięcie pozycji (stop-loss, take-profit, wyjście strategii) przechodzi zawsze
    if (sig.side === 'BUY' && count >= s.maxPerDay) return skip(sig, `wyczerpany dzienny limit ${s.maxPerDay} zakupów`);
    if (sig.side === 'BUY' && last[sig.sym] && now() - last[sig.sym] < s.cooldownMin * 60000) return skip(sig, 'przerwa po poprzednim zakupie w tej spółce');
    if (busy.has(sig.sym)) return skip(sig, 'poprzednie zlecenie w toku');
    busy.add(sig.sym);
    try {
      if (!(await marketOpen(k))) return skip(sig, 'rynek zamknięty');
      const [positions, orders] = await Promise.all([api.positions('paper', k), api.orders('paper', k)]);
      if (orders.some(o => o.sym === sig.sym && OPEN.has(o.status))) return skip(sig, 'w tej spółce czeka już zlecenie');
      const pos = positions.find(p => p.sym === sig.sym);
      let order;
      if (sig.side === 'BUY') {
        if (pos && pos.side === 'short') return skip(sig, 'krótka pozycja — automat jej nie rusza');
        const have = pos ? Math.abs(pos.value || 0) : 0;
        const usd = Math.min(s.usd, s.maxPerSym - have);
        if (usd < 1) return skip(sig, `pozycja osiągnęła limit $${s.maxPerSym}`);
        order = await api.place('paper', k, api.buildOrder({ sym: sig.sym, side: 'buy', by: 'notional', notional: usd, type: 'market', tif: 'day', auto: true }));
      } else {
        if (!pos || pos.side !== 'long' || !(pos.qty > 0)) return skip(sig, 'brak pozycji do sprzedania');
        order = await api.close('paper', k, sig.sym);
      }
      if (sig.side === 'BUY') { last[sig.sym] = now(); count++; }
      return push({ sym: sig.sym, side: sig.side, action: sig.side === 'BUY' ? 'buy' : 'close', conf: sig.conf, price: sig.price, order: { id: order.id, status: order.status, notional: order.notional, qty: order.qty } });
    } catch (e) {
      return push({ sym: sig.sym, side: sig.side, action: 'error', why: String(e && e.message || e).slice(0, 200) });
    } finally { busy.delete(sig.sym); }
  }
  return { handle, log, get today() { return { day, count }; } };
}

module.exports = { createAuto, DEFAULTS };
