// Dostawca: Twelve Data — https://twelvedata.com/docs
// Notowania: /quote (wiele symboli po przecinku, 1 kredyt na symbol), z prepost=true także cena pozasesyjna.
// Historia: /time_series (1 kredyt), wyszukiwarka: /symbol_search.
// Darmowy plan: 800 kredytów dziennie i 8 na minutę — odstęp odpytywania wynika z tych limitów.
// Klucz idzie w nagłówku Authorization, nie w adresie.
const { num, get, ms } = require('./util');
const BASE = 'https://api.twelvedata.com';
const IV = { '1m': '1min', '5m': '5min', '15m': '15min', '1h': '1h', '1d': '1day', '1wk': '1week' };
const toT = s => s.replace(/-/g, '.');                   // BRK-B → BRK.B
const hdr = key => ({ headers: { Authorization: 'apikey ' + key } });

function check(r) {
  if (r && r.status === 'error') { const e = new Error(r.message || 'błąd Twelve Data'); e.status = r.code; throw e; }
  return r;
}

function norm(q, sym) {
  const ext = num(q.extended_price), extT = num(q.extended_timestamp);
  const last = num(q.last_quote_at) || num(q.timestamp);
  const useExt = ext && extT && extT > (last || 0) && q.is_market_open === false;
  const price = useExt ? ext : num(q.close);
  return {
    sym, price, time: (useExt ? extT : last || 0) * 1000, ext: !!useExt,
    state: q.is_market_open === true ? 'REGULAR' : '',
    bid: null, ask: null, bidSize: null, askSize: null,
    volume: num(q.volume), prevClose: num(q.previous_close),
    changePct: useExt && num(q.previous_close) ? (price / q.previous_close - 1) * 100 : num(q.percent_change),
    name: q.name || sym, currency: q.currency || 'USD'
  };
}

module.exports = {
  id: 'twelvedata', label: 'Twelve Data', needsKey: true, keyUrl: 'https://twelvedata.com/pricing',
  intervals: Object.keys(IV),
  defaults: { perDay: 800, perMin: 8 },
  cost: (kind, n) => kind === 'quotes' ? n : kind === 'search' ? 0 : 1,
  async quotes(syms, key) {
    const list = syms.map(toT);
    const r = check(await get(`${BASE}/quote?symbol=${list.map(encodeURIComponent).join(',')}&prepost=true`, hdr(key)));
    // jeden symbol → obiekt notowania; wiele → obiekt {SYMBOL: notowanie}
    const entries = r.symbol ? [[list[0], r]] : Object.entries(r);
    const out = [];
    for (const [s, q] of entries) {
      if (!q || q.status === 'error') continue;
      const i = list.indexOf(s); out.push(norm(q, i >= 0 ? syms[i] : s));
    }
    if (!out.length) { const err = entries.map(([, q]) => q && q.message).find(Boolean); throw new Error(err || 'Twelve Data nie zwróciło notowań'); }
    return out;
  },
  async chart(sym, iv, key) {
    const r = check(await get(`${BASE}/time_series?symbol=${encodeURIComponent(toT(sym))}&interval=${IV[iv]}&outputsize=1000&timezone=UTC&order=asc`, hdr(key)));
    const intraday = !['1d', '1wk'].includes(iv);
    return (r.values || []).map(x => ({ t: ms(x.datetime.replace(' ', 'T') + (intraday ? 'Z' : (x.datetime.length > 10 ? 'Z' : 'T00:00:00Z'))),
      o: +x.open, h: +x.high, l: +x.low, c: +x.close, v: +x.volume || 0 })).filter(c => c.c > 0).sort((a, b) => a.t - b.t);
  },
  async search(q, key) {
    const r = check(await get(`${BASE}/symbol_search?symbol=${encodeURIComponent(q)}&outputsize=20`, hdr(key)));
    return (r.data || []).filter(x => x.country === 'United States' && /Common Stock|ETF/.test(x.instrument_type || ''))
      .slice(0, 12).map(x => ({ sym: String(x.symbol).replace(/\./g, '-'), name: x.instrument_name, exch: x.exchange, type: /ETF/.test(x.instrument_type) ? 'ETF' : 'EQUITY' }));
  }
};
