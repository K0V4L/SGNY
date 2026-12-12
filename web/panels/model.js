/* Panel: Okazje · model vs cena */
{
  const SYMS=SYMBOLS;
  const N=300, K=1.6;
  let o, sim, tabsEl, tabs={};
  let sym=SYMBOLS[0], lastTickAt=0, fade=1;
  let relLo=-0.004, relHi=0.004; // skala Y względem bieżącej ceny (płynne przejścia)
  let sigma=0, rings=[], flash=null, first=true;
  const FS=new Float64Array(900); // wygładzona linia modelu (średnia ruchoma)
  const fmtP=p=>p>=1000?fmt(p,0):p>=100?fmt(p,1):p>=1?fmt(p,3):fmt(p,4);
  const lerp=(a,b,t)=>a+(b-a)*t;

  function calc(a){ // wygładzony fair + odchylenie std (cena - fair) na widocznym oknie
    const h=a.hist,L=h.length,f=FS,src=a.fairHist,W=6;
    for(let i=L-N-2;i<L;i++){let s=0,n=0;for(let j=Math.max(0,i-W);j<=Math.min(L-1,i+W);j++){s+=src[j];n++}f[i]=s/n}
    let s=0,s2=0;
    for(let i=L-N;i<L;i++){const d=h[i]-f[i];s+=d;s2+=d*d}
    const m=s/N; sigma=Math.sqrt(Math.max(0,s2/N-m*m));
  }
  function select(s){
    if(s===sym)return;
    sym=s; fade=0; calc(sim.asset(sym));
    for(const k in tabs)tabs[k].classList.toggle('on',k===sym);
  }

  Panels.register('model',{
    init(body,S){
      sim=S; o=UI.canvas(body);
      tabsEl=document.createElement('div');
      tabsEl.style.cssText='position:absolute;left:8px;top:6px;display:flex;gap:3px;z-index:2;max-width:calc(100% - 300px);overflow-x:auto;scrollbar-width:none';
      const st=document.createElement('style');
      st.textContent='.mdTab{font:600 10px ui-monospace,monospace;padding:2px 6px;border-radius:4px;border:1px solid #243047;background:#0b1019cc;color:#6c7a93;cursor:pointer}.mdTab.on{color:#07090f}.mdTab:hover{color:#d7e0ef}';
      body.appendChild(st);
      for(const s of SYMS){const b=document.createElement('button');b.className='mdTab';b.textContent=s;
        // klik: wybierz spółkę dla wszystkich paneli; ponowny klik w wybraną wraca do trybu auto
        b.title='Pokaż tę spółkę we wszystkich panelach (ponowny klik: auto)';
        b.onclick=()=>{if(S.focus===s)S.setFocus(null);else{select(s);S.setFocus(s)}};
        tabs[s]=b; tabsEl.appendChild(b)}
      body.appendChild(tabsEl);
      for(const k in tabs){tabs[k].classList.toggle('on',k===sym)}
      calc(S.asset(sym));
      S.on('focus',f=>{if(f)select(f)});
      S.on('tick',()=>{lastTickAt=performance.now();calc(S.asset(sym))});
      S.on('signal',sig=>{
        if(!S.focus)select(sig.sym);
        if(sig.sym===sym){rings.push({id:sig.id,age:0});}
        flash={side:sig.side,sym:sig.sym,age:0};
      });
    },
    frame(now,dt){
      const {ctx,w,h}=o; const a=sim.asset(sym); if(!a)return;
      for(const k in tabs){const on=k===sym;tabs[k].style.background=on?C.asset[k]:'';tabs[k].style.borderColor=on?C.asset[k]:'';
        tabs[k].style.boxShadow=on&&sim.focus?'0 0 0 1px #d7e0ef':''}
      fade=Math.min(1,fade+dt*2.2);
      ctx.clearRect(0,0,w,h);
      const wide=w>=560;
      const colW=wide?Math.min(200,w*0.27):0;
      const L=6, R=w-colW-(wide?62:52), T=30, B=h-(wide?18:50);
      const pw=R-L, ph=B-T; if(pw<40||ph<30)return;
      const H=a.hist, F=FS, len=H.length, p=a.price;
      const frac=clamp((now-lastTickAt)/sim.tickMs,0,1);
      const dx=pw/(N-1);
      // docelowa skala
      let lo=Infinity,hi=-Infinity;
      for(let i=len-N;i<len;i++){const v=H[i],f=F[i];
        if(v<lo)lo=v;if(v>hi)hi=v;if(f-K*sigma<lo)lo=f-K*sigma;if(f+K*sigma>hi)hi=f+K*sigma}
      const pad=(hi-lo)*0.08+p*1e-5;
      const tl=(lo-pad)/p-1, th=(hi+pad)/p-1, kk=first?1:1-Math.exp(-dt*(fade<1?7:3)); first=false;
      relLo=lerp(relLo,tl,kk); relHi=lerp(relHi,th,kk);
      const yLo=p*(1+relLo), yHi=p*(1+relHi);
      const Y=v=>B-(v-yLo)/(yHi-yLo)*ph;
      const X=i=>R-(len-1-i+frac)*dx;
      // siatka + oś
      ctx.font='10px ui-monospace,monospace'; ctx.textBaseline='middle'; ctx.textAlign='left';
      for(let g=0;g<=4;g++){const yy=T+ph*g/4;ctx.strokeStyle=C.grid;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(L,yy+.5);ctx.lineTo(R,yy+.5);ctx.stroke();
        ctx.fillStyle=C.dim;ctx.fillText(fmtP(yHi-(yHi-yLo)*g/4),R+6,yy)}
      ctx.textAlign='center';ctx.fillStyle=C.dim;
      for(const sec of [60,40,20]){const x=R-(sec*5+frac)*dx;if(x>L+14)ctx.fillText('-'+sec+'s',x,B+10)}
      ctx.textAlign='left';
      ctx.save(); ctx.beginPath(); ctx.rect(L,T-4,pw,ph+8); ctx.clip();
      ctx.globalAlpha=fade;
      const i0=len-N-1;
      const path=(arr,off)=>{ctx.beginPath();for(let i=i0;i<len;i++){const x=X(i),y=Y(arr[i]+off*sigma);i===i0?ctx.moveTo(x,y):ctx.lineTo(x,y)}ctx.lineTo(R,Y(arr[len-1]+off*sigma))};
      // pasmo
      ctx.beginPath();
      for(let i=i0;i<len;i++){const x=X(i),y=Y(F[i]+K*sigma);i===i0?ctx.moveTo(x,y):ctx.lineTo(x,y)}
      for(let i=len-1;i>=i0;i--)ctx.lineTo(X(i),Y(F[i]-K*sigma));
      ctx.closePath(); ctx.fillStyle='rgba(143,123,255,0.07)'; ctx.fill();
      // strefy kupna/sprzedaży: obszar między ceną a krawędzią pasma, przycięty do zewnętrza pasma
      const zone=(off,toEdge,col)=>{
        ctx.save(); ctx.beginPath();
        for(let i=i0;i<len;i++){const x=X(i),y=Y(F[i]+off*sigma);i===i0?ctx.moveTo(x,y):ctx.lineTo(x,y)}
        ctx.lineTo(R,toEdge);ctx.lineTo(X(i0),toEdge);ctx.closePath();ctx.clip();
        ctx.beginPath();
        for(let i=i0;i<len;i++){const x=X(i),y=Y(H[i]);i===i0?ctx.moveTo(x,y):ctx.lineTo(x,y)}
        for(let i=len-1;i>=i0;i--)ctx.lineTo(X(i),Y(F[i]+off*sigma));
        ctx.closePath();ctx.fillStyle=col;ctx.fill();ctx.restore();
      };
      zone(-K,B+10,'rgba(55,226,166,0.22)');
      zone(K,T-10,'rgba(255,93,115,0.22)');
      ctx.strokeStyle='rgba(143,123,255,0.35)';ctx.lineWidth=1;ctx.setLineDash([2,3]);
      path(F,K);ctx.stroke();path(F,-K);ctx.stroke();
      // fair
      ctx.setLineDash([6,4]);ctx.strokeStyle=C.accent;ctx.lineWidth=1.4;path(F,0);ctx.stroke();ctx.setLineDash([]);
      // cena
      ctx.strokeStyle=a.color;ctx.lineWidth=1.8;ctx.shadowColor=a.color;ctx.shadowBlur=6;path(H,0);ctx.stroke();ctx.shadowBlur=0;
      // sygnały
      const tNow=sim.t;
      for(const s of sim.signals){
        if(s.sym!==sym)continue;
        const age=(tNow-s.t)/(sim.tickMs/1000); if(age>N)break;
        const x=R-(age+frac)*dx, y=Y(s.price), buy=s.side==='BUY', col=buy?C.buy:C.sell;
        const ty=buy?y+10:y-10, d=buy?-1:1;
        ctx.fillStyle=col;ctx.beginPath();ctx.moveTo(x,ty+d*5);ctx.lineTo(x-5,ty-d*4);ctx.lineTo(x+5,ty-d*4);ctx.closePath();ctx.fill();
        ctx.fillStyle=col;ctx.textAlign='center';ctx.font='600 10px ui-monospace,monospace';
        ctx.fillText((buy?'KUP ':'SPRZ ')+fmt(Math.abs(s.score),2),clamp(x,L+22,R-22),buy?ty+13:ty-13);
        const rg=rings.find(r=>r.id===s.id);
        if(rg){const k=rg.age/1.4;ctx.strokeStyle=col;ctx.globalAlpha=fade*(1-k);ctx.lineWidth=2;
          ctx.beginPath();ctx.arc(x,y,4+k*34,0,7);ctx.stroke();ctx.beginPath();ctx.arc(x,y,2+k*18,0,7);ctx.stroke();ctx.globalAlpha=fade}
      }
      ctx.restore();
      ctx.globalAlpha=1;
      // etykieta bieżącej ceny
      const yp=clamp(Y(p),T,B);
      ctx.fillStyle=a.color;ctx.beginPath();ctx.roundRect?ctx.roundRect(R+2,yp-8,(wide?58:48),16,3):ctx.rect(R+2,yp-8,(wide?58:48),16);ctx.fill();
      ctx.fillStyle='#07090f';ctx.textAlign='left';ctx.font='600 10px ui-monospace,monospace';ctx.fillText(fmtP(p),R+5,yp);
      ctx.beginPath();ctx.arc(R,Y(p),3,0,7);ctx.fill();
      // legenda
      ctx.font='10px ui-monospace,monospace';ctx.textAlign='right';
      if(w>=470){
        ctx.fillStyle=C.dim;ctx.fillText('— cena   ┄ model   ░ ±'+K+'σ',R-4,T-12);
      }
      // dane do tabeli
      const dev=(p/a.fair-1)*100, z=sigma>0?(p-a.fair)/sigma:0;
      const ls=a.lastSignal;
      const rows=[
        ['Odch. od modelu',(dev>=0?'+':'')+fmt(dev,3)+'%',dev<0?C.buy:C.sell],
        ['Odch. w σ',(z>=0?'+':'')+fmt(z,2)+'σ',Math.abs(z)>K?(z<0?C.buy:C.sell):C.ink],
        ['Score',(a.score>=0?'+':'')+fmt(a.score,2),a.score>0.38?C.buy:a.score<-0.38?C.sell:C.ink],
        ['Reżim',a.regime,a.regime==='range'?C.cyan:a.regime==='trend↑'?C.buy:C.sell],
        ['Ost. sygnał',ls?(ls.side==='BUY'?'KUP ':'SPRZ ')+Math.round(tNow-ls.t)+'s':'—',ls?(ls.side==='BUY'?C.buy:C.sell):C.dim],
      ];
      for(const r of rings)r.age+=dt; rings=rings.filter(r=>r.age<1.4);
      if(flash){flash.age+=dt;if(flash.age>0.9)flash=null}
      if(wide){
        const x0=w-colW+4, x1=w-10;
        ctx.strokeStyle=C.line;ctx.beginPath();ctx.moveTo(x0-6.5,10);ctx.lineTo(x0-6.5,h-10);ctx.stroke();
        ctx.textAlign='left';ctx.fillStyle=a.color;ctx.font='600 13px ui-monospace,monospace';ctx.fillText(sym,x0+4,18);
        ctx.fillStyle=C.dim;ctx.font='10px ui-monospace,monospace';ctx.textAlign='right';
        ctx.fillText(sim.focus?' · wybrana (klik = auto)':'auto',x1,18);
        const rh=Math.min(30,(h-44)/rows.length);
        rows.forEach((r,i)=>{const yy=40+i*rh;
          ctx.fillStyle='rgba(255,255,255,0.025)';if(i%2===0)ctx.fillRect(x0,yy-rh/2+2,x1-x0,rh-4);
          ctx.textAlign='left';ctx.fillStyle=C.dim;ctx.font='10px ui-monospace,monospace';ctx.fillText(r[0],x0+4,yy);
          ctx.textAlign='right';ctx.fillStyle=r[2];ctx.font='600 11px ui-monospace,monospace';ctx.fillText(r[1],x1-2,yy)});
      } else {
        const yy=h-22; ctx.font='10px ui-monospace,monospace';
        const items=[[sym,'',a.color],['odch ',rows[0][1],rows[0][2]],['score ',rows[2][1],rows[2][2]],[rows[3][1],'',rows[3][2]]];
        let x=8;ctx.textAlign='left';
        for(const it of items){ctx.fillStyle=it[1]?C.dim:it[2];ctx.fillText(it[0],x,yy);x+=ctx.measureText(it[0]).width;
          if(it[1]){ctx.fillStyle=it[2];ctx.fillText(it[1],x,yy);x+=ctx.measureText(it[1]).width}x+=12}
        ctx.fillStyle=rows[4][2];ctx.fillText('ost. sygnał: '+rows[4][1],8,yy+13);
        ctx.fillStyle=C.dim;ctx.textAlign='right';ctx.fillText(sim.focus?'wybrana':'auto',w-8,yy+13);
      }
      // błysk sygnału (obwódka)
      if(flash){const k=1-flash.age/0.9;ctx.strokeStyle=flash.side==='BUY'?C.buy:C.sell;ctx.globalAlpha=k*0.7;ctx.lineWidth=2;
        ctx.strokeRect(1,1,w-2,h-2);ctx.globalAlpha=1}
    }
  });
}
