// Konto maklerskie Alpaca (Trading API v2) — https://docs.alpaca.markets/reference
// Działa wyłącznie w procesie głównym: klucze nie trafiają do żadnej strony.
// Tryb „paper” = konto papierowe (wirtualne pieniądze), „live” = prawdziwe konto. Każdy tryb ma osobne klucze.
const BASE = { paper: 'https://paper-api.alpaca.markets', live: 'https://api.alpaca.markets' };
const SYM = /^[A-Z][A-Z0-9.\-]{0,9}$/;
const ID = /^[0-9a-f-]{36}$/i;

class AlpacaError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

async function req(mode, k, method, path, body) {
  if (!BASE[mode]) throw new AlpacaError('nieznany tryb konta');
  if (!k || !k.id || !k.secret) throw new AlpacaError(`brak kluczy Alpaca (${mode === 'live' ? 'konto na żywo' : 'konto papierowe'}) — ustaw je w menu Dane → Klucze API`);
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(BASE[mode] + path, {
      method, signal: ctl.signal,
      headers: { 'APCA-API-KEY-ID': k.id, 'APCA-API-SECRET-KEY': k.secret, 'User-Agent': 'SignalGridUS', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    const text = await r.text();
    let j = null; try { j = text ? JSON.parse(text) : null; } catch {}
    if (!r.ok) {
      const m = j && j.message || text.slice(0, 160) || '';
      const pl = { 401: 'zły klucz lub sekret', 403: 'odmowa (' + m + ')', 404: 'nie znaleziono', 422: 'zlecenie odrzucone', 429: 'za dużo zapytań — spróbuj za chwilę' }[r.status];
      throw new AlpacaError(`Alpaca: ${pl || 'HTTP ' + r.status}${pl && r.status !== 403 && m ? ' — ' + m : ''}`, r.status);
    }
    return j;
  } catch (e) {
    if (e.name === 'AbortError') throw new AlpacaError('Alpaca: przekroczony czas odpowiedzi');
    throw e;
  } finally { clearTimeout(t); }
}

const n = v => v === null || v === undefined || v === '' ? null : Number(v);
const account = a => ({
  id: a.account_number, status: a.status, currency: a.currency,
  equity: n(a.equity), lastEquity: n(a.last_equity), cash: n(a.cash), buyingPower: n(a.buying_power),
  longValue: n(a.long_market_value), shortValue: n(a.short_market_value),
  daytrades: n(a.daytrade_count), pdt: !!a.pattern_day_trader, blocked: !!(a.trading_blocked || a.account_blocked)
});
const position = p => ({
  sym: String(p.symbol).replace(/\./g, '-'), qty: n(p.qty), side: p.side, avg: n(p.avg_entry_price), price: n(p.current_price),
  value: n(p.market_value), pl: n(p.unrealized_pl), plPct: n(p.unrealized_plpc) * 100, dayPlPct: n(p.unrealized_intraday_plpc) * 100
});
const order = o => ({
  id: o.id, sym: String(o.symbol).replace(/\./g, '-'), side: o.side, type: o.type, tif: o.time_in_force,
  qty: n(o.qty), notional: n(o.notional), filled: n(o.filled_qty), limit: n(o.limit_price), avgFill: n(o.filled_avg_price),
  status: o.status, created: o.created_at, filledAt: o.filled_at, ext: !!o.extended_hours, auto: /^sg-auto-/.test(o.client_order_id || '')
});

// sprawdzenie i ułożenie zlecenia z formularza — nic, czego tu nie ma, nie trafi do Alpaki
function buildOrder(f) {
  f = f || {};
  const sym = String(f.sym || '').trim().toUpperCase();
  if (!SYM.test(sym)) throw new AlpacaError('zły symbol');
  const side = f.side === 'sell' ? 'sell' : f.side === 'buy' ? 'buy' : null;
  if (!side) throw new AlpacaError('wybierz kupno lub sprzedaż');
  const type = f.type === 'limit' ? 'limit' : 'market';
  const o = { symbol: sym.replace(/-/g, '.'), side, type, time_in_force: f.tif === 'gtc' ? 'gtc' : 'day', client_order_id: (f.auto ? 'sg-auto-' : 'sg-') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) };
  const qty = Number(f.qty), notional = Number(f.notional);
  if (f.by === 'notional') {
    if (!(notional >= 1) || notional > 1e7) throw new AlpacaError('kwota musi wynosić co najmniej 1 USD');
    o.notional = notional.toFixed(2);
  } else {
    if (!(qty > 0) || qty > 1e6) throw new AlpacaError('podaj liczbę akcji większą od zera');
    o.qty = String(Math.round(qty * 1e6) / 1e6);
  }
  const fractional = o.notional || !Number.isInteger(qty);
  if (fractional) o.time_in_force = 'day';             // ułamki akcji i zlecenia kwotowe: tylko DAY
  if (type === 'limit') {
    const lp = Number(f.limit);
    if (!(lp > 0)) throw new AlpacaError('podaj cenę limitu');
    o.limit_price = lp >= 1 ? lp.toFixed(2) : lp.toFixed(4);
    if (f.ext) { o.extended_hours = true; o.time_in_force = 'day'; } // poza sesją tylko limit + DAY
  }
  return o;
}

module.exports = {
  BASE, buildOrder, AlpacaError,
  account: async (mode, k) => account(await req(mode, k, 'GET', '/v2/account')),
  clock: async (mode, k) => { const c = await req(mode, k, 'GET', '/v2/clock'); return { open: !!c.is_open, next_open: c.next_open, next_close: c.next_close }; },
  positions: async (mode, k) => (await req(mode, k, 'GET', '/v2/positions')).map(position),
  orders: async (mode, k) => (await req(mode, k, 'GET', '/v2/orders?status=all&limit=40&direction=desc&nested=false')).map(order),
  place: async (mode, k, o) => order(await req(mode, k, 'POST', '/v2/orders', o)),
  cancel: async (mode, k, id) => { if (!ID.test(String(id))) throw new AlpacaError('zły identyfikator zlecenia'); await req(mode, k, 'DELETE', '/v2/orders/' + id); return true; },
  close: async (mode, k, sym) => { sym = String(sym || '').toUpperCase(); if (!SYM.test(sym)) throw new AlpacaError('zły symbol'); return order(await req(mode, k, 'DELETE', '/v2/positions/' + encodeURIComponent(sym.replace(/-/g, '.')))); }
};
