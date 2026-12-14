// Testy bez sieci: normalizacja notowań, kalendarz NYSE i feed Yahoo na danych udawanych.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const yahoo = require('../providers/yahoo');
const { newer } = (() => { try { return require('../updater'); } catch { return {}; } })();

// strona (core.js + live.js) w piaskownicy, bez DOM
function page(extra = {}) {
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, Intl, Date, Math, Promise, window: {}, ...extra });
  const web = path.join(__dirname, '..', '..', 'web');
  vm.runInContext(['core.js', 'market.js', 'strategy.js', 'value-model.js', 'value.js', 'live.js'].map(f => fs.readFileSync(path.join(web, f), 'utf8')).join('\n') +
    '\n;globalThis.VAL=VAL;globalThis.SIM=SIM;globalThis.MARKET=MARKET;globalThis.SOURCES=SOURCES;globalThis.SYMBOLS=SYMBOLS;', ctx);
  return ctx;
}

test('norm: cena sesyjna w trakcie sesji', () => {
  const q = yahoo.norm({ symbol: 'AAPL', marketState: 'REGULAR', regularMarketPrice: 200, regularMarketTime: new Date(1e12), bid: 199.9, ask: 200.1, regularMarketVolume: 1000 });
  assert.equal(q.price, 200); assert.equal(q.ext, false); assert.equal(q.time, 1e12); assert.equal(q.volume, 1000);
});

test('norm: po sesji bierze nowszą cenę postMarket', () => {
  const q = yahoo.norm({ symbol: 'AAPL', marketState: 'POST', regularMarketPrice: 200, regularMarketTime: 1_700_000_000, postMarketPrice: 202, postMarketTime: 1_700_000_600, regularMarketPreviousClose: 198 });
  assert.equal(q.price, 202); assert.equal(q.ext, true); assert.equal(q.time, 1_700_000_600_000);
  assert.ok(Math.abs(q.changePct - (202 / 198 - 1) * 100) < 1e-9);
});

test('kalendarz NYSE: stany sesji i święta', () => {
  const { MARKET } = page();
  const at = s => MARKET.calc(Date.parse(s)).state;
  assert.equal(at('2026-12-14T15:00:00Z'), 'REGULAR');   // pon 10:00 NY
  assert.equal(at('2026-12-14T13:00:00Z'), 'PRE');       // 8:00 NY
  assert.equal(at('2026-12-14T22:00:00Z'), 'POST');      // 17:00 NY
  assert.equal(at('2026-12-12T15:00:00Z'), 'CLOSED');    // sobota
  assert.equal(at('2026-12-25T15:00:00Z'), 'CLOSED');    // Boże Narodzenie
  assert.equal(at('2026-12-24T19:00:00Z'), 'POST');      // dzień skrócony: 14:00 NY to już po sesji
  assert.equal(at('2026-07-06T14:00:00Z'), 'REGULAR');   // 10:00 EDT (czas letni)
  // otwarcie w poniedziałek 9:30 NY = 14:30 UTC (czas zimowy)
  assert.equal(new Date(MARKET.calc(Date.parse('2026-12-12T15:00:00Z')).open).toISOString(), '2026-12-14T14:30:00.000Z');
  assert.match(MARKET.describe('CLOSED', Date.parse('2026-12-12T15:00:00Z')).detail, /otwarcie za 1 d 23 h/);
  assert.equal(MARKET.describe('POSTPOST').state, 'CLOSED');
});

test('feed Yahoo: notowania → ceny, wskaźniki i sygnał tylko przy świeżym notowaniu', async () => {
  let sink = null, n = 0;
  const round = px => ({ ok: true, provider: 'yahoo', t: Date.now(), every: 5000, market: 'REGULAR',
    quotes: ['AAPL', 'MSFT', 'NVDA', 'TSLA', 'AMZN', 'META'].map(s => ({ sym: s, price: px, time: ++n, bid: px - 0.01, ask: px + 0.01, bidSize: 3, askSize: 1, volume: n * 100, state: 'REGULAR' })) });
  const sgData = { onQuotes: fn => { sink = fn; }, start: async () => round(100), chart: async () => ({ ok: false }), poll() {} };
  const ctx = page({ window: { sgData } });
  const feed = ctx.SOURCES.yahoo.feed;
  assert.equal(await feed.start(1000), true);
  assert.equal(feed.status, 'live'); assert.equal(feed.market, 'REGULAR');
  ctx.SIM.feed = feed; ctx.SIM.resetLive(); await feed.backfill(ctx.SIM);
  ctx.SIM.step();
  const a = ctx.SIM.asset('AAPL');
  assert.equal(a.price, 100); assert.ok(a.book.bids.length === 20 && a.book.bids[0][0] < a.book.asks[0][0]);
  // rosnące notowania → dodatni momentum (tło techniczne; o wejściach paneli decyduje value investing, web/value.js)
  for (let i = 1; i <= 40; i++) { sink(round(100 + i * 0.3)); ctx.SIM.step(); }
  assert.ok(a.tech.Momentum > 0, 'momentum ' + a.tech.Momentum);
  assert.ok(a.imb > 0);
  assert.equal(a.val.none, true);                         // na żywo bez skanu fundamentów: brak wyceny, brak sygnałów
  // bez nowych notowań nie ma świeżości → brak nowych sygnałów
  const before = ctx.SIM.stats.signals;
  for (let i = 0; i < 400; i++) ctx.SIM.step();
  assert.equal(ctx.SIM.stats.signals, before);
  // błąd rundy → ponowne łączenie, poprawna runda → znów na żywo
  sink({ ok: false, error: 'x' }); assert.equal(feed.status, 'reconnect');
  sink(round(120)); assert.equal(feed.status, 'live');
});

