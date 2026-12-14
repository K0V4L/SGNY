// Alpaca: notowania (snapshots IEX), historia, konto maklerskie i sprawdzanie zleceń — na udawanym fetch.
const test = require('node:test');
const assert = require('node:assert');
const data = require('../providers/alpaca');
const broker = require('../broker/alpaca');
const K = { id: 'PKTEST', secret: 'SEKRET' };

function fakeFetch(handler) {
  const calls = [];
  global.fetch = async (url, opts = {}) => { calls.push({ url, opts }); const [status, body] = handler(url, opts); return { ok: status < 400, status, text: async () => body }; };
  return calls;
}

test('Alpaca dane: snapshots wielu spółek, BRK-B ↔ BRK.B, klucze w nagłówkach', async () => {
  const calls = fakeFetch(() => [200, JSON.stringify({
    AAPL: { latestTrade: { t: '2026-12-11T15:30:00Z', p: 251.5 }, latestQuote: { bp: 251.4, bs: 3, ap: 251.6, as: 2 }, dailyBar: { c: 251, v: 120000, t: '2026-12-11T05:00:00Z' }, prevDailyBar: { c: 250 } },
    'BRK.B': { latestTrade: { t: '2026-12-11T15:30:00Z', p: 480 }, prevDailyBar: { c: 0 } } })]);
  const q = await data.quotes(['AAPL', 'BRK-B'], K, { AAPL: 'Apple' });
  assert.match(calls[0].url, /\/v2\/stocks\/snapshots\?symbols=AAPL,BRK\.B&feed=iex$/);
  assert.equal(calls[0].opts.headers['APCA-API-KEY-ID'], 'PKTEST'); assert.equal(calls[0].opts.headers['APCA-API-SECRET-KEY'], 'SEKRET');
  assert.doesNotMatch(calls[0].url, /SEKRET/);
  assert.equal(q[0].sym, 'AAPL'); assert.equal(q[0].price, 251.5); assert.equal(q[0].bid, 251.4); assert.equal(q[0].name, 'Apple');
  assert.equal(q[0].time, Date.parse('2026-12-11T15:30:00Z')); assert.ok(Math.abs(q[0].changePct - 0.6) < 1e-9);
  assert.equal(q[1].sym, 'BRK-B'); assert.equal(q[1].changePct, null);
  assert.equal(data.cost('quotes', 8), 1);
  await assert.rejects(data.quotes(['AAPL'], null), /brak kluczy Alpaca/);
});

test('Alpaca dane: historia malejąco → rosnąco', async () => {
  const calls = fakeFetch(() => [200, JSON.stringify({ bars: [{ t: '2026-12-11T15:35:00Z', o: 1, h: 2, l: 0.5, c: 1.5, v: 10 }, { t: '2026-12-11T15:30:00Z', o: 1, h: 2, l: 0.5, c: 1.2, v: 10 }] })]);
  const c = await data.chart('BRK-B', '5m', K);
  assert.match(calls[0].url, /\/v2\/stocks\/BRK\.B\/bars\?timeframe=5Min&start=.*&sort=desc&feed=iex/);
  assert.equal(c.length, 2); assert.ok(c[0].t < c[1].t); assert.equal(c[1].c, 1.5);
});

test('Alpaca konto: adres papierowy / na żywo i błędy po polsku', async () => {
  const calls = fakeFetch(url => url.endsWith('/v2/account') ? [200, JSON.stringify({ account_number: 'PA1', status: 'ACTIVE', equity: '100500.5', last_equity: '100000', cash: '50000', buying_power: '200000' })] : [401, '{"message":"unauthorized."}']);
  const a = await broker.account('paper', K);
  assert.equal(calls[0].url, 'https://paper-api.alpaca.markets/v2/account'); assert.equal(a.equity, 100500.5); assert.equal(a.buyingPower, 200000);
  await assert.rejects(broker.positions('live', K), /zły klucz lub sekret/);
  assert.equal(calls[1].url, 'https://api.alpaca.markets/v2/positions');
  await assert.rejects(broker.account('paper', null), /brak kluczy Alpaca \(konto papierowe\)/);
});

