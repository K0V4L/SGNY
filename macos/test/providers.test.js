// Dostawcy danych na udawanym fetch: parsowanie odpowiedzi EODHD, Twelve Data i Stooq oraz budżet zapytań.
const test = require('node:test');
const assert = require('node:assert');
const eodhd = require('../providers/eodhd');
const twelve = require('../providers/twelvedata');
const stooq = require('../providers/stooq');
const { zoned, aggregate } = require('../providers/util');

function fakeFetch(handler) {
  const calls = [];
  global.fetch = async (url, opts) => { calls.push({ url, opts }); const [status, body] = handler(url); return { ok: status < 400, status, text: async () => body }; };
  return calls;
}

test('EODHD: notowania wielu tickerów i sufiks .US', async () => {
  const calls = fakeFetch(() => [200, JSON.stringify([
    { code: 'AAPL.US', timestamp: 1765555200, close: 251.2, volume: 1000, previousClose: 250, change_p: 0.48 },
    { code: 'BRK-B.US', timestamp: 1765555200, close: 'NA' }])]);
  const q = await eodhd.quotes(['AAPL', 'BRK.B'], 'KEY', { AAPL: 'Apple' });
  assert.match(calls[0].url, /\/real-time\/AAPL\.US\?s=BRK-B\.US&api_token=KEY&fmt=json/);
  assert.equal(q[0].sym, 'AAPL'); assert.equal(q[0].price, 251.2); assert.equal(q[0].time, 1765555200000); assert.equal(q[0].name, 'Apple');
  assert.equal(q[1].price, null);                                  // „NA” → brak ceny (feed to odfiltruje)
  assert.equal(eodhd.cost('quotes', 6), 6); assert.equal(eodhd.cost('chart', 1, '5m'), 5); assert.equal(eodhd.cost('chart', 1, '1d'), 1);
});

test('Twelve Data: batch, klucz w nagłówku, cena pozasesyjna', async () => {
  const calls = fakeFetch(() => [200, JSON.stringify({
    AAPL: { symbol: 'AAPL', name: 'Apple Inc', close: '250.00', previous_close: '248', percent_change: '0.8', volume: '5000', last_quote_at: 1765555000, is_market_open: false, extended_price: '251.5', extended_timestamp: 1765556000 },
    'BRK.B': { code: 404, status: 'error', message: 'not found' } })]);
  const q = await twelve.quotes(['AAPL', 'BRK-B'], 'SECRET');
  assert.doesNotMatch(calls[0].url, /SECRET/); assert.equal(calls[0].opts.headers.Authorization, 'apikey SECRET');
  assert.match(calls[0].url, /symbol=AAPL,BRK\.B&prepost=true/);
  assert.equal(q.length, 1); assert.equal(q[0].price, 251.5); assert.equal(q[0].ext, true); assert.equal(q[0].time, 1765556000000);
  fakeFetch(() => [200, JSON.stringify({ code: 429, status: 'error', message: 'You have run out of API credits' })]);
  await assert.rejects(twelve.quotes(['AAPL'], 'K'), /run out of API credits/);
});

test('Twelve Data: historia w UTC, rosnąco', async () => {
  fakeFetch(() => [200, JSON.stringify({ status: 'ok', values: [{ datetime: '2026-12-11 14:35:00', open: '1', high: '2', low: '0.5', close: '1.5', volume: '10' }, { datetime: '2026-12-11 14:30:00', open: '1', high: '2', low: '0.5', close: '1.2', volume: '10' }] })]);
  const c = await twelve.chart('AAPL', '5m', 'K');
  assert.equal(c[0].t, Date.parse('2026-12-11T14:30:00Z')); assert.equal(c[1].c, 1.5);
});

test('Stooq: CSV notowań w czasie warszawskim i wykrywanie strony zamiast CSV', async () => {
  const calls = fakeFetch(() => [200, 'Symbol,Date,Time,Open,High,Low,Close,Volume,Name\nAAPL.US,2026-12-11,22:00:09,248,252,247,251.2,41000000,APPLE\nMSFT.US,N/D,N/D,N/D,N/D,N/D,N/D,N/D,MICROSOFT\n']);
  const q = await stooq.quotes(['AAPL', 'MSFT'], 'ABC');
  assert.match(calls[0].url, /s=aapl\.us\+msft\.us&f=sd2t2ohlcvn&h&e=csv&apikey=ABC/);
  assert.equal(q.length, 1); assert.equal(q[0].sym, 'AAPL'); assert.equal(q[0].time, Date.parse('2026-12-11T21:00:09Z'));
  fakeFetch(() => [200, '<html>verification</html>']);
  await assert.rejects(stooq.quotes(['AAPL'], ''), /wymaga klucza/);
  await assert.rejects(stooq.chart('AAPL', '5m', 'K'), /tylko świece dzienne/);
});

test('narzędzia: strefy czasowe i sklejanie świec', () => {
  assert.equal(zoned(2026, 7, 1, 12, 0, 0, 'Europe/Warsaw'), Date.parse('2026-07-01T10:00:00Z'));
  const c = aggregate([0, 5, 10, 15].map(m => ({ t: Date.parse('2026-12-11T14:30:00Z') + m * 60000, o: m, h: m + 1, l: m - 1, c: m + 0.5, v: 1 })), 900);
  assert.equal(c.length, 2); assert.equal(c[0].o, 0); assert.equal(c[0].c, 10.5); assert.equal(c[0].v, 3);
});

test('budżet: odstęp odpytywania z limitów i brak klucza', async () => {
  const feed = require('../feed');
  feed.configure({ keys: () => ({}), limits: () => ({ eodhd: { perDay: 100000 } }) });
  assert.equal(feed.minEvery('yahoo', 6), 0);
  assert.equal(feed.minEvery('twelvedata', 6), 220000);           // 800/dzień ×0.8 na 390 min sesji → ~3 min 40 s
  assert.equal(feed.minEvery('eodhd', 6), 2000);                  // płatny limit z ustawień
  const r = await feed.start(['AAPL'], 'eodhd');
  assert.equal(r.ok, false); assert.match(r.error, /brak klucza API EODHD/);
});
