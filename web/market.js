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
// w Node (proces główny Electron, testy) ten sam kalendarz jest dostępny przez require
if(typeof module!=='undefined'&&module.exports)module.exports=MARKET;
