/* Panel: Portfel · PnL — licznik PnL (odometr), statystyki, krzywa kapitału z obsunięciem, słupki PnL zamkniętych pozycji */
{
  let G, Sm;
  const MONO = "'JetBrains Mono',ui-monospace,Menlo,monospace";
  const st = {
    pnl: 0, pnlCol: 0,           // wyświetlana wartość licznika i kolor (0..1: sell..buy)
    lo: 0, hi: 1, ddLo: -0.001,  // wygładzone zakresy osi
    lastTickAt: 0,
    floats: [],                  // „+$xx” odpływające w górę
    flash: 0, flashCol: C.buy,   // puls przy nowym sygnale
    lastClosed: 0, barGrow: 1, barMax: 50,
    winR: 0, buyR: 0.5,
  };
  const hex2rgb = h => [parseInt(h.slice(1,3),16), parseInt(h.slice(3,5),16), parseInt(h.slice(5,7),16)];
  const BUY = hex2rgb(C.buy), SELL = hex2rgb(C.sell);
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const mix = (a, b, t) => [0,1,2].map(i => Math.round(a[i] + (b[i]-a[i]) * t));
  const lerp = (a, b, k) => a + (b - a) * k;
  const fmtHold = s => { s = Math.max(0, Math.round(s)); const m = Math.floor(s/60); return m >= 60 ? `${Math.floor(m/60)}h ${m%60}m` : `${m}m ${String(s%60).padStart(2,'0')}s`; };

  // licznik w stylu odometru: każda cyfra przewija się płynnie
  function drawOdometer(ctx, x, y, v, size, col) {
    const neg = v < 0, c = Math.abs(v) * 100;           // w centach (ciągłe)
    const intStr = Math.floor(Math.abs(v)).toString();
    const nInt = Math.max(1, intStr.length);
    // pozycje znaków: znak, $, cyfry całkowite z przecinkami, kropka, 2 cyfry
    ctx.font = `700 ${size}px ${MONO}`;
    const cw = ctx.measureText('0').width;
    const glyphs = [{ch: neg ? '-' : '+'}, {ch: '$'}];
    for (let i = 0; i < nInt; i++) {
      const p = nInt - 1 - i + 2;                          // potęga w centach
      glyphs.push({p});
      if (p > 2 && (p - 2) % 3 === 0) glyphs.push({ch: ','});
    }
    glyphs.push({ch: '.'}, {p: 1}, {p: 0});
    ctx.fillStyle = col; ctx.textBaseline = 'alphabetic';
    let cx = x;
    const lh = size * 1.05;
    for (const g of glyphs) {
      if (g.ch) { ctx.fillText(g.ch, cx, y); }
      else {
        const q = c / Math.pow(10, g.p), d = Math.floor(q) % 10;
        const r = g.p === 0 ? (q - Math.floor(q)) * 10 : (c / Math.pow(10, g.p - 1)) % 10;
        let f = clamp((r - 9.6) / 0.4, 0, 1);  // szybkie przeskoki jak w liczniku mechanicznym
        f = f * f * (3 - 2 * f);
        if (f < 0.002) ctx.fillText(String(d), cx, y);
        else {
          ctx.save(); ctx.beginPath(); ctx.rect(cx - 1, y - size * 0.78, cw + 2, size * 0.84); ctx.clip();
          ctx.fillText(String(d), cx, y - f * lh);
          ctx.fillText(String((d + 1) % 10), cx, y - f * lh + lh);
          ctx.restore();
        }
      }
      cx += cw;
    }
    return cx - x;
  }

  // konto Alpaca (z procesu głównego): gdy jest, panel pokazuje prawdziwy stan konta zamiast portfela symulacji
  let acct = null, acctHist = [], hdrEm = null;
  function onAccount(a) {
    if (!a || a.error || !(a.equity > 0)) { if (!a || !a.error) { acct = null; acctHist = []; } else if (acct) acct.error = a.error; setHdr(); return; }
    if (acct && acct.mode !== a.mode) acctHist = [];
    if (!acctHist.length && a.lastEquity > 0) acctHist.push(a.lastEquity);
    acctHist.push(a.equity); if (acctHist.length > 360) acctHist.shift();
    acct = a; setHdr();
  }
  function setHdr() { if (hdrEm) hdrEm.textContent = acct ? (acct.mode === 'live' ? 'Alpaca · NA ŻYWO' : 'Alpaca · papierowe') : 'sesja'; }

  Panels.register('wallet', {
    init(body, SIM) {
      Sm = SIM;
      hdrEm = body.parentElement && body.parentElement.querySelector('header em');
      if (window.sgData && window.sgData.onAccount) window.sgData.onAccount(onAccount);
      G = UI.canvas(body);
      st.pnl = SIM.equity - SIM.startCapital;
      st.pnlCol = st.pnl >= 0 ? 1 : 0;
      st.lastClosed = SIM.stats.closed;
      st.winR = SIM.stats.closed ? SIM.stats.wins / SIM.stats.closed : 0;
      st.buyR = (SIM.stats.buy + SIM.stats.sell) ? SIM.stats.buy / (SIM.stats.buy + SIM.stats.sell) : 0.5;
      SIM.on('tick', () => { st.lastTickAt = performance.now(); });
      SIM.on('signal', sig => { st.flash = 1; st.flashCol = sig.side === 'BUY' ? C.buy : C.sell; });
      SIM.on('trade', tr => {
        if (tr.closedPnl == null) return;
        st.floats.push({txt: UI.sgnUsd(tr.closedPnl, 2), pos: tr.closedPnl >= 0, sym: tr.sym, age: 0, dx: rnd(-14, 14)});
        if (st.floats.length > 6) st.floats.shift();
      });
    },

    frame(now, dt) {
      const {ctx, w, h} = G, S = Sm;
      const k = 1 - Math.exp(-dt * 6);
      ctx.clearRect(0, 0, w, h);
      const pad = 12, W = w - pad * 2;
      const compact = h < 300;

      // widok: konto Alpaca (kapitał, wynik dnia) albo portfel symulacji (PnL sesji)
      const V = acct ? { equity: acct.equity, start: acct.lastEquity || acct.equity, hist: acctHist, label: (acct.mode === 'live' ? 'ALPACA NA ŻYWO · DZIŚ' : 'ALPACA PAPIEROWE · DZIŚ') }
                     : { equity: S.equity, start: S.startCapital, hist: S.equityHist, label: 'PnL SESJI' };
      // ---------- GÓRA: licznik (konto Alpaca: kapitał; symulacja: PnL) ----------
      const target = acct ? V.equity : S.equity - S.startCapital;
      st.pnl = lerp(st.pnl, target, 1 - Math.exp(-dt * 4));
      if (Math.abs(st.pnl - target) < 0.005) st.pnl = target;
      const dayPnl = V.equity - V.start;
      st.pnlCol = lerp(st.pnlCol, (acct ? dayPnl : st.pnl) >= 0 ? 1 : 0, k);
      const pc = mix(SELL, BUY, st.pnlCol);
      st.flash = Math.max(0, st.flash - dt * 1.6);

      ctx.font = `600 10px ${MONO}`; ctx.fillStyle = C.dim; ctx.textBaseline = 'alphabetic';
      ctx.fillText(V.label, pad, 20);
      const pct = dayPnl / V.start * 100;
      ctx.fillStyle = rgba(pc, 0.9);
      ctx.fillText((acct ? UI.sgnUsd(dayPnl, 2) + ' ' : '') + (pct >= 0 ? '+' : '') + pct.toFixed(acct ? 2 : 3) + '%', pad + ctx.measureText(V.label + '  ').width, 20);

      const big = clamp(Math.min(w / 12, compact ? 26 : 32), 18, 34);
      const by = 22 + big;
      // poświata przy sygnale
      if (st.flash > 0) {
        ctx.save(); ctx.translate(pad + 90, by - big * 0.35); ctx.scale(1, 0.32);
        const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 150);
        g.addColorStop(0, st.flashCol + Math.round(st.flash * 90).toString(16).padStart(2, '0'));
        g.addColorStop(1, st.flashCol + '00');
        ctx.fillStyle = g; ctx.fillRect(-160, -160, 320, 320); ctx.restore();
      }
      const tw = acct ? (ctx.font = `700 ${big}px ${MONO}`, ctx.fillStyle = C.ink, ctx.fillText(UI.fmtUsd(st.pnl, 2), pad, by), 0)
                      : drawOdometer(ctx, pad, by, st.pnl, big, rgba(pc, 1));

      // odpływające „+$xx”
      for (let i = st.floats.length - 1; i >= 0; i--) {
        const f = st.floats[i]; f.age += dt;
        if (f.age > 2.2) { st.floats.splice(i, 1); continue; }
        const a = f.age < 0.15 ? f.age / 0.15 : 1 - Math.pow((f.age - 0.15) / 2.05, 1.6);
        const fy = by - 4 - f.age * 16;
        ctx.globalAlpha = clamp(a, 0, 1);
        ctx.textAlign = 'right';
        ctx.font = `700 13px ${MONO}`; ctx.fillStyle = f.pos ? C.buy : C.sell;
        const fx = w - pad - (f.dx + 14) * 0.5;
        ctx.fillText(f.txt, fx, fy);
        const fw = ctx.measureText(f.txt).width;
        ctx.font = `10px ${MONO}`; ctx.fillStyle = C.dim;
        ctx.fillText(f.sym, fx - fw - 6, fy);
        ctx.textAlign = 'left';
        ctx.globalAlpha = 1;
      }

      // ---------- statystyki ----------
      const sx = S.stats;
      st.winR = lerp(st.winR, sx.closed ? sx.wins / sx.closed : 0, k);
      const bs = sx.buy + sx.sell;
      st.buyR = lerp(st.buyR, bs ? sx.buy / bs : 0.5, k);
      const cells = acct ? [
        ['GOTÓWKA', UI.fmtUsd(acct.cash, 0), C.ink],
        ['SIŁA NABYW.', UI.fmtUsd(acct.buyingPower, 0), C.ink],
        ['POZYCJE', String(acct.positions || 0), C.ink],
        ['PORTFEL VALUE', `${Object.keys(VAL.held).length} spółek${VAL.auto ? ' · auto' : ''}`, VAL.auto ? C.buy : C.ink],
        ['STAN', acct.error ? 'błąd: ' + acct.error.slice(0, 18) : new Date(acct.t).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' }), acct.error ? C.sell : C.dim],
      ] : [
        ['KAPITAŁ', UI.fmtUsd(S.equity, 0), C.ink],
        ['ZREALIZ.', UI.sgnUsd(S.realized, 2), S.realized >= 0 ? C.buy : C.sell],
        ['SKUTECZN.', (st.winR * 100).toFixed(1) + '%', C.ink],
        ['TRANSAKCJE', String(sx.trades), C.ink],
        ['OKAZJE VALUE', `${S.assets.filter(a => a.val && a.val.status === 'KUP').length} z ${S.assets.length}`, C.buy],
      ];
      let y0 = by + 14;
      const cols = 3, cwid = W / cols, rowH = 30;
      const shown = compact ? 3 : 5;
      for (let i = 0; i < shown; i++) {
        const cx = pad + (i % cols) * cwid, cy = y0 + Math.floor(i / cols) * rowH;
        ctx.font = `10px ${MONO}`; ctx.fillStyle = C.dim; ctx.fillText(cells[i][0], cx, cy + 10);
        ctx.font = `600 ${w < 340 ? 11 : 12}px ${MONO}`; ctx.fillStyle = cells[i][2]; ctx.fillText(cells[i][1], cx, cy + 25);
        if (i === 2 && !acct) { // mini pasek skuteczności
          ctx.fillStyle = C.grid; ctx.fillRect(cx, cy + 28, cwid - 12, 2);
          ctx.fillStyle = C.cyan; ctx.fillRect(cx, cy + 28, (cwid - 12) * st.winR, 2);
        }
      }
      // KUP / SPRZEDAJ
      {
        const i = 5, cx = compact ? pad : pad + (i % cols) * cwid, cy = compact ? y0 + rowH + 2 : y0 + rowH;
        const bw = compact ? W : cwid - 6;
        ctx.font = `10px ${MONO}`; ctx.fillStyle = C.dim;
        ctx.fillText('KUP/SPRZ', cx, cy + 10);
        ctx.font = `600 11px ${MONO}`;
        ctx.fillStyle = C.buy; ctx.fillText(String(sx.buy), cx + (compact ? 70 : 0), cy + (compact ? 10 : 22));
        ctx.textAlign = 'right'; ctx.fillStyle = C.sell; ctx.fillText(String(sx.sell), cx + bw, cy + (compact ? 10 : 22)); ctx.textAlign = 'left';
        const yb = cy + (compact ? 15 : 26), bx = compact ? cx : cx;
        const split = bw * st.buyR;
        ctx.fillStyle = C.buy; ctx.fillRect(bx, yb, Math.max(0, split - 1), 3);
        ctx.fillStyle = C.sell; ctx.fillRect(bx + split + 1, yb, Math.max(0, bw - split - 1), 3);
        ctx.fillStyle = '#fff'; ctx.fillRect(bx + split - 0.5, yb - 2, 1, 7);
      }
      y0 += compact ? rowH + 26 : rowH * 2 + 10;

      // ---------- ŚRODEK: krzywa kapitału ----------
      const noBars = compact || !!acct; // słupki zamkniętych pozycji są z symulacji — przy koncie Alpaca ich nie pokazujemy
      const barsH = noBars ? 0 : clamp((h - y0) * 0.26, 44, 80);
      const ddH = compact ? 16 : 24;
      const eqTop = y0 + 4, eqBot = h - (noBars ? 4 : barsH + 14) - ddH - 6 - 14;
      const eqH = Math.max(30, eqBot - eqTop);
      const E = V.hist, n = Math.min(E.length, 360), off = E.length - n;
      // zakres
      let mn = Infinity, mx = -Infinity;
      for (let i = off; i < E.length; i++) { const v = E[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
      const padV = Math.max((mx - mn) * 0.12, V.start * 0.0004);
      if (!st.init) { st.lo = mn - padV; st.hi = mx + padV; st.init = true; }
      st.lo = lerp(st.lo, mn - padV, k); st.hi = lerp(st.hi, mx + padV, k);
      const Y = v => eqTop + (1 - (v - st.lo) / (st.hi - st.lo)) * eqH;
      const frac = acct ? 1 : clamp((now - st.lastTickAt) / S.tickMs, 0, 1);
      const x1 = pad + W, dx = W / Math.max(1, n - 2);
      const X = i => x1 + (1 - frac) * dx - (E.length - 1 - i) * dx;

      // siatka
      ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
      for (let g = 0; g <= 3; g++) { const gy = Math.round(eqTop + eqH * g / 3) + 0.5; ctx.beginPath(); ctx.moveTo(pad, gy); ctx.lineTo(x1, gy); ctx.stroke(); }
      // linia kapitału startowego
      if (V.start > st.lo && V.start < st.hi) {
        const ys = Y(V.start);
        ctx.setLineDash([2, 4]); ctx.strokeStyle = C.dim; ctx.beginPath(); ctx.moveTo(pad, ys); ctx.lineTo(x1, ys); ctx.stroke(); ctx.setLineDash([]);
        ctx.font = `10px ${MONO}`; ctx.fillStyle = C.dim; ctx.fillText('start', pad + 2, ys - 3);
      }

      ctx.save();
      ctx.beginPath(); ctx.rect(pad, eqTop - 6, W, eqH + ddH + 20); ctx.clip();
      // wypełnienie
      const up = target >= 0;
      const lc = up ? C.buy : C.sell;
      const gr = ctx.createLinearGradient(0, eqTop, 0, eqTop + eqH);
      gr.addColorStop(0, lc + '55'); gr.addColorStop(1, lc + '00');
      ctx.beginPath(); ctx.moveTo(X(off), eqTop + eqH);
      for (let i = off; i < E.length; i++) ctx.lineTo(X(i), Y(E[i]));
      ctx.lineTo(X(E.length - 1), eqTop + eqH); ctx.closePath();
      ctx.fillStyle = gr; ctx.fill();
      // linia
      ctx.beginPath();
      for (let i = off; i < E.length; i++) { const px = X(i), py = Y(E[i]); i === off ? ctx.moveTo(px, py) : ctx.lineTo(px, py); }
      ctx.strokeStyle = lc + '33'; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.stroke(); ctx.strokeStyle = lc; ctx.lineWidth = 1.6; ctx.stroke();
      // szczyt (high-water mark) + obsunięcie
      let peak = -Infinity, maxDD = 0, curDD = 0;
      ctx.beginPath();
      for (let i = off; i < E.length; i++) { if (E[i] > peak) peak = E[i]; const px = X(i), py = Y(peak); i === off ? ctx.moveTo(px, py) : ctx.lineTo(px, py); }
      ctx.strokeStyle = C.warn + 'aa'; ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]);
      // mini-pasek drawdown
      const ddTop = eqTop + eqH + 6;
      peak = -Infinity;
      let ddMin = 0;
      for (let i = off; i < E.length; i++) { if (E[i] > peak) peak = E[i]; const d = (E[i] - peak) / peak; if (d < ddMin) ddMin = d; }
      st.ddLo = lerp(st.ddLo, Math.min(-0.0005, ddMin * 1.1), k);
      ctx.beginPath(); ctx.moveTo(X(off), ddTop);
      peak = -Infinity;
      for (let i = off; i < E.length; i++) {
        if (E[i] > peak) peak = E[i];
        const d = (E[i] - peak) / peak; curDD = d; if (d < maxDD) maxDD = d;
        ctx.lineTo(X(i), ddTop + clamp(d / st.ddLo, 0, 1) * ddH);
      }
      ctx.lineTo(X(E.length - 1), ddTop); ctx.closePath();
      const dg = ctx.createLinearGradient(0, ddTop, 0, ddTop + ddH);
      dg.addColorStop(0, C.sell + '30'); dg.addColorStop(1, C.sell + 'aa');
      ctx.fillStyle = dg; ctx.fill();
      ctx.restore();
      ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(pad, ddTop + 0.5); ctx.lineTo(x1, ddTop + 0.5); ctx.stroke();
      ctx.font = `10px ${MONO}`; ctx.fillStyle = C.dim;
      ctx.fillText('OBSUNIĘCIE', pad, ddTop + ddH + 11);
      ctx.textAlign = 'right';
      ctx.fillStyle = C.sell;
      ctx.fillText(`${(curDD * 100).toFixed(2)}%  maks ${(maxDD * 100).toFixed(2)}%`, x1, ddTop + ddH + 11);
      ctx.textAlign = 'left';

      // punkt „teraz” — pulsuje
      const nowV = E.length > 1 ? lerp(E[E.length - 2], E[E.length - 1], frac) : E[0];
      const ny = Y(nowV), ph = (now / 1000) % 1.4 / 1.4;
      ctx.beginPath(); ctx.arc(x1 - 1, ny, 3 + ph * 10, 0, Math.PI * 2);
      ctx.strokeStyle = lc + Math.round((1 - ph) * 200).toString(16).padStart(2, '0'); ctx.lineWidth = 1.5; ctx.stroke();
      ctx.beginPath(); ctx.arc(x1 - 1, ny, 3.2, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.beginPath(); ctx.arc(x1 - 1, ny, 2, 0, Math.PI * 2); ctx.fillStyle = lc; ctx.fill();
      // etykieta kapitału przy punkcie
      ctx.font = `600 10px ${MONO}`;
      const lbl = UI.fmtUsd(nowV, 0), lw = ctx.measureText(lbl).width + 8;
      const ly = clamp(ny - 18, eqTop, eqTop + eqH - 14);
      ctx.fillStyle = '#0a0e17e6'; ctx.fillRect(x1 - lw - 10, ly, lw, 14);
      ctx.strokeStyle = lc + '88'; ctx.lineWidth = 1; ctx.strokeRect(x1 - lw - 10 + 0.5, ly + 0.5, lw - 1, 13);
      ctx.fillStyle = C.ink; ctx.fillText(lbl, x1 - lw - 6, ly + 10.5);
      ctx.font = `10px ${MONO}`; ctx.fillStyle = C.dim;
      ctx.fillText('KRZYWA KAPITAŁU', pad + 2, eqTop + 11);
      ctx.fillStyle = C.warn + 'cc'; ctx.textAlign = 'right'; ctx.fillText('- - szczyt', x1 - 4, eqTop + 11 + (ly < eqTop + 16 ? 14 : 0)); ctx.textAlign = 'left';

      // ---------- DÓŁ: słupki PnL ostatnich zamknięć ----------
      if (!noBars) {
        if (sx.closed !== st.lastClosed) { st.lastClosed = sx.closed; st.barGrow = 0; }
        st.barGrow = Math.min(1, st.barGrow + dt * 2.5);
        const P = S.pnlHist, m = Math.min(40, P.length), po = P.length - m;
        let am = 1; for (let i = po; i < P.length; i++) am = Math.max(am, Math.abs(P[i]));
        st.barMax = lerp(st.barMax, am, k);
        const top = h - barsH + 2, mid = top + barsH / 2 + 4;
        ctx.font = `10px ${MONO}`; ctx.fillStyle = C.dim;
        ctx.fillText(`PnL OSTATNICH ${m} ZAMKNIĘĆ`, pad, top + 2);
        let sum = 0; for (let i = po; i < P.length; i++) sum += P[i];
        ctx.textAlign = 'right'; ctx.fillStyle = sum >= 0 ? C.buy : C.sell;
        ctx.fillText('Σ ' + UI.sgnUsd(sum, 0), x1, top + 2); ctx.textAlign = 'left';
        const half = barsH / 2 - 9, bw = W / 40;
        ctx.strokeStyle = C.line; ctx.beginPath(); ctx.moveTo(pad, mid + 0.5); ctx.lineTo(x1, mid + 0.5); ctx.stroke();
        for (let j = 0; j < m; j++) {
          const v = P[po + j], last = j === m - 1;
          const e = last ? 1 - Math.pow(1 - st.barGrow, 3) : 1;
          const bh = clamp(Math.abs(v) / st.barMax, 0, 1) * half * e;
          const bx = pad + (40 - m + j) * bw + 1;
          ctx.fillStyle = v >= 0 ? C.buy : C.sell;
          ctx.globalAlpha = last ? 1 : 0.45 + 0.5 * (j / m);
          if (v >= 0) ctx.fillRect(bx, mid - bh, Math.max(1, bw - 2), bh); else ctx.fillRect(bx, mid + 1, Math.max(1, bw - 2), bh);
          if (last && st.barGrow < 1) {
            ctx.globalAlpha = 1 - st.barGrow; ctx.fillStyle = '#fff';
            ctx.fillRect(bx - 1, v >= 0 ? mid - bh - 1 : mid + 1, bw, bh + 1);
          }
          ctx.globalAlpha = 1;
        }
      }
    }
  });
}
