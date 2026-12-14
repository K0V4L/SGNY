/* ===== PANEL: Metryki ilościowe — świece + EMA + wolumen + ocena value w czasie + tabela 8 wejść value investing ===== */
{
  let G, S;
  const NC = 50, TPC = 10; // świec na wykresie, ticków na świecę
  const FONT = "'JetBrains Mono',ui-monospace,Menlo,monospace";
  const st = {
    sym: SYMBOLS[0], candles: [], cur: null, disp: null, scroll: 0, lastN: 0,
    ind: {}, score: 0, flash: 0, flashSide: 'BUY', switchT: 0, emaA: [], emaB: [], lo: 0, hi: 1, vmax: 1
  };
  INDICATORS.forEach(n => st.ind[n] = 0);

  const pxd = p => p < 1 ? 4 : p < 10 ? 3 : p < 1000 ? 2 : 0;
  const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

  // Buduje świece z historii ticków (spójne z SIM.cur: ostatnie cur.n ticków należą do bieżącej świecy)
  function rebuild() {
    const a = SIM.asset(st.sym); if (!a) return;
    const h = a.hist, v = a.volHist, L = h.length;
    const n = a.cur ? a.cur.n : 0;
    const out = [];
    let end = L - n; // indeks (wyłączny) końca ostatniej zamkniętej świecy
    for (let k = 0; k < NC + 25 && end - TPC >= 1; k++) {
      const s = end - TPC; let hi = -Infinity, lo = Infinity, vol = 0;
      const o = h[s - 1];
      for (let i = s; i < end; i++) { if (h[i] > hi) hi = h[i]; if (h[i] < lo) lo = h[i]; vol += v[i]; }
      out.push({ o, h: Math.max(hi, o), l: Math.min(lo, o), c: h[end - 1], v: vol });
      end = s;
    }
    out.reverse();
    st.candles = out;
    if (n > 0) {
      let hi = -Infinity, lo = Infinity, vol = 0; const o = h[L - n - 1];
      for (let i = L - n; i < L; i++) { if (h[i] > hi) hi = h[i]; if (h[i] < lo) lo = h[i]; vol += v[i]; }
      st.cur = { o, h: Math.max(hi, o), l: Math.min(lo, o), c: h[L - 1], v: vol, n };
    } else {
      const o = h[L - 1]; st.cur = { o, h: o, l: o, c: o, v: 0, n: 0 };
    }
    // nowa świeca -> płynne przesunięcie
    if (st.lastN > 0 && n < st.lastN) { st.scroll += 1; st.disp = { o: st.cur.o, h: st.cur.o, l: st.cur.o, c: st.cur.o, v: 0 }; }
    st.lastN = n;
    if (!st.disp) st.disp = { ...st.cur };
    // EMA na zamknięciach (wraz z bieżącą)
    const closes = st.candles.map(c => c.c); closes.push(st.cur.c);
    const ema = (p) => { const k = 2 / (p + 1); const r = []; let e = closes[0]; for (const c of closes) { e = c * k + e * (1 - k); r.push(e); } return r; };
    st.emaA = ema(9); st.emaB = ema(21);
  }

  function pickSym() {
    const sig = SIM.signals[0];
    const sym = SIM.focus || (sig ? sig.sym : SYMBOLS[0]);
    if (sym !== st.sym) { st.sym = sym; st.disp = null; st.lastN = 0; st.scroll = 0; st.switchT = 1; }
  }

  Panels.register('quant', {
    init(body) {
      G = UI.canvas(body);
      pickSym(); rebuild();
      const a = SIM.asset(st.sym); INDICATORS.forEach(n => st.ind[n] = a.ind[n]); st.score = a.score;
      SIM.on('tick', () => { pickSym(); rebuild(); });
      SIM.on('focus', () => { pickSym(); rebuild(); });
      SIM.on('signal', sig => { pickSym(); rebuild(); st.flash = 1; st.flashSide = sig.side; });
    },
    frame(now, dt) {
      const { ctx, w, h } = G; if (!st.cur) return;
      const a = SIM.asset(st.sym);
      const k = 1 - Math.pow(0.0005, dt); // lerp ~ 8/s
      // płynne wartości
      const d = st.disp, c = st.cur;
      for (const f of ['o', 'h', 'l', 'c', 'v']) d[f] += (c[f] - d[f]) * k;
      st.scroll += (0 - st.scroll) * (1 - Math.pow(0.002, dt));
      for (const n of INDICATORS) st.ind[n] += (a.ind[n] - st.ind[n]) * k;
      st.score += (a.score - st.score) * k;
      st.flash = Math.max(0, st.flash - dt * 1.2); st.switchT = Math.max(0, st.switchT - dt * 1.5);

      ctx.clearRect(0, 0, w, h);
      const narrow = w < 520;
      const pad = 8;
      let chartW, tableX, tableY, tableW, tableH, chartH;
      if (narrow) { chartW = w - pad * 2; tableX = pad; tableW = w - pad * 2; tableH = 0; chartH = h - pad * 2; }
      else { chartW = Math.floor(w * 0.6) - pad * 1.5; tableX = Math.floor(w * 0.6) + pad * 0.5; tableY = pad; tableW = w - tableX - pad; tableH = h - pad * 2; chartH = h - pad * 2; }
      const x0 = pad, y0 = pad;

      // błysk sygnału
      if (st.flash > 0) {
        const col = st.flashSide === 'BUY' ? C.buy : C.sell;
        ctx.fillStyle = hexA(col, 0.10 * st.flash); ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = hexA(col, 0.7 * st.flash); ctx.lineWidth = 2; ctx.strokeRect(1, 1, w - 2, h - 2);
      }

      // ---- układ wykresu: świece (+ wolumen) / siła sygnału
      const scoreH = Math.max(46, Math.round(chartH * 0.26));
      const candH = chartH - scoreH - 8;
      const volH = Math.round(candH * 0.18);
      const axisW = 54;
      const plotW = chartW - axisW;
      const priceTop = y0 + 16, priceBot = y0 + candH - volH - 4;

      const all = st.candles.slice(-NC + 1);
      const nC = all.length + 1;
      const cw = plotW / NC;
      // zakres cen (płynny)
      let lo = Infinity, hi = -Infinity, vmax = 0;
      for (const cd of all) { if (cd.l < lo) lo = cd.l; if (cd.h > hi) hi = cd.h; if (cd.v > vmax) vmax = cd.v; }
      lo = Math.min(lo, d.l); hi = Math.max(hi, d.h); vmax = Math.max(vmax, d.v, 1e-9);
      const emaOff = st.emaA.length - nC;
      for (let i = 0; i < nC; i++) { const e1 = st.emaA[emaOff + i], e2 = st.emaB[emaOff + i]; if (e1 != null) { lo = Math.min(lo, e1, e2); hi = Math.max(hi, e1, e2); } }
      const m = (hi - lo) * 0.08 || hi * 0.001; lo -= m; hi += m;
      if (st.switchT > 0.6 || !isFinite(st.lo) || st.hi <= st.lo) { st.lo = lo; st.hi = hi; st.vmax = vmax; }
      st.lo += (lo - st.lo) * k; st.hi += (hi - st.hi) * k; st.vmax += (vmax - st.vmax) * k;
      const Y = p => priceBot - (p - st.lo) / (st.hi - st.lo) * (priceBot - priceTop);
      const X = i => x0 + (i + (NC - nC) + st.scroll) * cw + cw / 2; // i: 0..nC-1

      ctx.save();
      ctx.beginPath(); ctx.rect(x0, y0, plotW, candH); ctx.clip();
      // siatka
      ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.font = `10px ${FONT}`;
      for (let g = 0; g <= 4; g++) { const yy = Math.round(priceTop + (priceBot - priceTop) * g / 4) + 0.5; ctx.beginPath(); ctx.moveTo(x0, yy); ctx.lineTo(x0 + plotW, yy); ctx.stroke(); }
      // wolumen
      const vb = y0 + candH;
      for (let i = 0; i < nC; i++) {
        const cd = i < nC - 1 ? all[i] : d; const up = cd.c >= cd.o;
        const vh = (cd.v / st.vmax) * (volH - 2);
        ctx.fillStyle = hexA(up ? C.buy : C.sell, i < nC - 1 ? 0.28 : 0.5);
        ctx.fillRect(X(i) - cw * 0.35, vb - vh, cw * 0.7, vh);
      }
      // świece
      for (let i = 0; i < nC; i++) {
        const cd = i < nC - 1 ? all[i] : d; const up = cd.c >= cd.o, col = up ? C.buy : C.sell;
        const xc = X(i);
        ctx.strokeStyle = col; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(Math.round(xc) + 0.5, Y(cd.h)); ctx.lineTo(Math.round(xc) + 0.5, Y(cd.l)); ctx.stroke();
        const yo = Y(cd.o), yc = Y(cd.c), bh = Math.max(1, Math.abs(yc - yo));
        const bw = Math.max(1.5, cw * 0.62);
        if (up) { ctx.fillStyle = hexA(col, i === nC - 1 ? 0.95 : 0.85); ctx.fillRect(xc - bw / 2, Math.min(yo, yc), bw, bh); }
        else { ctx.fillStyle = col; ctx.fillRect(xc - bw / 2, Math.min(yo, yc), bw, bh); }
        if (i === nC - 1) { // poświata bieżącej
          ctx.shadowColor = col; ctx.shadowBlur = 10; ctx.fillRect(xc - bw / 2, Math.min(yo, yc), bw, bh); ctx.shadowBlur = 0;
        }
      }
      // EMA
      const drawEma = (arr, col) => {
        ctx.strokeStyle = col; ctx.lineWidth = 1.4; ctx.beginPath();
        for (let i = 0; i < nC; i++) { let v = arr[emaOff + i]; if (v == null) continue; if (i === nC - 1) v = v + (d.c - st.cur.c) * (arr === st.emaA ? 0.2 : 2 / 22); const xx = X(i), yy = Y(v); i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }
        ctx.stroke();
      };
      drawEma(st.emaB, hexA(C.accent, 0.9)); drawEma(st.emaA, hexA(C.cyan, 0.9));
      // znaczniki sygnałów
      const nCur = st.cur.n;
      for (const sg of SIM.signals) {
        if (sg.sym !== st.sym) continue;
        const ticksAgo = Math.round((SIM.t - sg.t) / 0.2);
        let back; if (ticksAgo < nCur) back = 0; else back = Math.floor((ticksAgo - nCur) / TPC) + 1;
        if (back >= nC) break;
        const i = nC - 1 - back, cd = i < nC - 1 ? all[i] : d, xc = X(i);
        const buy = sg.side === 'BUY', col = buy ? C.buy : C.sell;
        const yy = buy ? Y(cd.l) + 10 : Y(cd.h) - 10;
        const age = SIM.t - sg.t, pulse = age < 1.5 ? 1 - age / 1.5 : 0;
        if (pulse > 0) { ctx.fillStyle = hexA(col, 0.25 * pulse); ctx.beginPath(); ctx.arc(xc, yy, 6 + 12 * (1 - pulse), 0, 7); ctx.fill(); }
        ctx.fillStyle = col; ctx.beginPath();
        if (buy) { ctx.moveTo(xc, yy - 5); ctx.lineTo(xc - 4.5, yy + 3); ctx.lineTo(xc + 4.5, yy + 3); }
        else { ctx.moveTo(xc, yy + 5); ctx.lineTo(xc - 4.5, yy - 3); ctx.lineTo(xc + 4.5, yy - 3); }
        ctx.fill();
      }
      ctx.restore();

      // oś cen + bieżąca cena
      ctx.font = `10px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.fillStyle = C.dim;
      for (let g = 0; g <= 4; g++) { const p = st.hi - (st.hi - st.lo) * (g / 4); const yy = priceTop + (priceBot - priceTop) * g / 4; if (g > 0 && g < 4) ctx.fillText(fmt(p, pxd(p)), x0 + plotW + 4, yy); }
      const up = d.c >= d.o, pc = up ? C.buy : C.sell, yP = clamp(Y(d.c), priceTop, priceBot);
      ctx.setLineDash([2, 3]); ctx.strokeStyle = hexA(pc, 0.6); ctx.beginPath(); ctx.moveTo(x0, yP); ctx.lineTo(x0 + plotW, yP); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = pc; ctx.fillRect(x0 + plotW + 1, yP - 7, axisW - 1, 14);
      ctx.fillStyle = '#07090f'; ctx.font = `600 10px ${FONT}`; ctx.fillText(fmt(d.c, pxd(d.c)), x0 + plotW + 4, yP);

      // nagłówek wykresu
      ctx.textBaseline = 'top'; ctx.font = `600 11px ${FONT}`;
      ctx.fillStyle = a.color; ctx.fillText(st.sym + '/USD', x0 + 2, y0);
      let tx = x0 + 2 + ctx.measureText(st.sym + '/USD ').width;
      ctx.font = `10px ${FONT}`;
      ctx.fillStyle = C.cyan; ctx.fillText('EMA9', tx, y0 + 1); tx += 36;
      ctx.fillStyle = C.accent; ctx.fillText('EMA21', tx, y0 + 1); tx += 44;
      if (!narrow || w > 360) { ctx.fillStyle = C.dim; ctx.fillText(a.regime, tx, y0 + 1); }
      if (st.switchT > 0) { ctx.fillStyle = hexA(a.color, 0.18 * st.switchT); ctx.fillRect(x0, y0, plotW, candH); }

      // ---- siła sygnału (scoreHist)
      const sy0 = y0 + candH + 8, sH = scoreH, sh = a.scoreHist, NS = 250;
      const sn = Math.min(NS, sh.length), sx = i => x0 + (i / (NS - 1)) * plotW;
      const mid = sy0 + sH / 2, SY = v => mid - v * (sH / 2 - 2);
      ctx.fillStyle = 'rgba(255,255,255,0.015)'; ctx.fillRect(x0, sy0, plotW, sH);
      ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(x0, mid + 0.5); ctx.lineTo(x0 + plotW, mid + 0.5); ctx.stroke();
      const off = NS - sn;
      // wypełnienia
      for (const [sgn, col] of [[1, C.buy], [-1, C.sell]]) {
        ctx.beginPath(); ctx.moveTo(sx(off), mid);
        for (let i = 0; i < sn; i++) { let v = sh[sh.length - sn + i]; if (i === sn - 1) v = st.score; ctx.lineTo(sx(off + i), SY(sgn > 0 ? Math.max(0, v) : Math.min(0, v))); }
        ctx.lineTo(sx(off + sn - 1), mid); ctx.closePath();
        const gr = ctx.createLinearGradient(0, sgn > 0 ? sy0 : sy0 + sH, 0, mid);
        gr.addColorStop(0, hexA(col, 0.55)); gr.addColorStop(1, hexA(col, 0.05));
        ctx.fillStyle = gr; ctx.fill();
      }
      ctx.strokeStyle = '#c9d4e8'; ctx.lineWidth = 1.1; ctx.beginPath();
      for (let i = 0; i < sn; i++) { let v = sh[sh.length - sn + i]; if (i === sn - 1) v = st.score; const xx = sx(off + i), yy = SY(v); i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }
      ctx.stroke();
      ctx.setLineDash([4, 3]); ctx.lineWidth = 1;
      ctx.strokeStyle = hexA(C.buy, 0.7); ctx.beginPath(); ctx.moveTo(x0, SY(0.38)); ctx.lineTo(x0 + plotW, SY(0.38)); ctx.stroke();
      ctx.strokeStyle = hexA(C.sell, 0.7); ctx.beginPath(); ctx.moveTo(x0, SY(-0.38)); ctx.lineTo(x0 + plotW, SY(-0.38)); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = `10px ${FONT}`; ctx.textBaseline = 'middle'; ctx.fillStyle = C.dim;
      ctx.fillText('ocena value (margines + jakość)', x0 + 4, sy0 + 7);
      ctx.fillStyle = C.buy; ctx.fillText('tanio', x0 + plotW + 4, SY(0.38));
      ctx.fillStyle = C.sell; ctx.fillText('drogo', x0 + plotW + 4, SY(-0.38));
      // kropka bieżąca
      const sc = st.score, scol = sc > 0.38 ? C.buy : sc < -0.38 ? C.sell : C.ink;
      ctx.fillStyle = scol; ctx.beginPath(); ctx.arc(sx(NS - 1), SY(sc), 2.6, 0, 7); ctx.fill();

      const vs = a.val ? (a.val.none ? 'BRAK WYCENY' : a.val.status) : '—';
      const zone = vs === 'KUP' ? ['KUP', C.buy] : vs === 'SPRZEDAJ' ? ['SPRZEDAJ', C.sell] : vs === 'TRZYMAJ' ? ['TRZYMAJ', C.accent] : [vs, C.dim];
      if (narrow) {
        // kompaktowy score w rogu wykresu
        const bw = 112, bx = x0 + plotW - bw - 2, by = y0 + 14;
        ctx.fillStyle = 'rgba(8,11,18,0.82)'; ctx.fillRect(bx, by, bw, 40);
        ctx.strokeStyle = hexA(zone[1], 0.6); ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, 39);
        ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = C.dim; ctx.font = `10px ${FONT}`; ctx.fillText('OCENA VALUE', bx + 6, by + 4);
        ctx.fillStyle = zone[1]; ctx.fillText(zone[0], bx + 6, by + 26);
        ctx.font = `800 18px ${FONT}`; ctx.textAlign = 'right'; ctx.fillStyle = scol; ctx.fillText((sc >= 0 ? '+' : '') + sc.toFixed(2), bx + bw - 6, by + 4);
        ctx.textAlign = 'left';
        return;
      }

      // ---- tabela wskaźników
      ctx.fillStyle = 'rgba(255,255,255,0.02)'; ctx.fillRect(tableX - 4, tableY - 2, tableW + 8, tableH + 4);
      ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(tableX - 6.5, tableY); ctx.lineTo(tableX - 6.5, tableY + tableH); ctx.stroke();
      ctx.textBaseline = 'top'; ctx.font = `600 10px ${FONT}`; ctx.fillStyle = C.dim; ctx.textAlign = 'left';
      ctx.fillText('FILAR VALUE', tableX, tableY);
      ctx.textAlign = 'right'; ctx.fillText(st.sym + ' · −1 … +1', tableX + tableW, tableY); ctx.textAlign = 'left';
      const scoreBox = 74;
      const rowsTop = tableY + 18, rowsH = tableH - 18 - scoreBox, rh = rowsH / INDICATORS.length;
      const nameW = Math.min(86, tableW * 0.34), valW = 40;
      const bx0 = tableX + nameW, bW = tableW - nameW - valW, bmid = bx0 + bW / 2;
      ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(bmid + 0.5, rowsTop); ctx.lineTo(bmid + 0.5, rowsTop + rowsH - 4); ctx.stroke();
      INDICATORS.forEach((n, r) => {
        const v = st.ind[n], ry = rowsTop + r * rh, cy = ry + rh / 2;
        ctx.font = `10px ${FONT}`; ctx.textBaseline = 'middle'; ctx.fillStyle = '#aab6cc'; ctx.textAlign = 'left';
        ctx.fillText(n, tableX, cy);
        ctx.fillStyle = 'rgba(255,255,255,0.04)'; ctx.fillRect(bx0, cy - 4, bW, 8);
        const col = v >= 0 ? C.buy : C.sell, len = v * bW / 2;
        const gr = ctx.createLinearGradient(bmid, 0, bmid + len, 0);
        gr.addColorStop(0, hexA(col, 0.25)); gr.addColorStop(1, hexA(col, 0.95));
        ctx.fillStyle = gr; ctx.fillRect(Math.min(bmid, bmid + len), cy - 4, Math.abs(len), 8);
        ctx.fillStyle = col; ctx.fillRect(bmid + len - (v >= 0 ? 1.5 : 0), cy - 5, 1.5, 10);
        ctx.textAlign = 'right'; ctx.fillStyle = Math.abs(v) > 0.5 ? col : C.ink;
        ctx.fillText((v >= 0 ? '+' : '') + v.toFixed(2), tableX + tableW, cy);
      });
      ctx.textAlign = 'left';
      // SCORE
      const sby = tableY + tableH - scoreBox + 6;
      ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(tableX, sby - 3.5); ctx.lineTo(tableX + tableW, sby - 3.5); ctx.stroke();
      ctx.textBaseline = 'top'; ctx.font = `600 10px ${FONT}`; ctx.fillStyle = C.dim; ctx.fillText(a.val && !a.val.none ? `OCENA ${a.val.score ?? '—'}/10 · MARGINES ${Math.round((a.val.margin || 0) * 100)}%` : 'OCENA VALUE', tableX, sby + 2);
      ctx.font = `800 30px ${FONT}`; ctx.fillStyle = scol;
      if (Math.abs(sc) > 0.38) { ctx.shadowColor = scol; ctx.shadowBlur = 14; }
      ctx.fillText((sc >= 0 ? '+' : '') + sc.toFixed(3), tableX, sby + 16); ctx.shadowBlur = 0;
      // etykieta strefy
      ctx.font = `700 12px ${FONT}`; const zw = ctx.measureText(zone[0]).width + 16;
      const zx = tableX + tableW - zw, zy = sby + 4;
      ctx.fillStyle = hexA(zone[1] === C.dim ? '#6c7a93' : zone[1], 0.16 + 0.3 * st.flash); ctx.fillRect(zx, zy, zw, 20);
      ctx.strokeStyle = zone[1]; ctx.strokeRect(zx + 0.5, zy + 0.5, zw - 1, 19);
      ctx.fillStyle = zone[1]; ctx.textAlign = 'center'; ctx.fillText(zone[0], zx + zw / 2, zy + 4); ctx.textAlign = 'left';
      // pasek -1..1 pod score
      const gy = sby + 54, gx0 = tableX, gw = tableW;
      ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(gx0, gy, gw, 5);
      ctx.fillStyle = hexA(C.sell, 0.35); ctx.fillRect(gx0, gy, gw * 0.29, 5);
      ctx.fillStyle = hexA(C.buy, 0.35); ctx.fillRect(gx0 + gw * 0.71, gy, gw * 0.29, 5);
      const gxp = gx0 + (sc + 1) / 2 * gw; ctx.fillStyle = '#fff'; ctx.fillRect(gxp - 1, gy - 3, 2, 11);
    }
  });
}
