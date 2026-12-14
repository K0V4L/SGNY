/* ===== OKNO „SPÓŁKI”: wybór akcji do śledzenia i generowania sygnałów =====
   Lista jest w localStorage (WATCH w core.js). Wyszukiwarka działa przez proces główny (Yahoo lub Twelve Data) (window.sgData.search);
   bez aplikacji (wersja web) można wpisać sam ticker. Zapis przeładowuje stronę, bo zmienia się zestaw paneli i sesja papierowa. */
const Watch=(()=>{
  const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const css=`
.wl{position:fixed;inset:0;z-index:55;background:#0008;display:grid;place-items:center}.wl[hidden]{display:none}
.wl form{background:#0e1320;border:1px solid var(--line);border-radius:12px;padding:18px;width:min(560px,94vw);max-height:90vh;display:flex;flex-direction:column;gap:10px;box-shadow:0 24px 60px #000c}
.wl h2{margin:0;font:700 16px var(--sans)}.wl p{margin:0;color:var(--dim);font-size:11px}
.wl .srch{position:relative}
.wl input{width:100%;font:13px var(--mono);color:var(--ink);background:#111827;border:1px solid var(--line);border-radius:8px;padding:9px 10px}
.wl input:focus-visible,.wl button:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.wl .res{position:absolute;left:0;right:0;top:calc(100% + 4px);background:#111827;border:1px solid var(--line);border-radius:8px;max-height:260px;overflow:auto;z-index:2;box-shadow:0 12px 30px #000a}
.wl .res[hidden]{display:none}
.wl .res button{display:flex;gap:10px;width:100%;text-align:left;background:none;border:0;color:var(--ink);font:12px var(--mono);padding:8px 10px;cursor:pointer}
.wl .res button:hover,.wl .res button.on{background:#8f7bff22}.wl .res b{min-width:70px}.wl .res i{font-style:normal;color:var(--dim);margin-left:auto;white-space:nowrap}
.wl .res .msg{padding:8px 10px;color:var(--dim);font-size:12px}
.wl ol{list-style:none;margin:0;padding:0;overflow:auto;display:grid;gap:4px;min-height:60px}
.wl li{display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--line);border-radius:8px;background:#0b0f19}
.wl li .sw{width:10px;height:10px;border-radius:3px;flex:none}.wl li b{min-width:70px}.wl li span{color:var(--dim);font-size:12px;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wl li button{width:28px;height:28px;border-radius:6px;border:1px solid var(--line);background:#111827;color:var(--ink);cursor:pointer;font:14px var(--sans)}
.wl li button:disabled{opacity:.3;cursor:default}.wl li .x:hover{color:var(--sell)}
.wl .cnt{color:var(--dim);font-size:11px}.wl .warn{color:var(--warn);font-size:11px;min-height:14px}
.wl .pop{display:flex;flex-wrap:wrap;gap:5px;align-items:center}.wl .pop>span{color:var(--dim);font-size:11px;margin-right:2px}
.wl .pop button{font:600 11px var(--mono);color:var(--ink);background:#111827;border:1px solid var(--line);border-radius:999px;padding:4px 9px;min-height:26px;cursor:pointer}
.wl .pop button:hover{border-color:var(--acc)}.wl .pop button:disabled{opacity:.35;cursor:default}
.wl .row{display:flex;gap:8px;justify-content:flex-end;align-items:center}
.wl .row .l{margin-right:auto}
.wl .row button{font:600 13px var(--mono);color:var(--ink);background:#111827;border:1px solid var(--line);border-radius:8px;padding:8px 14px;cursor:pointer;min-height:36px}
.wl .row button[type=submit]{background:var(--acc);border-color:var(--acc);color:#07090f}
.wl .row button:disabled{opacity:.4;cursor:default}`;
  let dlg, list=[], results=[], sel=-1, timer=null, qn=0;
  const $=s=>dlg.querySelector(s);
  function colors(){return list.map((x,i)=>WATCH.PALETTE[i%WATCH.PALETTE.length])}
  function render(){
    const col=colors();
    $('ol').innerHTML=list.map((x,i)=>`<li><i class="sw" style="background:${col[i]}"></i><b>${esc(x.sym)}</b><span>${esc(x.name||'')}</span>
      <button type="button" data-up="${i}" ${i?'':'disabled'} aria-label="Przesuń ${esc(x.sym)} wyżej" title="Wyżej">↑</button>
      <button type="button" data-down="${i}" ${i<list.length-1?'':'disabled'} aria-label="Przesuń ${esc(x.sym)} niżej" title="Niżej">↓</button>
      <button type="button" class="x" data-del="${i}" ${list.length>WATCH.MIN?'':'disabled'} aria-label="Usuń ${esc(x.sym)}" title="Usuń">×</button></li>`).join('');
    $('.cnt').textContent=`${list.length} z ${WATCH.MAX} (najmniej ${WATCH.MIN}) · pierwsza spółka jest domyślna w panelach`;
    $('.pop').innerHTML='<span>Popularne:</span>'+WATCH.POPULAR.map((x,i)=>{const on=list.some(y=>y.sym===x.sym);
      return `<button type="button" data-pop="${i}" ${on||list.length>=WATCH.MAX?'disabled':''} title="${esc(on?x.sym+' już jest na liście':'Dodaj '+x.name)}">${esc(x.tag?x.tag+" · "+x.sym:x.sym)}</button>`}).join('');
    const same=list.map(x=>x.sym).join()===SYMBOLS.join();
    $('[type=submit]').disabled=same||list.length<WATCH.MIN;
    $('input').disabled=list.length>=WATCH.MAX; $('input').placeholder=list.length>=WATCH.MAX?`Limit ${WATCH.MAX} spółek — usuń którąś, aby dodać`:(window.sgData?'Szukaj: nazwa lub ticker (np. AMD, Coca-Cola, SPY)':'Wpisz ticker (np. AMD) i Enter');
  }
  function showResults(msg){
    const r=$('.res');
    if(msg){r.innerHTML=`<div class="msg">${esc(msg)}</div>`;r.hidden=false;return}
    if(!results.length){r.hidden=true;return}
    r.innerHTML=results.map((x,i)=>`<button type="button" data-add="${i}" class="${i===sel?'on':''}"><b>${esc(x.sym)}</b>${esc(x.name)}<i>${esc(x.exch||'')}${x.type==='ETF'?' · ETF':''}</i></button>`).join('');
    r.hidden=false;
  }
  function add(x){
    if(!x)return; const sym=String(x.sym).toUpperCase();
    if(!WATCH.RE.test(sym)){$('.warn').textContent='Nieprawidłowy ticker.';return}
    if(list.some(y=>y.sym===sym)){$('.warn').textContent=`${sym} już jest na liście.`;return}
    if(list.length>=WATCH.MAX)return;
    list.push({sym,name:x.name||sym,px:0}); $('input').value=''; results=[]; sel=-1; showResults(); $('.warn').textContent=''; render(); $('input').focus();
  }
  async function search(q){
    const n=++qn; q=q.trim(); if(!q){results=[];showResults();return}
    if(!window.sgData){const s=q.toUpperCase(); results=WATCH.RE.test(s)?[{sym:s,name:'(bez sprawdzania — wersja web)'}]:[]; sel=0; showResults(results.length?'':'Wpisz sam ticker, np. AMD'); return}
    showResults('Szukam…');
    let r; try{r=await window.sgData.search(q)}catch(e){r={ok:false,error:e.message}}
    if(n!==qn)return;
    if(!r||!r.ok){results=[];showResults('Wyszukiwarka nie odpowiada'+(r&&r.error?': '+r.error:''));return}
    results=r.items.filter(x=>!list.some(y=>y.sym===x.sym)); sel=results.length?0:-1;
    showResults(results.length?'':'Brak akcji ani ETF-ów pasujących do „'+q+'”');
  }
  function build(){
    const s=document.createElement('style');s.textContent=css;document.head.appendChild(s);
    dlg=document.createElement('div');dlg.className='wl';dlg.hidden=true;
    dlg.innerHTML=`<form><h2>Spółki do śledzenia</h2>
      <p>Wybierz akcje lub ETF-y z giełd USA. Indeksy (S&amp;P 500, NASDAQ, Dow Jones, Russell 2000) dodasz jako ETF-y, którymi da się handlować. Dla każdej aplikacja pobiera notowania i liczy sygnały KUP/SPRZEDAJ. Zapis uruchamia nową sesję papierową.</p>
      <div class="srch"><input type="search" autocomplete="off" spellcheck="false" aria-label="Szukaj spółki"><div class="res" hidden></div></div>
      <div class="pop" role="group" aria-label="Popularne akcje i indeksy"></div>
      <div class="warn" role="status"></div><ol></ol><div class="cnt"></div>
      <div class="row"><button type="button" class="l" data-def>Przywróć domyślne</button><button type="button" data-x>Anuluj</button><button type="submit">Zapisz i przeładuj</button></div></form>`;
    document.body.appendChild(dlg);
    const inp=$('input');
    inp.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(()=>search(inp.value),250)});
    inp.addEventListener('keydown',e=>{
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){if(!results.length)return;e.preventDefault();sel=(sel+(e.key==='ArrowDown'?1:-1)+results.length)%results.length;showResults()}
      else if(e.key==='Enter'){e.preventDefault();if(results[sel])add(results[sel]);else if(!window.sgData)search(inp.value).then(()=>add(results[0]))}
      else if(e.key==='Escape'&&!$('.res').hidden){e.stopPropagation();results=[];showResults()}});
    $('.pop').addEventListener('click',e=>{const b=e.target.closest('[data-pop]');if(b&&!b.disabled)add(WATCH.POPULAR[+b.dataset.pop])});
    $('.res').addEventListener('click',e=>{const b=e.target.closest('[data-add]');if(b)add(results[+b.dataset.add])});
    $('ol').addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.disabled)return;
      const d=b.dataset;
      if(d.del!==undefined)list.splice(+d.del,1);
      else if(d.up!==undefined){const i=+d.up;[list[i-1],list[i]]=[list[i],list[i-1]]}
      else if(d.down!==undefined){const i=+d.down;[list[i+1],list[i]]=[list[i],list[i+1]]}
      render()});
    $('[data-def]').addEventListener('click',()=>{list=WATCH.DEF.map(x=>({...x}));render()});
    $('[data-x]').addEventListener('click',close);
    dlg.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
    dlg.addEventListener('click',e=>{if(e.target===dlg)close()});
    $('form').addEventListener('submit',e=>{e.preventDefault();
      // zachowaj znane ceny, żeby symulacja startowała z właściwego poziomu
      const known=Object.fromEntries(WATCH.list.map(x=>[x.sym,x]));
      for(const a of SIM.assets)if(known[a.sym])known[a.sym].px=a.price;
      if(!WATCH.save(list.map(x=>({...x,px:known[x.sym]?known[x.sym].px:0})))){$('.warn').textContent='Nie udało się zapisać listy.';return}
      location.reload()});
  }
  function open(){if(!dlg)build(); list=WATCH.list.map(x=>({...x})); results=[]; showResults(); $('.warn').textContent=''; render(); dlg.hidden=false; setTimeout(()=>$('input').focus(),30)}
  function close(){if(dlg)dlg.hidden=true}
  function init(){
    // przycisk w pasku górnym, obok „Panele”
    const b=document.createElement('button'); b.type='button'; b.className='wlb'; b.textContent=`Spółki · ${SYMBOLS.length}`; b.title='Wybierz akcje do śledzenia';
    b.style.cssText='font:600 13px var(--mono);color:var(--ink);background:#111827;border:1px solid var(--line);border-radius:8px;padding:8px 12px;min-height:36px;cursor:pointer';
    b.addEventListener('click',open);
    const pm=document.querySelector('.top .pm'); (pm||document.querySelector('.top .clock')).before(b);
  }
  return {init,open,close};
})();
