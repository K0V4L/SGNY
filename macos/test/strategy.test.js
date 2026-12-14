// Strategia (web/strategy.js): wejście poniżej średniej 120 min, wyjścia: stop-loss, take-profit, średnia 60 min, czas, koniec sesji.
const test = require('node:test');
const assert = require('node:assert');
const STRAT = require('../../web/strategy.js');

const T0 = Date.parse('2026-12-14T15:00:00Z');
function warm(n = 150) { const s = STRAT.create(); STRAT.seed(s, Array.from({ length: n }, (_, i) => 100 + 0.05 * Math.sin(i))); return s; }

test('KUP dopiero przy cenie wyraźnie poniżej średniej 120 min', () => {
  const s = warm();
  assert.equal(STRAT.onBar(s, T0, 99.99, 200), null);
  const b = STRAT.onBar(s, T0 + 60000, 99.5, 200);
  assert.equal(b.side, 'BUY'); assert.ok(b.z < -STRAT.P.Z); assert.ok(STRAT.conf(b) >= 0.7);
  assert.equal(STRAT.onBar(s, T0 + 120000, 99.4, 200), null, 'drugi KUP przy otwartej pozycji');
});

test('bez historii 120 min nie ma sygnałów', () => {
  const s = warm(50); assert.equal(STRAT.onBar(s, T0, 90, 200), null);
});

test('stop-loss i take-profit liczone od faktycznej ceny wejścia, przy każdym notowaniu', () => {
  let s = warm(); STRAT.onBar(s, T0, 99.5, 200); STRAT.filled(s, 99.6);
  assert.equal(STRAT.onQuote(s, 99.6 * 0.995, T0 + 5000), null);
  const x = STRAT.onQuote(s, 99.6 * 0.989, T0 + 10000); assert.equal(x.why, 'stop-loss'); assert.equal(STRAT.conf(x), 0.99);
  s = warm(); STRAT.onBar(s, T0, 99.5, 200); STRAT.filled(s, 99.5);
  assert.equal(STRAT.onQuote(s, 99.5 * 1.021, T0 + 5000).why, 'take-profit');
});

test('wyjście: powrót do średniej, limit czasu, koniec sesji; brak KUP tuż przed zamknięciem', () => {
  let s = warm(); STRAT.onBar(s, T0, 99.5, 200);
  assert.equal(STRAT.onBar(s, T0 + 60000, 100.05, 200).why, 'powrót do średniej');
  s = warm(); STRAT.onBar(s, T0, 99.5, 200);
  assert.equal(STRAT.onBar(s, T0 + 60000, 99.4, 5).why, 'koniec sesji');
  s = warm(); STRAT.onBar(s, T0, 99.5, 200);
  assert.equal(STRAT.onBar(s, T0 + STRAT.P.MAX_MIN * 60000, 99.45, 200).why, 'limit czasu');
  s = warm(); assert.equal(STRAT.onBar(s, T0, 99.5, 5), null);
});
