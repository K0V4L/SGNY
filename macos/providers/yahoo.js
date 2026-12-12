// Dostawca: Yahoo Finance przez yahoo-finance2 4.x (wymaga Node 22+). Bez klucza i bez jawnych limitów.
// SG_YAHOO_MOCK=1 → dane udawane (do testów bez dostępu do sieci).
const { VALID, ms, num } = require('./util');

const MOCK = () => !!process.env.SG_YAHOO_MOCK;
// zakresy historii (Yahoo: 1m do ~7 dni wstecz, 5m/15m do ~60 dni, 1h do ~730 dni)
const RANGES = { '1m': 5, '5m': 30, '15m': 55, '1h': 200, '1d': 365 * 3, '1wk': 365 * 12 };

let yf = null;
function client() {
  if (!yf) {
    const m = require('yahoo-finance2');
    const YahooFinance = m.default || m;
    yf = new YahooFinance({ suppressNotices: ['yahooSurvey'], validation: { logErrors: false }, versionCheck: false });
  }
  return yf;
}

// ujednolicone notowanie; w handlu pozasesyjnym bierzemy cenę pre/post, jeśli jest nowsza niż sesyjna
function norm(q) {
  const st = q.marketState || '';
  let price = num(q.regularMarketPrice), time = ms(q.regularMarketTime), ext = false;
  const pre = num(q.preMarketPrice), post = num(q.postMarketPrice), preT = ms(q.preMarketTime), postT = ms(q.postMarketTime);
  if ((st === 'PRE' || st === 'PREPRE') && pre && preT > time) { price = pre; time = preT; ext = true; }
  else if ((st === 'POST' || st === 'POSTPOST' || st === 'CLOSED') && post && postT > time) { price = post; time = postT; ext = true; }
  return {
    sym: q.symbol, price, time, ext, state: st,
    bid: num(q.bid), ask: num(q.ask), bidSize: num(q.bidSize), askSize: num(q.askSize),
    volume: num(q.regularMarketVolume), prevClose: num(q.regularMarketPreviousClose),
    changePct: ext && q.regularMarketPreviousClose ? (price / q.regularMarketPreviousClose - 1) * 100 : num(q.regularMarketChangePercent),
    name: q.shortName || q.longName || q.symbol, currency: q.currency || 'USD'
  };
}

// --- dane udawane ---
const mockPx = {};
function mockQuotes(list) {
  const now = Date.now();
  return list.map(s => {
    const p0 = mockPx[s] || (mockPx[s] = 100 + (s.charCodeAt(0) % 7) * 60);
    const p = mockPx[s] = +(p0 * (1 + (Math.random() - 0.5) * 0.002)).toFixed(2);
    return { symbol: s, marketState: 'REGULAR', regularMarketPrice: p, regularMarketTime: new Date(now), bid: p - 0.02, ask: p + 0.02,
      bidSize: Math.round(Math.random() * 9 + 1), askSize: Math.round(Math.random() * 9 + 1), regularMarketVolume: Math.round(now / 1000) % 1e7,
      regularMarketPreviousClose: p0, regularMarketChangePercent: 0.4, shortName: s + ' (test)' };
  });
}
function mockChart(sym, iv) {
  const sec = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '1d': 86400, '1wk': 604800 }[iv] || 300;
  let c = mockPx[sym] || 200; const out = [], now = Math.floor(Date.now() / 1000 / sec) * sec;
  for (let i = 0; i < 400; i++) { const o = c / (1 + (Math.random() - 0.5) * 0.01); out.push({ t: (now - i * sec) * 1000, o, h: Math.max(o, c) * 1.002, l: Math.min(o, c) * 0.998, c, v: 1e5 + Math.random() * 1e6 }); c = o; }
  return out.reverse();
}
const MOCK_LIST = [['AAPL', 'Apple Inc.'], ['AMD', 'Advanced Micro Devices'], ['AMZN', 'Amazon.com'], ['GOOGL', 'Alphabet Inc.'], ['MSFT', 'Microsoft'], ['NVDA', 'NVIDIA'], ['SPY', 'SPDR S&P 500 ETF'], ['TSLA', 'Tesla']];

module.exports = {
  id: 'yahoo', label: 'Yahoo Finance', needsKey: false,
  intervals: Object.keys(RANGES),
  cost: () => 0, // brak limitów do pilnowania
  norm,
  async quotes(syms) {
    const raw = MOCK() ? mockQuotes(syms) : await client().quote(syms, {}, { validateResult: false });
    return (Array.isArray(raw) ? raw : Object.values(raw || {})).map(norm);
  },
  async chart(sym, iv) {
    if (MOCK()) return mockChart(sym, iv);
    const r = await client().chart(sym, { period1: new Date(Date.now() - RANGES[iv] * 864e5), interval: iv, includePrePost: false }, { validateResult: false });
    return (r.quotes || []).filter(q => q.open != null && q.close != null && q.high != null && q.low != null)
      .map(q => ({ t: ms(q.date), o: q.open, h: q.high, l: q.low, c: q.close, v: q.volume || 0 }));
  },
  async search(q) {
    if (MOCK()) return MOCK_LIST.filter(([s, n]) => (s + ' ' + n).toLowerCase().includes(q.toLowerCase())).map(([sym, name]) => ({ sym, name, exch: 'NASDAQ', type: 'EQUITY' }));
    const r = await client().search(q, { quotesCount: 12, newsCount: 0 }, { validateResult: false });
    return (r.quotes || []).filter(x => x.isYahooFinance !== false && (x.quoteType === 'EQUITY' || x.quoteType === 'ETF') && VALID.test(String(x.symbol || '')))
      .map(x => ({ sym: x.symbol, name: x.shortname || x.longname || x.symbol, exch: x.exchDisp || x.exchange || '', type: x.quoteType }));
  }
};
