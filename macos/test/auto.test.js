// Automat zleceń z sygnałów: tylko konto papierowe, limity kwoty, pozycji, dzienny i przerwa po zleceniu.
const test = require('node:test');
const assert = require('node:assert');
const { createAuto, DEFAULTS } = require('../broker/auto');
const alpaca = require('../broker/alpaca');

function setup({ settings = {}, mode = 'paper', positions = [], orders = [], open = true, keys = { id: 'a', secret: 'b' } } = {}) {
  let t = Date.parse('2026-12-14T16:00:00Z');
  const calls = [];
  const api = {
    buildOrder: alpaca.buildOrder,
    clock: async () => ({ open }),
    positions: async () => positions,
    orders: async () => orders,
    place: async (m, k, o) => { calls.push(['place', m, o]); return { id: 'o1', status: 'accepted', notional: null, qty: +o.qty, cls: o.order_class }; },
    close: async (m, k, sym) => { calls.push(['close', m, sym]); return { id: 'o2', status: 'accepted' }; }
  };
  const a = createAuto({ settings: () => ({ ...DEFAULTS, on: true, ...settings }), mode: () => mode, keys: () => keys, api, now: () => t });
  return { a, calls, tick: ms => { t += ms; } };
}
const BUY = { sym: 'AAPL', side: 'BUY', conf: 0.8, price: 250 };
const SELL = { sym: 'AAPL', side: 'SELL', conf: 0.8, price: 250 };

test('KUP: bracket na koncie papierowym — całe akcje, stop-loss −1% i take-profit +2% w Alpace', async () => {
  const { a, calls } = setup();
  const r = await a.handle(BUY);
  assert.equal(r.action, 'buy'); assert.equal(calls[0][1], 'paper');
  const o = calls[0][2];
  assert.equal(o.qty, '2'); assert.equal(o.notional, undefined);                     // $500 / $250 = 2 sztuki
  assert.equal(o.type, 'market'); assert.equal(o.time_in_force, 'gtc'); assert.equal(o.order_class, 'bracket');
  assert.deepEqual(o.stop_loss, { stop_price: '247.50' }); assert.deepEqual(o.take_profit, { limit_price: '255.00' });
  assert.match(o.client_order_id, /^sg-auto-/);
  assert.equal(a.log.length, 1); assert.equal(a.log[0].order.cls, 'bracket');
});

test('KUP: droga akcja — jedna sztuka w limicie spółki, ponad limit pomija', async () => {
  let s = setup(); await s.a.handle({ ...BUY, price: 900 }); assert.equal(s.calls[0][2].qty, '1');
  s = setup(); assert.match((await s.a.handle({ ...BUY, price: 2500 })).why, /przekracza limit/); assert.equal(s.calls.length, 0);
});

test('nigdy na koncie na żywo, nigdy gdy wyłączony', async () => {
  let s = setup({ mode: 'live' }); assert.equal((await s.a.handle(BUY)).action, 'skip'); assert.equal(s.calls.length, 0);
  s = setup({ settings: { on: false } }); assert.equal((await s.a.handle(BUY)).action, 'skip'); assert.equal(s.calls.length, 0);
});

test('progi i limity: pewność, rynek zamknięty, przerwa, dzienny limit, limit pozycji', async () => {
  let s = setup(); assert.match((await s.a.handle({ ...BUY, conf: 0.5 })).why, /poniżej progu/);
  s = setup({ open: false }); assert.match((await s.a.handle(BUY)).why, /rynek zamknięty/);
  s = setup(); await s.a.handle(BUY); assert.match((await s.a.handle(BUY)).why, /przerwa/);
  s.tick(6 * 60000); assert.equal((await s.a.handle(BUY)).action, 'buy');
  s = setup({ settings: { maxPerDay: 1 } }); await s.a.handle(BUY); s.tick(10 * 60000); assert.match((await s.a.handle({ ...BUY, sym: 'MSFT' })).why, /dzienny limit/);
  s = setup({ positions: [{ sym: 'AAPL', side: 'long', qty: 7, value: 1800 }] });
  await s.a.handle({ ...BUY, price: 50 }); assert.equal(s.calls[0][2].qty, '4');   // dokupuje tylko do limitu $2000: $200 / $50
  s = setup({ positions: [{ sym: 'AAPL', side: 'long', qty: 8, value: 2000 }] }); assert.match((await s.a.handle(BUY)).why, /limit/);
  s = setup({ orders: [{ sym: 'AAPL', status: 'new' }] }); assert.match((await s.a.handle(BUY)).why, /czeka już zlecenie/);
});

test('SPRZEDAJ: zamyka długą pozycję, bez pozycji nic nie robi (brak krótkiej sprzedaży)', async () => {
  let s = setup({ positions: [{ sym: 'AAPL', side: 'long', qty: 2, value: 500 }] });
  assert.equal((await s.a.handle(SELL)).action, 'close'); assert.deepEqual(s.calls[0], ['close', 'paper', 'AAPL']);
  s = setup(); assert.match((await s.a.handle(SELL)).why, /brak pozycji/); assert.equal(s.calls.length, 0);
  // otwarte SL/TP nie blokują sprzedaży (close() je anuluje)
  s = setup({ positions: [{ sym: 'AAPL', side: 'long', qty: 2, value: 500 }], orders: [{ sym: 'AAPL', status: 'held' }, { sym: 'AAPL', status: 'new' }] });
  assert.equal((await s.a.handle(SELL)).action, 'close');
});

test('błąd Alpaki trafia do dziennika automatu', async () => {
  const bad = createAuto({ settings: () => ({ ...DEFAULTS, on: true }), mode: () => 'paper', keys: () => ({ id: 'a', secret: 'b' }),
    api: { buildOrder: alpaca.buildOrder, clock: async () => ({ open: true }), positions: async () => [], orders: async () => [], place: async () => { throw new Error('Alpaca: zlecenie odrzucone'); } } });
  const r = await bad.handle(BUY); assert.equal(r.action, 'error'); assert.match(bad.log[0].why, /odrzucone/);
});

test('zamknięcie pozycji przechodzi mimo przerwy, limitu dziennego i progu pewności', async () => {
  const s = setup({ settings: { maxPerDay: 1 }, positions: [{ sym: 'AAPL', side: 'long', qty: 2, value: 500 }] });
  await s.a.handle({ ...BUY, sym: 'MSFT' });                       // zużywa dzienny limit
  assert.equal((await s.a.handle({ ...SELL, conf: 0.5 })).action, 'close');
  assert.equal((await s.a.handle({ ...BUY, sym: 'NVDA' })).action, 'skip');
});
