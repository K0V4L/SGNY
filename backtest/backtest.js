/* Backtest strategii z web/strategy.js na świecach 1-minutowych (sesja regularna).
   Użycie (Node 22+, w katalogu macos/ po npm install):  node ../backtest/backtest.js [dni=30] [koszt_pb=2] [SYMBOLE...]
   Dane: Yahoo Finance przez yahoo-finance2 (świece 1-min są dostępne ok. 30 dni wstecz).
   Model: każda minuta = 12 notowań po ścieżce otwarcie → dołek/szczyt → zamknięcie (jak notowania co ~5 s w aplikacji),
   wejście po pierwszym notowaniu po sygnale, koszt (spread + poślizg) w punktach bazowych na każdą stronę.
   Zasady automatu jak w macos/broker/auto.js: KUP za $500 (pewność ≥ 70%), maks. 20 zakupów dziennie, 5 min przerwy po zakupie; zamknięcie zawsze. */
function backtest(STRAT, D, o) {
  o = Object.assign({ costBp: 2, usd: 500, minConf: 0.7, maxPerDay: 20, coolMin: 5, split: null }, o || {});
  const day = t => new Date(t).toISOString().slice(0, 10);
  const trades = [];
  // wszystkie spółki razem, w kolejności czasu (dzienny limit automatu jest wspólny)
  const ev = [];
  for (const sym of Object.keys(D)) {
    const d = D[sym], n = d.t.length, dk = d.t.map(day);
    // minLeft po zamknięciu świecy = liczba pozostałych świec tego dnia
    for (let i = n - 1, left = 0; i >= 0; i--) { left = i + 1 < n && dk[i + 1] === dk[i] ? left + 1 : 0; ev.push([d.t[i], sym, i, left]); }
  }
  ev.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1));
  const S = {}, A = {}; for (const s of Object.keys(D)) { S[s] = STRAT.create(); A[s] = { qty: 0, cost: 0, t: 0, pend: null, lastBuy: -1e15, why: '' }; }
  let cur = '', cnt = 0, skipped = 0;
  const c = o.costBp / 1e4;
  const sell = (sym, a, px, t, why) => { if (!(a.qty > 0)) return; const val = a.qty * px * (1 - c); trades.push({ sym, t0: a.t, t, ret: val / a.cost - 1, pnl: val - a.cost, why }); a.qty = 0; a.cost = 0; };
  for (const [t, sym, i, minLeft] of ev) {
    const d = D[sym], s = S[sym], a = A[sym];
    const op = d.o[i], hi = d.h[i], lo = d.l[i], cl = d.c[i], pts = cl >= op ? [op, lo, hi, cl] : [op, hi, lo, cl];
    for (let k = 0; k < 12; k++) {
      const f = k / 11 * 3, j = Math.min(2, Math.floor(f)), u = f - j, px = Math.round((pts[j] * (1 - u) + pts[j + 1] * u) * 100) / 100, tq = t + k * 5000;
      if (a.pend) { // zlecenie z poprzedniego sygnału wykonuje się po następnym notowaniu
        if (a.pend === 'BUY') { STRAT.filled(s, px); a.qty = o.usd / (px * (1 + c)); a.cost = o.usd; a.t = tq; } else sell(sym, a, px, tq, a.why);
        a.pend = null;
      }
      const x = STRAT.onQuote(s, px, tq); if (x) { a.pend = 'SELL'; a.why = x.why; }
    }
    const sig = STRAT.onBar(s, t, cl, minLeft);
    if (!sig) continue;
    if (sig.side === 'SELL') { if (a.qty > 0 && !a.pend) { a.pend = 'SELL'; a.why = sig.why; } continue; }
    const dd = day(t); if (dd !== cur) { cur = dd; cnt = 0; }
    if (STRAT.conf(sig) < o.minConf || cnt >= o.maxPerDay || t - a.lastBuy < o.coolMin * 60000 || a.qty > 0) { skipped++; continue; }
    cnt++; a.lastBuy = t; a.pend = 'BUY';
  }
  for (const sym of Object.keys(A)) { const a = A[sym], d = D[sym]; sell(sym, a, d.c[d.c.length - 1], d.t[d.t.length - 1], 'koniec danych'); }
  const sum = (L) => { const n = L.length, pnl = L.reduce((x, y) => x + y.pnl, 0), m = n ? L.reduce((x, y) => x + y.ret, 0) / n : 0;
    const sd = n > 1 ? Math.sqrt(L.reduce((x, y) => x + (y.ret - m) ** 2, 0) / (n - 1)) : 0;
    const why = {}; for (const x of L) why[x.why] = (why[x.why] || 0) + 1;
    return { transakcje: n, wynik_usd: +pnl.toFixed(2), sr_pb: +(m * 1e4).toFixed(2), trafnosc_proc: n ? +(L.filter(x => x.pnl > 0).length / n * 100).toFixed(1) : 0, t_stat: sd ? +(m / sd * Math.sqrt(n)).toFixed(2) : 0, wyjscia: why }; };
  const out = { koszt_pb: o.costBp, wszystko: sum(trades), pominiete_zakupy: skipped };
  if (o.split) { out.pierwsza_polowa = sum(trades.filter(x => day(x.t0) < o.split)); out.druga_polowa = sum(trades.filter(x => day(x.t0) >= o.split)); }
  return out;
}

if (typeof module !== 'undefined' && require.main === module) {
  (async () => {
    const path = require('path');
    const STRAT = require(path.join(__dirname, '../web/strategy.js'));
    const YF = require(require.resolve('yahoo-finance2', { paths: [process.cwd(), path.join(__dirname, '../macos')] })).default;
    const yf = new YF({ suppressNotices: ['yahooSurvey'] });
    const [days = '30', cost = '2', ...syms] = process.argv.slice(2);
    const list = syms.length ? syms : ['AAPL', 'MSFT', 'NVDA', 'TSLA', 'AMZN', 'META', 'GOOGL', 'AMD', 'NFLX', 'JPM', 'SPY', 'QQQ'];
    const D = {}, now = Date.now(), from = now - Math.min(29, +days) * 864e5;
    for (const s of list) {
      const M = new Map();
      for (let p1 = from; p1 < now; p1 += 7 * 864e5) {
        const r = await yf.chart(s, { period1: new Date(p1), period2: new Date(Math.min(now, p1 + 7 * 864e5)), interval: '1m', includePrePost: false }, { validateResult: false });
        for (const q of r.quotes || []) if (q.close != null && q.open != null) { const t = +new Date(q.date); if (t % 60000 === 0) M.set(t, [q.open, q.high, q.low, q.close]); }
      }
      const T = [...M.keys()].sort((a, b) => a - b);
      D[s] = { t: T, o: T.map(t => M.get(t)[0]), h: T.map(t => M.get(t)[1]), l: T.map(t => M.get(t)[2]), c: T.map(t => M.get(t)[3]) };
    }
    const days_ = [...new Set(D[list[0]].t.map(t => new Date(t).toISOString().slice(0, 10)))];
    console.log(`${list.length} spółek, ${days_.length} sesji (${days_[0]} – ${days_.at(-1)})`);
    console.log(JSON.stringify(backtest(STRAT, D, { costBp: +cost, split: days_[Math.floor(days_.length / 2)] }), null, 1));
  })().catch(e => { console.error(e); process.exit(1); });
}
if (typeof module !== 'undefined') module.exports = backtest;