test('value na stronie: tania spółka z danych procesu głównego → KUP, droga po wzroście ceny → SPRZEDAJ', async () => {
  let sink = null, n = 0;
  const round = px => ({ ok: true, provider: 'yahoo', t: Date.now(), every: 5000, market: 'REGULAR',
    quotes: ['AAPL', 'MSFT'].map(s => ({ sym: s, price: px, time: ++n, bid: px - 0.01, ask: px + 0.01, bidSize: 1, askSize: 1, volume: n, state: 'REGULAR' })) });
  const F = { sym: 'AAPL', price: 120, eps: 12, bvps: 90, pe: 8.3, pb: 1.1, fcf: 13e9, shares: 1e9, cap: 1e11, debtToEquity: 40, roe: 0.18,
    opMargin: 0.2, grossMargin: 0.45, revenueGrowth: 0.03, earningsGrowth: 0.05, high52: 130 };
  const sgData = { onQuotes: fn => { sink = fn; }, start: async () => round(100), chart: async () => ({ ok: false }), poll() {},
    value: async () => ({ ok: true, t: 1, list: [F], held: {}, opt: {} }) };
  const ctx = page({ window: { sgData } });
  await new Promise(r => setTimeout(r, 10));                // VAL.load()
  const feed = ctx.SOURCES.yahoo.feed; await feed.start(1000);
  ctx.SIM.feed = feed; ctx.SIM.resetLive(); await feed.backfill(ctx.SIM);
  const sigs = []; ctx.SIM.on('signal', s => sigs.push(s));
  for (let i = 0; i < 3; i++) ctx.SIM.step();
  const a = ctx.SIM.asset('AAPL');
  assert.ok(a.val.fair > 140, 'wartość ' + a.val.fair); assert.equal(a.fair, a.val.fair);
  assert.equal(sigs.length, 1); assert.equal(sigs[0].side, 'BUY'); assert.match(sigs[0].why, /margines/);
  assert.ok(a.pos > 0); assert.equal(a.val.status, 'TRZYMAJ');
  for (let i = 0; i < 10; i++) ctx.SIM.step();             // wejścia paneli dochodzą do celu płynnie
  assert.ok(a.ind.Margines > 0.5 && a.ind['C/Z'] > 0.5 && a.score > 0.4, JSON.stringify([a.ind, a.score]));
  assert.equal(ctx.SIM.asset('MSFT').val.none, true);      // brak danych → brak wyceny, brak sygnału
  sink(round(a.val.fair * 1.05)); for (let i = 0; i < 3; i++) ctx.SIM.step();
  assert.equal(sigs.length, 2); assert.equal(sigs[1].side, 'SELL'); assert.match(sigs[1].why, /wartość godziwą/);
  assert.equal(a.pos, 0);
});

test('updater: porównanie wersji', { skip: !newer }, () => {
  assert.equal(newer('1.0.12', '1.0.9'), true); assert.equal(newer('v1.0.3', '1.0.3'), false);
});

test('lista spółek: walidacja, limity, zapis', () => {
  const store = {};
  const localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
  let ctx = page({ localStorage });
  assert.deepEqual([...ctx.SYMBOLS], ['AAPL', 'MSFT', 'NVDA', 'TSLA', 'AMZN', 'META', 'SPY', 'QQQ']);   // domyślna lista
  assert.ok(vm.runInContext('WATCH.POPULAR', ctx).every(x => vm.runInContext('WATCH.RE', ctx).test(x.sym)));   // popularne: poprawne tickery
  const W = vm.runInContext('WATCH', ctx);
  assert.equal(W.save([{ sym: 'aapl' }, { sym: 'AMD' }]), false);                          // za mało
  assert.equal(W.save([{ sym: 'amd' }, { sym: 'KO', px: 61 }, { sym: 'bad ticker' }, { sym: 'SPY' }, { sym: 'AMD' }]), true);
  ctx = page({ localStorage });
  assert.deepEqual([...ctx.SYMBOLS], ['AMD', 'KO', 'SPY']);                                 // wielkie litery, bez duplikatów i błędnych
  assert.equal(ctx.SIM.asset('KO').price > 0, true);
  assert.equal(vm.runInContext('Object.keys(C.asset).length', ctx), 3);                     // kolory przydzielone
  W.save(Array.from({ length: 20 }, (_, i) => ({ sym: 'T' + i })));
  assert.equal(page({ localStorage }).SYMBOLS.length, 12);                                 // limit 12
});

test('wyszukiwarka (tryb testowy)', async () => {
  process.env.SG_YAHOO_MOCK = '1';
  const feed = require('../feed');
  const r = await feed.search('micro');
  assert.equal(r.ok, true); assert.deepEqual(r.items.map(x => x.sym), ['AMD', 'MSFT']);
  assert.deepEqual((await feed.search('')).items, []);
});
