/* Panel: Wykres historyczny — świece od wybranego dostawcy (proces główny, window.sgData.chart; gdy dostawca nie ma interwału — z Yahoo)
   z zapasową historią symulowaną, gdy aplikacja nie działa w Electron albo Yahoo nie odpowiada */
{
  // zakresy pobierania są w macos/yahoo.js (Yahoo trzyma świece 1m tylko z ~7 dni, 5m/15m z ~60 dni)
  const IV=[['1m',60],['5m',300],['15m',900],['1h',3600],['1d',86400],['1wk',604800]];
  const css=`
.hs-root{position:absolute;inset:0;display:flex;flex-direction:column}
.hs-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;padding:8px 10px;border-bottom:1px solid var(--line)}
.hs-bar select,.hs-bar button{font:600 12px var(--mono);color:var(--ink);background:#111827;border:1px solid var(--line);border-radius:7px;padding:6px 9px;min-height:32px;cursor:pointer}
.hs-bar button[aria-pressed=true]{background:var(--acc);border-color:var(--acc);color:#07090f}
.hs-bar button:focus-visible,.hs-bar select:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.hs-iv{display:flex;gap:4px;flex-wrap:wrap}
.hs-st{margin-left:auto;color:var(--dim);font-size:11px}
.hs-st b{color:var(--ink);font-weight:600}
.hs-cv{flex:1;min-height:0;position:relative;touch-action:none;cursor:crosshair;overflow:hidden}
.hs-cv canvas{position:absolute;inset:0}
.hs-ohlc{position:absolute;left:10px;top:6px;font-size:11px;color:var(--dim);pointer-events:none;white-space:nowrap}
.hs-ohlc b{color:var(--ink);font-weight:600;margin-right:8px}
@media(max-width:640px){.hs-st{margin-left:0;width:100%}}`;
  const st={sym:SYMBOLS[0],iv:'5m',data:[],src:'',err:'',loading:false,view:{end:0,n:120},hover:null,drag:null,timer:null,flash:0};
  let G, root, ohlc, stEl, cvWrap;
  const fmtP=p=>p>=1000?fmt(p,1):p>=10?fmt(p,2):fmt(p,4);
  const ivSec=()=>IV.find(x=>x[0]===st.iv)[1];
  // zapasowa historia (gdy podgląd blokuje sieć): błądzenie losowe od bieżącej ceny wstecz
  function synth(){
    const a=SIM.asset(st.sym), sec=ivSec(), n=500, vol=0.0016*Math.sqrt(sec/60), now=Math.floor(Date.now()/1000/sec)*sec;
    const out=[]; let c=a.price;
    for(let i=0;i<n;i++){const o=c/(1+gauss()*vol);const h=Math.max(o,c)*(1+Math.abs(gauss())*vol*0.5),l=Math.min(o,c)*(1-Math.abs(gauss())*vol*0.5);
      out.push({t:(now-i*sec)*1000,o,h,l,c,v:Math.abs(gauss())*1e6*(1+Math.abs(gauss()))}); c=o}
    return out.reverse();
  }
  async function load(keepView){
    st.loading=true; render();
    const want=st.sym+'|'+st.iv;
    try{
      if(!window.sgData)throw new Error('brak Yahoo w tym widoku');
      const r=await window.sgData.chart(st.sym,st.iv);
      if(!r||!r.ok)throw new Error(r&&r.error||'zła odpowiedź');
      if(want!==st.sym+'|'+st.iv)return st.loading=false; // w międzyczasie zmieniono spółkę/interwał
      if(!r.candles.length)throw new Error('brak świec');
      st.data=r.candles.slice(-1000); st.src='yahoo'; st.err=''; st.from=r.source||'Yahoo Finance'; st.note=r.note||'';
    }catch(e){ if(want!==st.sym+'|'+st.iv)return st.loading=false; if(st.src!=='yahoo'||!keepView){st.data=synth(); st.src='sim'; st.err=String(e.message||e)} }
    if(!keepView)st.view={end:st.data.length,n:Math.min(140,st.data.length)};
    else st.view.end=Math.min(st.data.length,st.view.end+(st.view.end>=st.data.length-2?99:0));
    st.loading=false; render();
  }
  function ema(arr,n){const k=2/(n+1),o=new Float64Array(arr.length);let e=arr[0]?arr[0].c:0;for(let i=0;i<arr.length;i++){e+=(arr[i].c-e)*k;o[i]=e}return o}
  // nazwy spółek i komunikaty błędów pochodzą od dostawców danych — zawsze jako tekst, nigdy jako HTML
  const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function render(){
    stEl.innerHTML = st.loading?'ładowanie…':
      st.src==='yahoo'?`<b>${esc(st.from||'Yahoo Finance')}</b> · ${st.sym} · ${st.iv} · ${st.data.length} świec${st.note?` <span style="color:var(--warn)">· ${esc(st.note)}</span>`:''}`:
      `<b style="color:var(--warn)">historia symulowana</b> · ${window.sgData?'źródło nie odpowiada: '+esc(st.err):'historia działa tylko w aplikacji macOS'}`;
    [...root.querySelectorAll('.hs-iv button')].forEach(b=>b.setAttribute('aria-pressed',b.dataset.iv===st.iv));
  }
  function geom(){
    const {w,h}=G, R=62, T=24, B=20, volH=Math.max(30,(h-T-B)*0.2);
    const n=Math.max(10,Math.round(st.view.n)), end=Math.round(st.view.end), start=Math.max(0,end-n);
    const cw=(w-R-8)/n; return {w,h,R,T,B,volH,n,end,start,cw,plotB:h-B-volH-6};
  }
  Panels.register('history',{
    init(body){
      if(!document.getElementById('hs-style')){const s=document.createElement('style');s.id='hs-style';s.textContent=css;document.head.appendChild(s)}
      root=document.createElement('div');root.className='hs-root';
      root.innerHTML=`<div class="hs-bar"><select aria-label="Spółka">${SYMBOLS.map(k=>`<option value="${k}">${esc(k)} · ${esc(NAMES[k]||k)}</option>`).join('')}</select>
        <div class="hs-iv" role="group" aria-label="Interwał">${IV.map(([k])=>`<button type="button" data-iv="${k}">${k}</button>`).join('')}</div>
        <button type="button" class="hs-reset" title="Pokaż najnowsze">⟲ teraz</button><span class="hs-st"></span></div>
        <div class="hs-cv"><div class="hs-ohlc"></div></div>`;
      body.appendChild(root);
      stEl=root.querySelector('.hs-st'); ohlc=root.querySelector('.hs-ohlc'); cvWrap=root.querySelector('.hs-cv');
      G=UI.canvas(cvWrap); cvWrap.appendChild(ohlc);
      const sel=root.querySelector('select'); sel.value=st.sym;
      sel.addEventListener('change',()=>{st.sym=sel.value;load(false);SIM.setFocus(sel.value)});
      SIM.on('focus',f=>{if(f&&f!==st.sym){st.sym=f;sel.value=f;load(false)}});
      root.querySelector('.hs-iv').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;st.iv=b.dataset.iv;load(false)});
      root.querySelector('.hs-reset').addEventListener('click',()=>{st.view={end:st.data.length,n:Math.min(140,st.data.length)}});
      // zoom kółkiem, przesuwanie przeciąganiem, celownik
      cvWrap.addEventListener('wheel',e=>{e.preventDefault();const f=e.deltaY>0?1.15:1/1.15;st.view.n=clamp(st.view.n*f,20,st.data.length)},{passive:false});
      cvWrap.addEventListener('pointerdown',e=>{cvWrap.setPointerCapture(e.pointerId);st.drag={x:e.clientX,end:st.view.end}});
      cvWrap.addEventListener('pointermove',e=>{const r=cvWrap.getBoundingClientRect();st.hover={x:e.clientX-r.left,y:e.clientY-r.top};
        if(st.drag){const g=geom();st.view.end=clamp(st.drag.end-(e.clientX-st.drag.x)/g.cw,Math.min(20,st.data.length),st.data.length)}});
      cvWrap.addEventListener('pointerup',()=>st.drag=null);
      cvWrap.addEventListener('pointerleave',()=>{st.hover=null;st.drag=null});
      cvWrap.tabIndex=0; cvWrap.setAttribute('aria-label','Wykres historyczny: strzałki przesuwają, +/- przybliża');
      cvWrap.addEventListener('keydown',e=>{const k=e.key;if(k==='ArrowLeft')st.view.end=Math.max(20,st.view.end-5);else if(k==='ArrowRight')st.view.end=Math.min(st.data.length,st.view.end+5);
        else if(k==='+'||k==='=')st.view.n=Math.max(20,st.view.n/1.2);else if(k==='-')st.view.n=Math.min(st.data.length,st.view.n*1.2);else return;e.preventDefault()});
      SIM.on('signal',sig=>{if(sig.sym===st.sym)st.flash=1});
      load(false);
      st.timer=setInterval(()=>{if(!st.loading&&(!SIM.feed||SIM.feed.market==='REGULAR'||SIM.feed.market==='PRE'||SIM.feed.market==='POST'))load(true)},30000);
    },
    frame(now,dt){
      const {ctx}=G, D=st.data; const g=geom(); const {w,h,R,T,volH,cw,start,end,plotB}=g;
      ctx.clearRect(0,0,w,h); if(!D.length)return;
      // ostatnia świeca podąża za bieżącą ceną (gdy widok przy końcu i źródło na żywo ta sama para)
      const a=SIM.asset(st.sym), last=D[D.length-1];
      if(SIM.feed&&st.src==="yahoo"&&Date.now()-last.t<ivSec()*1000&&Math.abs(a.price/last.c-1)<0.02){last.c=a.price;last.h=Math.max(last.h,a.price);last.l=Math.min(last.l,a.price)}
      const vis=D.slice(start,end); if(!vis.length)return;
      let lo=Infinity,hi=-Infinity,vmax=0; for(const c of vis){lo=Math.min(lo,c.l);hi=Math.max(hi,c.h);vmax=Math.max(vmax,c.v)}
      // value investing: na świecach dziennych i tygodniowych skala obejmuje wartość godziwą i cenę zakupu (wartość − margines bezpieczeństwa)
      const ve=a.val&&!a.val.none&&a.val.fair>0?a.val:null, vbuy=ve?ve.fair*(1-VAL.opt.minMargin):0;
      if(ve&&/^1(d|wk)$/.test(st.iv)&&ve.fair<hi*3){hi=Math.max(hi,ve.fair);lo=Math.min(lo,vbuy)}
      const pad=(hi-lo)*0.08||hi*0.001; lo-=pad;hi+=pad;
      const Y=p=>T+(hi-p)/(hi-lo)*(plotB-T), X=i=>(i-start+0.5)*cw;
      // siatka i oś cen
      ctx.font='10px ui-monospace,monospace';ctx.textAlign='left';ctx.textBaseline='middle';
      for(let k=0;k<=5;k++){const p=lo+(hi-lo)*k/5,y=Y(p);ctx.strokeStyle=C.grid;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w-R,y);ctx.stroke();ctx.fillStyle=C.dim;ctx.fillText(fmtP(p),w-R+6,y)}
      // oś czasu
      ctx.textAlign='center';ctx.textBaseline='top';const step=Math.max(1,Math.ceil(90/cw));
      for(let i=start;i<end;i+=step){const d=new Date(D[i].t),x=X(i);if(x>w-R-30)continue;
        const lab=ivSec()>=86400?d.toLocaleDateString('pl-PL',{day:'2-digit',month:'2-digit'}):ivSec()>=3600?d.toLocaleDateString('pl-PL',{day:'2-digit',month:'2-digit'})+' '+d.toTimeString().slice(0,5):d.toTimeString().slice(0,5);
        ctx.fillStyle=C.dim;ctx.fillText(lab,x,h-g.B+4)}
      // wolumen
      const vb=h-g.B;for(let i=start;i<end;i++){const c=D[i],vh=c.v/vmax*volH;ctx.fillStyle=(c.c>=c.o?C.buy:C.sell)+'55';ctx.fillRect(X(i)-cw*0.35,vb-vh,Math.max(1,cw*0.7),vh)}
      // świece
      for(let i=start;i<end;i++){const c=D[i],x=X(i),up=c.c>=c.o,col=up?C.buy:C.sell;
        ctx.strokeStyle=col;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,Y(c.h));ctx.lineTo(x,Y(c.l));ctx.stroke();
        const y0=Y(Math.max(c.o,c.c)),y1=Y(Math.min(c.o,c.c));ctx.fillStyle=col;ctx.fillRect(x-cw*0.35,y0,Math.max(1,cw*0.7),Math.max(1,y1-y0))}
      // EMA 20 / 50
      const e20=ema(D,20),e50=ema(D,50);
      for(const [e,col] of [[e20,C.cyan],[e50,C.accent]]){ctx.strokeStyle=col;ctx.lineWidth=1.3;ctx.beginPath();for(let i=start;i<end;i++){const y=Y(e[i]);i===start?ctx.moveTo(X(i),y):ctx.lineTo(X(i),y)}ctx.stroke()}
      ctx.textAlign='right';ctx.textBaseline='top';ctx.fillStyle=C.cyan;ctx.fillText('EMA20',w-R-58,6);ctx.fillStyle=C.accent;ctx.fillText('EMA50',w-R-8,6);
      // sygnały tej sesji na osi czasu
      const sec=ivSec()*1000, t0=D[start].t;
      // świece akcji mają przerwy (noce, weekendy), więc szukamy świecy, w której mieści się czas sygnału
      for(const s of SIM.signals){if(s.sym!==st.sym)continue;const ts=s.time.getTime();if(ts<t0)continue;
        let i=-1;for(let j=end-1;j>=start;j--){if(D[j].t<=ts){if(ts<D[j].t+sec)i=j;break}} if(i<0)continue;
        const x=X(i),buy=s.side==='BUY',y=buy?Y(D[i].l)+12:Y(D[i].h)-12;
        ctx.fillStyle=buy?C.buy:C.sell;ctx.beginPath();if(buy){ctx.moveTo(x,y-6);ctx.lineTo(x-5,y+3);ctx.lineTo(x+5,y+3)}else{ctx.moveTo(x,y+6);ctx.lineTo(x-5,y-3);ctx.lineTo(x+5,y-3)}ctx.fill()}
      // wartość godziwa i cena zakupu z marginesem bezpieczeństwa
      if(ve)for(const [p,col,txt] of [[ve.fair,C.accent,'wartość '],[vbuy,C.buy,'KUP ≤ ']]){const y=Y(p);if(y<T||y>plotB)continue;
        ctx.setLineDash([8,5]);ctx.strokeStyle=col;ctx.lineWidth=1.2;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w-R,y);ctx.stroke();ctx.setLineDash([]);
        ctx.fillStyle=col;ctx.textAlign='left';ctx.textBaseline='bottom';ctx.fillText(txt+fmtP(p),6,y-2)}
      // linia bieżącej ceny
      const yp=Y(a.price);if(yp>T&&yp<plotB){ctx.setLineDash([3,3]);ctx.strokeStyle=C.warn;ctx.beginPath();ctx.moveTo(0,yp);ctx.lineTo(w-R,yp);ctx.stroke();ctx.setLineDash([]);
        ctx.fillStyle=C.warn;ctx.fillRect(w-R+1,yp-8,R-2,16);ctx.fillStyle='#07090f';ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillText(fmtP(a.price),w-R+5,yp)}
      // błysk przy sygnale
      if(st.flash>0){st.flash=Math.max(0,st.flash-dt*1.5);ctx.strokeStyle=`rgba(143,123,255,${st.flash*0.8})`;ctx.lineWidth=2;ctx.strokeRect(1,1,w-2,h-2)}
      // celownik + OHLCV
      let c=D[end-1];
      if(st.hover&&st.hover.x<w-R){const i=clamp(start+Math.floor(st.hover.x/cw),start,end-1);c=D[i];const x=X(i);
        ctx.strokeStyle='#ffffff44';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,T);ctx.lineTo(x,h-g.B);ctx.moveTo(0,st.hover.y);ctx.lineTo(w-R,st.hover.y);ctx.stroke();
        if(st.hover.y>T&&st.hover.y<plotB){const p=hi-(st.hover.y-T)/(plotB-T)*(hi-lo);ctx.fillStyle='#2a3550';ctx.fillRect(w-R+1,st.hover.y-8,R-2,16);ctx.fillStyle=C.ink;ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillText(fmtP(p),w-R+5,st.hover.y)}}
      const d=new Date(c.t), ch=(c.c/c.o-1)*100;
      const txt=`<b>${st.sym} ${st.iv}</b>${d.toLocaleDateString('pl-PL')} ${d.toTimeString().slice(0,5)} · O ${fmtP(c.o)} · H ${fmtP(c.h)} · L ${fmtP(c.l)} · C ${fmtP(c.c)} · <span style="color:${ch>=0?C.buy:C.sell}">${ch>=0?'+':''}${ch.toFixed(2)}%</span> · wol. ${c.v>=1e6?fmt(c.v/1e6,2)+' mln':fmt(c.v/1e3,1)+' tys.'} akcji`;
      if(ohlc._t!==txt){ohlc.innerHTML=txt;ohlc._t=txt}
    }
  });
}
