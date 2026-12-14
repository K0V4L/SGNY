/* ===== PANEL: Mapa wejść · aktywność (spółki × KUP/SPRZEDAJ, 60 s w koszykach 2 s) ===== */
{
  let G;
  const FONT = "'JetBrains Mono',ui-monospace,Menlo,monospace";
  const BK = 2, NCOL = 30, NR = SYMBOLS.length * 2;
  const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
  const st = { t: 0, flashes: [], pulse: 0, pulseSide: 'BUY', rows: [] };

  Panels.register('heatmap', {
    init(body) {
      G = UI.canvas(body);
      st.t = SIM.t;
      for (const a of SIM.assets) { st.rows.push({ sym: a.sym, side: 'BUY' }); st.rows.push({ sym: a.sym, side: 'SELL' }); }
      SIM.on('trade', tr => {
        const r = st.rows.findIndex(x => x.sym === tr.sym && x.side === tr.side);
        st.flashes.push({ r, b: Math.floor(tr.t / BK), life: 1 });
      });
      SIM.on('signal', sig => { st.pulse = 1; st.pulseSide = sig.side; });
    },
    frame(now, dt) {
      const { ctx, w, h } = G;
      // płynny zegar, dociągany do SIM.t
      st.t += dt; st.t += (SIM.t - st.t) * Math.min(1, dt * 3);
      if (Math.abs(SIM.t - st.t) > 1) st.t = SIM.t;
      st.pulse = Math.max(0, st.pulse - dt * 1.5);
      ctx.clearRect(0, 0, w, h);

      const pad = 8, labW = 54, footH = 30, axisH = 14;
      const gx = pad + labW, gy = pad + 2, gw = w - gx - pad, gh = h - gy - footH - axisH;
      const rh = gh / NR, cw = gw / NCOL;
      const tNow = st.t, bNow = Math.floor(tNow / BK), frac = (tNow / BK) - bNow;
      // x komórki koszyka b: prawa krawędź "teraz" = gx+gw
      const XB = b => gx + gw - (tNow / BK - b) * cw;

      // agregacja fills w koszyki (tylko ostatnie ~62 s)
      const nB = NCOL + 2, b0 = bNow - NCOL - 1;
      const cnt = new Uint8Array(NR * nB);
      const F = SIM.fills;
      for (let i = F.length - 1; i >= 0; i--) {
        const f = F[i], b = Math.floor(f.t / BK); if (b < b0) break;
        const r = st.rows.findIndex(x => x.sym === f.sym && x.side === f.side);
        if (r >= 0 && b - b0 < nB) cnt[r * nB + (b - b0)]++;
      }
      // tło: średnia aktywności score w koszyku
      ctx.save(); ctx.beginPath(); ctx.rect(gx, gy, gw, gh); ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.015)'; ctx.fillRect(gx, gy, gw, gh);
      SIM.assets.forEach((a, ai) => {
        const sh = a.scoreHist, L = sh.length;
        for (let k = 0; k < nB; k++) {
          const b = b0 + k; // ticki w koszyku: czasy [b*BK, (b+1)*BK)
          let sB = 0, sS = 0, m = 0;
          for (let j = 0; j < 10; j++) {
            const tt = b * BK + j * 0.2 + 0.1, ago = Math.round((SIM.t - tt) / 0.2);
            if (ago < 0 || ago >= L) continue;
            const v = sh[L - 1 - ago]; sB += Math.max(0, v); sS += Math.max(0, -v); m++;
          }
          if (!m) continue;
          const x = XB(b);
          for (const [r, val, col] of [[ai * 2, sB / m, C.buy], [ai * 2 + 1, sS / m, C.sell]]) {
            const y = gy + r * rh;
            ctx.fillStyle = hexA(col, Math.min(0.28, val * 0.6));
            ctx.fillRect(x + 0.5, y + 0.5, cw - 1, rh - 1);
            const c = cnt[r * nB + k];
            if (c) {
              const it = Math.min(1, 0.55 + 0.25 * c);
              ctx.fillStyle = hexA(col, it); ctx.fillRect(x + 1, y + 1, cw - 2, rh - 2);
              if (c > 1) { ctx.fillStyle = '#07090f'; ctx.font = `600 10px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(c, x + cw / 2, y + rh / 2 + 0.5); }
            }
          }
        }
      });
      // rozbłyski
      for (let i = st.flashes.length - 1; i >= 0; i--) {
        const f = st.flashes[i]; f.life -= dt * 0.9; if (f.life <= 0 || f.r < 0) { st.flashes.splice(i, 1); continue; }
        const x = XB(f.b), y = gy + f.r * rh, col = st.rows[f.r].side === 'BUY' ? C.buy : C.sell;
        const e = f.life * f.life, g = (1 - f.life) * 6;
        ctx.shadowColor = col; ctx.shadowBlur = 18 * e;
        ctx.fillStyle = hexA('#ffffff', 0.85 * e); ctx.fillRect(x + 1, y + 1, cw - 2, rh - 2);
        ctx.shadowBlur = 0;
        ctx.strokeStyle = hexA(col, e); ctx.lineWidth = 1.5; ctx.strokeRect(x - g + 0.5, y - g + 0.5, cw + 2 * g - 1, rh + 2 * g - 1);
      }
      // linie siatki
      ctx.strokeStyle = 'rgba(7,9,15,0.9)'; ctx.lineWidth = 1;
      for (let r = 2; r < NR; r += 2) { const y = Math.round(gy + r * rh) + 0.5; ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx + gw, y); ctx.stroke(); }
      ctx.strokeStyle = C.grid;
      for (let r = 2; r < NR; r += 2) { const y = Math.round(gy + r * rh) - 0.5; ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx + gw, y); ctx.stroke(); }
      // linie co 10 s
      for (let b = b0; b <= bNow + 1; b++) {
        if ((b * BK) % 10) continue; const x = Math.round(XB(b)) + 0.5;
        ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x, gy + gh); ctx.stroke();
      }
      // krawędź "teraz"
      const pc = st.pulseSide === 'BUY' ? C.buy : C.sell;
      ctx.restore();
      ctx.strokeStyle = st.pulse > 0 ? hexA(pc, 0.4 + 0.6 * st.pulse) : hexA(C.cyan, 0.5); ctx.lineWidth = 1.5 + 2 * st.pulse;
      ctx.beginPath(); ctx.moveTo(gx + gw - 0.5, gy - 2); ctx.lineTo(gx + gw - 0.5, gy + gh + 2); ctx.stroke();
      ctx.lineWidth = 1;

      // etykiety wierszy
      ctx.font = `10px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      const recent = new Set(); for (const f of st.flashes) if (f.life > 0.5 && f.r >= 0) recent.add(f.r);
      st.rows.forEach((r, i) => {
        const y = gy + i * rh + rh / 2, buy = r.side === 'BUY';
        ctx.fillStyle = recent.has(i) ? '#ffffff' : C.asset[r.sym]; ctx.font = `${i % 2 ? 400 : 600} 10px ${FONT}`;
        ctx.fillText(r.sym, pad, y);
        ctx.fillStyle = buy ? C.buy : C.sell; ctx.fillText(buy ? '▲' : '▼', pad + 38, y);
      });
      // oś czasu
      ctx.fillStyle = C.dim; ctx.font = `10px ${FONT}`; ctx.textBaseline = 'top';
      const ay = gy + gh + 3;
      ctx.textAlign = 'left'; ctx.fillText('-60s', gx, ay);
      ctx.textAlign = 'center'; for (const s of [40, 20]) ctx.fillText('-' + s + 's', gx + gw - s / BK * cw, ay);
      ctx.textAlign = 'right'; ctx.fillStyle = C.cyan; ctx.fillText('teraz', gx + gw, ay);

      // stopka: wejścia/min, najaktywniejsze aktywo
      let n60 = 0; const per = {};
      for (let i = F.length - 1; i >= 0; i--) { const f = F[i]; if (SIM.t - f.t > 60) break; n60++; per[f.sym] = (per[f.sym] || 0) + 1; }
      // aktywność łączna (fills + |score|) -> najaktywniejsze
      let best = null, bv = -1;
      for (const a of SIM.assets) { let s = 0; const L = a.scoreHist.length; for (let j = Math.max(0, L - 300); j < L; j++) s += Math.abs(a.scoreHist[j]); const v = (per[a.sym] || 0) * 10 + s / 300; if (v > bv) { bv = v; best = a; } }
      const fy = h - footH + 6;
      ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(pad, fy - 4.5); ctx.lineTo(w - pad, fy - 4.5); ctx.stroke();
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      ctx.font = `10px ${FONT}`; ctx.fillStyle = C.dim; ctx.fillText('wejść/min', pad, fy + 2);
      let x = pad + ctx.measureText('wejść/min ').width;
      ctx.font = `700 14px ${FONT}`; ctx.fillStyle = st.pulse > 0 ? pc : C.ink; ctx.fillText(String(n60), x, fy - 1);
      x += ctx.measureText(String(n60)).width + 14;
      ctx.font = `10px ${FONT}`; ctx.fillStyle = C.dim;
      const lab = w < 330 ? 'top' : 'najaktywniejsze';
      ctx.fillText(lab, x, fy + 2); x += ctx.measureText(lab + ' ').width;
      if (best) {
        ctx.font = `700 12px ${FONT}`; ctx.fillStyle = best.color; ctx.fillText(best.sym, x, fy);
        x += ctx.measureText(best.sym + ' ').width;
        ctx.font = `10px ${FONT}`; ctx.fillStyle = C.dim; ctx.fillText('(' + (per[best.sym] || 0) + ')', x, fy + 2);
      }
      // legenda
      if (w > 360) {
        ctx.textAlign = 'right'; ctx.fillStyle = C.dim; ctx.fillText('tło = |ocena value|', w - pad, fy + 2);
      }
      ctx.textAlign = 'left';
    }
  });
}
