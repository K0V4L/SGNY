/* Panel: Okazje · wartość vs cena (value investing)
   Każdy wiersz to śledzona spółka: kropka = cena jako ułamek wartości godziwej (1,0 = cena równa wartości).
   Zielona strefa = cena co najmniej o próg marginesu bezpieczeństwa poniżej wartości (KUP), czerwona = powyżej progu wyjścia.
   Po prawej (szeroki panel) szczegóły wybranej spółki: wyceny Grahama i DCF, margines, ocena, status. Klik w wiersz lub zakładkę = fokus. */
{
  const SYMS=SYMBOLS;
  let o, sim, tabsEl, tabs={};
  let sym=SYMBOLS[0], rings=[], flash=null;
  const R0=0.3, R1=1.5;                       // zakres osi: cena / wartość godziwa
  const pos={};                                // wygładzona pozycja kropek
  const fmtP=p=>p>=1000?fmt(p,0):p>=100?fmt(p,1):p>=1?fmt(p,2):fmt(p,4);
  const pc=(v,d=0)=>v==null||isNaN(v)?'—':(v*100).toFixed(d)+'%';
  let rowsGeom=[];

  function select(s){
    if(s===sym)return; sym=s;
    for(const k in tabs)tabs[k].classList.toggle('on',k===sym);
  }

  Panels.register('model',{
    init(body,S){
      sim=S; o=UI.canvas(body);
      tabsEl=document.createElement('div');
      tabsEl.style.cssText='position:absolute;left:8px;top:6px;display:flex;gap:3px;z-index:2;max-width:calc(100% - 300px);overflow-x:auto;scrollbar-width:none';
      const st=document.createElement('style');
      st.textContent='.mdTab{font:600 10px ui-monospace,monospace;padding:2px 6px;border-radius:4px;border:1px solid #243047;background:#0b1019cc;color:#6c7a93;cursor:pointer}.mdTab:hover{color:#d7e0ef}.mdTab.on,.mdTab.on:hover{background:#fb923c;border-color:#fb923c;color:#07090f}';
      body.appendChild(st);
      const pick=s=>{if(S.focus===s)S.setFocus(null);else{select(s);S.setFocus(s)}};
      for(const s of SYMS){const b=document.createElement('button');b.className='mdTab';b.textContent=s;
        b.title='Pokaż tę spółkę we wszystkich panelach (ponowny klik: auto)';
        b.onclick=()=>pick(s); tabs[s]=b; tabsEl.appendChild(b)}
      body.appendChild(tabsEl);
      for(const k in tabs){tabs[k].classList.toggle('on',k===sym)}
      o.cv.addEventListener('click',e=>{const r=o.cv.getBoundingClientRect(),y=e.clientY-r.top;
        const g=rowsGeom.find(g=>y>=g.y0&&y<g.y1); if(g)pick(g.sym)});
      o.cv.style.cursor='pointer';
      S.on('focus',f=>{if(f)select(f)});
      S.on('signal',sig=>{
        if(!S.focus)select(sig.sym);
        rings.push({sym:sig.sym,side:sig.side,age:0});
        flash={side:sig.side,age:0};
      });
    },
    frame(now,dt){
      const {ctx,w,h}=o; ctx.clearRect(0,0,w,h);
      const wide=w>=560, colW=wide?Math.min(220,w*0.3):0;
      const L=wide?64:54, R=w-colW-(wide?96:70), T=50, B=h-(wide?22:40);
      if(R-L<60||B-T<30)return;
      const opt=VAL.opt, X=r=>L+(clamp(r,R0,R1)-R0)/(R1-R0)*(R-L);
      const buyR=1-opt.minMargin, sellR=1-opt.sellMargin;
      // strefy i oś
      ctx.fillStyle='rgba(55,226,166,0.10)';ctx.fillRect(X(R0),T-4,X(buyR)-X(R0),B-T+8);
      ctx.fillStyle='rgba(255,93,115,0.08)';ctx.fillRect(X(sellR),T-4,X(R1)-X(sellR),B-T+8);
      ctx.font='10px ui-monospace,monospace';ctx.textBaseline='middle';ctx.textAlign='center';
      for(const r of [0.4,0.6,0.8,1,1.2,1.4]){const x=X(r);ctx.strokeStyle=r===1?C.accent:C.grid;ctx.lineWidth=r===1?1.4:1;
        ctx.setLineDash(r===1?[6,4]:[]);ctx.beginPath();ctx.moveTo(x+.5,T-4);ctx.lineTo(x+.5,B+4);ctx.stroke();ctx.setLineDash([]);
        ctx.fillStyle=r===1?C.accent:C.dim;ctx.fillText(r===1?'wartość':(r*100).toFixed(0)+'%',x,B+12)}
      ctx.textAlign='left';ctx.fillStyle=C.buy;ctx.fillText(`KUP: cena ≤ ${Math.round(buyR*100)}% wartości`,X(R0)+4,T-14);
      ctx.fillStyle=C.sell;ctx.fillText('drożej',X(sellR)+4,T-14);
      // wiersze
      const n=sim.assets.length, rh=(B-T)/n; rowsGeom=[];
      sim.assets.forEach((a,i)=>{
        const y=T+rh*(i+0.5), e=a.val, sel=a.sym===sym; rowsGeom.push({sym:a.sym,y0:T+rh*i,y1:T+rh*(i+1)});
        if(sel){ctx.fillStyle='rgba(251,146,60,0.16)';ctx.fillRect(0,T+rh*i,R+(wide?90:66),rh);ctx.fillStyle='#fb923c';ctx.fillRect(0,T+rh*i,3,rh)}
        ctx.textAlign='left';ctx.fillStyle=a.color;ctx.font=`${sel?700:600} 11px ui-monospace,monospace`;ctx.fillText(a.sym,6,y);
        if(!e||e.none||!(e.fair>0)){ctx.fillStyle=C.dim;ctx.font='10px ui-monospace,monospace';ctx.fillText(e?e.status:'—',L+6,y);return}
        const r=a.price/e.fair; pos[a.sym]=pos[a.sym]==null?r:pos[a.sym]+(r-pos[a.sym])*Math.min(1,dt*6);
        const x=X(pos[a.sym]), col=e.status==='KUP'?C.buy:e.status==='SPRZEDAJ'?C.sell:e.margin>0?C.warn:C.sell;
        // linia od ceny do wartości
        ctx.strokeStyle=col;ctx.globalAlpha=0.5;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(X(1),y);ctx.stroke();ctx.globalAlpha=1;
        // ocena jakości jako pasek pod kropką
        if(e.score!=null){ctx.fillStyle=C.line;ctx.fillRect(X(1)+6,y+4,30,3);ctx.fillStyle=e.score>=opt.minScore?C.buy:e.score>=opt.exitScore?C.warn:C.sell;ctx.fillRect(X(1)+6,y+4,30*e.score/10,3)}
        ctx.fillStyle=col;ctx.shadowColor=col;ctx.shadowBlur=sel?10:4;ctx.beginPath();ctx.arc(x,y,sel?5:4,0,7);ctx.fill();ctx.shadowBlur=0;
        if(a.pos>1e-9||e.held){ctx.strokeStyle=C.accent;ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(x,y,8,0,7);ctx.stroke()}
        for(const g of rings)if(g.sym===a.sym){const k=g.age/1.4;ctx.strokeStyle=g.side==='BUY'?C.buy:C.sell;ctx.globalAlpha=1-k;ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,5+k*26,0,7);ctx.stroke();ctx.globalAlpha=1}
        ctx.textAlign='right';ctx.font='600 10px ui-monospace,monospace';ctx.fillStyle=col;
        ctx.fillText(`${e.margin>=0?'+':''}${pc(e.margin)}`,R+(wide?44:40),y);
        ctx.fillStyle=C.dim;ctx.font='10px ui-monospace,monospace';ctx.fillText(e.score!=null?e.score.toFixed(1):'—',R+(wide?84:66),y);
      });
      ctx.textAlign='right';ctx.fillStyle=C.dim;ctx.font='9px ui-monospace,monospace';ctx.fillText('margines',R+(wide?44:40),T-14);if(wide)ctx.fillText('ocena',R+84,T-14);
      for(const g of rings)g.age+=dt; rings=rings.filter(g=>g.age<1.4);
      // szczegóły wybranej spółki
      const a=sim.asset(sym), e=a&&a.val;
      if(wide&&a){
        const x0=w-colW+4, x1=w-10;
        ctx.strokeStyle=C.line;ctx.beginPath();ctx.moveTo(x0-6.5,10);ctx.lineTo(x0-6.5,h-10);ctx.stroke();
        ctx.textAlign='left';ctx.fillStyle=a.color;ctx.font='600 13px ui-monospace,monospace';ctx.fillText(sym,x0+4,18);
        ctx.fillStyle=C.dim;ctx.font='10px ui-monospace,monospace';ctx.textAlign='right';ctx.fillText(sim.focus?'wybrana (klik = auto)':'auto',x1,18);
        const m=e&&e.methods||{}, has=e&&!e.none;
        const rows=has?[
          ['Cena',fmtUsd(a.price),C.ink],['Wartość godziwa',e.fair?fmtUsd(e.fair):'—',C.accent],
          ['Margines bezp.',pc(e.margin),e.margin>=opt.minMargin?C.buy:e.margin>0?C.warn:C.sell],
          ['Ocena jakości',e.score!=null?e.score+'/10':'—',e.score>=opt.minScore?C.buy:C.warn],
          ['Status',e.status+(e.held?' ●':''),e.status==='KUP'?C.buy:e.status==='SPRZEDAJ'?C.sell:C.ink],
          ['Graham',m.graham?fmtUsd(m.graham):'—',C.dim],['Graham + wzrost',m.grahamGrowth?fmtUsd(m.grahamGrowth):'—',C.dim],['DCF (FCF)',m.dcf?fmtUsd(m.dcf):'—',C.dim],
          ['Od szczytu 52 tyg.',e.drawdown!=null?'−'+pc(e.drawdown):'—',e.drawdown>=0.2?C.warn:C.ink],
        ]:[['Cena',fmtUsd(a.price),C.ink],['Wycena',e?e.status:'—',C.dim]];
        const rh2=Math.min(26,(h-44)/rows.length);
        rows.forEach((r,i)=>{const yy=40+i*rh2;
          ctx.fillStyle='rgba(255,255,255,0.025)';if(i%2===0)ctx.fillRect(x0,yy-rh2/2+2,x1-x0,rh2-4);
          ctx.textAlign='left';ctx.fillStyle=C.dim;ctx.font='10px ui-monospace,monospace';ctx.fillText(r[0],x0+4,yy);
          ctx.textAlign='right';ctx.fillStyle=r[2];ctx.font='600 11px ui-monospace,monospace';ctx.fillText(r[1],x1-2,yy)});
      } else if(a){
        ctx.textAlign='left';ctx.font='10px ui-monospace,monospace';ctx.fillStyle=a.color;
        ctx.fillText(e&&!e.none?`${sym} · wartość ${fmtUsd(e.fair)} · margines ${pc(e.margin)} · ${e.status}`:`${sym} · ${e?e.status:''}`,8,h-14);
      }
      if(flash){flash.age+=dt;const k=1-flash.age/0.9;if(k<=0)flash=null;else{ctx.strokeStyle=flash.side==='BUY'?C.buy:C.sell;ctx.globalAlpha=k*0.7;ctx.lineWidth=2;ctx.strokeRect(1,1,w-2,h-2);ctx.globalAlpha=1}}
    }
  });
}
