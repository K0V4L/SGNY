/* ===== CORE: symulator rynku akcji USA + szyna zdarzeń + pętla animacji =====
   Kontrakt dla paneli:
   Panels.register('nazwa', { init(body, SIM, UI){...}, frame(now, dt){...} })
   - body: <div class="body"> wewnątrz panelu <section data-panel="nazwa">
   - frame wywoływane co klatkę rAF (now w ms, dt w s)
   SIM.on('tick'|'signal'|'trade', fn)
*/
const C = {
  bg:'#07090f', panel:'#0c1019', grid:'#1a2130', line:'#243047', ink:'#d7e0ef', dim:'#6c7a93',
  buy:'#37e2a6', sell:'#ff5d73', accent:'#8f7bff', warn:'#ffcc4d', cyan:'#4cc9f0',
  asset:{}
};
const rnd=(a=0,b=1)=>a+Math.random()*(b-a);
const gauss=()=>{let u=0,v=0;while(!u)u=Math.random();while(!v)v=Math.random();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const fmt=(x,d=2)=>Number(x).toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
const fmtUsd=(x,d=2)=>(x<0?'-$':'$')+fmt(Math.abs(x),d);
const sgnUsd=(x,d=2)=>(x>=0?'+$':'-$')+fmt(Math.abs(x),d);

/* Obserwowane spółki: lista użytkownika z localStorage ('sg-symbols-v1' = [{sym,name,px}]), edytowana w oknie „Spółki” (web/watch.js).
   Domyślnie 6 dużych spółek + ETF-y na S&P 500 (SPY) i Nasdaq-100 (QQQ). POPULAR = szybkie dodawanie w oknie „Spółki”. Kolory przydzielane po kolei z palety, px = ostatnia znana cena (start symulacji). */
const WATCH=(()=>{
  const KEY='sg-symbols-v1', MIN=3, MAX=12, RE=/^[A-Z0-9.\-^=]{1,15}$/;
  const DEF=[{sym:'AAPL',name:'Apple',px:242.1},{sym:'MSFT',name:'Microsoft',px:478.3},{sym:'NVDA',name:'NVIDIA',px:182.6},
    {sym:'TSLA',name:'Tesla',px:412.4},{sym:'AMZN',name:'Amazon',px:231.8},{sym:'META',name:'Meta Platforms',px:652.9},
    {sym:'SPY',name:'S&P 500 (ETF SPY)',px:680},{sym:'QQQ',name:'Nasdaq-100 (ETF QQQ)',px:610}];
  // indeksów (^GSPC, ^IXIC) nie da się kupić w Alpace, więc S&P 500, Nasdaq, Dow i Russell są jako ETF-y, które je odwzorowują
  const POPULAR=[{sym:'SPY',name:'S&P 500 (ETF SPY)',tag:'S&P 500'},{sym:'QQQ',name:'Nasdaq-100 (ETF QQQ)',tag:'NASDAQ'},{sym:'DIA',name:'Dow Jones (ETF DIA)',tag:'Dow Jones'},{sym:'IWM',name:'Russell 2000 (ETF IWM)',tag:'Russell 2000'},
    {sym:'AAPL',name:'Apple'},{sym:'TSLA',name:'Tesla'},{sym:'NVDA',name:'NVIDIA'},{sym:'MSFT',name:'Microsoft'},{sym:'AMZN',name:'Amazon'},{sym:'META',name:'Meta Platforms'},
    {sym:'GOOGL',name:'Alphabet (Google)'},{sym:'AMD',name:'Advanced Micro Devices'},{sym:'NFLX',name:'Netflix'},{sym:'PLTR',name:'Palantir'},{sym:'AVGO',name:'Broadcom'},{sym:'JPM',name:'JPMorgan Chase'}];
  const PALETTE=['#c9d1e0','#4cc9f0','#37e2a6','#ff5d73','#f7a93b','#8f7bff','#ff9ecb','#ffcc4d','#5eead4','#a3e635','#fb923c','#60a5fa'];
  const clean=l=>{const seen=new Set(),out=[];for(const x of Array.isArray(l)?l:[]){const s=String(x&&x.sym||'').toUpperCase();
    if(!RE.test(s)||seen.has(s))continue;seen.add(s);out.push({sym:s,name:String(x.name||s).slice(0,60),px:+x.px>0?+x.px:0})}return out.slice(0,MAX)};
  const load=()=>{try{const l=clean(JSON.parse(localStorage.getItem(KEY)));if(l.length>=MIN)return l}catch(e){}return DEF.map(x=>({...x}))};
  const list=load();
  return {KEY,MIN,MAX,RE,DEF,POPULAR,PALETTE,list,clean,
    save(l){l=clean(l);if(l.length<MIN)return false;try{localStorage.setItem(KEY,JSON.stringify(l));return true}catch(e){return false}},
    // zapamiętaj nazwy i ostatnie ceny (żeby symulacja i nazwy startowały z sensownych wartości)
    remember(assets){try{const l=list.map(x=>{const a=assets.find(a=>a.sym===x.sym);return a?{...x,px:+a.price.toPrecision(6)||x.px,name:a.name&&a.name!==x.sym?a.name:x.name}:x});
      localStorage.setItem(KEY,JSON.stringify(l))}catch(e){}}};
})();
const SYMBOLS=WATCH.list.map(x=>x.sym);
const NAMES=Object.fromEntries(WATCH.list.map(x=>[x.sym,x.name]));
const SYMBOLS_SEED=Object.fromEntries(WATCH.list.map(x=>[x.sym,x.px||100]));
SYMBOLS.forEach((s,i)=>C.asset[s]=WATCH.PALETTE[i%WATCH.PALETTE.length]);

const INDICATORS=['RSI','MACD','Momentum','Z-score','Wolumen','Imbalans OB','Przepływ','Trend'];

const WEIGHTS={RSI:0.12,MACD:0.16,Momentum:0.18,'Z-score':0.2,Wolumen:0.08,'Imbalans OB':0.14,'Przepływ':0.08,Trend:0.04};
const SIM = (()=>{
  const H=900; // długość historii (ticków)
  const seeds=SYMBOLS_SEED; // ceny startowe symulacji (realne ceny przychodzą z Yahoo)
  const S={
    t:0, tickMs:200, startCapital:100000,
    assets:[], signals:[], trades:[], equityHist:[], cash:100000, equity:100000, realized:0,
    stats:{trades:0,wins:0,losses:0,signals:0,buy:0,sell:0,holdSum:0,closed:0},
    pnlHist:[], // pnl zamkniętych pozycji (do histogramów)
    fills:[],  // {sym,side,t} do heatmapy
    indicators:INDICATORS,
    _h:{}, on(e,f){(this._h[e]=this._h[e]||[]).push(f)}, emit(e,d){(this._h[e]||[]).forEach(f=>{try{f(d)}catch(err){console.error(err)}})},
    asset(sym){return this.assets.find(a=>a.sym===sym)}
  };
  let sid=1000, tid=48000;
  for(const sym in seeds){
    const p=seeds[sym];
    const a={sym,color:C.asset[sym],price:p,open:p,fair:p,vol:0.0006*(0.8+0.7*((sym.charCodeAt(0)+sym.length)%5)/4),
      drift:0,hist:[],fairHist:[],volHist:[],candles:[],cur:null,
      ind:{},score:0,scoreHist:[],book:{bids:[],asks:[]},
      pos:0,avgPx:0,entryT:0,upnl:0,profile:new Map(),lastSignal:null,regime:'range'};
    // historia startowa
    let x=p; for(let i=0;i<H;i++){x*=1+gauss()*a.vol; a.hist.push(x); a.fairHist.push(x*(1+gauss()*a.vol*0.5)); a.volHist.push(rnd(0.2,1));}
    a.price=x; a.fair=x;
    INDICATORS.forEach(n=>a.ind[n]=rnd(-0.3,0.3));
    S.assets.push(a);
  }
  for(let i=0;i<200;i++) S.equityHist.push(S.startCapital*(1+0.0004*i+gauss()*0.0008));
  S.equity=S.equityHist[S.equityHist.length-1]; S.cash=S.equity;
  // kilka historycznych zamknięć do histogramów
  for(let i=0;i<120;i++) S.pnlHist.push(gauss()*60+12);
  S.stats.closed=120; S.stats.wins=70; S.stats.losses=50; S.stats.trades=120; S.stats.holdSum=120*190;

  function buildBook(a){
    const tick=a.price*0.00012, bids=[],asks=[];
    const imb=a.ind['Imbalans OB'];
    for(let i=1;i<=20;i++){
      bids.push([a.price-i*tick, Math.max(0.05,(rnd(0.4,1.6)+i*0.08)*(1+imb*0.6))]);
      asks.push([a.price+i*tick, Math.max(0.05,(rnd(0.4,1.6)+i*0.08)*(1-imb*0.6))]);
    }
    a.book={bids,asks,tick};
  }
  function step(){
    S.t+=S.tickMs/1000;
    let mtm=0;
    for(const a of S.assets){
      if(S.feed){ if(!S.feed.update(a))continue; } else {
      // zmiana reżimu
      if(Math.random()<0.004){a.drift=gauss()*a.vol*0.35; a.regime=Math.abs(a.drift)>a.vol*0.2?(a.drift>0?'trend↑':'trend↓'):'range';}
      const shock=Math.random()<0.01?gauss()*a.vol*6:0;
      const prev=a.price;
      a.price*=1+a.drift+gauss()*a.vol+shock;
      a.fair+= (a.price-a.fair)*0.04 + a.price*gauss()*a.vol*0.3;
      a.hist.push(a.price); a.hist.shift();
      a.fairHist.push(a.fair); a.fairHist.shift();
      const v=Math.abs(a.price/prev-1)/a.vol*0.4+rnd(0.1,0.6); a.volHist.push(v); a.volHist.shift();
      // świece (co 10 ticków)
      if(!a.cur){a.cur={o:prev,h:prev,l:prev,c:prev,v:0,n:0}}
      a.cur.h=Math.max(a.cur.h,a.price);a.cur.l=Math.min(a.cur.l,a.price);a.cur.c=a.price;a.cur.v+=v;a.cur.n++;
      if(a.cur.n>=10){a.candles.push(a.cur); if(a.candles.length>80)a.candles.shift(); a.cur=null;}
      // profil ceny
      const bin=Math.round(a.price/(a.price*0.0004))*(a.price*0.0004);
      const key=bin.toPrecision(7); a.profile.set(key,(a.profile.get(key)||0)+v);
      if(a.profile.size>400){const k=a.profile.keys().next().value;a.profile.delete(k)}
      // wskaźniki (random walk z korelacją do odchylenia od fair)
      const dev=(a.fair-a.price)/a.price/a.vol/8;
      const mom=(a.price/a.hist[a.hist.length-15]-1)/a.vol/6;
      for(const n of INDICATORS){
        let target = n==='Momentum'?mom: n==='Z-score'?dev: n==='RSI'?-mom*0.6: n==='MACD'?mom*0.8: 0;
        a.ind[n]=clamp(a.ind[n]+(target-a.ind[n])*0.08+gauss()*0.06,-1,1);
      }
      const w=WEIGHTS;
      a.score=clamp(INDICATORS.reduce((s,n)=>s+a.ind[n]*w[n],0)*1.9,-1,1);
      a.scoreHist.push(a.score); if(a.scoreHist.length>H)a.scoreHist.shift();
      buildBook(a);
      }
      // sygnały
      // na żywo sygnał może powstać tylko przy świeżym notowaniu (a.fresh) — stojąca cena nie generuje sygnałów
      // na żywo sygnały daje strategia (web/strategy.js: powrót do średniej, stop-loss, take-profit); w symulacji — demonstracyjny score z 8 wskaźników
      const ss=S.feed?a.stratSig:null;
      const cool=!S.feed&&(!a.lastSignal||S.t-a.lastSignal.t>S.cooldown);
      if(ss || (cool && Math.abs(a.score)>S.threshold)){
        const side=ss?ss.side:a.score>0?'BUY':'SELL';
        const reasons=ss?(ss.side==='BUY'?[{name:'Z-score 120 min',value:ss.z}]:[{name:ss.why,value:(ss.ret||0)*100}])
          :INDICATORS.map(n=>({name:n,value:a.ind[n]*WEIGHTS[n]})).sort((x,y)=>Math.abs(y.value)-Math.abs(x.value)).slice(0,3);
        const sig={id:++sid,sym:a.sym,side,score:a.score,price:a.price,fair:a.fair,t:S.t,time:new Date(Date.now()+S._off),reasons,conf:ss?STRAT.conf(ss):clamp(Math.abs(a.score)*1.4,0,0.99),why:ss?ss.why:''};
        a.lastSignal=sig; S.signals.unshift(sig); if(S.signals.length>200)S.signals.pop();
        S.stats.signals++; S.stats[side==='BUY'?'buy':'sell']++;
        S.emit('signal',sig);
        // egzekucja (papierowa). Na żywo tylko pozycje długie: SPRZEDAJ zamyka pozycję i niczego nie otwiera
        const longOnly=!!S.feed;
        const notional=longOnly&&side==='SELL'?0:S.equity*0.08*sig.conf, qty=notional/a.price*(side==='BUY'?1:-1);
        let closedPnl=null, closedQty=0;
        if(a.pos!==0 && (longOnly?side==='SELL':Math.sign(a.pos)!==Math.sign(qty))){
          closedPnl=(a.price-a.avgPx)*a.pos; S.realized+=closedPnl; S.pnlHist.push(closedPnl); if(S.pnlHist.length>400)S.pnlHist.shift();
          S.stats.closed++; closedPnl>0?S.stats.wins++:S.stats.losses++; S.stats.holdSum+=S.t-a.entryT;
          S.cash+=a.pos*a.price; closedQty=Math.abs(a.pos); a.pos=0;
        }
        if(qty!==0||closedPnl!=null){
          const fillPx=S.feed&&a.book.asks.length?(side==='BUY'?a.book.asks[0][0]:a.book.bids[0][0]):a.price*(1+(side==='BUY'?1:-1)*a.vol*0.15);
          if(qty!==0){ if(a.pos===0){a.avgPx=fillPx;a.entryT=S.t}else{a.avgPx=(a.avgPx*a.pos+fillPx*qty)/(a.pos+qty)}
            a.pos+=qty; S.cash-=qty*fillPx; }
          const q=Math.abs(qty)||closedQty;
          const tr={id:++tid,sym:a.sym,side,qty:q,price:fillPx,notional:q*fillPx,t:S.t,time:new Date(Date.now()+S._off),signalId:sig.id,closedPnl,status:closedPnl!=null?'ZAMKNIĘTA':'OTWARTA'};
          S.trades.unshift(tr); if(S.trades.length>200)S.trades.pop(); S.stats.trades++;
          S.fills.push({sym:a.sym,side,t:S.t}); if(S.fills.length>600)S.fills.shift();
          S.emit('trade',tr);
        }
      }
      a.upnl=(a.price-a.avgPx)*a.pos;
      mtm+=a.pos*a.price;
    }
    S.equity=S.cash+mtm;
    S.equityHist.push(S.equity); if(S.equityHist.length>H)S.equityHist.shift();
    S.emit('tick',S);
  }
  // wybrana spółka: null = auto (panele idą za sygnałami), symbol = wszystkie panele pokazują tę spółkę
  S.focus=null; S.setFocus=sym=>{sym=sym&&S.asset(sym)?sym:null; if(sym===S.focus)return; S.focus=sym; S.emit('focus',sym)};
  S.step=step; S._off=0; S.mode='sim'; S.feed=null; S.threshold=0.38; S.cooldown=6; S.W=null;
  S.run=()=>setInterval(step,S.tickMs);
  // rozbieg symulacji: ~90 s historii, żeby strona otwierała się „w trakcie pracy”
  S.warmup=()=>{const PRE=450; for(let i=0;i<PRE;i++){S._off=-(PRE-i)*S.tickMs; step();} S._off=0;};
  // czysty start dla trybu na żywo
  S.resetLive=()=>{S.signals.length=0;S.trades.length=0;S.pnlHist.length=0;S.fills.length=0;
    S.stats={trades:0,wins:0,losses:0,signals:0,buy:0,sell:0,holdSum:0,closed:0};
    S.cash=S.equity=S.startCapital;S.realized=0;S.equityHist.length=0;for(let i=0;i<200;i++)S.equityHist.push(S.startCapital);
    S.assets.forEach(a=>{a.pos=0;a.avgPx=0;a.upnl=0;a.candles.length=0;a.cur=null;a.scoreHist.length=0;a.profile.clear();a.lastSignal=null});};
  return S;
})();

const UI={
  C, fmt, fmtUsd, sgnUsd, clamp, rnd, gauss,
  /* Tworzy canvas wypełniający kontener (obsługa DPR i resize).
     Zwraca obiekt {cv, ctx, w, h} – w/h w pikselach CSS, aktualizowane przy zmianie rozmiaru. */
  canvas(el){
    const cv=document.createElement('canvas'); cv.style.cssText='display:block;width:100%;height:100%';
    el.appendChild(cv); const o={cv,ctx:cv.getContext('2d'),w:1,h:1};
    const fit=()=>{const r=el.getBoundingClientRect(),d=Math.min(2,window.devicePixelRatio||1);
      o.w=Math.max(1,r.width);o.h=Math.max(1,r.height);cv.width=o.w*d;cv.height=o.h*d;o.ctx.setTransform(d,0,0,d,0,0)};
    fit(); new ResizeObserver(fit).observe(el); return o;
  },
  time(d){return d.toTimeString().slice(0,8)}
};

const Panels=(()=>{
  const list=[];
  return {
    register(name,impl){ list.push({name,impl}) },
    start(){
      const live=[];
      for(const {name,impl} of list){
        const sec=document.querySelector(`[data-panel="${name}"] .body`);
        if(!sec){console.warn('brak panelu',name);continue}
        try{impl.init&&impl.init(sec,SIM,UI);impl.__n=name;impl.__s=sec.parentElement;live.push(impl)}catch(e){console.error(name,e);window.__errs=(window.__errs||[]).concat(name+': '+e.message)}
      }
      list.length=0; list.push(...live.map(impl=>impl));
      let last=performance.now();
      const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
      const loop=now=>{const dt=Math.min(0.1,(now-last)/1000);last=now;
        for(const p of list){if(p.__s&&p.__s.hidden)continue;try{p.frame&&p.frame(now,reduce?dt*0.25:dt)}catch(e){console.error(e);window.__errs=(window.__errs||[]).concat(p.__n+': '+e.message+' '+(e.stack||'').split('\n')[1])}}
        requestAnimationFrame(loop)};
      requestAnimationFrame(loop);
    }
  };
})();
