/* ===== ŹRÓDŁA DANYCH: Yahoo Finance (przez proces główny Electron) i symulacja =====
   Yahoo nie daje publicznego strumienia jak giełdy krypto, więc proces główny aplikacji (macos/yahoo.js)
   odpytuje notowania biblioteką yahoo-finance2 co kilka sekund i wysyła je do strony przez preload:
     window.sgYahoo.start(symbole)  → Promise<Runda>          uruchamia odpytywanie, zwraca pierwszą rundę
     window.sgYahoo.onQuotes(fn)    → fn(Runda) po każdej rundzie
     window.sgYahoo.chart(sym, iv)  → Promise<{ok, candles:[{t,o,h,l,c,v}], error?}>  historia świec
     window.sgYahoo.poll()          → wymusza natychmiastowe odpytanie
   Runda = {ok, t, every, market, error?, quotes:[{sym, price, time, ext, state, bid, ask, bidSize, askSize,
            volume, prevClose, changePct, name, currency}]}
   W przeglądarce (bez Electron) sgYahoo nie istnieje — Yahoo blokuje zapytania z przeglądarek (CORS), więc działa symulacja.
   Feed liczy z notowań wskaźniki, score i przybliżoną księgę (z bid/ask) tym samym kontraktem co symulator. */

/* ===== Kalendarz NYSE/Nasdaq (czas nowojorski) =====
   Godziny: przed sesją 4:00–9:30, sesja 9:30–16:00 (dni skrócone do 13:00), po sesji 16:00–20:00.
   Stan z Yahoo (marketState) ma pierwszeństwo; kalendarz liczy odliczanie i działa też w symulacji. */
const MARKET=(()=>{
  const HOLI=new Set(['2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25','2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25',
    '2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31','2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24']);
  const HALF=new Set(['2026-11-27','2026-12-24','2027-11-26']);
  const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',weekday:'short'});
  // czas nowojorski jako części
  function ny(d){const o={};for(const p of fmt.formatToParts(d))o[p.type]=p.value;
    return {ymd:`${o.year}-${o.month}-${o.day}`,y:+o.year,m:+o.month,d:+o.day,wd:o.weekday,min:(+o.hour)*60+(+o.minute)+(+o.second)/60}}
  // UTC (ms) dla podanej daty i minuty czasu nowojorskiego (uwzględnia zmianę czasu)
  function utc(y,m,d,min){let g=Date.UTC(y,m-1,d,0,min);for(let i=0;i<2;i++){const p=ny(new Date(g)),diff=(Date.UTC(p.y,p.m-1,p.d,0,p.min)-Date.UTC(y,m-1,d,0,min));g-=diff}return g}
  const trading=p=>p.wd!=='Sat'&&p.wd!=='Sun'&&!HOLI.has(p.ymd);
  const closeMin=p=>HALF.has(p.ymd)?13*60:16*60;
  const OPEN=9*60+30, PRE=4*60, POST=20*60;
  function nextOpen(now){
    for(let k=0;k<12;k++){const p=ny(new Date(now+k*864e5)); if(!trading(p))continue;
      const t=utc(p.y,p.m,p.d,OPEN); if(t>now)return t}
    return null;
  }
  function calc(now=Date.now()){
    const p=ny(new Date(now)), td=trading(p), cl=closeMin(p);
    let state='CLOSED';
    if(td){if(p.min>=OPEN&&p.min<cl)state='REGULAR';else if(p.min>=PRE&&p.min<OPEN)state='PRE';else if(p.min>=cl&&p.min<POST)state='POST'}
    const close=td?utc(p.y,p.m,p.d,cl):null;
    return {state,holiday:HOLI.has(p.ymd),half:HALF.has(p.ymd),close,open:nextOpen(now),nyTime:`${String(Math.floor(p.min/60)).padStart(2,'0')}:${String(Math.floor(p.min%60)).padStart(2,'0')}`};
  }
  const norm=s=>s==='PREPRE'?'CLOSED':s==='POSTPOST'?'CLOSED':s;
  const LABEL={REGULAR:'RYNEK OTWARTY',PRE:'PRZED SESJĄ',POST:'PO SESJI',CLOSED:'RYNEK ZAMKNIĘTY'};
  const dur=ms=>{const m=Math.max(0,Math.round(ms/60000)),d=Math.floor(m/1440),h=Math.floor(m%1440/60),mm=m%60;
    return d?`${d} d ${h} h`:h?`${h} h ${mm} min`:`${mm} min`};
  // opis do nagłówka: {state, label, detail}; yahooState — marketState z Yahoo (jeśli jest)
  function describe(yahooState,now=Date.now()){
    const c=calc(now), state=yahooState?norm(yahooState):c.state;
    let detail='';
    if(state==='REGULAR')detail=c.close&&c.close>now?`zamknięcie za ${dur(c.close-now)}${c.half?' (dzień skrócony)':''}`:'sesja wg Yahoo';
    else if(c.open)detail=`otwarcie za ${dur(c.open-now)}`;
    if(state!=='REGULAR')detail+=(detail?' · ':'')+(state==='CLOSED'?'ceny stoją':'handel pozasesyjny');
    if(c.holiday&&state==='CLOSED')detail='święto giełdowe · '+detail;
    return {state,label:LABEL[state]||state,detail:detail+` · NY ${c.nyTime}`};
  }
  return {calc,describe,LABEL};
})();

