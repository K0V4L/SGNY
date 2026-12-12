// Dostawca: EODHD (EOD Historical Data) — https://eodhd.com/financial-apis/
// Notowania: /api/real-time (opóźnione 15–20 min), 1 wywołanie API na każdy ticker w zapytaniu.
// Historia: /api/intraday (1m, 5m, 1h; zapytanie kosztuje 5 wywołań) i /api/eod (dzienne/tygodniowe, 1 wywołanie).
// Darmowy plan: ok. 20 wywołań dziennie i rok historii, więc domyślnie odpytujemy bardzo rzadko (limit ustawiany w oknie Klucze API).
const { num, get, aggregate } = require('./util');
const BASE = 'https://eodhd.com/api';
const toE = s => s.replace(/\./g, '-') + '.US';         // BRK.B → BRK-B.US (giełdy USA mają sufiks .US)
const fromE = c => String(c || '').replace(/\.US$/, '');
const day = d => new Date(d).toISOString().slice(0, 10);

function norm(q, names) {
  const price = num(q.close), sym = fromE(q.code);
  return {
    sym, price, time: num(q.timestamp) ? q.timestamp * 1000 : 0, ext: false, state: '',
    bid: null, ask: null, bidSize: null, askSize: null,
    volume: num(q.volume), prevClose: num(q.previousClose), changePct: num(q.change_p),
    name: names[sym] || sym, currency: 'USD'
  };
}

module.exports = {
  id: 'eodhd', label: 'EODHD', needsKey: true, keyUrl: 'https://eodhd.com/register',
  intervals: ['1m', '5m', '15m', '1h', '1d', '1wk'],
  defaults: { perDay: 20, perMin: 0 },
  delayNote: 'notowania opóźnione 15–20 min',
  cost: (kind, n, iv) => kind === 'quotes' ? n : kind === 'chart' ? (['1d', '1wk'].includes(iv) ? 1 : 5) : 1,
  async quotes(syms, key, names = {}) {
    const [first, ...rest] = syms.map(toE);
    const r = await get(`${BASE}/real-time/${encodeURIComponent(first)}?${rest.length ? 's=' + rest.map(encodeURIComponent).join(',') + '&' : ''}api_token=${encodeURIComponent(key)}&fmt=json`);
    return (Array.isArray(r) ? r : [r]).filter(q => q && q.code).map(q => norm(q, names));
  },
  async chart(sym, iv, key) {
    const t = encodeURIComponent(toE(sym)), k = encodeURIComponent(key);
    if (iv === '1d' || iv === '1wk') {
      const from = day(Date.now() - (iv === '1d' ? 365 * 3 : 365 * 12) * 864e5);
      const r = await get(`${BASE}/eod/${t}?period=${iv === '1d' ? 'd' : 'w'}&from=${from}&api_token=${k}&fmt=json`);
      return (Array.isArray(r) ? r : []).map(x => ({ t: Date.parse(x.date + 'T00:00:00Z'), o: +x.open, h: +x.high, l: +x.low, c: +x.close, v: +x.volume || 0 })).filter(c => c.c > 0);
    }
    const api = iv === '15m' ? '5m' : iv, days = { '1m': 5, '5m': 30, '1h': 200 }[api];
    const from = Math.floor((Date.now() - days * 864e5) / 1000);
    const r = await get(`${BASE}/intraday/${t}?interval=${api}&from=${from}&api_token=${k}&fmt=json`);
    const c = (Array.isArray(r) ? r : []).map(x => ({ t: x.timestamp * 1000, o: +x.open, h: +x.high, l: +x.low, c: +x.close, v: +x.volume || 0 })).filter(c => c.c > 0);
    return iv === '15m' ? aggregate(c, 900) : c;
  },
  async search(q, key) {
    const r = await get(`${BASE}/search/${encodeURIComponent(q)}?api_token=${encodeURIComponent(key)}&fmt=json&limit=12`);
    return (Array.isArray(r) ? r : []).filter(x => x.Country === 'USA' && (x.Type === 'Common Stock' || x.Type === 'ETF'))
      .map(x => ({ sym: String(x.Code).replace(/-/g, '.'), name: x.Name, exch: x.Exchange, type: x.Type === 'ETF' ? 'ETF' : 'EQUITY' }));
  }
};
