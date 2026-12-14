// ===== VALUE INVESTING — model wyceny, wspólny dla strony (web/value.js i panele) oraz procesu głównego (macos/value/*.js) =====
// Szukamy spółek notowanych PONIŻEJ ich wartości wewnętrznej, z marginesem bezpieczeństwa, i tylko takich, które są w dobrej kondycji.
//
// WARTOŚĆ GODZIWA = mediana dostępnych wycen (co najmniej jedna):
//   1. Liczba Grahama:          √(22,5 × EPS × wartość księgowa na akcję)          (EPS > 0 i BVPS > 0)
//   2. Wzór Grahama ze wzrostem: EPS × (8,5 + 2g) × 4,4 / Y                          (g = wzrost zysków w %, 0–10; Y = rentowność obligacji AAA, 5%)
//   3. DCF wolnych przepływów:   FCF na akcję przez 10 lat (wzrost g, liniowo wygasający do 3%), dyskonto 9%, wartość rezydualna przy 3%
// MARGINES BEZPIECZEŃSTWA = 1 − cena / wartość godziwa (np. 30% = cena o 30% niższa niż wycena).
//
// OCENA 0–10 = 5 filarów analizy fundamentalnej, każdy 0–2 pkt (liczą się filary, dla których są dane, wynik przeliczony na 10):
//   niskie C/Z (≤10: 2, ≤15: 1,5, ≤20: 0,5), niskie C/WK (≤1: 2, ≤1,5 lub C/Z×C/WK ≤ 22,5: 1,5, ≤3: 0,5),
//   silne wolne przepływy (FCF/kapitalizacja ≥8%: 2, ≥5%: 1,5, ≥2%: 1, >0: 0,5), niskie zadłużenie (dług/kapitał <50%: 2, <100%: 1,5, <150%: 0,5),
//   wysokie ROE (≥20%: 2, ≥15%: 1,5, ≥10%: 1, niżej 0), fosa ekonomiczna (marża brutto ≥40%, marża operacyjna ≥15%,
//   przychody nie spadają, kapitalizacja ≥10 mld USD — po 0,5 pkt, przeliczone na dostępne dane).
// KONTRARIANIZM: ranking premiuje spółki daleko od szczytu z 52 tygodni (chwilowo niepopularne).
// DŁUGI HORYZONT: bez stop-lossa i take-profitu; sprzedaż dopiero, gdy rynek doceni spółkę (cena ≈ wartość) albo zepsują się fundamenty.
//
// OKAZJA (KUP) gdy: margines ≥ minMargin (domyślnie 25%), ocena ≥ minScore (6/10), zysk i wolne przepływy dodatnie
//   i żaden filar nie ma 0 pkt (np. zadłużenie ≥ 150% kapitału albo ROE < 10% wyklucza spółkę nawet przy niskim C/Z).
// WYJŚCIE (SPRZEDAJ) trzymanej spółki gdy: cena osiągnęła wartość godziwą (margines ≤ sellMargin, domyślnie 0%)
//   albo fundamenty się pogorszyły (ocena < exitScore, domyślnie 4/10, lub zysk spadł poniżej zera).
const VMODEL = (() => {
  const P = { AAA: 5.0, G_MAX: 10, DISC: 0.09, TERM: 0.03, YEARS: 10, minMargin: 0.25, minScore: 6, sellMargin: 0, exitScore: 4 };

  const ok = v => typeof v === 'number' && Number.isFinite(v);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };

  // oczekiwany wzrost w % rocznie (0–10): wzrost zysków i przychodów (ułamki z Yahoo), gdy brak — 3%
  function growth(f) {
    const g = [f.earningsGrowth, f.revenueGrowth].filter(ok);
    return clamp(g.length ? Math.min(...g) * 100 : 3, 0, P.G_MAX);   // ostrożnie: mniejszy z dwóch
  }

  function graham(f) { return ok(f.eps) && ok(f.bvps) && f.eps > 0 && f.bvps > 0 ? Math.sqrt(22.5 * f.eps * f.bvps) : null; }
  function grahamGrowth(f) { return ok(f.eps) && f.eps > 0 ? f.eps * (8.5 + 2 * growth(f)) * 4.4 / P.AAA : null; }
  function dcf(f) {
    if (!ok(f.fcf) || !ok(f.shares) || f.fcf <= 0 || f.shares <= 0) return null;
    let cf = f.fcf / f.shares, v = 0;
    const g0 = growth(f) / 100;
    for (let y = 1; y <= P.YEARS; y++) {
      const g = g0 + (P.TERM - g0) * (y - 1) / (P.YEARS - 1);       // wzrost wygasa liniowo do 3%
      cf *= 1 + g; v += cf / Math.pow(1 + P.DISC, y);
    }
    v += cf * (1 + P.TERM) / (P.DISC - P.TERM) / Math.pow(1 + P.DISC, P.YEARS);
    return v;
  }

  // 5 filarów analizy fundamentalnej (zasady użytkownika), każdy 0–2 pkt; null = brak danych (nie liczy się)
  const fx = (v, d = 1) => v.toFixed(d).replace('.', ',');
  const step = (v, steps) => { for (const [lim, pts] of steps) if (v <= lim) return pts; return 0; };
  const PILLARS = [
    // niskie C/Z: ile płacimy za dolara zysku
    ['niskie C/Z', f => ok(f.pe) && f.pe > 0 ? { pts: step(f.pe, [[10, 2], [15, 1.5], [20, 0.5]]), txt: 'C/Z ' + fx(f.pe) } : ok(f.eps) && f.eps <= 0 ? { pts: 0, txt: 'strata (C/Z ujemne)' } : null],
    // niskie C/WK: wycena rynkowa względem wartości księgowej (aktywów netto); warunek Grahama C/Z × C/WK ≤ 22,5 daje co najmniej 1,5 pkt
    ['niskie C/WK', f => ok(f.pb) && f.pb > 0 ? { pts: Math.max(step(f.pb, [[1, 2], [1.5, 1.5], [3, 0.5]]), ok(f.pe) && f.pe > 0 && f.pe * f.pb <= 22.5 ? 1.5 : 0), txt: 'C/WK ' + fx(f.pb, 2) } : null],
    // silne wolne przepływy: rentowność FCF = wolne przepływy / kapitalizacja
    ['silne wolne przepływy', f => { if (!ok(f.fcf)) return null; if (f.fcf <= 0) return { pts: 0, txt: 'ujemne wolne przepływy' };
      const y = ok(f.shares) && f.shares > 0 && ok(f.price) && f.price > 0 ? f.fcf / (f.shares * f.price) : null;
      return y === null ? { pts: 1, txt: 'wolne przepływy dodatnie' } : { pts: y >= 0.08 ? 2 : y >= 0.05 ? 1.5 : y >= 0.02 ? 1 : 0.5, txt: 'FCF/kapitalizacja ' + fx(y * 100) + '%' }; }],
    // niskie zadłużenie: dług / kapitał własny (Yahoo podaje w %)
    ['niskie zadłużenie', f => ok(f.debtToEquity) ? { pts: f.debtToEquity < 0 ? 0 : step(f.debtToEquity, [[50, 2], [100, 1.5], [150, 0.5]]), txt: 'dług/kapitał ' + fx(f.debtToEquity, 0) + '%' } : null],
    // wysokie ROE: zwrot z kapitału własnego
    ['wysokie ROE', f => ok(f.roe) ? { pts: f.roe >= 0.2 ? 2 : f.roe >= 0.15 ? 1.5 : f.roe >= 0.1 ? 1 : 0, txt: 'ROE ' + fx(f.roe * 100) + '%' } : null],
    // fosa ekonomiczna (Buffett): trwała przewaga konkurencyjna widoczna w liczbach — siła cenowa (marża brutto ≥ 40%),
    // wysoka rentowność operacyjna (≥ 15%), stabilna sprzedaż (przychody nie spadają), skala (kapitalizacja ≥ 10 mld USD); 0,5 pkt za każdą
    ['fosa ekonomiczna', f => { const c = [[f.grossMargin, v => v >= 0.4, 'marża brutto'], [f.opMargin, v => v >= 0.15, 'marża operacyjna'],
        [f.revenueGrowth, v => v >= 0, 'stabilna sprzedaż'], [f.cap, v => v >= 1e10, 'skala']].filter(x => ok(x[0]));
      if (c.length < 2) return null; const hit = c.filter(x => x[1](x[0]));
      return { pts: Math.min(2, hit.length * 0.5 * 4 / c.length), txt: hit.length ? hit.map(x => x[2]).join(', ') : 'brak oznak przewagi' }; }],
  ];

  // kontrarianizm: o ile cena jest poniżej szczytu z 52 tygodni (najlepsze okazje bywają w spółkach chwilowo niepopularnych)
  const drawdown = f => ok(f.high52) && f.high52 > 0 && ok(f.price) ? Math.max(0, 1 - f.price / f.high52) : null;

  // f: {sym, name, price, eps, bvps, pe, pb, fcf, shares, debtToEquity (%), currentRatio, roe, opMargin, revenueGrowth, earningsGrowth, divYield}
  function evaluate(f, opt = {}) {
    const o = { ...P, ...opt };
    const methods = { graham: graham(f), grahamGrowth: grahamGrowth(f), dcf: dcf(f) };
    const vals = Object.values(methods).filter(v => ok(v) && v > 0);
    const fair = vals.length ? median(vals) : null;
    const margin = fair && ok(f.price) && f.price > 0 ? 1 - f.price / fair : null;
    const pillars = [], passed = [], failed = [];
    for (const [name, fn] of PILLARS) { const r = fn(f); if (!r) continue; pillars.push({ name, ...r }); (r.pts >= 1 ? passed : failed).push(`${name}: ${r.txt} (${fx(r.pts)}/2)`); }
    // ocena 0–10 = punkty z filarów z danymi, przeliczone na 10; za mało danych (mniej niż 3 filary) → brak oceny
    const score = pillars.length >= 3 ? Math.round(pillars.reduce((a, p) => a + p.pts, 0) / (pillars.length * 2) * 100) / 10 : null;
    // zysk i wolne przepływy dodatnie, a żaden filar z danymi nie może mieć 0 pkt (np. dług/kapitał ≥ 150%, ROE < 10%, C/Z > 20)
    const healthy = ok(f.eps) && f.eps > 0 && !(ok(f.fcf) && f.fcf <= 0) && pillars.every(p => p.pts > 0);
    const pick = margin !== null && margin >= o.minMargin && score !== null && score >= o.minScore && healthy;
    return { ...f, fair, margin, score, pillars, passed, failed, methods, growth: growth(f), drawdown: drawdown(f), pick };
  }

  // czy trzymaną spółkę sprzedać: zwraca powód albo null
  function exitReason(e, opt = {}) {
    const o = { ...P, ...opt };
    if (!e) return null;
    if (e.margin !== null && e.margin <= o.sellMargin) return 'cena osiągnęła wartość godziwą';
    if (ok(e.eps) && e.eps <= 0) return 'spółka przestała zarabiać';
    if (e.score !== null && e.score < o.exitScore) return `fundamenty się pogorszyły (ocena ${e.score}/10)`;
    return null;
  }

  // ranking: najpierw okazje, potem margines bezpieczeństwa z premią za niepopularność (¼ spadku od szczytu 52 tyg.)
  const rankKey = e => (e.margin ?? -9) + 0.25 * (e.drawdown || 0);
  function rank(list) {
    return [...list].sort((a, b) => (b.pick - a.pick) || (rankKey(b) - rankKey(a)));
  }
  return { P, drawdown, evaluate, exitReason, rank, graham, grahamGrowth, dcf, growth, PILLARS };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = VMODEL;
