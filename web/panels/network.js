/* Sieć decyzyjna: aktywa → wskaźniki → rdzeń → KUP/SPRZEDAJ */
{
  let O, ctx, tc, tctx, SIMr;
  const NA = SYMBOLS.length, NI = INDICATORS.length;
  let MAX = 2200;
  // cząsteczki (pre-alokowane)
  let pSt, pU, pSp, pA, pI, pCol, pJx, pJy, pOx, pOy, pX, pY, freeStack, freeTop = 0;
  const acc = new Float32Array(NA * NI);
  // layout
  const L = { w: 0, h: 0, d: 1, cx: 0, cy: 0, R: 0, rc: 0, compact: false, ax: new Float32Array(NA), ay: new Float32Array(NA),
    ix: new Float32Array(NI), iy: new Float32Array(NI), ith: new Float32Array(NI), ox: new Float32Array(2), oy: new Float32Array(2) };
  // stan wizualny
  const st = { rot: 0, rotSpeed: 0, maxS: 0, meanS: 0, flash: 0, flashSide: 0, energy: 0, time: 0, alive: 0, activity: 0,
    aPulse: new Float32Array(NA), iPulse: new Float32Array(NI), oPulse: new Float32Array(2), ind: new Float32Array(NA * NI),
    score: new Float32Array(NA), label: null, labelT: 0, ring: [] };
  // rdzeń – prekomputacja
  const K = 72;
  let M = 96;
  const c2 = new Float32Array(K + 1), s2 = new Float32Array(K + 1), c3 = new Float32Array(K + 1), s3 = new Float32Array(K + 1),
    c5 = new Float32Array(K + 1), s5 = new Float32Array(K + 1);
  for (let k = 0; k <= K; k++) { const t = k / K * Math.PI * 2; c2[k] = Math.cos(2 * t); s2[k] = Math.sin(2 * t); c3[k] = Math.cos(3 * t); s3[k] = Math.sin(3 * t); c5[k] = Math.cos(5 * t); s5[k] = Math.sin(5 * t); }

  const SHORT = ['RSI', 'MACD', 'MOM', 'Z-SC', 'WOL', 'OB', 'FLOW', 'TRND'];
  const FONT = '"JetBrains Mono",ui-monospace,monospace';
  const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a.toFixed(3)})`; };

  function alloc(n) {
    MAX = n;
    pSt = new Int8Array(n).fill(-1); pU = new Float32Array(n); pSp = new Float32Array(n); pA = new Uint8Array(n); pI = new Uint8Array(n);
    pCol = new Uint8Array(n); pJx = new Float32Array(n); pJy = new Float32Array(n); pOx = new Float32Array(n); pOy = new Float32Array(n);
    pX = new Float32Array(n); pY = new Float32Array(n);
    freeStack = new Int32Array(n); freeTop = 0; for (let i = n - 1; i >= 0; i--) freeStack[freeTop++] = i;
  }
  function spawn() { if (!freeTop) return -1; return freeStack[--freeTop]; }
  function kill(i) { pSt[i] = -1; freeStack[freeTop++] = i; }

  function layout() {
    const w = O.w, h = O.h; L.w = w; L.h = h;
    const compact = L.compact = w < 560;
    const pad = compact ? 10 : 16;
    const axX = compact ? pad + 38 : pad + 52;
    const outX = compact ? w - pad - 18 : w - pad - 56;
    const top = compact ? 40 : 46, bot = compact ? 24 : 30;
    for (let i = 0; i < NA; i++) { L.ax[i] = axX; L.ay[i] = top + (h - top - bot) * (i + 0.5) / NA; }
    L.cx = (axX + outX) / 2; L.cy = h / 2 + (compact ? 8 : 6);
    const labW = compact ? 66 : 92;
    L.R = Math.max(50, Math.min(h / 2 - (compact ? 52 : 44), outX - L.cx - labW, L.cx - axX - labW));
    L.rc = L.R * (compact ? 0.58 : 0.52);
    for (let k = 0; k < NI; k++) { const th = -Math.PI / 2 + Math.PI / 8 + k * Math.PI / 4; L.ith[k] = th; L.ix[k] = L.cx + Math.cos(th) * L.R; L.iy[k] = L.cy + Math.sin(th) * L.R; }
    const od = compact ? L.R * 0.6 : Math.min(h * 0.24, L.R * 0.9);
    L.ox[0] = outX; L.oy[0] = L.cy - od; L.ox[1] = outX; L.oy[1] = L.cy + od;
    M = compact ? 60 : 96;
    const want = compact ? 1000 : 2200; if (want !== MAX || !pSt) alloc(want);
  }

  function fitTrail() {
    if (tc.width !== O.cv.width || tc.height !== O.cv.height) {
      tc.width = O.cv.width; tc.height = O.cv.height; L.d = O.cv.width / Math.max(1, O.w);
      tctx.setTransform(L.d, 0, 0, L.d, 0, 0);
    }
    if (L.w !== O.w || L.h !== O.h) { layout(); for (let i = 0; i < MAX; i++) if (pSt[i] >= 0) kill(i); }
  }

  // pozycja cząsteczki
  function pos(i) {
    const u = pU[i], s = pSt[i];
    if (s === 0) {
      const a = pA[i], k = pI[i];
      const x0 = L.ax[a], y0 = L.ay[a], x3 = L.ix[k], y3 = L.iy[k];
      const x1 = x0 + (L.cx - x0) * 0.45, y1 = y0;
      const x2 = L.cx + (x3 - L.cx) * 1.5, y2 = L.cy + (y3 - L.cy) * 1.5;
      const v = 1 - u, b0 = v * v * v, b1 = 3 * v * v * u, b2 = 3 * v * u * u, b3 = u * u * u;
      const j = Math.sin(Math.PI * u) * 11;
      pX[i] = b0 * x0 + b1 * x1 + b2 * x2 + b3 * x3 + pJx[i] * j;
      pY[i] = b0 * y0 + b1 * y1 + b2 * y2 + b3 * y3 + pJy[i] * j;
    } else if (s === 1) {
      const k = pI[i];
      const e = u * u * (3 - 2 * u);
      const r = L.R + (L.rc * 0.18 - L.R) * e + pJx[i] * 6 * (1 - u);
      const th = L.ith[k] + u * (1.5 + pJy[i] * 0.4) + st.rot * 0.15 * u;
      pX[i] = L.cx + Math.cos(th) * r; pY[i] = L.cy + Math.sin(th) * r;
    } else {
      const c = pCol[i], v = 1 - u;
      const x1 = L.cx + pOx[i], y1 = L.cy + pOy[i];
      pX[i] = v * v * L.cx + 2 * v * u * x1 + u * u * L.ox[c];
      pY[i] = v * v * L.cy + 2 * v * u * y1 + u * u * L.oy[c];
    }
  }

  function onSignal(sig) {
    const side = sig.side === 'BUY' ? 0 : 1;
    st.flash = 1; st.flashSide = side; st.oPulse[side] = 1;
    const ai = SIMr.assets.findIndex(a => a.sym === sig.sym); if (ai >= 0) st.aPulse[ai] = 1;
    for (const r of sig.reasons) { const k = INDICATORS.indexOf(r.name); if (k >= 0) st.iPulse[k] = 1; }
    st.label = sig; st.labelT = 0;
    st.ring.push({ t: 0, side }); if (st.ring.length > 4) st.ring.shift();
    const n = L.compact ? 70 : 180;
    for (let q = 0; q < n; q++) {
      const i = spawn(); if (i < 0) break;
      pSt[i] = 2; pU[i] = -rnd(0, 0.35); pSp[i] = rnd(1.1, 1.9); pCol[i] = side;
      const ang = rnd(0, Math.PI * 2), rr = rnd(0.2, 1.2) * L.rc;
      pOx[i] = Math.cos(ang) * rr + (L.ox[side] - L.cx) * 0.25; pOy[i] = Math.sin(ang) * rr;
      pX[i] = L.cx; pY[i] = L.cy;
    }
  }

  function drawCore(c, now) {
    const { cx, cy, rc } = L;
    const bright = clamp(0.35 + st.maxS * 1.1 + st.flash * 0.9 + st.energy * 0.3, 0, 2.2);
    const turb = 0.06 + st.maxS * 0.75 + st.flash * 0.4;
    // poświata
    const tint = st.meanS >= 0 ? C.buy : C.sell;
    let g = c.createRadialGradient(cx, cy, 0, cx, cy, rc * 1.25);
    g.addColorStop(0, hexA('#8f7bff', 0.28 * bright)); g.addColorStop(0.45, hexA(tint, 0.08 * bright)); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, rc * 1.25, 0, Math.PI * 2); c.fill();
    // włókna torusa
    const R0 = rc * 0.58, r0 = rc * 0.3, f = rc * 3.2;
    const tilt = 1.05 + Math.sin(st.time * 0.27) * 0.22, ct = Math.cos(tilt), stt = Math.sin(tilt);
    const cr = Math.cos(st.rot), sr = Math.sin(st.rot);
    const wob = Math.sin(st.time * 0.19) * 0.35, cw = Math.cos(wob), sw = Math.sin(wob);
    const groups = [C.accent, C.cyan, tint, '#c9d4ff'];
    const G = groups.length;
    c.lineWidth = L.compact ? 0.7 : 0.8;
    for (let gI = 0; gI < G; gI++) {
      c.strokeStyle = hexA(groups[gI], clamp((gI === 3 ? 0.035 : 0.07) * bright, 0, 0.5));
      c.beginPath();
      for (let j = gI; j < M; j += G) {
        const ph = j / M * Math.PI * 2, cph = Math.cos(ph), sph = Math.sin(ph);
        const b = st.time * 1.3 + j * 0.7, cb = Math.cos(b), sb = Math.sin(b);
        for (let k = 0; k <= K; k++) {
          const cm = c3[k] * cph - s3[k] * sph, sm = s3[k] * cph + c3[k] * sph;
          const rr = r0 * (1 + turb * 0.55 * (s5[k] * cb + c5[k] * sb));
          const ring = R0 + rr * cm;
          let x = ring * c2[k], y = ring * s2[k], z = rr * sm;
          const xr = x * cr - y * sr, yr = x * sr + y * cr;
          const y2 = yr * ct - z * stt, z2 = yr * stt + z * ct;
          const x3 = xr * cw + z2 * sw, z3 = -xr * sw + z2 * cw;
          const s = f / (f + z3);
          const px = cx + x3 * s, py = cy + y2 * s;
          if (k === 0) c.moveTo(px, py); else c.lineTo(px, py);
        }
      }
      c.stroke();
    }
    // jądro
    g = c.createRadialGradient(cx, cy, 0, cx, cy, rc * 0.32);
    g.addColorStop(0, hexA('#ffffff', clamp(0.25 + 0.35 * bright, 0, 1))); g.addColorStop(0.3, hexA(C.accent, 0.35 * bright)); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.beginPath(); c.arc(cx, cy, rc * 0.32, 0, Math.PI * 2); c.fill();
    // fale sygnału
    for (const r of st.ring) {
      const e = r.t / 1.6; if (e >= 1) continue;
      c.strokeStyle = hexA(r.side ? C.sell : C.buy, 0.7 * (1 - e)); c.lineWidth = 2.5 * (1 - e) + 0.5;
      c.beginPath(); c.arc(cx, cy, rc * (0.3 + e * 1.6), 0, Math.PI * 2); c.stroke();
    }
    if (st.flash > 0.01) {
      g = c.createRadialGradient(cx, cy, 0, cx, cy, rc * 1.1);
      const fc = st.flashSide ? C.sell : C.buy;
      g.addColorStop(0, hexA('#ffffff', 0.5 * st.flash)); g.addColorStop(0.35, hexA(fc, 0.35 * st.flash)); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.beginPath(); c.arc(cx, cy, rc * 1.1, 0, Math.PI * 2); c.fill();
    }
  }

  function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

  Panels.register('network', {
    init(body, S, UI) {
      SIMr = S; O = UI.canvas(body); ctx = O.ctx;
      tc = document.createElement('canvas'); tctx = tc.getContext('2d');
      alloc(2200); layout(); fitTrail();
      S.on('signal', onSignal);
      S.on('tick', () => {
        let mx = 0, mean = 0;
        S.assets.forEach((a, i) => { st.score[i] = a.score; mx = Math.max(mx, Math.abs(a.score)); mean += a.score; INDICATORS.forEach((n, k) => st.ind[i * NI + k] = a.ind[n]); });
        st.tMax = mx; st.tMean = mean / NA;
      });
    },
    frame(now, dt) {
      fitTrail();
      const c = ctx, w = O.w, h = O.h, S = SIMr;
      st.time += dt;
      st.maxS += ((st.tMax || 0) - st.maxS) * Math.min(1, dt * 3);
      st.meanS += ((st.tMean || 0) - st.meanS) * Math.min(1, dt * 2);
      st.rotSpeed = 0.18 + st.maxS * 0.9 + st.flash * 2.2;
      st.rot += st.rotSpeed * dt;
      st.flash = Math.max(0, st.flash - dt * 1.4);
      st.energy *= Math.exp(-dt * 1.5);
      for (let i = 0; i < NA; i++) st.aPulse[i] = Math.max(0, st.aPulse[i] - dt * 0.6);
      for (let k = 0; k < NI; k++) st.iPulse[k] = Math.max(0, st.iPulse[k] - dt * 0.6);
      st.oPulse[0] = Math.max(0, st.oPulse[0] - dt * 0.7); st.oPulse[1] = Math.max(0, st.oPulse[1] - dt * 0.7);
      for (const r of st.ring) r.t += dt;
      if (st.label) { st.labelT += dt; if (st.labelT > 4.6) st.label = null; }

      // --- spawn ---
      const Kr = (L.compact ? 50 : 120);
      let rateSum = 0;
      for (let a = 0; a < NA; a++) for (let k = 0; k < NI; k++) {
        const v = st.ind[a * NI + k], av = Math.abs(v);
        const r = av * Math.sqrt(av) * Kr * (1 + st.aPulse[a] * 2);
        rateSum += r;
        acc[a * NI + k] += r * dt;
        while (acc[a * NI + k] >= 1) {
          acc[a * NI + k] -= 1;
          const i = spawn(); if (i < 0) { acc[a * NI + k] = 0; break; }
          pSt[i] = 0; pU[i] = 0; pSp[i] = rnd(0.4, 0.7); pA[i] = a; pI[i] = k; pCol[i] = v >= 0 ? 0 : 1;
          pJx[i] = gauss() * 0.5; pJy[i] = gauss() * 0.5;
        }
      }
      st.activity += (clamp(rateSum / (Kr * 48 * 0.25), 0, 1) - st.activity) * Math.min(1, dt * 2);

      // --- update + trail canvas ---
      const t = tctx;
      t.globalCompositeOperation = 'destination-out';
      t.fillStyle = `rgba(0,0,0,${clamp(0.11 * dt * 60, 0.04, 0.6).toFixed(3)})`;
      t.fillRect(0, 0, w, h);
      t.globalCompositeOperation = 'lighter';
      let alive = 0;
      for (let i = 0; i < MAX; i++) {
        const s = pSt[i]; if (s < 0) continue;
        pU[i] += pSp[i] * dt;
        if (pU[i] >= 1) {
          if (s === 0) { pSt[i] = 1; pU[i] = 0; pSp[i] = rnd(0.7, 1.1); }
          else { if (s === 1) st.energy = Math.min(1.5, st.energy + 0.0015); else st.oPulse[pCol[i]] = Math.min(1, st.oPulse[pCol[i]] + 0.01); kill(i); continue; }
        }
        if (pU[i] < 0) { pX[i] = L.cx; pY[i] = L.cy; continue; }
        pos(i); alive++;
      }
      st.alive = alive;
      const sz = L.compact ? 1.4 : 1.6;
      for (let col = 0; col < 2; col++) {
        // strumień wejściowy (przygaszony)
        t.fillStyle = hexA(col ? C.sell : C.buy, 0.55);
        t.beginPath();
        for (let i = 0; i < MAX; i++) { const s = pSt[i]; if (s < 0 || s === 2 || pCol[i] !== col) continue; t.rect(pX[i] - sz / 2, pY[i] - sz / 2, sz, sz); }
        t.fill();
        // wystrzał sygnału
        t.fillStyle = hexA(col ? C.sell : C.buy, 0.95);
        t.beginPath();
        for (let i = 0; i < MAX; i++) { if (pSt[i] !== 2 || pCol[i] !== col || pU[i] < 0) continue; t.rect(pX[i] - 1.3, pY[i] - 1.3, 2.6, 2.6); }
        t.fill();
      }

      // --- scena główna ---
      c.globalCompositeOperation = 'source-over';
      c.clearRect(0, 0, w, h);
      const { cx, cy, R, rc } = L;
      // siatka tła: pierścienie
      c.strokeStyle = C.grid; c.lineWidth = 1;
      c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.stroke();
      c.setLineDash([2, 6]); c.beginPath(); c.arc(cx, cy, R * 0.78, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
      // obracające się znaczniki na pierścieniu
      c.strokeStyle = hexA(C.accent, 0.35); c.beginPath();
      for (let q = 0; q < 72; q++) { const a = q / 72 * Math.PI * 2 - st.rot * 0.08; const r1 = R + 4, r2 = R + (q % 6 ? 7 : 12); c.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); c.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); }
      c.stroke();
      // połączenia aktywo -> wskaźnik (cienkie)
      c.lineWidth = 0.6;
      for (let a = 0; a < NA; a++) {
        for (let k = 0; k < NI; k++) {
          const v = st.ind[a * NI + k], al = Math.abs(v) * 0.13 + st.aPulse[a] * 0.25;
          if (al < 0.03) continue;
          c.strokeStyle = hexA(v >= 0 ? C.buy : C.sell, al);
          const x0 = L.ax[a], y0 = L.ay[a], x3 = L.ix[k], y3 = L.iy[k];
          c.beginPath(); c.moveTo(x0, y0);
          c.bezierCurveTo(x0 + (cx - x0) * 0.45, y0, cx + (x3 - cx) * 1.5, cy + (y3 - cy) * 1.5, x3, y3); c.stroke();
        }
      }
      // rdzeń -> wyjścia
      for (let s = 0; s < 2; s++) {
        const col = s ? C.sell : C.buy;
        c.strokeStyle = hexA(col, 0.12 + st.oPulse[s] * 0.5); c.lineWidth = 1 + st.oPulse[s] * 2;
        c.beginPath(); c.moveTo(cx + rc * 0.5, cy); c.quadraticCurveTo((cx + L.ox[s]) / 2 + 20, L.oy[s], L.ox[s], L.oy[s]); c.stroke();
      }
      // rdzeń + trail (lighter)
      c.globalCompositeOperation = 'lighter';
      drawCore(c, now);
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(tc, 0, 0); c.restore();
      c.globalCompositeOperation = 'source-over';

      const fs = L.compact ? 10 : 11;
      // węzły wskaźników
      const fi = S.focus ? S.assets.findIndex(a => a.sym === S.focus) : -1;
      const focus = fi >= 0 ? fi : st.score.reduce((b, v, i) => Math.abs(v) > Math.abs(st.score[b]) ? i : b, 0);
      for (let k = 0; k < NI; k++) {
        const x = L.ix[k], y = L.iy[k];
        let mean = 0; for (let a = 0; a < NA; a++) mean += st.ind[a * NI + k]; mean /= NA;
        const fv = st.ind[focus * NI + k];
        const col = fv >= 0 ? C.buy : C.sell, p = st.iPulse[k];
        const r = (L.compact ? 6 : 9) + p * 4;
        if (p > 0.01) { c.fillStyle = hexA(col, 0.25 * p); c.beginPath(); c.arc(x, y, r + 10 * p, 0, Math.PI * 2); c.fill(); }
        c.fillStyle = '#0b0f1a'; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
        c.strokeStyle = C.line; c.lineWidth = 1; c.stroke();
        c.strokeStyle = col; c.lineWidth = 2.2;
        c.beginPath(); c.arc(x, y, r + 2.5, -Math.PI / 2, -Math.PI / 2 + Math.abs(fv) * Math.PI * 2 * (fv >= 0 ? 1 : -1), fv < 0); c.stroke();
        c.fillStyle = hexA(mean >= 0 ? C.buy : C.sell, 0.35 + Math.abs(mean)); c.beginPath(); c.arc(x, y, 2.5, 0, Math.PI * 2); c.fill();
        // etykieta
        const ca = Math.cos(L.ith[k]), sa = Math.sin(L.ith[k]);
        const lx = x + ca * (r + 10), ly = y + sa * (r + 10);
        c.textAlign = ca > 0.2 ? 'left' : ca < -0.2 ? 'right' : 'center';
        c.textBaseline = sa > 0.3 ? 'top' : sa < -0.3 ? 'bottom' : 'middle';
        c.font = `600 ${fs}px ${FONT}`; c.fillStyle = p > 0.05 ? '#ffffff' : '#aab6cc';
        c.fillText(L.compact ? SHORT[k] : INDICATORS[k], lx, ly);
        c.font = `${fs - 1 < 10 ? 10 : fs - 1}px ${FONT}`; c.fillStyle = col;
        const vy = c.textBaseline === 'bottom' ? ly - fs - 1 : ly + fs + 1;
        c.fillText((fv >= 0 ? '+' : '') + fv.toFixed(2), lx, c.textBaseline === 'middle' ? ly + fs + 1 : vy);
      }
      // węzły aktywów
      for (let a = 0; a < NA; a++) {
        const as = S.assets[a], x = L.ax[a], y = L.ay[a], p = st.aPulse[a], sc = st.score[a];
        const r = (L.compact ? 6 : 8) + p * 4;
        const g = c.createRadialGradient(x, y, 0, x, y, r * 3);
        g.addColorStop(0, hexA(as.color, 0.35 + p * 0.4)); g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 3, 0, Math.PI * 2); c.fill();
        c.fillStyle = as.color; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#07090f'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, r * 0.45, 0, Math.PI * 2); c.stroke();
        // pierścień score
        c.strokeStyle = sc >= 0 ? C.buy : C.sell; c.lineWidth = 2;
        c.beginPath(); c.arc(x, y, r + 3.5, -Math.PI / 2, -Math.PI / 2 + Math.abs(sc) * Math.PI * 2 * (sc >= 0 ? 1 : -1), sc < 0); c.stroke();
        c.font = `600 ${fs}px ${FONT}`; c.fillStyle = '#d7e0ef';
        const tx = x - r - (L.compact ? 6 : 10);
        c.textAlign = 'right'; c.textBaseline = 'middle';
        c.fillText(as.sym, tx, y - 6);
        c.font = `10px ${FONT}`; c.fillStyle = sc >= 0 ? C.buy : C.sell; c.fillText((sc >= 0 ? '+' : '') + sc.toFixed(2), tx, y + 7);
      }
      // węzły wyjściowe
      for (let s = 0; s < 2; s++) {
        const x = L.ox[s], y = L.oy[s], p = st.oPulse[s], col = s ? C.sell : C.buy;
        const r = (L.compact ? 9 : 13) + p * 5;
        const g = c.createRadialGradient(x, y, 0, x, y, r * 3.2);
        g.addColorStop(0, hexA(col, 0.2 + p * 0.55)); g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g; c.beginPath(); c.arc(x, y, r * 3.2, 0, Math.PI * 2); c.fill();
        c.save(); c.translate(x, y); c.rotate(Math.PI / 4 + p * Math.PI / 2);
        c.fillStyle = '#0b0f1a'; c.fillRect(-r * 0.75, -r * 0.75, r * 1.5, r * 1.5);
        c.strokeStyle = col; c.lineWidth = 1.6 + p * 1.5; c.strokeRect(-r * 0.75, -r * 0.75, r * 1.5, r * 1.5);
        c.restore();
        c.fillStyle = col; c.font = `800 ${L.compact ? 10 : 12}px ${FONT}`;
        c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s ? '▼' : '▲', x, y + 0.5);
        c.textBaseline = s ? 'top' : 'bottom';
        const ty = s ? y + r + 8 : y - r - 8;
        c.textAlign = L.compact ? 'right' : 'center';
        const tx = L.compact ? w - 6 : x;
        c.fillText(s ? 'SPRZEDAJ' : 'KUP', tx, ty);
        c.font = `10px ${FONT}`; c.fillStyle = C.dim;
        c.fillText(`${s ? S.stats.sell : S.stats.buy} sygn.`, tx, s ? ty + 14 : ty - 14);
      }
      // rogi: statystyki
      c.textAlign = 'left'; c.textBaseline = 'top';
      c.font = `10px ${FONT}`; c.fillStyle = C.dim;
      const degS = st.rotSpeed * 180 / Math.PI;
      c.fillText('obrót rdzenia', 10, 8);
      c.fillStyle = C.ink; c.font = `600 ${fs}px ${FONT}`; c.fillText(degS.toFixed(1) + '°/s', 10, 21);
      const bx = L.compact ? 96 : 118;
      c.font = `10px ${FONT}`; c.fillStyle = C.dim; c.fillText('aktywność', bx, 8);
      const bw = L.compact ? 54 : 70;
      c.fillStyle = C.grid; c.fillRect(bx, 24, bw, 6);
      const ag = c.createLinearGradient(bx, 0, bx + bw, 0); ag.addColorStop(0, C.cyan); ag.addColorStop(1, C.accent);
      c.fillStyle = ag; c.fillRect(bx, 24, bw * st.activity, 6);
      c.fillStyle = C.ink; c.fillText((st.activity * 100).toFixed(0) + '%', bx + bw + 5, 21);
      if (!L.compact) {
        c.fillStyle = C.dim; c.fillText('cząsteczki', 250, 8);
        c.fillStyle = C.ink; c.font = `600 ${fs}px ${FONT}`; c.fillText(String(st.alive), 250, 21);
      }
      c.textAlign = 'right'; c.font = `10px ${FONT}`; c.fillStyle = C.dim;
      c.fillText(fi >= 0 ? 'fokus · wybrana spółka' : 'fokus · max |score|', w - 10, 8);
      const fa = S.assets[focus], fsc = st.score[focus];
      c.font = `600 ${fs}px ${FONT}`; c.fillStyle = fsc >= 0 ? C.buy : C.sell;
      c.fillText(`${fa.sym} ${(fsc >= 0 ? '+' : '') + fsc.toFixed(2)} / próg 0.38`, w - 10, 21);
      // pasek progu na dole
      if (!L.compact) {
        c.textAlign = 'center'; c.textBaseline = 'bottom'; c.font = `10px ${FONT}`; c.fillStyle = C.dim;
        c.fillText('gęstość strumienia = |wskaźnik| · kolor = kierunek · rdzeń jaśnieje wraz z max |score|', cx, h - 8);
      }

      // etykieta sygnału
      if (st.label) {
        const sg = st.label, e = st.labelT;
        const alpha = e < 0.25 ? e / 0.25 : e > 3.8 ? Math.max(0, 1 - (e - 3.8) / 0.8) : 1;
        const col = sg.side === 'BUY' ? C.buy : C.sell;
        const l1 = `SYGNAŁ #${sg.id} · ${sg.side === 'BUY' ? 'KUP' : 'SPRZEDAJ'} ${sg.sym}`;
        const l2 = `pewność ${(sg.conf * 100).toFixed(0)}% · ${sg.reasons.slice(0, 2).map(r => r.name).join(', ')}`;
        c.font = `800 ${L.compact ? 11 : 13}px ${FONT}`; const w1 = c.measureText(l1).width;
        c.font = `${L.compact ? 10 : 11}px ${FONT}`; const w2 = c.measureText(l2).width;
        const bw2 = Math.min(w - 16, Math.max(w1, w2) + 26), bh = L.compact ? 38 : 46;
        const bx2 = cx - bw2 / 2;
        const by = L.compact ? h - bh - 6 : cy + rc * 0.98;
        c.globalAlpha = alpha;
        const lift = (1 - Math.min(1, e / 0.35)) * 8;
        roundRect(c, bx2, by + lift, bw2, bh, 7);
        c.fillStyle = 'rgba(8,11,19,0.88)'; c.fill();
        c.strokeStyle = col; c.lineWidth = 1.4; c.stroke();
        c.fillStyle = hexA(col, 0.9); c.fillRect(bx2, by + lift + 8, 3, bh - 16);
        // pasek czasu życia
        c.fillStyle = hexA(col, 0.6); c.fillRect(bx2 + 8, by + lift + bh - 4, (bw2 - 16) * Math.max(0, 1 - e / 4.6), 1.5);
        c.textAlign = 'center'; c.textBaseline = 'top';
        c.font = `800 ${L.compact ? 11 : 13}px ${FONT}`; c.fillStyle = col; c.fillText(l1, cx, by + lift + (L.compact ? 5 : 7));
        c.font = `${L.compact ? 10 : 11}px ${FONT}`; c.fillStyle = C.ink; c.fillText(l2, cx, by + lift + (L.compact ? 21 : 26));
        c.globalAlpha = 1;
      }
    }
  });
}
