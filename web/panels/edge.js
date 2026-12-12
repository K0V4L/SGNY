/* ===== PANEL: Istotność przewagi · rozkład wyników ===== */
{
  let G;
  const FONT = "'JetBrains Mono',ui-monospace,Menlo,monospace";
  const NB = 24;
  const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
  const st = {
    lo: -150, hi: 180, counts: new Float32Array(NB), disp: new Float32Array(NB), pending: 0,
    drops: [], boot: [], bootNew: [], bootT: 0, flash: 0, flashSide: 'BUY',
    stats: null, sm: { mean: 0, sd: 1 }
  };
  // Φ(z) — aproksymacja (Abramowitz–Stegun)
  const Phi = z => { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp(-z * z / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };

  function compute() {
    const P = SIM.pnlHist, n = P.length; if (!n) return;
    let s = 0, w = 0; for (const x of P) { s += x; if (x > 0) w++; }
    const mean = s / n; let v = 0; for (const x of P) v += (x - mean) * (x - mean);
    const sd = Math.sqrt(v / Math.max(1, n - 1)) || 1;
    const sorted = P.slice().sort((a, b) => a - b);
    const med = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
    const t = mean / (sd / Math.sqrt(n));
    const p = 2 * (1 - Phi(Math.abs(t)));
    const sharpe = mean / sd * Math.sqrt(n);
    // zakres (percentyle, żeby outliery nie spłaszczały)
    const q = f => sorted[Math.min(n - 1, Math.max(0, Math.floor(f * (n - 1))))];
    let lo = Math.min(q(0.01), mean - 3 * sd), hi = Math.max(q(0.99), mean + 3 * sd);
    lo = Math.min(lo, -sd * 0.5); hi = Math.max(hi, sd * 0.5);
    st.lo += (lo - st.lo) * 0.2; st.hi += (hi - st.hi) * 0.2;
    st.counts.fill(0);
    for (const x of P) st.counts[binOf(x)]++;
    // cum PnL
    st.stats = { n, mean, sd, med, t, p, sharpe, wr: w / n };
  }
  const binOf = x => clamp(Math.floor((x - st.lo) / (st.hi - st.lo) * NB), 0, NB - 1);

  function bootstrap() {
    const P = SIM.pnlHist, n = P.length; if (n < 2) return;
    for (let r = 0; r < 30; r++) {
      let s = 0; for (let i = 0; i < n; i++) s += P[(Math.random() * n) | 0];
      st.bootNew.push({ v: s / n, delay: r / 30 * 0.8 });
    }
  }

  Panels.register('edge', {
    init(body) {
      G = UI.canvas(body);
      compute(); for (let i = 0; i < NB; i++) st.disp[i] = st.counts[i];
      // rozgrzewka bootstrapu
      for (let k = 0; k < 5; k++) { bootstrap(); for (const b of st.bootNew) st.boot.push(b.v); st.bootNew.length = 0; }
      if (st.stats) { st.sm.mean = st.stats.mean; st.sm.sd = st.stats.sd; }
      SIM.on('tick', () => { if (SIM.t % 1 < 0.2) compute(); });
      SIM.on('trade', tr => {
        if (tr.closedPnl == null) return;
        compute();
        st.drops.push({ x: tr.closedPnl, y: 0, vy: 0, life: 1, bin: binOf(tr.closedPnl), landed: false, born: SIM.t });
        if (st.drops.length > 16) st.drops.shift();
        st.pending++;
        st.flash = 1; st.flashSide = tr.closedPnl >= 0 ? 'BUY' : 'SELL';
      });
      SIM.on('signal', sig => { st.flash = Math.max(st.flash, 0.6); st.flashSide = sig.side; });
    },
    frame(now, dt) {
      const { ctx, w, h } = G; const S = st.stats;
      if (!S || S.n < 2) { ctx.clearRect(0, 0, w, h); ctx.fillStyle = C.dim; ctx.font = '11px ui-monospace,monospace'; ctx.textAlign = 'center';
        ctx.fillText('czekam na zamknięte pozycje (min. 2) — ' + (S ? S.n : 0) + ' / 2', w / 2, h / 2); return; }
      const k = 1 - Math.pow(0.002, dt);
      // pending drops nie są jeszcze w wyświetlanym histogramie
      const pend = new Int16Array(NB); for (const d of st.drops) if (!d.landed) pend[d.bin]++;
      for (let i = 0; i < NB; i++) st.disp[i] += (Math.max(0, st.counts[i] - pend[i]) - st.disp[i]) * k;
      st.sm.mean += (S.mean - st.sm.mean) * k; st.sm.sd += (S.sd - st.sm.sd) * k;
      st.flash = Math.max(0, st.flash - dt * 1.3);
      st.bootT += dt; if (st.bootT >= 1) { st.bootT = 0; bootstrap(); }
      for (let i = st.bootNew.length - 1; i >= 0; i--) { const b = st.bootNew[i]; b.delay -= dt; if (b.delay <= 0) { st.boot.push(b.v); st.bootNew.splice(i, 1); } }
      if (st.boot.length > 600) st.boot.splice(0, st.boot.length - 600);

      ctx.clearRect(0, 0, w, h);
      if (st.flash > 0) { const col = st.flashSide === 'BUY' ? C.buy : C.sell; ctx.strokeStyle = hexA(col, 0.6 * st.flash); ctx.lineWidth = 2; ctx.strokeRect(1, 1, w - 2, h - 2); }
      const narrow = w < 520, pad = 8;
      let H1, H2, H3;
      if (!narrow) {
        const lw = Math.floor(w / 2) - pad;
        H1 = { x: pad, y: pad, w: lw - pad, h: h - pad * 2 };
        const rx = Math.floor(w / 2) + pad, rw = w - rx - pad;
        const bootH = Math.round((h - pad * 2) * 0.42);
        H2 = { x: rx, y: pad, w: rw, h: h - pad * 2 - bootH - 8 };
        H3 = { x: rx, y: pad + H2.h + 8, w: rw, h: bootH };
        ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(Math.floor(w / 2) + 0.5, pad); ctx.lineTo(Math.floor(w / 2) + 0.5, h - pad); ctx.stroke();
      } else {
        const topH = Math.round((h - pad * 2) * 0.6);
        H1 = { x: pad, y: pad, w: w - pad * 2, h: topH };
        const bw = Math.floor((w - pad * 3) / 2);
        H2 = { x: pad, y: pad + topH + 8, w: bw, h: h - pad * 2 - topH - 8 };
        H3 = { x: pad * 2 + bw, y: H2.y, w: w - pad * 3 - bw, h: H2.h };
      }

      // ===== histogram
      const statsLines = narrow ? 2 : 3;
      const hx = H1.x, hw = H1.w, hy = H1.y + 14, hb = H1.y + H1.h - 14 - statsLines * 13;
      const hh = hb - hy;
      const bw = hw / NB, binW = (st.hi - st.lo) / NB;
      const XV = v => hx + (v - st.lo) / (st.hi - st.lo) * hw;
      const pdf = v => S.n * binW * Math.exp(-0.5 * ((v - st.sm.mean) / st.sm.sd) ** 2) / (st.sm.sd * Math.sqrt(2 * Math.PI));
      let ymax = 1; for (let i = 0; i < NB; i++) ymax = Math.max(ymax, st.disp[i] + 0.5); ymax = Math.max(ymax, pdf(st.sm.mean)) * 1.12;
      const YC = c => hb - c / ymax * hh;
      ctx.font = `600 10px ${FONT}`; ctx.textBaseline = 'top'; ctx.fillStyle = C.dim; ctx.textAlign = 'left';
      ctx.fillText('ROZKŁAD PnL ZAMKNIĘĆ', H1.x, H1.y);
      ctx.textAlign = 'right'; ctx.fillText('n=' + S.n, H1.x + H1.w, H1.y); ctx.textAlign = 'left';
      // obszar pod krzywą
      const x0v = XV(0);
      for (const [a, b, col] of [[hx, x0v, C.sell], [x0v, hx + hw, C.buy]]) {
        const xa = clamp(a, hx, hx + hw), xb = clamp(b, hx, hx + hw); if (xb - xa < 1) continue;
        ctx.beginPath(); ctx.moveTo(xa, hb);
        for (let x = xa; x <= xb; x += 2) { const v = st.lo + (x - hx) / hw * (st.hi - st.lo); ctx.lineTo(x, YC(pdf(v))); }
        const vb = st.lo + (xb - hx) / hw * (st.hi - st.lo); ctx.lineTo(xb, YC(pdf(vb))); ctx.lineTo(xb, hb); ctx.closePath();
        ctx.fillStyle = hexA(col, 0.16); ctx.fill();
      }
      // słupki
      for (let i = 0; i < NB; i++) {
        const c = st.disp[i]; if (c < 0.05) continue;
        const mid = st.lo + (i + 0.5) * binW, col = mid >= 0 ? C.buy : C.sell;
        const y = YC(c);
        ctx.fillStyle = hexA(col, 0.55); ctx.fillRect(hx + i * bw + 1, y, bw - 2, hb - y);
        ctx.fillStyle = col; ctx.fillRect(hx + i * bw + 1, y, bw - 2, 1.5);
      }
      // krzywa Gaussa
      ctx.strokeStyle = '#e8eefb'; ctx.lineWidth = 1.4; ctx.beginPath();
      for (let x = hx; x <= hx + hw; x += 2) { const v = st.lo + (x - hx) / hw * (st.hi - st.lo), y = YC(pdf(v)); x === hx ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
      ctx.stroke();
      // oś
      ctx.strokeStyle = C.line; ctx.beginPath(); ctx.moveTo(hx, hb + 0.5); ctx.lineTo(hx + hw, hb + 0.5); ctx.stroke();
      // zero i średnia
      ctx.setLineDash([3, 3]);
      if (x0v > hx && x0v < hx + hw) { ctx.strokeStyle = C.dim; ctx.beginPath(); ctx.moveTo(x0v + 0.5, hy - 2); ctx.lineTo(x0v + 0.5, hb); ctx.stroke(); }
      ctx.setLineDash([]);
      const xm = XV(st.sm.mean); ctx.strokeStyle = C.warn; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(xm, hy - 2); ctx.lineTo(xm, hb); ctx.stroke();
      ctx.font = `10px ${FONT}`; ctx.textBaseline = 'top';
      ctx.fillStyle = C.warn; ctx.textAlign = xm > hx + hw - 60 ? 'right' : 'left'; ctx.fillText(' μ ' + sgnUsd(st.sm.mean, 1) + ' ', xm, hy);
      ctx.fillStyle = C.dim; ctx.textAlign = 'center';
      ctx.fillText(fmtUsd(st.lo, 0), hx + 18, hb + 2); ctx.fillText('0', x0v, hb + 2); ctx.fillText(fmtUsd(st.hi, 0), hx + hw - 18, hb + 2);
      ctx.textAlign = 'left';
      // krople
      for (let i = st.drops.length - 1; i >= 0; i--) {
        const d = st.drops[i];
        const xc = hx + (d.bin + 0.5) * bw, col = d.x >= 0 ? C.buy : C.sell;
        if (!d.landed) {
          d.vy += 900 * dt; d.y += d.vy * dt;
          const target = YC(st.disp[d.bin] + 0.5) - hy;
          if (d.y >= target || SIM.t - d.born > 1.4) { d.landed = true; d.y = target; }
          ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 10;
          ctx.beginPath(); ctx.arc(xc, hy + d.y, 4, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
          ctx.strokeStyle = hexA(col, 0.4); ctx.beginPath(); ctx.moveTo(xc, hy + Math.max(0, d.y - 22)); ctx.lineTo(xc, hy + d.y - 4); ctx.stroke();
        } else {
          d.life -= dt * 1.6; if (d.life <= 0) { st.drops.splice(i, 1); continue; }
          ctx.strokeStyle = hexA(col, d.life); ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.ellipse(xc, hy + d.y, (1 - d.life) * 18 + 3, (1 - d.life) * 5 + 1, 0, 0, 7); ctx.stroke();
          ctx.font = `600 10px ${FONT}`; ctx.fillStyle = hexA(col, d.life); ctx.textAlign = 'center';
          ctx.fillText(sgnUsd(d.x, 0), xc, hy + d.y - 22 + d.life * 6); ctx.textAlign = 'left';
        }
      }
      // statystyki
      const sigP = S.p < 0.05;
      const items = [
        ['średnia', sgnUsd(S.mean, 1), S.mean >= 0 ? C.buy : C.sell], ['mediana', sgnUsd(S.med, 1), S.med >= 0 ? C.buy : C.sell],
        ['odch.', fmtUsd(S.sd, 1), C.ink], ['Sharpe', S.sharpe.toFixed(2), S.sharpe >= 0 ? C.buy : C.sell],
        ['t-stat', S.t.toFixed(2), Math.abs(S.t) > 1.96 ? C.warn : C.ink], ['p', S.p < 0.001 ? '<0.001' : S.p.toFixed(3), sigP ? C.buy : C.dim],
        ['win', (S.wr * 100).toFixed(1) + '%', S.wr >= 0.5 ? C.buy : C.sell],
        ['', sigP ? 'ISTOTNE' : 'NIEISTOTNE', sigP ? C.buy : C.dim]
      ];
      const perRow = Math.ceil(items.length / statsLines), cwid = H1.w / perRow;
      const sy = H1.y + H1.h - statsLines * 13 + 2;
      ctx.font = `10px ${FONT}`; ctx.textBaseline = 'top';
      items.forEach((it, j) => {
        const r = Math.floor(j / perRow), c = j % perRow, x = H1.x + c * cwid, y = sy + r * 13;
        ctx.fillStyle = C.dim; ctx.fillText(it[0], x, y);
        const lw = it[0] ? ctx.measureText(it[0] + ' ').width : 0;
        ctx.fillStyle = it[2]; ctx.font = `600 10px ${FONT}`; ctx.fillText(it[1], x + lw, y); ctx.font = `10px ${FONT}`;
      });

      // ===== skumulowany PnL
      const P = SIM.pnlHist, n = P.length;
      ctx.font = `600 10px ${FONT}`; ctx.fillStyle = C.dim; ctx.textBaseline = 'top';
      ctx.fillText(narrow ? 'SKUM. PnL' : 'CUSUM · SKUM. PnL ZAMKNIĘĆ', H2.x, H2.y);
      let cs = 0, cmin = 0, cmax = 0; for (const x of P) { cs += x; if (cs < cmin) cmin = cs; if (cs > cmax) cmax = cs; }
      const total = cs;
      let peak = -Infinity, dd = 0; { let c2 = 0; for (const x of P) { c2 += x; peak = Math.max(peak, c2); dd = Math.max(dd, peak - c2); } }
      if (!narrow) { ctx.textAlign = 'right'; ctx.font = `10px ${FONT}`; ctx.fillStyle = C.dim; const ddT = '  DD ' + fmtUsd(dd, 0); ctx.fillText(ddT, H2.x + H2.w, H2.y);
        ctx.font = `600 10px ${FONT}`; ctx.fillStyle = total >= 0 ? C.buy : C.sell; ctx.fillText(sgnUsd(total, 0), H2.x + H2.w - ctx.measureText(ddT).width - 2, H2.y); ctx.textAlign = 'left'; }
      const cy0 = H2.y + 15, ch = H2.h - 17, cx = H2.x, cwd = H2.w;
      const rng = (cmax - cmin) || 1;
      const CY = v => cy0 + ch - (v - cmin) / rng * ch, CX = i => cx + i / Math.max(1, n - 1) * cwd;
      ctx.fillStyle = 'rgba(255,255,255,0.015)'; ctx.fillRect(cx, cy0, cwd, ch);
      ctx.strokeStyle = C.grid; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(cx, CY(0)); ctx.lineTo(cx + cwd, CY(0)); ctx.stroke(); ctx.setLineDash([]);
      // linia oczekiwana (średnia * i)
      ctx.strokeStyle = hexA(C.warn, 0.35); ctx.beginPath(); ctx.moveTo(CX(0), CY(0)); ctx.lineTo(CX(n - 1), CY(S.mean * n)); ctx.stroke();
      cs = 0; ctx.beginPath();
      for (let i = 0; i < n; i++) { cs += P[i]; const x = CX(i), y = CY(cs); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
      const lc = total >= 0 ? C.buy : C.sell;
      ctx.strokeStyle = lc; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.lineTo(CX(n - 1), cy0 + ch); ctx.lineTo(CX(0), cy0 + ch); ctx.closePath();
      const gr = ctx.createLinearGradient(0, cy0, 0, cy0 + ch); gr.addColorStop(0, hexA(lc, 0.22)); gr.addColorStop(1, hexA(lc, 0)); ctx.fillStyle = gr; ctx.fill();
      const pr = 2.5 + 3 * st.flash; ctx.fillStyle = lc; ctx.beginPath(); ctx.arc(CX(n - 1), CY(total), pr, 0, 7); ctx.fill();

      // ===== bootstrap
      ctx.textBaseline = 'top'; ctx.font = `600 10px ${FONT}`; ctx.fillStyle = C.dim;
      ctx.fillText(narrow ? 'BOOTSTRAP μ' : 'BOOTSTRAP ŚREDNIEJ · 95% PU', H3.x, H3.y);
      const B = st.boot, nb = B.length;
      const bs = B.slice().sort((a, b) => a - b);
      const ciL = bs[Math.floor(nb * 0.025)], ciH = bs[Math.min(nb - 1, Math.floor(nb * 0.975))];
      const bmin = bs[0], bmax = bs[nb - 1]; const bpad = (bmax - bmin) * 0.1 || 1;
      let blo = Math.min(bmin - bpad, 0 - bpad * 0.5), bhi = bmax + bpad; if (0 > bhi) bhi = bpad;
      const BNB = 30, bc = new Float32Array(BNB);
      for (const v of B) bc[clamp(Math.floor((v - blo) / (bhi - blo) * BNB), 0, BNB - 1)]++;
      let bcm = 1; for (const c of bc) bcm = Math.max(bcm, c);
      const by0 = H3.y + 14, bh = H3.h - 14 - 13, bx = H3.x, bwd = H3.w, bbw = bwd / BNB;
      const BX = v => bx + (v - blo) / (bhi - blo) * bwd;
      // przedział
      ctx.fillStyle = hexA(C.accent, 0.12); ctx.fillRect(BX(ciL), by0, BX(ciH) - BX(ciL), bh);
      for (let i = 0; i < BNB; i++) {
        const v = blo + (i + 0.5) * (bhi - blo) / BNB, inCI = v >= ciL && v <= ciH;
        const hgt = bc[i] / bcm * (bh - 2);
        ctx.fillStyle = inCI ? hexA(C.accent, 0.75) : hexA(C.dim, 0.5);
        ctx.fillRect(bx + i * bbw + 0.5, by0 + bh - hgt, bbw - 1, hgt);
      }
      // nowe próbki spadające
      for (const b of st.bootNew) {
        if (b.delay > 0.35) continue;
        const f = 1 - b.delay / 0.35; const x = BX(b.v), y = by0 + f * (bh - 4);
        ctx.fillStyle = hexA(C.cyan, 0.4 + 0.6 * f); ctx.fillRect(x - 1.5, y, 3, 3);
      }
      ctx.strokeStyle = C.accent; ctx.lineWidth = 1;
      for (const v of [ciL, ciH]) { ctx.beginPath(); ctx.moveTo(BX(v) + 0.5, by0); ctx.lineTo(BX(v) + 0.5, by0 + bh); ctx.stroke(); }
      const z = BX(0); if (z >= bx && z <= bx + bwd) { ctx.strokeStyle = C.sell; ctx.setLineDash([2, 2]); ctx.beginPath(); ctx.moveTo(z + 0.5, by0); ctx.lineTo(z + 0.5, by0 + bh); ctx.stroke(); ctx.setLineDash([]); }
      ctx.strokeStyle = C.line; ctx.beginPath(); ctx.moveTo(bx, by0 + bh + 0.5); ctx.lineTo(bx + bwd, by0 + bh + 0.5); ctx.stroke();
      ctx.font = `10px ${FONT}`; ctx.textBaseline = 'top';
      const ok = ciL > 0;
      ctx.fillStyle = C.accent; ctx.fillText('[' + fmt(ciL, 1) + ' ; ' + fmt(ciH, 1) + ']', bx, by0 + bh + 2);
      ctx.textAlign = 'right'; ctx.fillStyle = ok ? C.buy : C.warn;
      if (!narrow || bwd > 200) ctx.fillText(ok ? '0 poza PU ✓' : '0 w PU', bx + bwd, by0 + bh + 2);
      ctx.textAlign = 'left';
    }
  });
}
