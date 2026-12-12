/* Panel: Księga zleceń · gdzie trafia zlecenie */
{
  const LV=20, UNIT=2500; // 1 jednostka wielkości w księdze ≈ $2.5k nominału (skala symulacji)
  let o, sim, sym=SYMBOLS[0], fade=1;
  const cb=new Float64Array(LV), ca=new Float64Array(LV); // wygładzone skumulowane (w $)
  let first=true, maxV=1, spreadDisp=0, orders=[], marks=[], flash=null;
  const fmtP=p=>p>=1000?fmt(p,1):p>=100?fmt(p,2):p>=1?fmt(p,4):fmt(p,5);
  const fmtK=v=>v>=1e6?'$'+fmt(v/1e6,1)+'M':'$'+fmt(v/1e3,0)+'k';

  function simulateFill(a,tr){
    const buy=tr.side==='BUY', lv=buy?a.book.asks:a.book.bids, mid=a.price;
    let left=tr.notional, cost=0, qty=0, lvl=0;
    for(let i=0;i<lv.length&&left>0;i++){
      const cap=lv[i][1]*UNIT, take=Math.min(cap,left);
      cost+=take; qty+=take/lv[i][0]; left-=take; lvl=i+take/cap;
    }
    const avg=qty>0?cost/qty:mid;
    const bps=(avg/mid-1)*1e4*(buy?1:-1);
    return {sym:a.sym,buy,lvl:Math.min(lvl,LV-1),avg,bps,notional:tr.notional,age:0,mid};
  }
  function setSym(s){if(s!==sym){sym=s;fade=0}}

  Panels.register('depth',{
    init(body,S){
      sim=S; o=UI.canvas(body);
      S.on('focus',f=>{if(f)setSym(f)});
      S.on('signal',sig=>{if(!S.focus)setSym(sig.sym);flash={side:sig.side,age:0}});
      S.on('trade',tr=>{const a=S.asset(tr.sym);if(!a)return;if(!S.focus)setSym(tr.sym);
        orders.push(simulateFill(a,tr)); if(orders.length>4)orders.shift()});
    },
    frame(now,dt){
      const {ctx,w,h}=o, a=sim.asset(sym); if(!a||!a.book.bids.length)return;
      fade=Math.min(1,fade+dt*2.5);
      const k=first?1:1-Math.exp(-dt*(fade<1?14:6)); first=false;
      let sb=0,sa=0;
      for(let i=0;i<LV;i++){sb+=a.book.bids[i][1]*UNIT;sa+=a.book.asks[i][1]*UNIT;
        cb[i]+=(sb-cb[i])*k; ca[i]+=(sa-ca[i])*k}
      maxV+=(Math.max(cb[LV-1],ca[LV-1])*1.08-maxV)*k;
      ctx.clearRect(0,0,w,h);
      const L=8,R=w-8,T=w<500?46:34,B=h-20,mx=(L+R)/2,half=(R-L)/2-4;
      const gap=Math.max(6,half*0.025); // pół-spreadu wizualnie
      const spread=a.book.tick*2; spreadDisp+=(spread-spreadDisp)*k;
      const xB=i=>mx-gap-(i+1)/LV*(half-gap), xA=i=>mx+gap+(i+1)/LV*(half-gap);
      const Y=v=>B-v/maxV*(B-T);
      // siatka
      ctx.strokeStyle=C.grid;ctx.lineWidth=1;
      for(let g=1;g<=3;g++){const y=Math.round(B-(B-T)*g/4)+.5;ctx.beginPath();ctx.moveTo(L,y);ctx.lineTo(R,y);ctx.stroke()}
      ctx.font='10px ui-monospace,monospace';ctx.textBaseline='middle';
      ctx.fillStyle=C.dim;ctx.textAlign='right';
      for(let g=1;g<=3;g++)ctx.fillText(fmtK(maxV*g/4),mx-gap-4,B-(B-T)*g/4-7);
      ctx.globalAlpha=fade;
      const curve=(xs,arr,col,fillCol)=>{
        ctx.beginPath();ctx.moveTo(xs(-1),B);ctx.lineTo(xs(-1),Y(arr[0]));
        for(let i=0;i<LV;i++){ctx.lineTo(xs(i-1),Y(arr[i]));ctx.lineTo(xs(i),Y(arr[i]))}
        const top=Y(arr[LV-1]);ctx.lineTo(xs(LV-1),B);ctx.closePath();
        const g=ctx.createLinearGradient(0,T,0,B);g.addColorStop(0,fillCol);g.addColorStop(1,'rgba(0,0,0,0)');
        ctx.fillStyle=g;ctx.fill();
        ctx.beginPath();ctx.moveTo(xs(-1),B);ctx.lineTo(xs(-1),Y(arr[0]));
        for(let i=0;i<LV;i++){ctx.lineTo(xs(i-1),Y(arr[i]));ctx.lineTo(xs(i),Y(arr[i]))}
        ctx.strokeStyle=col;ctx.lineWidth=1.6;ctx.shadowColor=col;ctx.shadowBlur=6;ctx.stroke();ctx.shadowBlur=0;
      };
      curve(xB,cb,C.buy,'rgba(55,226,166,0.30)');
      curve(xA,ca,C.sell,'rgba(255,93,115,0.30)');
      // mid + spread
      ctx.fillStyle='rgba(255,204,77,0.08)';ctx.fillRect(mx-gap,T-6,gap*2,B-T+6);
      ctx.strokeStyle=C.warn;ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(mx+.5,T-6);ctx.lineTo(mx+.5,B);ctx.stroke();ctx.setLineDash([]);
      ctx.strokeStyle='rgba(255,204,77,0.4)';
      ctx.beginPath();ctx.moveTo(mx-gap+.5,T);ctx.lineTo(mx-gap+.5,B);ctx.moveTo(mx+gap-.5,T);ctx.lineTo(mx+gap-.5,B);ctx.stroke();
      ctx.fillStyle=C.warn;ctx.textAlign='center';ctx.font='600 10px ui-monospace,monospace';
      ctx.fillText('mid '+fmtP(a.price),mx,T-14);
      // oś cen
      ctx.font='10px ui-monospace,monospace';ctx.fillStyle=C.dim;
      const steps=w>500?[6,12,19]:[9,19];
      for(const i of steps){ctx.textAlign='center';
        ctx.fillText(fmtP(a.book.bids[i][0]),clamp(xB(i),L+26,R-26),B+10);
        ctx.fillText(fmtP(a.book.asks[i][0]),clamp(xA(i),L+26,R-26),B+10)}
      // zlecenia (kulki)
      for(const ord of orders){
        ord.age+=dt;
        if(ord.sym!==sym)continue;
        const travel=0.9+ord.lvl*0.05, pr=clamp(ord.age/travel,0,1), e=1-Math.pow(1-pr,3);
        const pos=e*ord.lvl, arr=ord.buy?ca:cb, xs=ord.buy?xA:xB, col=ord.buy?C.buy:C.sell;
        const i0=Math.floor(pos);
        const xp=ord.buy?mx+gap+(pos)/LV*(half-gap):mx-gap-(pos)/LV*(half-gap);
        const v=i0<LV?arr[Math.min(LV-1,i0)]:arr[LV-1];
        const y=Y(v);
        // ślad
        ctx.strokeStyle=col;ctx.globalAlpha=fade*0.35;ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(mx,Y(arr[0]));ctx.lineTo(xp,y);ctx.stroke();
        ctx.globalAlpha=fade;
        if(pr<1){
          const g=ctx.createRadialGradient(xp,y,0,xp,y,14);g.addColorStop(0,'#fff');g.addColorStop(0.25,col);g.addColorStop(1,'rgba(0,0,0,0)');
          ctx.fillStyle=g;ctx.beginPath();ctx.arc(xp,y,14,0,7);ctx.fill();
        } else {
          const ka=Math.min(1,(ord.age-travel)*4);
          ctx.fillStyle=col;ctx.beginPath();ctx.arc(xp,y,3.5,0,7);ctx.fill();
          ctx.strokeStyle=col;ctx.globalAlpha=fade*Math.max(0,1-(ord.age-travel)/0.8);ctx.lineWidth=1.5;
          ctx.beginPath();ctx.arc(xp,y,4+(ord.age-travel)*30,0,7);ctx.stroke();
          ctx.globalAlpha=fade*ka;
          ctx.strokeStyle=col;ctx.lineWidth=1;ctx.setLineDash([2,2]);ctx.beginPath();ctx.moveTo(xp+.5,y);ctx.lineTo(xp+.5,B);ctx.stroke();ctx.setLineDash([]);
          const t1=(ord.buy?'KUP ':'SPRZ ')+fmtK(ord.notional)+' @'+fmtP(ord.avg), t2='poślizg '+fmt(ord.bps,1)+' bps';
          ctx.font='600 10px ui-monospace,monospace';
          const tw=Math.max(ctx.measureText(t1).width,ctx.measureText(t2).width)+10;
          let bx=ord.buy?xp+8:xp-8-tw; bx=clamp(bx,L,R-tw); const by=clamp(y-30,T-4,B-30);
          ctx.fillStyle='rgba(7,9,15,0.85)';ctx.fillRect(bx,by,tw,28);ctx.strokeStyle=col;ctx.strokeRect(bx+.5,by+.5,tw-1,27);
          ctx.fillStyle=col;ctx.textAlign='left';ctx.fillText(t1,bx+5,by+8);ctx.fillStyle=C.ink;ctx.font='10px ui-monospace,monospace';ctx.fillText(t2,bx+5,by+20);
        }
        ctx.globalAlpha=1;
      }
      orders=orders.filter(q=>q.age<9);
      // aktywne w tle tylko najnowsze 2 znaczniki: starsze znikają
      while(orders.filter(q=>q.sym===sym).length>2){const i=orders.findIndex(q=>q.sym===sym);orders.splice(i,1)}
      ctx.globalAlpha=1;
      // legenda
      const imb=a.ind['Imbalans OB']||0, spBps=spreadDisp/a.price*1e4;
      ctx.textAlign='left';ctx.font='600 12px ui-monospace,monospace';ctx.fillStyle=a.color;ctx.fillText(sym,L+2,12);
      ctx.font='10px ui-monospace,monospace';ctx.fillStyle=C.dim;
      let x=L+2+ctx.measureText(sym+'  ').width+8;
      const seg=(lbl,val,col)=>{ctx.fillStyle=C.dim;ctx.fillText(lbl,x,12);x+=ctx.measureText(lbl).width;ctx.fillStyle=col;ctx.fillText(val,x,12);x+=ctx.measureText(val).width+12};
      seg('spread ',fmt(spBps,1)+' bps',C.warn);
      seg('imbalans ',(imb>=0?'+':'')+fmt(imb*100,0)+'%',imb>0?C.buy:C.sell);
      // pasek imbalansu
      const bw=Math.min(90,R-x-4); if(bw>30){const by=8;ctx.fillStyle=C.grid;ctx.fillRect(x,by,bw,8);
        const c=x+bw/2;ctx.fillStyle=imb>0?C.buy:C.sell;ctx.fillRect(imb>0?c:c+imb*bw/2,by,Math.abs(imb)*bw/2,8);
        ctx.fillStyle=C.ink;ctx.fillRect(c,by-2,1,12)}
      ctx.textAlign='right';ctx.fillStyle=C.buy;
      if(w>420){ctx.fillText('bid ◂',mx-gap-6,T+4);ctx.textAlign='left';ctx.fillStyle=C.sell;ctx.fillText('▸ ask',mx+gap+6,T+4)}
      if(flash){flash.age+=dt;const kf=1-flash.age/0.9;if(kf<=0)flash=null;else{ctx.strokeStyle=flash.side==='BUY'?C.buy:C.sell;ctx.globalAlpha=kf*0.7;ctx.lineWidth=2;ctx.strokeRect(1,1,w-2,h-2);ctx.globalAlpha=1}}
    }
  });
}
