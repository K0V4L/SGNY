/* ===== ŹRÓDŁA DANYCH: Yahoo Finance, Alpaca, Twelve Data, EODHD, Stooq (przez proces główny Electron) i symulacja =====
   Żaden z dostawców nie daje darmowego strumienia na żywo, więc proces główny (macos/feed.js + macos/providers/)
   odpytuje notowania co kilka sekund (dostawcy z limitami rzadziej) i wysyła je do strony przez preload:
     window.sgData.start(symbole, dostawca) → Promise<Runda>  uruchamia odpytywanie, zwraca pierwszą rundę
     window.sgData.onQuotes(fn)    → fn(Runda) po każdej rundzie
     window.sgData.chart(sym, iv)  → Promise<{ok, candles:[{t,o,h,l,c,v}], error?}>  historia świec
     window.sgData.poll()          → wymusza natychmiastowe odpytanie
   Runda = {ok, provider, label, t, every, market, budget:{used,perDay,perMin}, note, error?, quotes:[{sym, price, time, ext, state, bid, ask, bidSize, askSize,
            volume, prevClose, changePct, name, currency}]}
   W przeglądarce (bez Electron) sgData nie istnieje — dostawcy blokują zapytania z przeglądarek albo wymagają ukrytych kluczy, więc działa symulacja.
   Feed liczy z notowań wskaźniki, score i przybliżoną księgę (z bid/ask) tym samym kontraktem co symulator. */

