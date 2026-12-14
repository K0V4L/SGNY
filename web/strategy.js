/* ===== STRATEGIA: powrót do średniej na świecach 1-minutowych (od v1.0.x, po backteście 12.2026) =====
   Jedno podejście zamiast mieszanki 8 wskaźników. Tylko pozycje długie (kupno i zamknięcie).
   WEJŚCIE (KUP), sprawdzane na zamknięciu każdej minuty sesji regularnej:
     Z = (cena − średnia 120 min) / odchylenie 120 min;  KUP gdy Z < −2,5 (cena mocno poniżej średniej z 2 godzin)
     i do końca sesji zostało więcej niż 5 min.
   WYJŚCIE (SPRZEDAJ = zamknięcie pozycji), pierwsze, które wystąpi:
     stop-loss −1% i take-profit +2% od ceny wejścia — sprawdzane przy KAŻDYM notowaniu,
     powrót ceny do średniej 60 min, limit czasu 120 min, 5 min przed końcem sesji — na zamknięciu minuty.
   Ten sam plik liczy sygnały w aplikacji (web/live.js) i w backteście (backtest/), więc wynik testu dotyczy dokładnie tego kodu. */
const STRAT=(()=>{
  const P={N:120, EXIT_N:60, Z:2.5, SL:0.01, TP:0.02, MAX_MIN:120, EOD_MIN:5, KEEP:200};
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  const create=()=>({c:[], pos:null, z:0, mean:0, mean60:0});
  function stats(s){
    const c=s.c, n=c.length; if(n<P.N){s.z=0;return false}
    let m=0,m2=0; for(let i=n-P.N;i<n;i++){m+=c[i];m2+=c[i]*c[i]} m/=P.N;
    const sd=Math.sqrt(Math.max(0,m2/P.N-m*m)); let x=0; for(let i=n-P.EXIT_N;i<n;i++)x+=c[i];
    s.mean=m; s.mean60=x/P.EXIT_N; s.z=sd>0?(c[n-1]-m)/sd:0; return true;
  }
  // zasiew historią (zamknięcia świec 1-min, od najstarszej)
  function seed(s,closes){s.c=closes.filter(x=>x>0).slice(-P.KEEP); stats(s)}
  const exit=(s,why,px,t)=>{const e=s.pos; s.pos=null; return {side:'SELL',why,price:px,t,entry:e.e,ret:px/e.e-1}};
  /* zamknięcie świecy minutowej: t (ms, początek minuty), c (cena zamknięcia), minLeft (minuty do końca sesji)
     zwraca sygnał {side,why,price,t,z,...} albo null */
  function onBar(s,t,c,minLeft){
    s.c.push(c); if(s.c.length>P.KEEP)s.c.shift();
    const ok=stats(s);
    if(s.pos){
      if(minLeft<=P.EOD_MIN)return exit(s,'koniec sesji',c,t);
      if(t-s.pos.t>=P.MAX_MIN*60000)return exit(s,'limit czasu',c,t);
      if(ok&&c>=s.mean60)return exit(s,'powrót do średniej',c,t);
      return null;
    }
    if(ok&&minLeft>P.EOD_MIN&&s.z<-P.Z){s.pos={e:c,t};return {side:'BUY',why:'cena poniżej średniej',price:c,t,z:s.z}}
    return null;
  }
  // każde notowanie (także w trakcie minuty): stop-loss / take-profit
  function onQuote(s,px,t){
    if(!s.pos||!(px>0))return null;
    if(px<=s.pos.e*(1-P.SL))return exit(s,'stop-loss',px,t);
    if(px>=s.pos.e*(1+P.TP))return exit(s,'take-profit',px,t);
    return null;
  }
  // ustala faktyczną cenę wejścia (np. następne notowanie po sygnale)
  const filled=(s,px)=>{if(s.pos&&px>0)s.pos.e=px};
  // pewność do automatu: KUP rośnie z głębokością odchylenia (Z −2,5 → 70%, Z −4 → 99%), wyjście zawsze 99%
  const conf=sig=>sig.side==='SELL'?0.99:clamp(0.7+(-sig.z-P.Z)*0.2,0.7,0.99);
  // wynik do paneli: +1 = mocno poniżej średniej (kupno), −1 = mocno powyżej
  const score=s=>clamp(-s.z/(P.Z*1.4),-1,1);
  return {P,create,seed,onBar,onQuote,filled,conf,score};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=STRAT;