function makeYahooFeed(){
  const st={}; for(const k of SYMBOLS)st[k]={px:0,time:0,fresh:false,q:[],v:1e-6,dv:0,fq:0,e12:0,e26:0,sig:0,fb:0,fs:0,volS:0,volL:0,vol:-1,
    bid:0,ask:0,bidSize:0,askSize:0,lastSide:1,chg:null,name:'',ext:false,state:''};
  const L={label:'Yahoo Finance',status:'off',onstatus:null,market:'',every:5000,lastOk:0,error:'',fresh:true};
  const set=s=>{if(L.status!==s){L.status=s;L.onstatus&&L.onstatus(s)}};
  const th=Math.tanh;
  function onRound(r){
    if(!r)return;
    if(r.every)L.every=r.every;
    if(!r.ok){L.error=r.error||'błąd';if(L.status==='live')set('reconnect');return}
    L.error=''; L.lastOk=r.t||Date.now(); if(r.market)L.market=r.market;
    for(const q of r.quotes||[]){const s=st[q.sym]; if(!s||!(q.price>0))continue;
      Object.assign(s,{bid:+q.bid||0,ask:+q.ask||0,bidSize:+q.bidSize||0,askSize:+q.askSize||0,chg:q.changePct,name:q.name||'',ext:!!q.ext,state:q.state||''});
      const t=+q.time||0;
      if(q.price!==s.px||t!==s.time){
        // wolumen od ostatniego notowania (akcje × cena); stronę oceniamy regułą ticku
        const dv=s.vol>=0&&q.volume>=s.vol?q.volume-s.vol:0;
        if(s.px){const side=q.price>s.px?1:q.price<s.px?-1:s.lastSide; s.lastSide=side; const usd=dv*q.price; if(side>0)s.fb=0.8*s.fb+0.2*usd;else s.fs=0.8*s.fs+0.2*usd;
          s.volS=0.7*s.volS+0.3*dv*q.price; s.volL=0.97*s.volL+0.03*dv*q.price}
        s.px=q.price; s.time=t; s.fresh=true;
      }
      if(q.volume>=0)s.vol=q.volume;
    }
    if(L.status==='reconnect')set('live');
  }
  // przeliczenie wskaźników na serii notowań (jeden punkt = jedno nowe notowanie, ~co kilka sekund)
  function indicators(a,s){
    const p=s.px, q=s.q, prev=q.length?q[q.length-1]:p; q.push(p); if(q.length>600)q.shift();
    const r=Math.log(p/prev)||0; s.v=0.94*s.v+0.06*r*r; const sd=Math.max(2e-5,Math.sqrt(s.v)), n=q.length;
    a.vol=Math.max(2e-6,sd/5);
    const back=k=>q[Math.max(0,n-1-k)];
    const mom=th(Math.log(p/back(12))/(sd*Math.sqrt(12))/1.5);
    const trend=th(Math.log(p/back(120))/(sd*Math.sqrt(120))/1.5);
    if(!s.fq)s.fq=p; s.fq+=(p-s.fq)*0.04; const d=p-s.fq; s.dv=0.97*s.dv+0.03*d*d; const z=th(-d/(Math.sqrt(s.dv)||p*1e-4)/1.5);
    let g=0,l=0; for(let i=Math.max(1,n-14);i<n;i++){const c=q[i]-q[i-1]; c>0?g+=c:l-=c} const rsi=g+l?100*g/(g+l):50;
    if(!s.e12)s.e12=s.e26=p; s.e12+=(p-s.e12)*2/13; s.e26+=(p-s.e26)*2/27; const mac=s.e12-s.e26; s.sig+=(mac-s.sig)*2/10;
    const macd=th((mac-s.sig)/(p*sd*1.5||1));
    const vol=s.volL?th(s.volS/s.volL-1)*Math.sign(mom):0;
    const obi=s.bidSize+s.askSize>0?(s.bidSize-s.askSize)/(s.bidSize+s.askSize):0;
    const flow=s.fb+s.fs?(s.fb-s.fs)/(s.fb+s.fs):0;
    const T={RSI:th((50-rsi)/25),MACD:macd,Momentum:mom,'Z-score':z,Wolumen:vol,'Imbalans OB':obi,'Przepływ':flow,Trend:trend};
    for(const k of INDICATORS)a.ind[k]+=((T[k]||0)-a.ind[k])*0.5;
    a.score=clamp(INDICATORS.reduce((t,k)=>t+a.ind[k]*WEIGHTS[k],0)*1.9,-1,1);
    a.regime=a.ind.Trend>0.3?'trend↑':a.ind.Trend<-0.3?'trend↓':'range';
  }
  // przybliżona księga: Yahoo podaje tylko najlepszy bid/ask i ich wielkości, głębsze poziomy są modelem
  function book(a,s){
    const p=a.price, bid=s.bid>0&&s.bid<p*1.02?s.bid:0, ask=s.ask>0&&s.ask>p*0.98?s.ask:0;
    let b0=bid&&ask&&bid<ask?bid:p*(1-1e-4), a0=bid&&ask&&bid<ask?ask:p*(1+1e-4);
    const tick=Math.max(0.01,(a0-b0)/2,p*5e-5), imb=a.ind['Imbalans OB'], bids=[],asks=[];
    for(let i=0;i<20;i++){const base=0.6+i*0.09+0.25*Math.sin(i*1.7+a.sym.length);
      bids.push([b0-i*tick*2,Math.max(0.05,base*(1+imb*0.6))]); asks.push([a0+i*tick*2,Math.max(0.05,base*(1-imb*0.6))])}
    a.book={bids,asks,tick};
  }
  L.start=async(timeout=8000)=>{
    if(!window.sgYahoo)return false;
    window.sgYahoo.onQuotes(onRound);
    let r=null; try{r=await Promise.race([window.sgYahoo.start(SYMBOLS),new Promise(res=>setTimeout(()=>res(null),timeout))])}catch(e){r={ok:false,error:e.message}}
    if(r)onRound(r);
    const ok=SYMBOLS.some(k=>st[k].px>0);
    if(!ok){L.error=r&&r.error||'brak odpowiedzi z Yahoo';set('off');return false}
    set('live'); return true;
  };
  // historia startowa z 1-minutowych świec (ostatnie ~3 godziny sesji), żeby wykresy i wskaźniki nie startowały od zera
  L.backfill=async S=>{
    await Promise.all(S.assets.map(async a=>{
      const s=st[a.sym]; let cs=null;
      try{const r=await window.sgYahoo.chart(a.sym,'1m'); if(r&&r.ok&&r.candles.length>10)cs=r.candles}catch(e){}
      const closes=cs?cs.slice(-180).map(c=>c.c):null, H=a.hist.length, p0=s.px||(closes?closes[closes.length-1]:a.price);
      const val=i=>{if(!closes)return p0; const f=i/(H-1)*(closes.length-1),j=Math.floor(f),t=f-j; return closes[j]*(1-t)+closes[Math.min(j+1,closes.length-1)]*t};
      let fair=val(0);
      for(let i=0;i<H;i++){const p=val(i);a.hist[i]=p;fair+=(p-fair)*0.006;a.fairHist[i]=fair;a.volHist[i]=0.3}
      // ostatni punkt historii = bieżące notowanie (także po sesji)
      a.hist[H-1]=p0; a.price=p0; a.fair=fair;
      if(closes){const sc=L.every/60000; s.q=closes.slice(-120);
        for(let i=1;i<s.q.length;i++){const r=Math.log(s.q[i]/s.q[i-1])||0; s.v=0.94*s.v+0.06*r*r*sc}
        s.e12=s.e26=s.fq=s.q[0]; for(const c of s.q){s.e12+=(c-s.e12)*2/13;s.e26+=(c-s.e26)*2/27;s.fq+=(c-s.fq)*0.04}
        const vv=cs.slice(-60).map(c=>c.v*c.c); s.volL=s.volS=(vv.reduce((x,y)=>x+y,0)/vv.length||0)*sc;}
      else s.q=[p0];
      s.fresh=true;
    }));
  };
  // jeden tick (200 ms): cena trzymana do następnego notowania; wskaźniki liczone tylko przy nowym notowaniu
  L.update=a=>{
    const s=st[a.sym]; if(!s.px)return false;
    const prev=a.price, p=s.px; a.price=p; a.fresh=false;
    if(s.fresh){s.fresh=false;a.fresh=true;indicators(a,s); a.chg=s.chg; a.name=s.name; a.ext=s.ext}
    a.fair+=((s.fq||p)-a.fair)*0.05;
    a.hist.push(p);a.hist.shift(); a.fairHist.push(a.fair);a.fairHist.shift();
    const v=clamp(s.volL?s.volS/s.volL*0.5:0.3,0,3); a.volHist.push(v);a.volHist.shift();
    if(!a.cur)a.cur={o:prev,h:prev,l:prev,c:prev,v:0,n:0};
    a.cur.h=Math.max(a.cur.h,p);a.cur.l=Math.min(a.cur.l,p);a.cur.c=p;a.cur.v+=v;a.cur.n++;
    if(a.cur.n>=10){a.candles.push(a.cur);if(a.candles.length>80)a.candles.shift();a.cur=null}
    const bw=p*0.0004, key=(Math.round(p/bw)*bw).toPrecision(7); a.profile.set(key,(a.profile.get(key)||0)+v);
    if(a.profile.size>400)a.profile.delete(a.profile.keys().next().value);
    a.scoreHist.push(a.score); if(a.scoreHist.length>900)a.scoreHist.shift();
    book(a,s);
    return true;
  };
  L.poll=()=>{try{window.sgYahoo&&window.sgYahoo.poll()}catch(e){}};
  return L;
}

const SOURCES={
  auto:{label:'Auto (Yahoo, inaczej symulacja)'},
  yahoo:{label:'Yahoo Finance · notowania',feed:makeYahooFeed()},
  sim:{label:'Symulacja'}
};
