// Value investing: wycena (Graham, DCF), ocena jakości, wybór okazji, wyjścia i automat (tylko konto papierowe).
const test = require('node:test');
const assert = require('node:assert');
const model = require('../value/model');
const { createValueAuto, DEFAULTS } = require('../value/auto');
const alpaca = require('../broker/alpaca');

const GOOD = { sym: 'VAL', name: 'Value Co', price: 30, eps: 4, bvps: 30, pe: 7.5, pb: 1, fcf: 4.5e9, shares: 1e9, debtToEquity: 40, currentRatio: 2,
  roe: 0.15, opMargin: 0.18, revenueGrowth: 0.04, earningsGrowth: 0.06, divYield: 0.03, grossMargin: 0.45, cap: 3e10, high52: 40 };

test('liczba Grahama i wzór ze wzrostem', () => {
  assert.equal(model.graham({ eps: 4, bvps: 30 }), Math.sqrt(22.5 * 4 * 30));
  assert.equal(model.graham({ eps: -1, bvps: 30 }), null);
  // g = min(6%, 4%) = 4 → 4 × (8,5 + 8) × 4,4 / 5
  assert.ok(Math.abs(model.grahamGrowth(GOOD) - 4 * 16.5 * 4.4 / 5) < 1e-9);
  assert.equal(model.growth({ earningsGrowth: 0.5, revenueGrowth: 0.4 }), 10);   // limit 10%
  assert.equal(model.growth({}), 3);
});

test('DCF: dodatnie wolne przepływy dają wycenę, ujemne nie', () => {
  const v = model.dcf(GOOD); assert.ok(v > 40 && v < 120, String(v));
  assert.equal(model.dcf({ ...GOOD, fcf: -1 }), null);
});

test('tania i zdrowa spółka to okazja; droga albo słaba nie', () => {
  const e = model.evaluate(GOOD);
  assert.ok(e.fair > 50); assert.ok(e.margin > 0.4); assert.equal(e.score, 9.6); assert.equal(e.pick, true);   // ROE 15% → 1,5/2, reszta 2/2 (11,5/12)
  assert.equal(model.evaluate({ ...GOOD, price: 80, pe: 20, pb: 2.7 }).pick, false);         // za drogo
  const weak = model.evaluate({ ...GOOD, debtToEquity: 300, roe: 0.03 });                    // tania, ale zadłużona i mało rentowna
  assert.equal(weak.pick, false); assert.match(weak.failed.join(), /zadłużenie/);
  assert.ok(model.evaluate({ ...GOOD, roe: 0.05, debtToEquity: 120 }).score < model.evaluate(GOOD).score);
  assert.equal(model.evaluate({ ...GOOD, fcf: -1e9 }).pick, false);                          // przepala gotówkę
  assert.equal(model.evaluate({ sym: 'X', price: 10, eps: 1, bvps: 20, pb: 0.5 }).score, null);   // za mało danych (1 filar)
});

test('fosa ekonomiczna i kontrarianizm', () => {
  const moat = e => e.pillars.find(p => p.name === 'fosa ekonomiczna');
  assert.equal(moat(model.evaluate(GOOD)).pts, 2);
  const weak = model.evaluate({ ...GOOD, grossMargin: 0.1, opMargin: 0.03, revenueGrowth: -0.05, cap: 2e9 });
  assert.equal(moat(weak).pts, 0); assert.equal(weak.pick, false);                            // bez przewagi konkurencyjnej
  assert.equal(model.evaluate(GOOD).drawdown, 0.25);                                          // 30 vs szczyt 40
  // przy podobnym marginesie wyżej spółka chwilowo niepopularna (daleko od szczytu)
  const r = model.rank([model.evaluate({ ...GOOD, sym: 'TOP', high52: 31 }), model.evaluate({ ...GOOD, sym: 'FALLEN', high52: 60 })]);
  assert.equal(r[0].sym, 'FALLEN');
});

test('wyjście: wartość godziwa, strata albo słabe fundamenty', () => {
  const e = model.evaluate(GOOD);
  assert.equal(model.exitReason(e), null);
  assert.match(model.exitReason(model.evaluate({ ...GOOD, price: e.fair * 1.01 })), /wartość godziwą/);
  assert.match(model.exitReason(model.evaluate({ ...GOOD, eps: -1, pe: null })), /zarabiać/);
});

