/* ===== VALUE INVESTING NA STRONIE: wycena śledzonych spółek → wejścia paneli i sygnały =====
   Dane: proces główny (macos/value/data.js, fundamenty z Yahoo, skan co ≤ 6 h) przez window.sgData.value().
   W symulacji (i w wersji web bez Electron) — udawane, stałe fundamenty z ceny startowej (deterministyczne z symbolu).
   Co tick (SIM.step) VAL.update(a) przelicza wycenę przy BIEŻĄCEJ cenie (web/value-model.js) i ustawia kontrakt paneli:
     a.val    = wynik modelu: fair, margin, score (0–10), pillars, drawdown, pick, status, exit
     a.fair   = wartość godziwa (linia „model” w panelach), a.fairHist wypełniana nią przy zmianie wyceny
     a.ind[n] = 8 wejść (INDICATORS w core.js) w zakresie −1…+1: 6 filarów (pkt−1), margines bezpieczeństwa, spadek od szczytu
     a.score  = −1…+1: 55% margines (±40% → ±1) + 45% ocena jakości ((ocena−5)/5)
     a.valSig = sygnał przy zmianie stanu: KUP (spółka stała się okazją, brak pozycji), SPRZEDAJ (pozycja i powód wyjścia)
   Pozycje papierowe na stronie (a.pos) są osobne od portfela automatu w Alpace (V.held — pokazywany w panelach jako ●). */
const VAL=(()=>{
  const PILL=['niskie C/Z','niskie C/WK','silne wolne przepływy','niskie zadłużenie','wysokie ROE','fosa ekonomiczna'];
  const V={data:{},held:{},opt:{...VMODEL.P},log:[],t:0,source:'',busy:false,msg:'',status:{},loaded:false};
  // --- dane udawane: fundamenty liczone raz z ceny startowej ---
  const h=(s,k)=>{let x=2166136261;for(const c of s+k)x=Math.imul(x^c.charCodeAt(0),16777619);return((x>>>0)%10000)/10000};
  function mock(a){
    const s=a.sym,r=k=>h(s,k),p=a.price; if(ETF.test(s))return null;
    const pe=5+r('pe')*13, pb=0.7+r('pb')*1.8, sh=1e9*(0.3+r('sh')*5), eps=p/pe;
    return {sym:s,name:NAMES[s]||s,price:p,eps,bvps:p/pb,pe,pb,shares:sh,cap:p*sh,fcf:eps*sh*(0.7+r('fcf')*0.7),debtToEquity:10+r('de')*130,
      roe:0.08+r('roe')*0.22,opMargin:0.04+r('om')*0.35,grossMargin:0.2+r('gm')*0.55,revenueGrowth:-0.02+r('rg')*0.12,earningsGrowth:r('eg')*0.12,
      divYield:r('dy')*0.04,high52:p*(1.05+r('hi')*0.5),low52:p*(0.7+r('lo')*0.2),mock:true};
  }
  const ETF=/^(SPY|QQQ|DIA|IWM|VOO|VTI|IVV|RSP|XL[A-Z]|SMH|SOXX|ARKK|GLD|SLV|TLT|EFA|EEM|VEA|VWO|SCHD)$/;
  const pts=(e,n)=>{const p=e&&e.pillars&&e.pillars.find(x=>x.name===n);return p?p.pts:null};
  const inPos=a=>a.pos>1e-9;
  V.update=a=>{
    let raw=V.data[a.sym]; if(!raw&&ETF.test(a.sym))raw={sym:a.sym,etf:true};
    if(!raw&&!SIM.feed){raw=V.data[a.sym]=mock(a)||{sym:a.sym,etf:true}}
    // cena ze skanu i bieżąca bardzo się różnią (np. podział akcji, inne źródło) → wycena nieaktualna
    if(raw&&!raw.mock&&raw.price>0&&Math.abs(a.price/raw.price-1)>0.5)raw={sym:a.sym,stale:true};
    if(!raw||raw.etf||raw.stale||!(raw.eps!=null||raw.fair)){
      a.val={sym:a.sym,none:true,status:raw&&raw.etf?'ETF — bez wyceny':raw&&raw.stale?'wycena nieaktualna':V.loaded?'brak danych fundamentalnych':'czekam na skan fundamentów'};
      for(const n of INDICATORS)a.ind[n]+=(0-a.ind[n])*0.2; a.score*=0.8; return;
    }
    const e=VMODEL.evaluate({...raw,price:a.price},V.opt);
    const pos=inPos(a), exit=pos?VMODEL.exitReason(e,V.opt):null;
    e.status=e.pick&&!pos?'KUP':exit?'SPRZEDAJ':pos?'TRZYMAJ':'OBSERWUJ'; e.exit=exit; e.held=!!V.held[a.sym];
    a.val=e;
    if(e.fair>0){ if(a._vf!==e.fair){a._vf=e.fair; a.fairHist.fill(e.fair)} a.fair=e.fair } else a.fair=a.price;
    const m=e.margin??0, dd=e.drawdown??0, q=e.score??5;
    const T={'Margines':clamp(m/0.4,-1,1),'Od szczytu':clamp(dd/0.15-1,-1,1)};
    INDICATORS.forEach((n,i)=>{ if(i<PILL.length){const p=pts(e,PILL[i]); T[n]=p==null?0:p-1} });
    for(const n of INDICATORS)a.ind[n]+=((T[n]||0)-a.ind[n])*0.25;
    a.score=clamp(0.55*clamp(m/0.4,-1,1)+0.45*(q-5)/5,-1,1);
    // sygnał tylko przy zmianie stanu (bez powtórzeń co tick)
    const prev=V.status[a.sym]; V.status[a.sym]=e.status;
    if(prev!==e.status&&(e.status==='KUP'||e.status==='SPRZEDAJ')){
      const buy=e.status==='KUP';
      const reasons=INDICATORS.map(n=>({name:n,value:a.ind[n]})).sort((x,y)=>buy?y.value-x.value:x.value-y.value).slice(0,3);
      a.valSig={side:buy?'BUY':'SELL',why:buy?`margines ${Math.round(m*100)}% · ocena ${q}/10`:exit,reasons,
        conf:buy?clamp(0.5+m*0.8+(q-5)/25,0.5,0.95):0.95,margin:m,quality:q};
    }
  };
  // dane z procesu głównego (Electron): fundamenty śledzonych spółek, portfel automatu, progi, dziennik
  V.load=async()=>{
    if(!window.sgData||!window.sgData.value)return;
    try{const r=await window.sgData.value(SYMBOLS); if(!r||!r.ok)return;
      for(const e of r.list||[])V.data[e.sym]=e;
      V.held=r.held||{}; V.log=r.log||[]; V.t=r.t||0; V.source=r.source||''; V.busy=!!r.busy; V.msg=r.msg||''; V.auto=!!r.on;
      if(r.opt)V.opt={...VMODEL.P,...r.opt}; V.loaded=!!r.t;
    }catch(e){}
  };
  V.pts=pts;
  // co minutę; dopóki nie ma skanu (pierwszy trwa ok. minuty) — co 8 s
  if(typeof window!=='undefined'&&window.sgData&&window.sgData.value){const loop=()=>V.load().finally(()=>{const t=setTimeout(loop,V.loaded?60000:8000); t&&t.unref&&t.unref()}); loop()}
  return V;
})();
