/* Panel: Sygnały i transakcje na żywo — lista HTML z animowanymi wejściami, przewijana w górę i w dół */
{
  const MAX = 200;   // tyle, ile trzyma historia sygnałów (core.js); starsze przewija się kółkiem/gładzikiem
  const css = `
.fd-root{position:absolute;inset:0;display:flex;flex-direction:column;container-type:inline-size;font:11px/1.35 var(--mono,monospace);color:var(--ink,#d7e0ef)}
.fd-head,.fd-row{display:grid;grid-template-columns:82px 60px 82px 70px minmax(0,1fr) 158px 56px;grid-template-areas:"side sym px conf why tr tm";gap:0 10px;align-items:center;padding:0 12px}
.fd-head{flex:none;height:24px;color:var(--dim,#6c7a93);font-size:10px;letter-spacing:.04em;border-bottom:1px solid var(--line,#1c2537);text-transform:uppercase}
.fd-list{flex:1;min-height:0;position:relative;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;overflow-anchor:none;scrollbar-width:thin;scrollbar-color:#2a3550 transparent}
.fd-list::-webkit-scrollbar{width:6px}.fd-list::-webkit-scrollbar-thumb{background:#2a3550;border-radius:3px}.fd-list::-webkit-scrollbar-thumb:hover{background:#3a4870}.fd-list::-webkit-scrollbar-track{background:transparent}
.fd-row{position:relative;min-height:31px;padding-top:4px;padding-bottom:4px;border-bottom:1px solid #141b29;overflow:hidden;max-height:90px;
  transition:transform .55s cubic-bezier(.2,.9,.25,1.15),opacity .45s ease,max-height .5s ease,padding .5s ease}
.fd-row.fd-in{transform:translateY(-26px);opacity:0;max-height:0;padding-top:0;padding-bottom:0}
.fd-row.fd-out{opacity:0;max-height:0;padding-top:0;padding-bottom:0;transform:translateY(10px)}
.fd-row:before{content:"";position:absolute;left:0;top:0;bottom:0;width:2px;background:var(--fd-c);opacity:.8}
.fd-row.fd-old{opacity:.62}
.fd-row.fd-flash{animation:fd-flash 1.8s ease-out}
@keyframes fd-flash{0%{background:var(--fd-bg)}100%{background:transparent}}
.fd-side{grid-area:side}.fd-sym{grid-area:sym}.fd-px{grid-area:px}.fd-conf{grid-area:conf}.fd-why{grid-area:why}.fd-tr{grid-area:tr}.fd-tm{grid-area:tm}
.fd-pill{display:inline-block;padding:2px 7px;border-radius:999px;font-weight:700;font-size:10px;letter-spacing:.04em;white-space:nowrap}
.fd-pill.b{background:#37e2a622;color:var(--buy,#37e2a6);box-shadow:inset 0 0 0 1px #37e2a666}
.fd-pill.s{background:#ff5d7322;color:var(--sell,#ff5d73);box-shadow:inset 0 0 0 1px #ff5d7366}
.fd-sym{display:flex;align-items:center;gap:6px;font-weight:600;white-space:nowrap}
.fd-dot{width:7px;height:7px;border-radius:50%;flex:none;box-shadow:0 0 6px currentColor}
.fd-px{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.fd-conf{display:flex;align-items:center;gap:5px;white-space:nowrap}
.fd-bar{flex:1;height:4px;border-radius:2px;background:#1a2130;overflow:hidden;min-width:22px}
.fd-bar i{display:block;height:100%;border-radius:2px;transition:width .9s cubic-bezier(.2,.8,.2,1) .15s}
.fd-cv{color:var(--dim,#6c7a93);font-size:10px;width:26px;text-align:right}
.fd-why{display:flex;gap:4px;overflow:hidden;white-space:nowrap;mask-image:linear-gradient(90deg,#000 88%,transparent)}
.fd-r{padding:1px 5px;border-radius:4px;background:#141b2a;color:#aab6cc;font-size:10px;flex:none}
.fd-r b{font-weight:600}.fd-r b.p{color:var(--buy,#37e2a6)}.fd-r b.n{color:var(--sell,#ff5d73)}
.fd-tr{display:flex;align-items:center;gap:6px;white-space:nowrap;font-variant-numeric:tabular-nums}
.fd-tr .fd-n{color:var(--ink,#d7e0ef)}
.fd-st{font-size:9.5px;padding:1px 5px;border-radius:3px;letter-spacing:.03em;font-weight:600}
.fd-st.o{color:var(--cyan,#4cc9f0);background:#4cc9f018;box-shadow:inset 0 0 0 1px #4cc9f044}
.fd-st.c{color:#c9d2e3;background:#ffffff10;box-shadow:inset 0 0 0 1px #ffffff22}
.fd-pnl.p{color:var(--buy,#37e2a6)}.fd-pnl.n{color:var(--sell,#ff5d73)}
.fd-wait{color:var(--dim,#6c7a93)}
.fd-tr.fd-pop{animation:fd-pop .7s ease-out}
@keyframes fd-pop{0%{opacity:0;transform:translateX(8px)}100%{opacity:1;transform:none}}
.fd-tm{color:var(--dim,#6c7a93);text-align:right;font-size:10px;font-variant-numeric:tabular-nums}
.fd-empty{padding:14px 12px;color:var(--dim,#6c7a93)}
@container (max-width:700px){
  .fd-head,.fd-row{grid-template-columns:78px 62px 86px 64px minmax(0,1fr) 60px;grid-template-areas:"side sym px conf why tm" "side sym px conf tr tm"}
  .fd-why{mask-image:none}
  .fd-head .fd-h-tr{display:none}
}
@container (max-width:520px){
  .fd-head{display:none}
  .fd-row{grid-template-columns:auto auto minmax(0,1fr) auto;grid-template-areas:"side sym px tm" "conf conf why why" "tr tr tr tr";gap:4px 8px;padding-top:6px;padding-bottom:6px;max-height:120px}
  .fd-px{text-align:left}
  .fd-conf{width:100%;align-self:start;padding-top:3px}
  .fd-why{flex-wrap:wrap;white-space:normal}
}`;

  let list, empty, Sm;
  const rows = new Map();        // signalId -> {el, tr}
  const openBySym = {};          // sym -> signalId otwierającego wiersza
  const pxf = p => UI.fmt(p, p < 10 ? 4 : 2);
  const esc = s => String(s).replace(/[&<>]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));

  function tradeHTML(tr) {
    const st = tr.status === 'ZAMKNIĘTA'
      ? `<span class="fd-st c">ZAMKNIĘTA</span><span class="fd-pnl ${tr.closedPnl >= 0 ? 'p' : 'n'}">${UI.sgnUsd(tr.closedPnl, 2)}</span>`
      : `<span class="fd-st o">OTWARTA</span>`;
    return `<span class="fd-n">${UI.fmtUsd(tr.notional, 0)}</span>${st}`;
  }

  function makeRow(sig, animate) {
    const buy = sig.side === 'BUY', col = buy ? C.buy : C.sell;
    const el = document.createElement('div');
    el.className = 'fd-row' + (animate ? ' fd-in' : '');
    el.style.setProperty('--fd-c', col);
    el.style.setProperty('--fd-bg', col + '40');
    const reasons = (sig.why ? `<span class="fd-r"><b class="${buy ? 'p' : 'n'}">${esc(sig.why)}</b></span>` : '') + sig.reasons.slice(0, sig.why ? 2 : 3).map(r => {
      const v = r.value; return `<span class="fd-r">${esc(r.name)} <b class="${v >= 0 ? 'p' : 'n'}">${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}</b></span>`;
    }).join('');
    const ac = C.asset[sig.sym] || C.accent;
    el.innerHTML =
      `<div class="fd-side"><span class="fd-pill ${buy ? 'b' : 's'}">${buy ? '▲ KUP' : '▼ SPRZEDAJ'}</span></div>` +
      `<div class="fd-sym"><span class="fd-dot" style="background:${ac};color:${ac}"></span>${esc(sig.sym)}</div>` +
      `<div class="fd-px">${pxf(sig.price)}</div>` +
      `<div class="fd-conf"><span class="fd-bar"><i style="width:${animate ? 0 : sig.conf * 100}%;background:${col}"></i></span><span class="fd-cv">${Math.round(sig.conf * 100)}%</span></div>` +
      `<div class="fd-why">${reasons}</div>` +
      `<div class="fd-tr"><span class="fd-wait">— brak transakcji</span></div>` +
      `<div class="fd-tm">${UI.time(sig.time)}</div>`;
    return el;
  }

  function trim() {
    const live = [...list.children].filter(e => e.classList.contains('fd-row') && !e.classList.contains('fd-out'));
    for (let i = MAX; i < live.length; i++) {
      const el = live[i];
      el.classList.add('fd-out');
      setTimeout(() => el.remove(), 520);
      for (const [id, r] of rows) if (r.el === el) rows.delete(id);
    }
  }

  function addSignal(sig, animate = true) {
    if (rows.has(sig.id)) return;
    if (empty) { empty.remove(); empty = null; }
    // użytkownik przewinął niżej: nowy wiersz na górze nie może przesuwać tego, co czyta
    const keep = list.scrollTop > 4, h0 = list.scrollHeight;
    const el = makeRow(sig, animate && !keep);
    list.prepend(el);
    if (keep) list.scrollTop += list.scrollHeight - h0;
    rows.set(sig.id, {el, sym: sig.sym});
    if (animate && !keep) {
      void el.offsetHeight; // wymuś layout, potem uruchom przejście
      requestAnimationFrame(() => {
        el.classList.remove('fd-in'); el.classList.add('fd-flash');
        const bar = el.querySelector('.fd-bar i'); bar.style.width = (sig.conf * 100) + '%';
      });
      setTimeout(() => el.classList.remove('fd-flash'), 1900);
    }
    trim();
  }

  function addTrade(tr, animate = true) {
    const r = rows.get(tr.signalId);
    if (!r) return;
    // pozycja zamknięta tą transakcją: oznacz wiersz, który ją otworzył
    if (tr.closedPnl != null && openBySym[tr.sym] && openBySym[tr.sym] !== tr.signalId) {
      const prev = rows.get(openBySym[tr.sym]);
      if (prev) {
        const st = prev.el.querySelector('.fd-st.o');
        if (st) { st.className = 'fd-st c'; st.textContent = 'ZAMKNIĘTA'; }
        prev.el.classList.add('fd-old');
      }
    }
    openBySym[tr.sym] = tr.signalId;
    const box = r.el.querySelector('.fd-tr');
    box.innerHTML = tradeHTML(tr);
    if (animate) { box.classList.remove('fd-pop'); void box.offsetWidth; box.classList.add('fd-pop'); }
  }

  Panels.register('feed', {
    init(body, SIM) {
      Sm = SIM;
      if (!document.getElementById('fd-style')) {
        const s = document.createElement('style'); s.id = 'fd-style'; s.textContent = css; document.head.appendChild(s);
      }
      const root = document.createElement('div'); root.className = 'fd-root';
      root.innerHTML = `<div class="fd-head"><span class="fd-h-side" style="grid-area:side">Sygnał</span><span style="grid-area:sym">Aktywo</span><span style="grid-area:px;text-align:right">Cena</span><span style="grid-area:conf">Pewność</span><span style="grid-area:why">Powody</span><span class="fd-h-tr" style="grid-area:tr">Transakcja</span><span style="grid-area:tm;text-align:right">Czas</span></div><div class="fd-list"></div>`;
      body.appendChild(root);
      list = root.querySelector('.fd-list');
      // start: kilka ostatnich sygnałów z historii (od najstarszego, by najnowszy był na górze)
      const seed = SIM.signals.slice(0, MAX).reverse();
      for (const sig of seed) addSignal(sig, false);
      for (const tr of SIM.trades.slice(0, MAX).reverse()) addTrade(tr, false);
      if (!seed.length) {
        empty = document.createElement('div'); empty.className = 'fd-empty';
        empty.textContent = 'oczekiwanie na pierwszy sygnał…'; list.appendChild(empty);
      }
      SIM.on('signal', sig => addSignal(sig, true));
      SIM.on('trade', tr => addTrade(tr, true));
    },
    frame() {}
  });
}
