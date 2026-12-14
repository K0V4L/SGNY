/* Sieć decyzyjna: 8 wejść value investing (6 filarów fundamentalnych, margines bezpieczeństwa, spadek od szczytu) → torus z cząstek → KUP/SPRZEDAJ
   Lewa kolumna: karty wejść wybranej spółki (wartość wskaźnika z wyceny + przebieg siły −1…+1); krzywe niosą impulsy do „swojego” sektora torusa.
   Środek: obracający się torus z cząstek; sektor świeci i wypuszcza kolce w kolorze kierunku, proporcjonalnie do |wskaźnika|.
   Prawa kolumna: wyjścia KUP/SPRZEDAJ i ostatnie sygnały. Górny pasek: spółki (klik = fokus we wszystkich panelach). */
{
  let O, ctx, SIMr;
  const NA = SYMBOLS.length, NI = INDICATORS.length;
  const SHORT = ['C/Z', 'C/WK', 'FCF', 'DŁUG', 'ROE', 'FOSA', 'MARG', 'SZCZ'];
  const FONT = '"JetBrains Mono",ui-monospace,monospace';
  const TAU = Math.PI * 2, SEC = TAU / NI;
  const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${clamp(a, 0, 1).toFixed(3)})`; };
  const BASE = '#9db7e8';

  // historia wskaźników do przebiegów na kartach (per spółka × wskaźnik)
  const HN = 90, hist = new Float32Array(NA * NI * HN);
  let hPos = 0, hLen = 0, tickN = 0;

  // punkty torusa
  let NP = 0, pu, pcv, psv, pr, pr2, px, py, ps, pz, pk, pw, pb;
  // stan wizualny
  const st = { spin: 0, time: 0, maxS: 0, flash: 0, flashSide: 0, score: new Float32Array(NA), ind: new Float32Array(NA * NI),
    sv: new Float32Array(NI), hit: new Float32Array(NI), oPulse: new Float32Array(2), pulses: [], outP: [], ring: [], label: null, labelT: 0, fresh: 0 };
  // układ
  const L = { w: 0, h: 0, compact: false, top: 0, bot: 0, lw: 0, rw: 0, cx: 0, cy: 0, R0: 0, r0: 0, f: 0, el: 0.55,
    cards: [], chips: [], outs: [], anc: new Float32Array(NI * 2), outA: new Float32Array(2) };

  function genPoints(U, V) {
    NP = U * V;
    pu = new Float32Array(NP); pcv = new Float32Array(NP); psv = new Float32Array(NP); pr = new Float32Array(NP); pr2 = new Float32Array(NP);
    px = new Float32Array(NP); py = new Float32Array(NP); ps = new Float32Array(NP); pz = new Float32Array(NP);
    pk = new Uint8Array(NP); pw = new Float32Array(NP); pb = new Uint8Array(NP);
    let i = 0;
    for (let a = 0; a < U; a++) for (let b = 0; b < V; b++, i++) {
      const v = (b + 0.5 + (a % 2) * 0.5 + rnd(-0.15, 0.15)) / V * TAU;
      pu[i] = (a + rnd(-0.2, 0.2)) / U * TAU; pcv[i] = Math.cos(v); psv[i] = Math.sin(v); pr[i] = Math.random(); pr2[i] = Math.random();
    }
  }

  function layout() {
    const w = O.w, h = O.h; L.w = w; L.h = h;
    const compact = L.compact = w < 560;
    L.top = 34; L.bot = compact ? 8 : 22;
    L.lw = compact ? Math.min(96, w * 0.28) : clamp(w * 0.19, 128, 200);
    L.rw = compact ? 50 : clamp(w * 0.19, 128, 190);
    const pad = compact ? 6 : 10;
    // karty wejść
    L.cards = [];
    const ch = (h - L.top - L.bot) / NI;
    for (let k = 0; k < NI; k++) L.cards.push({ x: pad, y: L.top + k * ch + 2, w: L.lw - pad, h: ch - 5 });
    // środek
    const x0 = L.lw + (compact ? 14 : 34), x1 = w - L.rw - (compact ? 8 : 34);
    L.cx = (x0 + x1) / 2; L.cy = L.top + (h - L.top - L.bot) * 0.53;
    const ah = h - L.top - L.bot;
    L.R0 = Math.max(28, Math.min((x1 - x0) * 0.34, ah * 0.4));
    L.r0 = L.R0 * 0.48; L.f = L.R0 * 7;
    const want = compact ? [70, 18] : [130, 30];
    if (NP !== want[0] * want[1]) genPoints(want[0], want[1]);
    // wyjścia + lista sygnałów
    const rx = w - L.rw;
    if (compact) {
      L.outs = [{ x: rx + 4, y: L.cy - 48, w: L.rw - 8, h: 36 }, { x: rx + 4, y: L.cy + 12, w: L.rw - 8, h: 36 }];
    } else {
      L.outs = [{ x: rx, y: L.top + 2, w: L.rw - pad, h: 40 }, { x: rx, y: L.top + 48, w: L.rw - pad, h: 40 }];
    }
    L.list = { x: rx, y: L.top + 98, w: L.rw - pad, h: h - L.top - 98 - L.bot };
  }

  // rzut punktu z układu torusa (X,Y w płaszczyźnie, Z = oś) na ekran; zwraca skalę perspektywy
  let _x = 0, _y = 0, _d = 0;
  function proj(X, Y, Z) {
    const e = L.el, ce = Math.cos(e), se = Math.sin(e);
    const sy = Y * se - Z * ce, d = Y * ce + Z * se, s = L.f / (L.f - d);
    _x = L.cx + X * s; _y = L.cy + sy * s; _d = d; return s;
  }
  // kąt sektora k (stały w przestrzeni, torus się przez niego przewija): od tyłu-lewej, przez przód, do tyłu-prawej
  const secAng = k => -Math.PI / 2 - (k + 0.5) * SEC;

  function onSignal(sig) {
    const side = sig.side === 'BUY' ? 0 : 1;
    st.flash = 1; st.flashSide = side; st.oPulse[side] = 1; st.fresh = 1;
    for (const r of sig.reasons) {
      const k = INDICATORS.indexOf(r.name);
      if (k >= 0) { st.hit[k] = 1; for (let q = 0; q < 4; q++) st.pulses.push({ k, u: -q * 0.12, sp: 1.6, col: side, big: 1 }); }
    }
    for (let q = 0; q < 6; q++) st.outP.push({ s: side, u: -q * 0.08 });
    st.ring.push({ t: 0, side }); if (st.ring.length > 4) st.ring.shift();
    st.label = sig; st.labelT = 0;
  }

  function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function bez(x0, y0, x1, y1, x2, y2, x3, y3, u) {
    const v = 1 - u, b0 = v * v * v, b1 = 3 * v * v * u, b2 = 3 * v * u * u, b3 = u * u * u;
    _x = b0 * x0 + b1 * x1 + b2 * x2 + b3 * x3; _y = b0 * y0 + b1 * y1 + b2 * y2 + b3 * y3;
  }
  function inCurve(k) { // karta k → sektor k
    const cd = L.cards[k], x0 = cd.x + cd.w, y0 = cd.y + cd.h / 2, x3 = L.anc[k * 2], y3 = L.anc[k * 2 + 1], dx = x3 - x0;
    return [x0, y0, x0 + Math.max(30, dx * 0.45), y0, x3 - dx * 0.25, y3 + (y0 - y3) * 0.15, x3, y3];
  }
  function outCurve(s) {
    const o = L.outs[s], x0 = L.outA[0], y0 = L.outA[1], x3 = o.x, y3 = o.y + o.h / 2, dx = x3 - x0;
    return [x0, y0, x0 + dx * 0.5, y0, x3 - dx * 0.4, y3, x3, y3];
  }

  // wartość wskaźnika z wyceny (np. „C/Z 7,5”, „ROE 18%”) zamiast siły −1…+1, gdy jest wycena
  const p0 = v => (v * 100).toFixed(0) + '%';
  function valTxt(a, k) {
    const e = a.val; if (!e || e.none) return null;
    const f = [() => e.pe > 0 ? e.pe.toFixed(1) : e.eps <= 0 ? 'strata' : null, () => e.pb > 0 ? e.pb.toFixed(2) : null,
      () => e.fcf != null && e.shares > 0 && e.price > 0 ? p0(e.fcf / e.shares / e.price) : null, () => e.debtToEquity != null ? e.debtToEquity.toFixed(0) + '%' : null,
      () => e.roe != null ? p0(e.roe) : null, () => { const p = VAL.pts(e, 'fosa ekonomiczna'); return p == null ? null : p.toFixed(1) + '/2'; },
      () => e.margin != null ? (e.margin >= 0 ? '+' : '') + p0(e.margin) : null, () => e.drawdown != null ? '−' + p0(e.drawdown) : null][k];
    return f ? f() : null;
  }

  function focusIdx(S) {
    const fi = S.focus ? S.assets.findIndex(a => a.sym === S.focus) : -1;
    return fi >= 0 ? fi : st.score.reduce((b, v, i) => Math.abs(v) > Math.abs(st.score[b]) ? i : b, 0);
  }

  Panels.register('network', {
    init(body, S, UI) {
      SIMr = S; O = UI.canvas(body); ctx = O.ctx;
      layout();
      S.on('signal', onSignal);
      S.on('tick', () => {
        let mx = 0;
        S.assets.forEach((a, i) => { st.score[i] = a.score; mx = Math.max(mx, Math.abs(a.score)); INDICATORS.forEach((n, k) => st.ind[i * NI + k] = a.ind[n]); });
        st.tMax = mx;
        if (tickN++ % 3 === 0) {
          for (let i = 0; i < NA; i++) { for (let k = 0; k < NI; k++) hist[(i * NI + k) * HN + hPos] = st.ind[i * NI + k]; }
          hPos = (hPos + 1) % HN; hLen = Math.min(HN, hLen + 1);
        }
      });
      O.cv.style.cursor = 'default';
      O.cv.addEventListener('mousemove', e => {
        const r = O.cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        O.cv.style.cursor = L.chips.some(c => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) ? 'pointer' : 'default';
      });
      O.cv.addEventListener('click', e => {
        const r = O.cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        const c = L.chips.find(c => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h);
        if (c) S.setFocus(S.focus === c.sym ? null : c.sym);
      });
    },
    frame(now, dt) {
      if (L.w !== O.w || L.h !== O.h) layout();
      const c = ctx, w = O.w, h = O.h, S = SIMr, live = !!S.feed;
      st.time += dt;
      st.maxS += ((st.tMax || 0) - st.maxS) * Math.min(1, dt * 3);
      st.spin += (0.12 + st.maxS * 0.5 + st.flash * 1.4) * dt;
      st.flash = Math.max(0, st.flash - dt * 1.1);
      st.fresh = Math.max(0, st.fresh - dt * 0.5);
      for (let k = 0; k < NI; k++) st.hit[k] = Math.max(0, st.hit[k] - dt * 0.8);
      st.oPulse[0] = Math.max(0, st.oPulse[0] - dt * 0.6); st.oPulse[1] = Math.max(0, st.oPulse[1] - dt * 0.6);
      for (const r of st.ring) r.t += dt;
      if (st.label) { st.labelT += dt; if (st.labelT > 4.6) st.label = null; }
      L.el = 0.66 + Math.sin(st.time * 0.21) * 0.07;

      const fo = focusIdx(S), fa = S.assets[fo], fsc = st.score[fo];
      for (let k = 0; k < NI; k++) st.sv[k] += (st.ind[fo * NI + k] - st.sv[k]) * Math.min(1, dt * 4);

      // kotwice sektorów (zewnętrzny równik, lekko u góry) i wyjście rdzenia
      for (let k = 0; k < NI; k++) {
        const a = secAng(k), rr = L.R0 + L.r0 * 0.75;
        proj(Math.cos(a) * rr, Math.sin(a) * rr, L.r0 * 0.6); L.anc[k * 2] = _x; L.anc[k * 2 + 1] = _y;
      }
      proj(L.R0 + L.r0 * 1.02, 0, 0); L.outA[0] = _x; L.outA[1] = _y;

      c.clearRect(0, 0, w, h);
      const fs = L.compact ? 10 : 11;

      // --- pasek spółek ---
      L.chips = [];
      {
        const x0 = 8, cw = Math.min(96, (w - 16) / NA), chh = 20;
        c.textBaseline = 'middle';
        for (let i = 0; i < NA; i++) {
          const a = S.assets[i], x = x0 + i * cw, y = 7, on = i === fo, sc = st.score[i];
          L.chips.push({ x, y, w: cw - 4, h: chh, sym: a.sym });
          roundRect(c, x, y, cw - 4, chh, 4);
          c.fillStyle = on ? hexA(a.color, 0.18) : '#0b1019'; c.fill();
          c.strokeStyle = on ? a.color : C.line; c.lineWidth = on && S.focus ? 1.5 : 1; c.stroke();
          c.fillStyle = sc >= 0 ? C.buy : C.sell;
          const bw = (cw - 12) * Math.min(1, Math.abs(sc)); c.fillRect(x + 4, y + chh - 4, bw, 2);
          c.font = `600 10px ${FONT}`; c.textAlign = 'left'; c.fillStyle = on ? '#ffffff' : '#aab6cc';
          c.fillText(a.sym, x + 5, y + chh / 2 - 1);
          if (cw > 70) { c.textAlign = 'right'; c.fillStyle = sc >= 0 ? C.buy : C.sell; c.font = `10px ${FONT}`; c.fillText((sc >= 0 ? '+' : '') + sc.toFixed(2), x + cw - 9, y + chh / 2 - 1); }
        }
      }

      // --- krzywe wejść ---
      for (let k = 0; k < NI; k++) {
        const v = st.sv[k], av = Math.abs(v), col = v >= 0 ? C.buy : C.sell, P = inCurve(k);
        c.strokeStyle = hexA(col, 0.1 + av * 0.45 + st.hit[k] * 0.4); c.lineWidth = 0.7 + av * 1.3 + st.hit[k];
        c.beginPath(); c.moveTo(P[0], P[1]); c.bezierCurveTo(P[2], P[3], P[4], P[5], P[6], P[7]); c.stroke();
        // nowe impulsy: częstotliwość rośnie z |wskaźnika|
        if (Math.random() < av * av * 3.2 * dt * (L.compact ? 0.7 : 1)) st.pulses.push({ k, u: 0, sp: rnd(0.45, 0.75) * (0.7 + av), col: v >= 0 ? 0 : 1, big: 0 });
      }
      c.globalCompositeOperation = 'lighter';
      for (let q = st.pulses.length - 1; q >= 0; q--) {
        const p = st.pulses[q]; p.u += p.sp * dt;
        if (p.u >= 1) { st.hit[p.k] = Math.min(1, st.hit[p.k] + (p.big ? 0.3 : 0.12)); st.pulses.splice(q, 1); continue; }
        if (p.u < 0) continue;
        const P = inCurve(p.k), col = p.col ? C.sell : C.buy;
        for (let t = 0; t < 5; t++) {
          const u = p.u - t * 0.018; if (u < 0) break;
          bez(P[0], P[1], P[2], P[3], P[4], P[5], P[6], P[7], u);
          const r = (p.big ? 2.6 : 1.8) * (1 - t * 0.17);
          c.fillStyle = hexA(t ? col : '#ffffff', (t ? 0.55 : 0.95) * (1 - t * 0.18)); c.beginPath(); c.arc(_x, _y, r, 0, TAU); c.fill();
        }
      }
      if (st.pulses.length > 300) st.pulses.splice(0, st.pulses.length - 300);
      c.globalCompositeOperation = 'source-over';

      // --- krzywe wyjść ---
      for (let s = 0; s < 2; s++) {
        const P = outCurve(s), col = s ? C.sell : C.buy;
        c.strokeStyle = hexA(col, 0.14 + st.oPulse[s] * 0.6); c.lineWidth = 1 + st.oPulse[s] * 2;
        c.beginPath(); c.moveTo(P[0], P[1]); c.bezierCurveTo(P[2], P[3], P[4], P[5], P[6], P[7]); c.stroke();
      }

      // --- torus z cząstek ---
      const { R0, r0 } = L, fl = st.flash, flc = st.flashSide ? C.sell : C.buy;
      const glowB = clamp(0.25 + st.maxS * 0.6 + fl * 0.8, 0, 1.4);
      let g = c.createRadialGradient(L.cx, L.cy, 0, L.cx, L.cy, R0 * 1.6);
      g.addColorStop(0, hexA(fl > 0.05 ? flc : C.accent, 0.10 * glowB)); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(L.cx - R0 * 1.6, L.cy - R0 * 1.6, R0 * 3.2, R0 * 3.2);
      // fala sygnału w płaszczyźnie torusa
      for (const r of st.ring) {
        const e = r.t / 2; if (e >= 1) continue;
        const rr = (R0 + r0) * (0.4 + e * 1.1);
        c.strokeStyle = hexA(r.side ? C.sell : C.buy, 0.6 * (1 - e)); c.lineWidth = 2 * (1 - e) + 0.5;
        c.beginPath();
        for (let q = 0; q <= 64; q++) { const a = q / 64 * TAU; proj(Math.cos(a) * rr, Math.sin(a) * rr, 0); q ? c.lineTo(_x, _y) : c.moveTo(_x, _y); }
        c.stroke();
      }
      const ce = Math.cos(L.el), se = Math.sin(L.el), dMax = (R0 + r0);
      // rzut + przydział do kubełków (0–5: tło niebieskie wg głębi, 6–11: kupno, 12–17: sprzedaż)
      for (let i = 0; i < NP; i++) {
        const u = pu[i] + st.spin, cu = Math.cos(u), su = Math.sin(u);
        const ring = R0 + r0 * pcv[i], X = ring * cu, Y = ring * su, Z = r0 * psv[i];
        const sy = Y * se - Z * ce, d = Y * ce + Z * se, s = L.f / (L.f - d);
        px[i] = L.cx + X * s; py[i] = L.cy + sy * s; ps[i] = s; pz[i] = d;
        // sektor stały w przestrzeni
        let a = (-Math.PI / 2 - u) % TAU; if (a < 0) a += TAU;
        const sf = a / SEC, k = Math.min(NI - 1, sf | 0), fr = sf - k;
        const edge = Math.sin(Math.PI * fr);
        const v = st.sv[k];
        let act = Math.min(1, Math.pow(Math.min(1, Math.abs(v) * 1.4), 1.1) + st.hit[k] * 0.5) * edge * (0.5 + 0.5 * pr[i]);
        let col = v >= 0 ? 1 : 2;
        if (fl * pr2[i] > act) { act = fl * pr2[i]; col = st.flashSide ? 2 : 1; }
        pk[i] = k; pw[i] = act;
        const depth = clamp((d / dMax + 1) / 2, 0, 1);
        if (act > 0.3) pb[i] = col * 6 + Math.min(5, ((act - 0.3) / 0.7 * 6) | 0);
        else pb[i] = Math.min(5, (depth * 6) | 0);
      }
      // kolce: zewnętrzna strona aktywnych sektorów (normalna powierzchni)
      c.lineWidth = L.compact ? 0.8 : 1;
      for (let col = 1; col <= 2; col++) {
        c.strokeStyle = hexA(col === 1 ? C.buy : C.sell, 0.55);
        c.beginPath();
        for (let i = 0; i < NP; i++) {
          const act = pw[i]; if (act < 0.35 || (pb[i] / 6 | 0) !== col || pr2[i] > act * 0.45 || pcv[i] < 0.1) continue;
          const u = pu[i] + st.spin, cu = Math.cos(u), su = Math.sin(u);
          const len = (L.compact ? 5 : 8) + (L.compact ? 14 : 26) * act * pr[i];
          const nX = pcv[i] * cu, nY = pcv[i] * su, nZ = psv[i];
          const ring = R0 + r0 * pcv[i];
          proj(ring * cu + nX * len, ring * su + nY * len, r0 * psv[i] + nZ * len);
          c.moveTo(px[i], py[i]); c.lineTo(_x, _y);
        }
        c.stroke();
      }
      // cząstki
      const base = [BASE, C.buy, C.sell];
      for (let b = 0; b < 18; b++) {
        const grp = (b / 6) | 0, lv = b % 6;
        const alpha = grp ? 0.55 + lv * 0.09 : 0.14 + lv * 0.15;
        c.fillStyle = hexA(base[grp], alpha);
        c.beginPath();
        for (let i = 0; i < NP; i++) {
          if (pb[i] !== b) continue;
          const sz = (grp ? 1.6 : 0.9 + lv * 0.14) * ps[i] * (L.compact ? 0.9 : 1.1);
          c.rect(px[i] - sz / 2, py[i] - sz / 2, sz, sz);
        }
        c.fill();
      }
      // podpis w środku torusa
      {
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = `700 ${L.compact ? 11 : 13}px ${FONT}`; c.fillStyle = fa.color;
        c.fillText(fa.sym, L.cx, L.cy - (L.compact ? 6 : 8));
        c.font = `600 ${fs}px ${FONT}`; c.fillStyle = fsc >= 0 ? C.buy : C.sell;
        const fv = fa.val && !fa.val.none ? `${fa.val.status} · ${fa.val.score != null ? fa.val.score + '/10' : '—'}` : (fsc >= 0 ? '+' : '') + fsc.toFixed(2);
        c.fillText(fv, L.cx, L.cy + (L.compact ? 7 : 9));
      }

      // --- karty wejść ---
      const base0 = (fo * NI) * HN;
      for (let k = 0; k < NI; k++) {
        const cd = L.cards[k], v = st.ind[fo * NI + k], col = v >= 0 ? C.buy : C.sell, hk = st.hit[k];
        roundRect(c, cd.x, cd.y, cd.w, cd.h, 4);
        c.fillStyle = 'rgba(11,16,25,0.92)'; c.fill();
        c.strokeStyle = hk > 0.05 ? hexA(col, 0.4 + hk * 0.6) : C.line; c.lineWidth = 1; c.stroke();
        c.fillStyle = hexA(col, 0.35 + Math.abs(v) * 0.65); c.fillRect(cd.x + 1, cd.y + 4, 2, cd.h - 8);
        const big = cd.h >= 34;
        c.textBaseline = 'top'; c.textAlign = 'left';
        c.font = `600 ${L.compact ? 9 : 10}px ${FONT}`; c.fillStyle = hk > 0.05 ? '#ffffff' : '#aab6cc';
        c.fillText(L.compact || cd.w < 150 ? SHORT[k] : INDICATORS[k], cd.x + 7, cd.y + (big ? 4 : 3));
        c.textAlign = 'right'; c.fillStyle = col; c.font = `600 ${L.compact ? 9 : 10}px ${FONT}`;
        c.fillText(valTxt(fa, k) ?? ((v >= 0 ? '+' : '') + v.toFixed(2)), cd.x + cd.w - 5, cd.y + (big ? 4 : 3));
        // przebieg (ostatnie ~1–2 min)
        const sx = cd.x + 7, sw = cd.w - 12, sy0 = cd.y + (big ? 17 : 14), sh = cd.h - (big ? 21 : 16);
        if (sh >= 6 && hLen > 1) {
          const mid = sy0 + sh / 2;
          c.strokeStyle = C.grid; c.setLineDash([2, 3]); c.beginPath(); c.moveTo(sx, mid); c.lineTo(sx + sw, mid); c.stroke(); c.setLineDash([]);
          c.strokeStyle = col; c.lineWidth = 1.2; c.beginPath();
          const off = base0 + k * HN;
          for (let j = 0; j < hLen; j++) {
            const idx = (hPos - hLen + j + HN) % HN, val = hist[off + idx];
            const x = sx + sw * j / Math.max(1, hLen - 1), y = mid - val * sh / 2;
            j ? c.lineTo(x, y) : c.moveTo(x, y);
          }
          c.stroke();
        }
      }

      // --- wyjścia ---
      for (let s = 0; s < 2; s++) {
        const o = L.outs[s], p = st.oPulse[s], col = s ? C.sell : C.buy;
        if (p > 0.02) { c.shadowColor = col; c.shadowBlur = 16 * p; }
        roundRect(c, o.x, o.y, o.w, o.h, 5);
        c.fillStyle = p > 0.02 ? hexA(col, 0.08 + p * 0.25) : 'rgba(11,16,25,0.92)'; c.fill();
        c.shadowBlur = 0;
        c.strokeStyle = hexA(col, 0.45 + p * 0.55); c.lineWidth = 1.2 + p; c.stroke();
        c.fillStyle = col; c.textBaseline = 'middle';
        if (L.compact) {
          c.textAlign = 'center'; c.font = `800 11px ${FONT}`;
          c.fillText(s ? '▼' : '▲', o.x + o.w / 2, o.y + 11);
          c.font = `600 10px ${FONT}`; c.fillText(String(s ? S.stats.sell : S.stats.buy), o.x + o.w / 2, o.y + 26);
        } else {
          c.textAlign = 'left'; c.font = `800 12px ${FONT}`;
          c.fillText((s ? '▼ SPRZEDAJ' : '▲ KUP'), o.x + 9, o.y + o.h / 2);
          c.textAlign = 'right'; c.font = `600 11px ${FONT}`; c.fillStyle = C.ink;
          c.fillText(`${s ? S.stats.sell : S.stats.buy} sygn.`, o.x + o.w - 8, o.y + o.h / 2);
        }
      }
      // impulsy na wyjściach
      c.globalCompositeOperation = 'lighter';
      for (let q = st.outP.length - 1; q >= 0; q--) {
        const p = st.outP[q]; p.u += dt * 1.3;
        if (p.u >= 1) { st.outP.splice(q, 1); continue; }
        if (p.u < 0) continue;
        const P = outCurve(p.s); bez(P[0], P[1], P[2], P[3], P[4], P[5], P[6], P[7], p.u);
        c.fillStyle = hexA(p.s ? C.sell : C.buy, 0.9); c.beginPath(); c.arc(_x, _y, 2.6, 0, TAU); c.fill();
      }
      c.globalCompositeOperation = 'source-over';

      // --- ostatnie sygnały ---
      if (!L.compact && L.list.h > 30) {
        const li = L.list, rh = 30, n = Math.min(S.signals.length, Math.floor((li.h - 14) / (rh + 4)));
        c.textAlign = 'left'; c.textBaseline = 'top'; c.font = `10px ${FONT}`; c.fillStyle = C.dim;
        c.fillText('ostatnie sygnały', li.x, li.y);
        for (let j = 0; j < n; j++) {
          const sg = S.signals[j], y = li.y + 14 + j * (rh + 4), col = sg.side === 'BUY' ? C.buy : C.sell;
          const hl = j === 0 ? st.fresh : 0;
          roundRect(c, li.x, y, li.w, rh, 4);
          c.fillStyle = hl > 0.02 ? hexA(col, 0.06 + hl * 0.2) : 'rgba(11,16,25,0.92)'; c.fill();
          c.strokeStyle = hl > 0.02 ? hexA(col, 0.5 + hl * 0.5) : C.line; c.lineWidth = 1; c.stroke();
          c.fillStyle = col; c.fillRect(li.x + 1, y + 4, 2, rh - 8);
          c.textBaseline = 'top'; c.textAlign = 'left'; c.font = `700 10px ${FONT}`; c.fillStyle = col;
          c.fillText(`${sg.side === 'BUY' ? '▲ KUP' : '▼ SPRZ'} ${sg.sym}`, li.x + 7, y + 4);
          c.textAlign = 'right'; c.font = `600 10px ${FONT}`; c.fillStyle = C.ink;
          c.fillText(fmtUsd(sg.price), li.x + li.w - 5, y + 4);
          c.textAlign = 'left'; c.font = `9px ${FONT}`; c.fillStyle = C.dim;
          c.fillText(UI.time(sg.time), li.x + 7, y + 17);
          c.textAlign = 'right'; c.fillText(`pewność ${(sg.conf * 100).toFixed(0)}%`, li.x + li.w - 5, y + 17);
        }
        if (!n) { c.fillStyle = C.dim; c.font = `10px ${FONT}`; c.fillText('— czekam na sygnał —', li.x, li.y + 18); }
      }

      // --- opis i próg ---
      c.textBaseline = 'top'; c.textAlign = 'center'; c.font = `10px ${FONT}`; c.fillStyle = C.dim;
      const va = fa.val, thr = !va ? '' : va.none ? va.status : `wartość ${fmtUsd(va.fair)} · margines ${(va.margin * 100).toFixed(0)}% (KUP od ${Math.round(VAL.opt.minMargin * 100)}%)`;
      c.fillText(`${S.focus ? 'fokus · wybrana spółka' : 'fokus · najsilniejsza ocena'} · ${thr}`, L.cx, L.top + 2);
      if (!L.compact) {
        c.textBaseline = 'bottom';
        c.fillText('impulsy = siła filaru · zielony = przemawia za kupnem · kolce torusa = wkład do decyzji value', L.cx, h - 5);
      }

      // --- etykieta sygnału ---
      if (st.label) {
        const sg = st.label, e = st.labelT;
        const alpha = e < 0.25 ? e / 0.25 : e > 3.8 ? Math.max(0, 1 - (e - 3.8) / 0.8) : 1;
        const col = sg.side === 'BUY' ? C.buy : C.sell;
        const l1 = `SYGNAŁ #${sg.id} · ${sg.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${sg.sym}`;
        const l2 = `${sg.why || ''} · ${sg.reasons.slice(0, 2).map(r => r.name).join(', ')}`;
        c.font = `800 ${L.compact ? 11 : 13}px ${FONT}`; const w1 = c.measureText(l1).width;
        c.font = `${L.compact ? 10 : 11}px ${FONT}`; const w2 = c.measureText(l2).width;
        const cw2 = L.compact ? w - L.lw - 8 : w - L.lw - L.rw - 20;
        const bw2 = Math.min(cw2, Math.max(w1, w2) + 26), bh = L.compact ? 38 : 46;
        const lx = L.compact ? L.lw + 4 + (cw2 - bw2) / 2 + bw2 / 2 : L.cx;
        const bx2 = lx - bw2 / 2, by = Math.min(h - bh - (L.compact ? 4 : 20), L.cy + (R0 + r0) * 0.75);
        c.globalAlpha = alpha;
        const lift = (1 - Math.min(1, e / 0.35)) * 8;
        roundRect(c, bx2, by + lift, bw2, bh, 7);
        c.fillStyle = 'rgba(8,11,19,0.9)'; c.fill();
        c.strokeStyle = col; c.lineWidth = 1.4; c.stroke();
        c.fillStyle = hexA(col, 0.6); c.fillRect(bx2 + 8, by + lift + bh - 4, (bw2 - 16) * Math.max(0, 1 - e / 4.6), 1.5);
        c.textAlign = 'center'; c.textBaseline = 'top';
        c.font = `800 ${L.compact ? 11 : 13}px ${FONT}`; c.fillStyle = col; c.fillText(l1, lx, by + lift + (L.compact ? 5 : 7));
        c.font = `${L.compact ? 10 : 11}px ${FONT}`; c.fillStyle = C.ink; c.fillText(l2, lx, by + lift + (L.compact ? 21 : 26));
        c.globalAlpha = 1;
      }
    }
  });
}
