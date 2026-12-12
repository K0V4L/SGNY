// Notowania z Yahoo Finance (yahoo-finance2 4.x, wymaga Node 22+) — działa w procesie głównym Electron.
// Yahoo nie ma publicznego strumienia, więc odpytujemy quote() co kilka sekund i wysyłamy rundę do strony (preload.js → window.sgYahoo).
// Poza sesją (rynek zamknięty) odpytujemy rzadziej, bo ceny i tak stoją.
// SG_YAHOO_MOCK=1 → dane udawane (do testów bez dostępu do Yahoo).

const MOCK = !!process.env.SG_YAHOO_MOCK;
const VALID = /^[A-Z0-9.\-^=]{1,15}$/;
// zakresy historii dla interwałów wykresu (Yahoo: 1m do ~7 dni wstecz, 5m/15m do ~60 dni, 1h do ~730 dni)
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

const ms = v => v instanceof Date ? v.getTime() : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : (v ? Date.parse(v) || 0 : 0);
const num = v => (typeof v === 'number' && isFinite(v) ? v : null);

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

// --- dane udawane (SG_YAHOO_MOCK) ---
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

// --- odpytywanie ---
const P = { syms: [], every: 5000, timer: null, busy: false, last: null, errors: 0, sink: null, waiters: [] };

function delay() {
  if (P.errors) return Math.min(60000, P.every * 2 ** P.errors);
  const m = P.last && P.last.market;
  return m === 'CLOSED' || m === 'PREPRE' || m === 'POSTPOST' ? Math.max(P.every, 30000) : P.every;
}

async function poll() {
  if (P.busy || !P.syms.length) return;
  P.busy = true;
  let r;
  try {
    const raw = MOCK ? mockQuotes(P.syms) : await client().quote(P.syms, {}, { validateResult: false });
    const quotes = (Array.isArray(raw) ? raw : Object.values(raw || {})).map(norm).filter(q => q.sym && q.price > 0);
    if (!quotes.length) throw new Error('Yahoo nie zwróciło notowań');
    P.errors = 0;
    r = { ok: true, t: Date.now(), every: P.every, market: quotes[0].state, quotes };
  } catch (e) {
    P.errors++;
    r = { ok: false, t: Date.now(), every: P.every, error: String(e && e.message || e).slice(0, 200), quotes: [] };
  }
  P.busy = false;
  P.last = r.ok ? r : { ...r, market: P.last && P.last.market };
  try { P.sink && P.sink(r); } catch {}
  const w = P.waiters.splice(0); w.forEach(f => f(r));
}

function loop() { clearTimeout(P.timer); poll().finally(() => { P.timer = setTimeout(loop, delay()); }); }

// start(symbole) — idempotentne (strona wywołuje przy każdym wczytaniu); zwraca bieżącą lub najbliższą rundę
function start(list) {
  const syms = (Array.isArray(list) ? list : []).map(s => String(s).toUpperCase()).filter(s => VALID.test(s)).slice(0, 25);
  const changed = syms.join() !== P.syms.join();
  P.syms = syms;
  if (!P.timer || changed) { const p = new Promise(r => P.waiters.push(r)); loop(); return p; }
  if (P.last && P.last.ok) return Promise.resolve(P.last);
  return new Promise(r => P.waiters.push(r));
}
function setEvery(msec) { P.every = Math.max(2000, msec | 0); if (P.timer) { clearTimeout(P.timer); P.timer = setTimeout(loop, delay()); } }
function pollNow() { if (P.timer) loop(); }
function onRound(fn) { P.sink = fn; }

// wyszukiwarka spółek do listy śledzonych: [{sym, name, exch, type}] — akcje i ETF-y
const MOCK_LIST = [['AAPL', 'Apple Inc.'], ['AMD', 'Advanced Micro Devices'], ['AMZN', 'Amazon.com'], ['GOOGL', 'Alphabet Inc.'], ['MSFT', 'Microsoft'], ['NVDA', 'NVIDIA'], ['SPY', 'SPDR S&P 500 ETF'], ['TSLA', 'Tesla']];
async function search(q) {
  q = String(q || '').trim().slice(0, 40);
  if (!q) return { ok: true, items: [] };
  try {
    if (MOCK) return { ok: true, items: MOCK_LIST.filter(([s, n]) => (s + ' ' + n).toLowerCase().includes(q.toLowerCase())).map(([sym, name]) => ({ sym, name, exch: 'NASDAQ', type: 'EQUITY' })) };
    const r = await client().search(q, { quotesCount: 12, newsCount: 0 }, { validateResult: false });
    const items = (r.quotes || []).filter(x => x.isYahooFinance !== false && (x.quoteType === 'EQUITY' || x.quoteType === 'ETF') && VALID.test(String(x.symbol || '')))
      .map(x => ({ sym: x.symbol, name: x.shortname || x.longname || x.symbol, exch: x.exchDisp || x.exchange || '', type: x.quoteType }));
    return { ok: true, items };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e).slice(0, 200), items: [] };
  }
}

// historia świec dla wykresu: [{t,o,h,l,c,v}]
async function chart(sym, iv) {
  sym = String(sym || '').toUpperCase();
  if (!VALID.test(sym) || !RANGES[iv]) return { ok: false, error: 'zły symbol lub interwał' };
  try {
    if (MOCK) return { ok: true, candles: mockChart(sym, iv) };
    const r = await client().chart(sym, { period1: new Date(Date.now() - RANGES[iv] * 864e5), interval: iv, includePrePost: false }, { validateResult: false });
    const candles = (r.quotes || []).filter(q => q.open != null && q.close != null && q.high != null && q.low != null)
      .map(q => ({ t: ms(q.date), o: q.open, h: q.high, l: q.low, c: q.close, v: q.volume || 0 }));
    return { ok: true, candles, tz: r.meta && r.meta.exchangeTimezoneName };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e).slice(0, 200) };
  }
}

module.exports = { start, setEvery, pollNow, onRound, chart, search, norm, get last() { return P.last; } };
