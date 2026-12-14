// Skaner value investing: pobiera fundamenty spółek z Yahoo Finance (proces główny) i ocenia je modelem (value/model.js).
// Etap 1: lista kandydatów = gotowe filtry Yahoo („niedowartościowane duże spółki”, „niedowartościowane spółki wzrostowe”)
//         + stała lista dużych spółek z S&P 500 z różnych sektorów + spółki z listy użytkownika i trzymane w portfelu wartości.
// Etap 2: jedno zbiorcze zapytanie o notowania (cena, EPS, wartość księgowa, C/Z, C/WK, dywidenda) dla wszystkich.
// Etap 3: szczegóły finansowe (wolne przepływy, dług, płynność, ROE, marże, wzrost) tylko dla najlepiej zapowiadających się
//         (do MAX_DETAIL spółek, po kilka naraz), bo to osobne zapytanie na spółkę.
// Wynik jest trzymany w pamięci i na dysku (wartosc.json) — skan robimy najwyżej co kilka godzin, fundamenty zmieniają się kwartalnie.
// SG_YAHOO_MOCK=1 → dane udawane (testy bez sieci).
const model = require('./model');
const { VALID, num } = require('../providers/util');

const SCREENS = ['undervalued_large_caps', 'undervalued_growth_stocks'];
// duże spółki z S&P 500 z różnych sektorów (finanse, zdrowie, przemysł, energia, dobra podstawowe, technologia, usługi komunalne…)
const BASE = ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'META', 'NVDA', 'BRK-B', 'JPM', 'BAC', 'WFC', 'C', 'GS', 'MS', 'USB', 'PNC', 'TFC', 'SCHW', 'AXP', 'COF', 'MET',
  'PRU', 'AIG', 'ALL', 'TRV', 'CB', 'JNJ', 'PFE', 'MRK', 'ABBV', 'BMY', 'AMGN', 'GILD', 'CVS', 'CI', 'ELV', 'UNH', 'MDT', 'XOM', 'CVX', 'COP',
  'EOG', 'PSX', 'MPC', 'VLO', 'OXY', 'KO', 'PEP', 'PG', 'KMB', 'GIS', 'KHC', 'MO', 'PM', 'WMT', 'TGT', 'KR', 'HD', 'LOW', 'NKE', 'F',
  'GM', 'CAT', 'DE', 'MMM', 'HON', 'GD', 'LMT', 'RTX', 'NOC', 'UPS', 'FDX', 'UNP', 'CSX', 'INTC', 'CSCO', 'IBM', 'ORCL', 'QCOM', 'TXN', 'HPQ',
  'DELL', 'VZ', 'T', 'CMCSA', 'DIS', 'DUK', 'SO', 'NEE', 'D', 'EXC', 'DOW', 'LYB', 'NUE', 'FCX', 'ADM', 'TSN', 'BBY', 'DG', 'EBAY', 'WBA'];
const MAX_DETAIL = 60, CONC = 4, TTL = 6 * 3600 * 1000;
const MOCK = () => !!process.env.SG_YAHOO_MOCK;

let yf = null;
function client() {
  if (!yf) { const m = require('yahoo-finance2'); const YF = m.default || m; yf = new YF({ suppressNotices: ['yahooSurvey'], validation: { logErrors: false }, versionCheck: false }); }
  return yf;
}

// --- dane udawane (deterministyczne z symbolu) ---
function rnd(sym, k) { let h = 2166136261; for (const c of sym + k) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 10000; }
function mockQuote(sym) {
  const r = k => rnd(sym, k), price = 100 + (sym.charCodeAt(0) % 7) * 60,   // jak udawane notowania (providers/yahoo.js)
    eps = price / (6 + r('pe') * 30) * (r('neg') < 0.08 ? -1 : 1), bvps = price / (0.6 + r('pb') * 6);
  return { symbol: sym, quoteType: /^(SPY|QQQ|DIA|IWM)$/.test(sym) ? 'ETF' : 'EQUITY', shortName: sym + ' (test)', regularMarketPrice: price, epsTrailingTwelveMonths: eps, bookValue: bvps,
    trailingPE: eps > 0 ? price / eps : undefined, priceToBook: price / bvps, sharesOutstanding: 1e9 * (0.2 + r('sh') * 5), trailingAnnualDividendYield: r('dy') < 0.3 ? 0 : r('dy') * 0.05,
    marketCap: price * 1e9, fiftyTwoWeekLow: price * 0.75, fiftyTwoWeekHigh: price * 1.3 };
}
function mockSummary(sym) {
  const r = k => rnd(sym, k), q = mockQuote(sym);
  return { financialData: { freeCashflow: q.epsTrailingTwelveMonths * q.sharesOutstanding * (0.5 + r('fcf')), debtToEquity: r('de') * 220, currentRatio: 0.6 + r('cr') * 2.5,
    returnOnEquity: -0.05 + r('roe') * 0.4, operatingMargins: r('om') * 0.4, grossMargins: 0.15 + r('gm') * 0.6, revenueGrowth: -0.1 + r('rg') * 0.3, earningsGrowth: -0.2 + r('eg') * 0.5 },
    assetProfile: { sector: ['Financial Services', 'Healthcare', 'Energy', 'Technology', 'Industrials'][Math.floor(r('s') * 5)] } };
}