function setup({ mode = 'paper', positions = [], orders = [], open = true, held = {}, list = null, settings = {} } = {}) {
  const calls = []; let H = { ...held }, last = '';
  const api = {
    buildOrder: alpaca.buildOrder, clock: async () => ({ open }), positions: async () => positions, orders: async () => orders,
    place: async (m, k, o) => { calls.push(['place', m, o]); return { id: 'o' + calls.length, status: 'accepted', qty: +o.qty }; },
    close: async (m, k, sym) => { calls.push(['close', m, sym]); return { id: 'c', status: 'accepted' }; }
  };
  const L = list || [GOOD, { ...GOOD, sym: 'CHEAP', price: 20 }, { ...GOOD, sym: 'DEAR', price: 200, pe: 50, pb: 6.7 }].map(f => model.evaluate(f));
  const a = createValueAuto({ settings: () => ({ ...DEFAULTS, on: true, ...settings }), mode: () => mode, keys: () => ({ id: 'a', secret: 'b' }), api,
    scan: async () => ({ list: model.rank(L) }), held: () => H, setHeld: h => { H = h; }, lastRun: () => last, setLastRun: d => { last = d; }, now: () => Date.parse('2026-12-14T16:00:00Z') });
  return { a, calls, H: () => H, last: () => last };
}

test('automat: kupuje okazje (całe akcje, DAY, bez SL/TP), pomija drogie, raz dziennie', async () => {
  const s = setup();
  const r = await s.a.run();
  const buys = s.calls.filter(c => c[0] === 'place').map(c => c[2]);
  assert.deepEqual(buys.map(o => o.symbol).sort(), ['CHEAP', 'VAL']);
  for (const o of buys) { assert.equal(o.paper, undefined); assert.equal(o.time_in_force, 'day'); assert.equal(o.order_class, undefined); assert.match(o.client_order_id, /^sg-auto-val-/); }
  assert.equal(buys.find(o => o.symbol === 'CHEAP').qty, '50');                              // $1000 / $20
  assert.deepEqual(Object.keys(s.H()).sort(), ['CHEAP', 'VAL']); assert.equal(r.picks, 2);
  assert.match((await s.a.run()).skipped, /już działał/);
});

test('automat: tylko konto papierowe, tylko otwarty rynek, limit spółek', async () => {
  assert.match((await setup({ mode: 'live' }).a.run()).skipped, /papierowym/);
  assert.match((await setup({ open: false }).a.run()).skipped, /zamknięty/);
  const s = setup({ settings: { maxPositions: 1 } }); await s.a.run();
  assert.equal(s.calls.length, 1);
});

test('automat: sprzedaje trzymaną spółkę po dojściu do wartości godziwej, nie kupuje spółki z inną pozycją', async () => {
  const fair = model.evaluate(GOOD).fair;
  const s = setup({ held: { VAL: { t: 0 } }, positions: [{ sym: 'VAL', side: 'long', qty: 10 }, { sym: 'CHEAP', side: 'long', qty: 3 }],
    list: [{ ...GOOD, price: fair * 1.05 }, { ...GOOD, sym: 'CHEAP', price: 20 }].map(f => model.evaluate(f)) });
  const r = await s.a.run();
  assert.deepEqual(s.calls, [['close', 'paper', 'VAL']]);
  assert.match(r.done[0].why, /wartość godziwą/); assert.deepEqual(s.H(), {});
});

test('automat: spółka sprzedana ręcznie znika z portfela wartości', async () => {
  const s = setup({ held: { GONE: { t: 0 } }, list: [] });
  await s.a.run(); assert.equal(s.H().GONE, undefined);
});

test('lista paneli: przypięte spółki, potem okazje w kolejności rankingu, najwyżej 10, co najmniej 3', () => {
  const { desired, same } = require('../value/list');
  const L = [{ sym: 'KO', pick: true, margin: 0.4, name: 'Coca-Cola' }, { sym: 'NVDA', pick: false, margin: -0.5 }, { sym: 'PFE', pick: true, margin: 0.3 },
    { sym: 'XOM', pick: false, margin: 0.1 }, ...Array.from({ length: 12 }, (_, i) => ({ sym: 'P' + i, pick: true, margin: 0.2 }))];
  const d = desired(L, ['AAPL', 'NVDA']).map(x => x.sym);
  assert.deepEqual(d.slice(0, 4), ['AAPL', 'NVDA', 'KO', 'PFE']); assert.equal(d.length, 10);
  assert.ok(!d.includes('XOM'));                                                   // nie-okazja nie wchodzi, gdy okazji wystarczy
  assert.deepEqual(desired([{ sym: 'XOM', pick: false, margin: 0.1 }, { sym: 'T', pick: false, margin: -0.2 }], ['AAPL']).map(x => x.sym), ['AAPL', 'XOM', 'T']);
  assert.ok(same(['A', 'B'], ['A', 'B']) && !same(['A', 'B'], ['B', 'A']));
});
