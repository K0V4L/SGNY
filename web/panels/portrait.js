/* Portret pozycji: radar ekspozycji + lista pozycji */
{
  let O, SIMr;
  const N = SYMBOLS.length;
  const FONT = '"JetBrains Mono",ui-monospace,monospace';
  const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${clamp(a, 0, 1).toFixed(3)})`; };
  const st = {
    val: new Float32Array(N), tval: new Float32Array(N), side: new Float32Array(N), tside: new Float32Array(N),
    sc: new Float32Array(N), tsc: new Float32Array(N), hl: new Float32Array(N), pulse: new Float32Array(N), pside: new Int8Array(N),
    scan: 0, net: 0, gross: 0, tnet: 0, tgross: 0, flash: 0, flashSide: 0, vx: new Float32Array(N), vy: new Float32Array(N)
  };
  const pxFmt = p => fmt(p, p < 10 ? 4 : p < 1000 ? 2 : 0);
  const kUsd = x => { const a = Math.abs(x); return (x < 0 ? '-$' : '$') + (a >= 1e6 ? fmt(a / 1e6, 2) + 'M' : a >= 1e4 ? fmt(a / 1e3, 1) + 'k' : fmt(a, 0)); };

  function pull(S) {
    let net = 0, gross = 0, mx = 0;
    S.assets.forEach((a, i) => { const v = a.pos * a.price; net += v; gross += Math.abs(v); mx = Math.max(mx, Math.abs(v)); st.tsc[i] = a.score; st.tside[i] = Math.sign(a.pos); });
    const norm = Math.max(mx, S.equity * 0.02);
    S.assets.forEach((a, i) => st.tval[i] = Math.sqrt(Math.abs(a.pos * a.price) / norm));
    st.tnet = net; st.tgross = gross;
  }

  Panels.register('portrait', {
    init(body, S, UI) {
      SIMr = S; O = UI.canvas(body);
      pull(S);
      for (let i = 0; i < N; i++) { st.val[i] = st.tval[i]; st.sc[i] = st.tsc[i]; st.side[i] = st.tside[i]; }
      st.net = st.tnet; st.gross = st.tgross;
      S.on('tick', pull);
      S.on('trade', tr => { const i = S.assets.findIndex(a => a.sym === tr.sym); if (i >= 0) { st.pulse[i] = 1; st.pside[i] = tr.side === 'BUY' ? 0 : 1; } pull(S); });
      S.on('signal', sg => { st.flash = 1; st.flashSide = sg.side === 'BUY' ? 0 : 1; });
    },
    frame(now, dt) {
      const c = O.ctx, w = O.w, h = O.h, S = SIMr;
      const k = Math.min(1, dt * 4);
      for (let i = 0; i < N; i++) {
        st.val[i] += (st.tval[i] - st.val[i]) * k; st.sc[i] += (st.tsc[i] - st.sc[i]) * k; st.side[i] += (st.tside[i] - st.side[i]) * k;
        st.hl[i] = Math.max(0, st.hl[i] - dt * 1.6); st.pulse[i] = Math.max(0, st.pulse[i] - dt * 0.55);
      }
      st.net += (st.tnet - st.net) * k; st.gross += (st.tgross - st.gross) * k;
      st.flash = Math.max(0, st.flash - dt * 1.5);
      const prevScan = st.scan; st.scan = (st.scan + dt * 0.9) % (Math.PI * 2);
      c.clearRect(0, 0, w, h);

      // układ
      const wide = w > h * 1.25;
      const topH = 34;
      const rowH = wide ? Math.min(20, (h - topH - 18) / 7) : 18;
      const listH = rowH * 7 + 4;
      let rx, ry, rw, rh, lx, ly, lw;
      if (wide) { rw = Math.min(w * (w < 460 ? 0.45 : 0.5), h - topH + 60); rh = h - topH; rx = 0; ry = topH; lx = rw + 4; ly = topH + Math.max(0, (h - topH - listH) / 2); lw = w - lx - 8; }
      else { rw = w; rh = Math.max(120, h - topH - listH); rx = 0; ry = topH; lx = 8; ly = ry + rh; lw = w - 16; }
      const cx = rx + rw / 2, cy = ry + rh / 2 + 2, R = Math.max(30, Math.min(rw / 2 - 36, rh / 2 - 27));

      // nagłówek: ekspozycja
      c.textBaseline = 'top'; c.textAlign = 'left';
      c.font = `10px ${FONT}`; c.fillStyle = C.dim;
      c.fillText('ekspozycja netto', 10, 6);
      c.fillText('brutto', w * 0.5, 6);
      c.font = `600 13px ${FONT}`; c.fillStyle = st.tnet >= 0 ? C.buy : C.sell;
      c.fillText((st.tnet >= 0 ? '+' : '-') + kUsd(Math.abs(st.tnet)), 10, 18);
      c.fillStyle = C.ink; c.fillText(kUsd(st.tgross), w * 0.5, 18);
      c.textAlign = 'right'; c.font = `10px ${FONT}`; c.fillStyle = C.dim;
      c.fillText(`${(st.tgross / Math.max(1, S.equity) * 100).toFixed(1)}% kap.`, w - 10, 20);

      // siatka radaru
      const ang = i => -Math.PI / 2 + i * Math.PI / 3;
      c.lineWidth = 1;
      for (let r = 1; r <= 4; r++) {
        c.strokeStyle = r === 4 ? C.line : C.grid; c.beginPath();
        for (let i = 0; i <= N; i++) { const a = ang(i % N), rr = R * r / 4; const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr; i ? c.lineTo(x, y) : c.moveTo(x, y); }
        c.stroke();
      }
      // skaner
      const sw = 0.9;
      if (c.createConicGradient) {
        const g = c.createConicGradient(st.scan - sw, cx, cy);
        g.addColorStop(0, 'rgba(143,123,255,0)'); g.addColorStop(sw / (Math.PI * 2), 'rgba(143,123,255,0.22)'); g.addColorStop(sw / (Math.PI * 2) + 0.001, 'rgba(143,123,255,0)'); g.addColorStop(1, 'rgba(143,123,255,0)');
        c.fillStyle = g; c.beginPath(); c.arc(cx, cy, R * 1.02, 0, Math.PI * 2); c.fill();
      }
      c.strokeStyle = hexA(C.accent, 0.7); c.lineWidth = 1.2; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(st.scan) * R * 1.04, cy + Math.sin(st.scan) * R * 1.04); c.stroke();
      // przejście skanera przez oś
      for (let i = 0; i < N; i++) {
        let a = ang(i); a = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const crossed = prevScan <= st.scan ? (a > prevScan && a <= st.scan) : (a > prevScan || a <= st.scan);
        if (crossed) st.hl[i] = 1;
      }
      // osie
      for (let i = 0; i < N; i++) {
        const a = ang(i), ca = Math.cos(a), sa = Math.sin(a), as = S.assets[i];
        const hl = st.hl[i], p = st.pulse[i];
        c.strokeStyle = p > 0.01 ? hexA(st.pside[i] ? C.sell : C.buy, 0.3 + p * 0.7) : hexA('#8fa0c0', 0.18 + hl * 0.5);
        c.lineWidth = 1 + hl * 1 + p * 2;
        c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + ca * R, cy + sa * R); c.stroke();
        // etykieta
        const lr = R + 12;
        c.textAlign = ca > 0.3 ? 'left' : ca < -0.3 ? 'right' : 'center';
        c.textBaseline = sa > 0.3 ? 'top' : sa < -0.3 ? 'bottom' : 'middle';
        c.font = `600 11px ${FONT}`; c.fillStyle = hl > 0.05 ? '#ffffff' : as.color;
        c.fillText(as.sym, cx + ca * lr, cy + sa * lr);
        // puls transakcji
        if (p > 0.01) {
          const e = 1 - p, col = st.pside[i] ? C.sell : C.buy;
          const vx = cx + ca * R * Math.max(0.3, st.val[i]), vy = cy + sa * R * Math.max(0.3, st.val[i]);
          c.strokeStyle = hexA(col, p); c.lineWidth = 2;
          c.beginPath(); c.arc(vx, vy, 4 + e * 22, 0, Math.PI * 2); c.stroke();
          // cząstka biegnąca wzdłuż osi
          const t = (e * 2) % 1;
          c.fillStyle = hexA(col, p); c.beginPath(); c.arc(cx + ca * R * t, cy + sa * R * t, 2.5, 0, Math.PI * 2); c.fill();
        }
      }
      // kształt pozycji (sektory kolorem strony)
      for (let i = 0; i < N; i++) {
        const r = Math.max(0.04, st.val[i]) * R;
        st.vx[i] = cx + Math.cos(ang(i)) * r; st.vy[i] = cy + Math.sin(ang(i)) * r;
      }
      for (let i = 0; i < N; i++) {
        const pi = (i + N - 1) % N, ni = (i + 1) % N, s = st.side[i];
        const col = s > 0.05 ? C.buy : s < -0.05 ? C.sell : C.dim;
        const a = 0.1 + Math.abs(s) * 0.18 + st.hl[i] * 0.15 + st.pulse[i] * 0.25;
        c.fillStyle = hexA(col, a);
        c.beginPath(); c.moveTo(cx, cy);
        c.lineTo((st.vx[pi] + st.vx[i]) / 2, (st.vy[pi] + st.vy[i]) / 2);
        c.lineTo(st.vx[i], st.vy[i]);
        c.lineTo((st.vx[ni] + st.vx[i]) / 2, (st.vy[ni] + st.vy[i]) / 2);
        c.closePath(); c.fill();
      }
      c.strokeStyle = hexA('#d7e0ef', 0.75); c.lineWidth = 1.4;
      c.beginPath(); for (let i = 0; i <= N; i++) { const j = i % N; i ? c.lineTo(st.vx[j], st.vy[j]) : c.moveTo(st.vx[j], st.vy[j]); } c.stroke();
      for (let i = 0; i < N; i++) {
        const s = st.side[i], col = s > 0.05 ? C.buy : s < -0.05 ? C.sell : C.dim;
        c.fillStyle = col; c.beginPath(); c.arc(st.vx[i], st.vy[i], 3 + st.hl[i] * 1.5 + st.pulse[i] * 2, 0, Math.PI * 2); c.fill();
      }
      // wewnętrzny pierścień: score
      const r0 = R * 0.26;
      c.strokeStyle = C.line; c.lineWidth = 1; c.beginPath(); c.arc(cx, cy, r0, 0, Math.PI * 2); c.stroke();
      c.beginPath();
      for (let i = 0; i <= N * 8; i++) {
        const t = i / 8, i0 = Math.floor(t) % N, i1 = (i0 + 1) % N, f = t - Math.floor(t), e = f * f * (3 - 2 * f);
        const sc = st.sc[i0] * (1 - e) + st.sc[i1] * e;
        const a = -Math.PI / 2 + t * Math.PI / 3, r = r0 + sc * R * 0.14;
        const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; i ? c.lineTo(x, y) : c.moveTo(x, y);
      }
      c.closePath();
      const mean = st.sc.reduce((s, v) => s + v, 0) / N;
      c.strokeStyle = hexA(mean >= 0 ? C.buy : C.sell, 0.8); c.lineWidth = 1.3; c.stroke();
      for (let i = 0; i < N; i++) {
        const a = ang(i), sc = st.sc[i];
        c.strokeStyle = sc >= 0 ? C.buy : C.sell; c.lineWidth = 3;
        c.beginPath(); c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); c.lineTo(cx + Math.cos(a) * (r0 + sc * R * 0.14), cy + Math.sin(a) * (r0 + sc * R * 0.14)); c.stroke();
      }
      // środek: błysk sygnału
      const fc = st.flashSide ? C.sell : C.buy;
      c.fillStyle = st.flash > 0.01 ? hexA(fc, 0.3 + st.flash * 0.7) : hexA(C.accent, 0.6);
      c.beginPath(); c.arc(cx, cy, 3 + st.flash * 5, 0, Math.PI * 2); c.fill();
      if (st.flash > 0.01) { c.strokeStyle = hexA(fc, st.flash); c.lineWidth = 1.5; c.beginPath(); c.arc(cx, cy, r0 + (1 - st.flash) * R * 0.8, 0, Math.PI * 2); c.stroke(); }
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `10px ${FONT}`; c.fillStyle = C.dim;
      if (!wide || rh > 200) c.fillText('ocena value', cx, cy + r0 + R * 0.14 + 9);
      if (st.tgross < 1) { c.fillStyle = C.dim; c.fillText('brak pozycji · czekam na okazję', cx, cy - r0 - R * 0.3); }

      // lista
      const cols = lw < 260 ? [0, 0.21, 0.53, 0.78, 1] : [0, 0.17, 0.5, 0.76, 1];
      c.textBaseline = 'middle';
      c.font = `10px ${FONT}`; c.fillStyle = C.dim;
      const hdr = lw < 260 ? ['AKT.', 'STR.', 'WART.', 'PnL', 'WEJŚ.'] : ['AKTYWO', 'STRONA', 'WARTOŚĆ', 'PnL', 'WEJŚCIE'];
      const yh = ly + rowH / 2;
      for (let j = 0; j < 5; j++) { c.textAlign = j < 2 ? 'left' : 'right'; c.fillText(hdr[j], lx + lw * cols[j], yh); }
      c.strokeStyle = C.grid; c.beginPath(); c.moveTo(lx, ly + rowH); c.lineTo(lx + lw, ly + rowH); c.stroke();
      const fsz = lw < 230 ? 10 : 11;
      for (let i = 0; i < N; i++) {
        const a = S.assets[i], y = ly + rowH * (i + 1.5), v = a.pos * a.price, side = a.pos > 0 ? 1 : a.pos < 0 ? -1 : 0;
        const hl = Math.max(st.hl[i] * 0.5, st.pulse[i]);
        if (hl > 0.02) { c.fillStyle = hexA(st.pulse[i] > 0.02 ? (st.pside[i] ? C.sell : C.buy) : C.accent, hl * 0.16); c.fillRect(lx - 4, y - rowH / 2 + 1, lw + 8, rowH - 2); }
        c.font = `600 ${fsz}px ${FONT}`;
        c.fillStyle = a.color; c.fillRect(lx, y - 4, 3, 8);
        c.textAlign = 'left'; c.fillStyle = C.ink; c.fillText(a.sym, lx + 7, y);
        c.fillStyle = side > 0 ? C.buy : side < 0 ? C.sell : C.dim;
        c.fillText(side > 0 ? 'LONG' : side < 0 ? (lw < 260 ? 'SHRT' : 'SHORT') : '—', lx + lw * cols[1], y);
        c.textAlign = 'right'; c.font = `${fsz}px ${FONT}`;
        c.fillStyle = side ? C.ink : C.dim; c.fillText(side ? kUsd(Math.abs(v)) : '—', lx + lw * cols[2], y);
        c.fillStyle = !side ? C.dim : a.upnl >= 0 ? C.buy : C.sell;
        c.fillText(side ? sgnUsd(a.upnl, Math.abs(a.upnl) < 100 ? 2 : 0) : '—', lx + lw * cols[3], y);
        c.fillStyle = C.dim; c.fillText(side ? pxFmt(a.avgPx) : '—', lx + lw, y);
      }
    }
  });
}