async function screen(id) {
  if (MOCK()) return ['INTC', 'PFE', 'F', 'GM', 'BAC', 'C', 'VZ', 'CVS', 'MO', 'KHC'];
  try { const r = await client().screener({ scrIds: id, count: 100 }, undefined, { validateResult: false }); return (r.quotes || []).map(q => q.symbol); }
  catch { return []; }
}
async function quotes(syms) {
  if (MOCK()) return syms.map(mockQuote);
  const out = [];
  for (let i = 0; i < syms.length; i += 50) {
    const raw = await client().quote(syms.slice(i, i + 50), {}, { validateResult: false });
    out.push(...(Array.isArray(raw) ? raw : Object.values(raw || {})));
  }
  return out;
}
async function summary(sym) {
  if (MOCK()) return mockSummary(sym);
  return client().quoteSummary(sym, { modules: ['financialData', 'defaultKeyStatistics', 'assetProfile'] }, { validateResult: false });
}

// fundamenty z notowania (etap 2)
function fromQuote(q) {
  const price = num(q.regularMarketPrice), eps = num(q.epsTrailingTwelveMonths), bvps = num(q.bookValue);
  return { sym: q.symbol, name: q.shortName || q.longName || q.symbol, price, eps, bvps,
    pe: num(q.trailingPE) ?? (eps > 0 && price ? price / eps : null), pb: num(q.priceToBook) ?? (bvps > 0 && price ? price / bvps : null),
    shares: num(q.sharesOutstanding), divYield: num(q.trailingAnnualDividendYield) ?? num(q.dividendYield), cap: num(q.marketCap),
    low52: num(q.fiftyTwoWeekLow), high52: num(q.fiftyTwoWeekHigh) };
}
// uzupełnienie o szczegóły (etap 3)
function addSummary(f, s) {
  const fd = (s && s.financialData) || {}, ks = (s && s.defaultKeyStatistics) || {}, ap = (s && s.assetProfile) || {};
  return { ...f, fcf: num(fd.freeCashflow), debtToEquity: num(fd.debtToEquity), currentRatio: num(fd.currentRatio), roe: num(fd.returnOnEquity),
    opMargin: num(fd.operatingMargins), grossMargin: num(fd.grossMargins), revenueGrowth: num(fd.revenueGrowth), earningsGrowth: num(fd.earningsGrowth),
    shares: f.shares ?? num(ks.sharesOutstanding), bvps: f.bvps ?? num(ks.bookValue), sector: ap.sector || '', detail: true };
}

async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

const S = { last: null, busy: null, file: null };
function configure({ file } = {}) {
  S.file = file || null;
  if (S.file) try { const d = JSON.parse(require('fs').readFileSync(S.file, 'utf8')); if (d && Array.isArray(d.list)) S.last = d; } catch {}
}
const cached = () => S.last;

// pełny skan; extra = symbole dodatkowe (lista użytkownika, portfel wartości)
async function scan({ extra = [], opt = {}, force = false, onProgress = () => {} } = {}) {
  if (S.busy) return S.busy;
  if (!force && S.last && Date.now() - S.last.t < TTL && extra.every(s => S.last.list.some(x => x.sym === s) || (S.last.missing || []).includes(s))) return S.last;
  S.busy = (async () => {
    onProgress('lista spółek');
    const fromScreens = (await Promise.all(SCREENS.map(screen))).flat();
    const syms = [...new Set([...extra, ...BASE, ...fromScreens].map(s => String(s || '').toUpperCase()))].filter(s => VALID.test(s) && !/[\^=]/.test(s));
    onProgress(`notowania ${syms.length} spółek`);
    const qs = (await quotes(syms)).filter(q => q && q.symbol && (q.quoteType || 'EQUITY') === 'EQUITY' && num(q.regularMarketPrice) > 0);
    let list = qs.map(fromQuote);
    // wstępny ranking: margines wg liczby Grahama, potem niski C/Z; szczegóły dla najlepszych + zawsze dla extra
    const pre = list.map(f => ({ f, m: model.graham(f) ? 1 - f.price / model.graham(f) : (f.pe > 0 ? -f.pe / 100 : -9) })).sort((a, b) => b.m - a.m);
    const want = new Set([...pre.slice(0, MAX_DETAIL).map(x => x.f.sym), ...extra.map(s => s.toUpperCase())]);
    const todo = list.filter(f => want.has(f.sym));
    let done = 0;
    const det = await pool(todo, CONC, async f => { try { const s = await summary(f.sym); return addSummary(f, s); } catch { return f; } finally { if (++done % 10 === 0) onProgress(`szczegóły ${done}/${todo.length}`); } });
    const bySym = Object.fromEntries(det.map(f => [f.sym, f]));
    list = model.rank(list.map(f => model.evaluate(bySym[f.sym] || f, opt)));
    const missing = extra.map(s => s.toUpperCase()).filter(s => !list.some(f => f.sym === s));   // np. ETF-y — bez wyceny, nie skanujemy ich ponownie
    S.last = { t: Date.now(), list, missing, count: syms.length, detailed: det.length, source: MOCK() ? 'Yahoo Finance (dane testowe)' : 'Yahoo Finance' };
    if (S.file) try { require('fs').writeFileSync(S.file, JSON.stringify(S.last)); } catch {}
    return S.last;
  })();
  try { return await S.busy; } finally { S.busy = null; }
}
// ponowna ocena z innymi progami (bez sieci)
function rescore(opt) { if (S.last) S.last = { ...S.last, list: model.rank(S.last.list.map(f => model.evaluate(f, opt))) }; return S.last; }

module.exports = { scan, cached, configure, rescore, fromQuote, addSummary, BASE, SCREENS };