function makeRemoteFeed(id,label){
  const st={}; for(const k of SYMBOLS)st[k]={px:0,time:0,fresh:false,q:[],v:1e-6,dv:0,fq:0,e12:0,e26:0,sig:0,fb:0,fs:0,volS:0,volL:0,vol:-1,
    bid:0,ask:0,bidSize:0,askSize:0,lastSide:1,chg:null,name:'',ext:false,state:'',
    strat:STRAT.create(),mk:-1,mc:0,fillNext:false,sigQ:[]};
  const L={id,label,status:'off',onstatus:null,market:'',every:5000,lastOk:0,error:'',fresh:true,budget:null,note:''};
  const set=s=>{if(L.status!==s){L.status=s;L.onstatus&&L.onstatus(s)}};
  const th=Math.tanh;
  // strategia (web/strategy.js) na świecach 1-min budowanych z notowań sesji regularnej
  function minLeft(t){const c=MARKET.calc(t);return c.close?(c.close-t)/60000:0}
  function strat(sym,s,price,t){
    const key=Math.floor(t/60000), out=[];
    if(s.mk>=0&&key!==s.mk){const x=STRAT.onBar(s.strat,s.mk*60000,s.mc,minLeft((s.mk+1)*60000)); if(x){out.push(x); if(x.side==='BUY')s.fillNext=true}}
    else if(s.fillNext){STRAT.filled(s.strat,price);s.fillNext=false} // cena wejścia = pierwsze notowanie po sygnale
    s.mk=key; s.mc=price;
    const q=STRAT.onQuote(s.strat,price,t); if(q)out.push(q);
    for(const x of out)s.sigQ.push(x);
  }
  function onRound(r){
    if(!r||(r.provider&&r.provider!==id))return; // runda innego dostawcy (np. po przełączeniu w trybie auto)
    if(r.every)L.every=r.every; if(r.budget)L.budget=r.budget; if(r.note!==undefined)L.note=r.note;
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
        if(!s.ext&&(!s.state||s.state==='REGULAR')&&MARKET.calc(t||Date.now()).state==='REGULAR')strat(q.sym,s,q.price,t||Date.now());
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
    // 8 wskaźników zostaje jako podgląd w panelach; o sygnałach decyduje strategia (web/strategy.js)
    a.score=STRAT.score(s.strat);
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
  // automat na koncie papierowym: strategia pamięta pozycje z Alpaki (np. po ponownym uruchomieniu aplikacji),
  // a pozycję zamkniętą w Alpace przez stop-loss / take-profit przestaje uważać za otwartą
  L.syncPositions=(list,now=Date.now())=>{
    const by={}; for(const p of list||[])if(p&&p.side==='long'&&p.qty>0&&p.avg>0)by[p.sym]=p;
    for(const k in st){const s=st[k],sp=s.strat;
      if(by[k]&&!sp.pos){sp.pos={e:by[k].avg,t:now};s.fillNext=false}
      else if(!by[k]&&sp.pos&&!s.fillNext&&now-sp.pos.t>180000)sp.pos=null;
    }
  };
  let acctHooked=false;
  L.start=async(timeout=8000)=>{
    if(!window.sgData)return false;
    window.sgData.onQuotes(onRound);
    if(!acctHooked&&window.sgData.onAccount){acctHooked=true; window.sgData.onAccount(a=>{if(a&&a.auto&&Array.isArray(a.list)&&L.status==='live')L.syncPositions(a.list)})}
    let r=null; try{r=await Promise.race([window.sgData.start(SYMBOLS,id),new Promise(res=>setTimeout(()=>res(null),timeout))])}catch(e){r={ok:false,error:e.message}}
    if(r)onRound(r);
    const ok=SYMBOLS.some(k=>st[k].px>0);
    if(!ok){L.error=r&&r.error||'brak odpowiedzi: '+label;set('off');return false}
    set('live'); return true;
  };
  // historia startowa z 1-minutowych świec (ostatnie ~3 godziny sesji), żeby wykresy i wskaźniki nie startowały od zera;
  // zawsze z Yahoo (backfill), żeby nie zużywać limitów płatnych dostawców
  L.backfill=async S=>{
    await Promise.all(S.assets.map(async a=>{
      const s=st[a.sym]; let cs=null;
      try{const r=await window.sgData.chart(a.sym,'1m',{backfill:true}); if(r&&r.ok&&r.candles.length>10)cs=r.candles}catch(e){}
      const closes=cs?cs.slice(-180).map(c=>c.c):null, H=a.hist.length, p0=s.px||(closes?closes[closes.length-1]:a.price);
      const val=i=>{if(!closes)return p0; const f=i/(H-1)*(closes.length-1),j=Math.floor(f),t=f-j; return closes[j]*(1-t)+closes[Math.min(j+1,closes.length-1)]*t};
      let fair=val(0);
      for(let i=0;i<H;i++){const p=val(i);a.hist[i]=p;fair+=(p-fair)*0.006;a.fairHist[i]=fair;a.volHist[i]=0.3}
      // ostatni punkt historii = bieżące notowanie (także po sesji)
      a.hist[H-1]=p0; a.price=p0; a.fair=fair;
      if(cs){const cur=Math.floor(Date.now()/60000)*60000; STRAT.seed(s.strat,cs.filter(c=>c.t<cur).map(c=>c.c)); s.mk=-1}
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
    a.stratSig=s.sigQ.length?s.sigQ.shift():null; // najwyżej jeden sygnał strategii na tick (200 ms)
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
  L.poll=()=>{try{window.sgData&&window.sgData.poll()}catch(e){}};
  return L;
}

// kolejność ma znaczenie: tryb auto próbuje po kolei (dostawcy bez klucza odpadają od razu)
const SOURCES={
  auto:{label:'Auto (pierwsze działające)'},
  yahoo:{label:'Yahoo Finance · notowania',feed:makeRemoteFeed('yahoo','Yahoo Finance')},
  alpaca:{label:'Alpaca · IEX, klucz API',feed:makeRemoteFeed('alpaca','Alpaca')},
  twelvedata:{label:'Twelve Data · klucz API',feed:makeRemoteFeed('twelvedata','Twelve Data')},
  eodhd:{label:'EODHD · klucz API',feed:makeRemoteFeed('eodhd','EODHD')},
  stooq:{label:'Stooq.pl · CSV',feed:makeRemoteFeed('stooq','Stooq')},
  sim:{label:'Symulacja'}
};
// odstęp czasu po polsku (np. „2 h 26 min”, „45 s”)
const durTxt=ms=>{const s=Math.round(ms/1000);if(s<120)return s+' s';const m=Math.round(s/60);return m<120?m+' min':Math.floor(m/60)+' h '+(m%60)+' min'};