test('Alpaca zlecenia: sprawdzanie formularza', () => {
  const o = broker.buildOrder({ sym: 'brk-b', side: 'buy', qty: '3', type: 'market', tif: 'gtc' });
  assert.equal(o.symbol, 'BRK.B'); assert.equal(o.qty, '3'); assert.equal(o.time_in_force, 'gtc'); assert.match(o.client_order_id, /^sg-/);
  const f = broker.buildOrder({ sym: 'AAPL', side: 'sell', qty: '0.5', type: 'market', tif: 'gtc' });
  assert.equal(f.time_in_force, 'day');                                     // ułamki tylko DAY
  const n = broker.buildOrder({ sym: 'AAPL', side: 'buy', by: 'notional', notional: '150', type: 'market' });
  assert.equal(n.notional, '150.00'); assert.equal(n.qty, undefined);
  const l = broker.buildOrder({ sym: 'AAPL', side: 'buy', qty: 2, type: 'limit', limit: '250.123', tif: 'gtc', ext: true });
  assert.equal(l.limit_price, '250.12'); assert.equal(l.extended_hours, true); assert.equal(l.time_in_force, 'day');
  const m = broker.buildOrder({ sym: 'AAPL', side: 'buy', qty: 2, type: 'market', ext: true });
  assert.equal(m.extended_hours, undefined);                                 // poza sesją tylko z limitem
  assert.throws(() => broker.buildOrder({ sym: 'AAPL', side: 'buy', qty: 0 }), /liczbę akcji/);
  assert.throws(() => broker.buildOrder({ sym: 'AA PL', side: 'buy', qty: 1 }), /zły symbol/);
  assert.throws(() => broker.buildOrder({ sym: 'AAPL', side: 'short', qty: 1 }), /kupno lub sprzedaż/);
  assert.throws(() => broker.buildOrder({ sym: 'AAPL', side: 'buy', qty: 1, type: 'limit' }), /cenę limitu/);
});

test('Alpaca: anulowanie i zamknięcie pozycji', async () => {
  const calls = fakeFetch((url, o) => [o.method === 'DELETE' && /orders/.test(url) ? 204 : 200, /positions/.test(url) ? JSON.stringify({ id: 'x', symbol: 'BRK.B', side: 'sell', type: 'market', time_in_force: 'day', qty: '1', status: 'accepted' }) : '']);
  await broker.cancel('paper', K, '61e69015-8549-4bfd-b9c3-01e75843f47d');
  assert.equal(calls[0].opts.method, 'DELETE');
  await assert.rejects(broker.cancel('paper', K, '../account'), /zły identyfikator/);
  const r = await broker.close('paper', K, 'BRK-B');
  assert.match(calls[1].url, /\/v2\/orders\?status=open.*symbols=BRK\.B/);            // bez otwartych zleceń: od razu zamknięcie
  assert.match(calls[2].url, /\/v2\/positions\/BRK\.B$/); assert.equal(r.sym, 'BRK-B');
});

test('Alpaca: zamknięcie pozycji z bracketem anuluje SL/TP, ponawia, gdy anulowanie jeszcze trwa', async () => {
  let tries = 0;
  const calls = fakeFetch((url, o) => {
    if (/orders\?status=open/.test(url)) return [200, JSON.stringify([{ id: '11111111-1111-1111-1111-111111111111' }, { id: '22222222-2222-2222-2222-222222222222' }])];
    if (o.method === 'DELETE' && /orders\//.test(url)) return [204, ''];
    if (/positions/.test(url)) return ++tries < 2 ? [403, '{"message":"insufficient qty available for order"}'] : [200, JSON.stringify({ id: 'x', symbol: 'AAPL', side: 'sell', type: 'market', time_in_force: 'day', qty: '2', status: 'accepted' })];
    return [404, ''];
  });
  const r = await broker.close('paper', K, 'AAPL', { wait: 1 });
  assert.equal(calls.filter(c => c.opts.method === 'DELETE' && /orders\//.test(c.url)).length, 2);
  assert.equal(tries, 2); assert.equal(r.status, 'accepted');
});

test('Alpaca: bracket w buildOrder — tylko całe akcje', () => {
  const b = broker.buildOrder({ sym: 'AAPL', side: 'buy', qty: 3, type: 'market', tif: 'gtc', bracket: { sl: 247.5, tp: 255 } });
  assert.equal(b.order_class, 'bracket'); assert.equal(b.time_in_force, 'gtc'); assert.equal(b.stop_loss.stop_price, '247.50');
  assert.throws(() => broker.buildOrder({ sym: 'AAPL', side: 'buy', qty: 0.5, bracket: { sl: 1, tp: 2 } }), /całych akcji/);
  assert.throws(() => broker.buildOrder({ sym: 'AAPL', side: 'buy', qty: 1, bracket: { sl: 3, tp: 2 } }), /stop-loss/);
});
