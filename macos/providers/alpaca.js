// Dostawca: Alpaca Market Data — https://docs.alpaca.markets/docs/about-market-data-api
// Notowania: /v2/stocks/snapshots (wszystkie symbole w jednym zapytaniu): ostatnia transakcja, najlepszy bid/ask, świeca dzienna.
// Historia: /v2/stocks/{symbol}/bars. Darmowe konto (także papierowe) ma dane z giełdy IEX i limit 200 zapytań na minutę.
// Klucz to para (Key ID + Secret) z konta Alpaca — ta sama, której używa okno „Konto Alpaca”; idzie w nagłówkach.
const { num, get, ms } = require('./util');
const BASE = 'https://data.alpaca.markets';
const TF = { '1m': ['1Min', 3], '5m': ['5Min', 10], '15m': ['15Min', 25], '1h': ['1Hour', 90], '1d': ['1Day', 2 * 365], '1wk': ['1Week', 6 * 365] }; // [timeframe, dni wstecz]
const toA = s => s.replace(/-/g, '.');                   // BRK-B → BRK.B
const hdr = k => ({ headers: { 'APCA-API-KEY-ID': k.id, 'APCA-API-SECRET-KEY': k.secret } });
const need = k => { if (!k || !k.id || !k.secret) throw new Error('brak kluczy Alpaca — ustaw je w menu Dane → Klucze API'); return k; };

function norm(s, sym) {
  const tr = s.latestTrade || {}, q = s.latestQuote || {}, d = s.dailyBar || {}, pd = s.prevDailyBar || {};
  const price = num(tr.p) || num(d.c);
  const prev = num(pd.c);
  return {
    sym, price, time: ms(tr.t || d.t), ext: false, state: '',
    bid: num(q.bp), ask: num(q.ap), bidSize: num(q.bs), askSize: num(q.as),
    volume: num(d.v), prevClose: prev,
    changePct: price && prev ? (price / prev - 1) * 100 : null,
    name: sym, currency: 'USD'
  };
}

module.exports = {
  id: 'alpaca', label: 'Alpaca', needsKey: true, keyUrl: 'https://app.alpaca.markets/signup',
  intervals: Object.keys(TF),
  defaults: { perDay: 0, perMin: 200 },
  delayNote: 'dane IEX (część obrotu rynku)',
  cost: (kind, n) => kind === 'search' ? 0 : 1,       // jedno zapytanie na wszystkie symbole
  async quotes(syms, key, names = {}) {
    need(key);
    const list = syms.map(toA);
    const r = await get(`${BASE}/v2/stocks/snapshots?symbols=${list.map(encodeURIComponent).join(',')}&feed=iex`, hdr(key));
    const out = [];
    for (const [s, snap] of Object.entries(r || {})) {
      if (!snap) continue;
      const i = list.indexOf(s), sym = i >= 0 ? syms[i] : s.replace(/\./g, '-');
      const q = norm(snap, sym); if (names[sym]) q.name = names[sym];
      out.push(q);
    }
    if (!out.length) throw new Error('Alpaca nie zwróciła notowań');
    return out;
  },
  async chart(sym, iv, key) {
    need(key);
    const [tf, days] = TF[iv];
    const start = new Date(Date.now() - days * 864e5).toISOString();
    const r = await get(`${BASE}/v2/stocks/${encodeURIComponent(toA(sym))}/bars?timeframe=${tf}&start=${encodeURIComponent(start)}&limit=1000&sort=desc&feed=iex&adjustment=split`, hdr(key));
    return (r.bars || []).map(b => ({ t: ms(b.t), o: +b.o, h: +b.h, l: +b.l, c: +b.c, v: +b.v || 0 })).filter(c => c.c > 0).sort((a, b) => a.t - b.t);
  }
};
