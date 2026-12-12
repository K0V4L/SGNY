/* Panel: Profil ceny · czas przy cenie (wybrana spółka, w trybie auto pierwsza z listy) */
{
  let SYM=SYMBOLS[0]; const NB=18, TAPE=5, TR=11;
  let o, sim, a, bw=1, center=0, centerDisp=0;
  const disp=new Map(); // indeks koszyka -> wyświetlana wartość
  const agg=new Map(), seed=new Map(); // seed: lokalny profil z historii startowej (SIM.profile startuje pusty)
  let first=true, maxDisp=1, tape=[], prevPx=0, tickCol=C.ink, tickAge=9, priceDisp=0, flash=null, tapeOff=0;
  const fmtP=p=>fmt(p,p>=1000?1:p>=1?3:5);

  function nice(x){const e=Math.pow(10,Math.floor(Math.log10(x))),m=x/e;return (m<1.5?1:m<3.5?2.5:m<7.5?5:10)*e}
  function aggregate(){
    agg.clear(); for(const [i,v] of seed)agg.set(i,v);
    for(const [k,v] of a.profile){const i=Math.floor(parseFloat(k)/bw);agg.set(i,(agg.get(i)||0)+v)}
  }

  function setup(sym){
    SYM=sym; a=sim.asset(SYM); seed.clear(); disp.clear(); tape=[]; first=true; flash=null;
      let lo=Infinity,hi=-Infinity; for(let i=a.hist.length-400;i<a.hist.length;i++){lo=Math.min(lo,a.hist[i]);hi=Math.max(hi,a.hist[i])}
      bw=nice(Math.max((hi-lo)/16,a.price*0.0003));
      // profil startowy z historii (jeśli symulator jeszcze go nie wypełnił)
      for(let i=a.hist.length-500;i<a.hist.length;i++){const b=Math.floor(a.hist[i]/bw);seed.set(b,(seed.get(b)||0)+a.volHist[i]*0.6)}
      center=centerDisp=Math.floor(a.price/bw); prevPx=priceDisp=a.price;
      for(let i=a.hist.length-TAPE;i<a.hist.length;i++)tape.unshift({p:a.hist[i],d:a.hist[i]-a.hist[i-1],tm:new Date(Date.now()-(a.hist.length-1-i)*200)});
      aggregate();
  }

  Panels.register('profile',{
    init(body,S){
      sim=S; o=UI.canvas(body); setup(SYM);
      S.on('focus',f=>{const n=f||SYMBOLS[0]; if(n!==SYM)setup(n)});
      S.on('tick',()=>{
        const p=a.price,d=p-prevPx;
        tickCol=d>0?C.buy:d<0?C.sell:C.ink; tickAge=0; prevPx=p;
        tape.unshift({p,d,tm:new Date()}); if(tape.length>TAPE+2)tape.pop(); tapeOff=1;
        center=Math.floor(p/bw); aggregate();
      });
      S.on('signal',sig=>{if(sig.sym===SYM)flash={side:sig.side,age:0,big:true};else if(!flash)flash={side:sig.side,age:0,big:false}});
    },
    frame(now,dt){
      const {ctx,w,h}=o; ctx.clearRect(0,0,w,h);
      const k=first?1:1-Math.exp(-dt*6);
      centerDisp+=(center-centerDisp)*(1-Math.exp(-dt*5));
      priceDisp+=(a.price-priceDisp)*(1-Math.exp(-dt*12));
      tickAge+=dt; tapeOff=Math.max(0,tapeOff-dt*5);
      ctx.textBaseline='middle';
      // nagłówek: cena
      const p=a.price, chg=(p/a.hist[a.hist.length-300]-1)*100;
      ctx.textAlign='left';ctx.font='600 11px ui-monospace,monospace';ctx.fillStyle=a.color;ctx.fillText(SYM+'/USD',10,14);
      const pc=tickAge<0.6?tickCol:C.ink;
      ctx.font='700 22px ui-monospace,monospace';ctx.fillStyle=pc;
      if(tickAge<0.6){ctx.shadowColor=tickCol;ctx.shadowBlur=12*(1-tickAge/0.6)}
      ctx.fillText(fmtP(priceDisp),10,31);ctx.shadowBlur=0;
      const pw=ctx.measureText(fmtP(priceDisp)).width;
      ctx.font='600 12px ui-monospace,monospace';ctx.fillStyle=tickCol;ctx.fillText(tickCol===C.buy?'▲':tickCol===C.sell?'▼':'•',16+pw,31);
      ctx.textAlign='right';ctx.font='10px ui-monospace,monospace';ctx.fillStyle=chg>=0?C.buy:C.sell;
      ctx.fillText((chg>=0?'+':'')+fmt(chg,2)+'% / 60s',w-10,14);
      ctx.fillStyle=C.dim;ctx.fillText('koszyk '+fmt(bw,bw<1?3:0),w-10,29);
      // słupki
      const tapeH=TAPE*TR+6, T=48, B=h-tapeH-6, rows=NB, rh=(B-T)/rows;
      const LBL=62, X0=10+LBL, X1=w-10;
      let poc=null,pv=-1; for(const [i,v] of agg)if(v>pv){pv=v;poc=i}
      let mx=0;
      ctx.save();ctx.beginPath();ctx.rect(0,T,w,B-T);ctx.clip();
      const midY=(T+B)/2, c0=Math.round(centerDisp), hr=Math.ceil(rows/2)+1;
      for(let idx=c0+hr;idx>=c0-hr;idx--){
        const target=agg.get(idx)||0;
        let v=disp.get(idx); if(v===undefined)v=0; v+=(target-v)*k; disp.set(idx,v);
        if(v>mx)mx=v;
        const y=midY-(idx-centerDisp)*rh; // ciągłe przesunięcie
        const bwid=(X1-X0)*v/maxDisp;
        const cur=idx===center, isPoc=idx===poc;
        const col=cur?a.color:isPoc?C.accent:'#2c3a55';
        if(cur){ctx.fillStyle='rgba(247,169,59,0.08)';ctx.fillRect(0,y-rh/2,w,rh)}
        ctx.fillStyle=col;ctx.globalAlpha=cur?0.95:isPoc?0.85:0.75;
        ctx.fillRect(X0,y-rh/2+1,Math.max(1,bwid),Math.max(1,rh-2));ctx.globalAlpha=1;
        const near=rh<11&&(Math.abs(idx-center)===1||Math.abs(idx-poc)===1);
        const showLbl=cur||isPoc||!near&&(((idx%(rh>=7.5?2:3))+3)%(rh>=7.5?2:3)===0)||rh>=11;
        if(showLbl&&y>T+5&&y<B-5){ctx.textAlign='right';ctx.font=(cur||isPoc?'600 ':'')+'10px ui-monospace,monospace';
          ctx.fillStyle=cur?a.color:isPoc?C.accent:C.dim;ctx.fillText(fmt(idx*bw,bw<1?3:0),X0-6,y)}
        if(isPoc&&bwid>30){ctx.textAlign='left';ctx.font='600 10px ui-monospace,monospace';ctx.fillStyle=C.accent;
          ctx.fillText('POC',Math.min(X0+bwid+4,X1-24),y)}
        if(cur){ctx.textAlign='left';ctx.font='600 10px ui-monospace,monospace';ctx.fillStyle=a.color;
          ctx.fillText('◂ cena',Math.min(X0+bwid+4,X1-44),y)}
      }
      ctx.restore();
      // czyść stare koszyki
      if(disp.size>80)for(const key of disp.keys()){if(Math.abs(key-center)>rows+4)disp.delete(key)}
      maxDisp+=(Math.max(mx,1e-6)*1.12-maxDisp)*k; first=false;
      // taśma
      const ty=h-tapeH;
      ctx.strokeStyle=C.line;ctx.beginPath();ctx.moveTo(8,ty-2.5);ctx.lineTo(w-8,ty-2.5);ctx.stroke();
      ctx.save();ctx.beginPath();ctx.rect(0,ty,w,tapeH);ctx.clip();
      ctx.font='10px ui-monospace,monospace';
      for(let i=0;i<Math.min(TAPE+1,tape.length);i++){
        const r=tape[i], y=ty+7+(i-tapeOff)*TR, up=r.d>0, col=r.d>0?C.buy:r.d<0?C.sell:C.dim;
        ctx.globalAlpha=Math.max(0,1-i*0.15)*(i===0?1-tapeOff:1);
        if(i===0){ctx.fillStyle=up?'rgba(55,226,166,0.10)':'rgba(255,93,115,0.10)';ctx.fillRect(6,y-TR/2,w-12,TR)}
        ctx.textAlign='left';ctx.fillStyle=C.dim;ctx.fillText(UI.time(r.tm)+'.'+Math.floor(r.tm.getMilliseconds()/100),10,y);
        ctx.fillStyle=col;ctx.fillText((up?'▲ ':r.d<0?'▼ ':'• ')+fmtP(r.p),w*0.30,y);
        ctx.textAlign='right';ctx.fillText((r.d>=0?'+':'')+fmt(r.d,2),w*0.80,y);
        ctx.fillStyle=C.dim;ctx.fillText((r.d>=0?'+':'')+fmt(r.d/r.p*1e4,1)+'bp',w-10,y);
      }
      ctx.restore();ctx.globalAlpha=1;
      if(flash){flash.age+=dt;const kf=1-flash.age/0.9;if(kf<=0)flash=null;else{ctx.strokeStyle=flash.side==='BUY'?C.buy:C.sell;ctx.globalAlpha=kf*(flash.big?0.8:0.25);ctx.lineWidth=2;ctx.strokeRect(1,1,w-2,h-2);ctx.globalAlpha=1}}
    }
  });
}
