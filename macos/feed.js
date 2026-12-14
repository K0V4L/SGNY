// Odpytywanie notowań w procesie głównym, wspólne dla wszystkich dostawców (providers/*.js).
// Żaden z dostawców nie daje darmowego strumienia na żywo, więc notowania są pobierane co kilka sekund lub rzadziej.
// Dla dostawców z limitami (Alpaca, EODHD, Twelve Data, Stooq) odstęp wynika z budżetu zapytań (na minutę i na dzień),
// a poza sesją odpytywanie czeka do otwarcia rynku. Klucze API nie trafiają do strony.
const path = require('path');
const { VALID } = require('./providers/util');
const PROVIDERS = {
  yahoo: require('./providers/yahoo'),
  alpaca: require('./providers/alpaca'),
  eodhd: require('./providers/eodhd'),
  twelvedata: require('./providers/twelvedata'),
  stooq: require('./providers/stooq')
};
let MARKET; try { MARKET = require(path.join(__dirname, 'app', 'market.js')); } catch { MARKET = require('../web/market.js'); }

const SESSION_MIN = 390; // minuty sesji regularnej — na nie rozkładamy dzienny limit
const RESERVE = 0.2;     // część dziennego limitu zostawiona na historię i wyszukiwanie

const P = {
  id: 'yahoo', syms: [], names: {}, every: 5000, timer: null, busy: false, last: null, errors: 0, sink: null, waiters: [],
  keys: () => ({}), limits: () => ({}), usage: { day: '', calls: {}, save: null }, cache: new Map()
};

const today = () => new Date().toISOString().slice(0, 10);
function used(id) { if (P.usage.day !== today()) { P.usage.day = today(); P.usage.calls = {}; } return P.usage.calls[id] || 0; }
function spend(id, n) { if (!n) return; used(id); P.usage.calls[id] = (P.usage.calls[id] || 0) + n; P.usage.save && P.usage.save(P.usage); }
const perMinLog = {}; // znaczniki czasu wydanych kredytów (limit minutowy)
function minuteUsed(id) { const t = Date.now() - 60000; const a = (perMinLog[id] || []).filter(x => x > t); perMinLog[id] = a; return a.length; }
function minuteSpend(id, n) { const a = perMinLog[id] || (perMinLog[id] = []); for (let i = 0; i < n; i++) a.push(Date.now()); }

function limitsOf(id) { const p = PROVIDERS[id]; return { ...(p.defaults || { perDay: 0, perMin: 0 }), ...((P.limits() || {})[id] || {}) }; }

// najkrótszy odstęp odpytywania wynikający z limitów (ms)
function minEvery(id, n) {
  const p = PROVIDERS[id], c = p.cost('quotes', n); if (!c) return 0;
  const L = limitsOf(id); let s = 0;
  if (L.perMin) s = Math.max(s, 60 * c / (L.perMin * 0.9));
  if (L.perDay) s = Math.max(s, SESSION_MIN * 60 * c / (L.perDay * (1 - RESERVE)));
  return Math.ceil(s) * 1000;
}

// czy stać nas na zapytanie o koszcie n (limity minutowe i dzienne)
function afford(id, n) {
  if (!n) return true;
  const L = limitsOf(id);
  if (L.perDay && used(id) + n > L.perDay) return false;
  if (L.perMin && minuteUsed(id) + n > L.perMin) return false;
  return true;
}
function pay(id, n) { spend(id, n); minuteSpend(id, n); }

function keyFor(id) { return (P.keys() || {})[id] || ''; }
function budget(id) { const L = limitsOf(id); return { used: used(id), perDay: L.perDay || 0, perMin: L.perMin || 0 }; }

function marketState() { try { return MARKET.calc().state; } catch { return 'REGULAR'; } }

function every() {
  const p = PROVIDERS[P.id];
  return Math.max(P.every, minEvery(P.id, P.syms.length), p.id === 'stooq' ? 30000 : 0);
}

function delay() {
  if (P.errors) return Math.min(10 * 60000, every() * 2 ** Math.min(P.errors, 5));
  const m = P.last && P.last.market || marketState();
  const closed = m === 'CLOSED' || m === 'PREPRE' || m === 'POSTPOST';
  const p = PROVIDERS[P.id];
  if (closed && p.cost('quotes', 1)) {
    // dostawca z limitami: poza sesją czekamy do otwarcia (najwyżej godzinę, potem sprawdzamy ponownie)
    let wait = 3600000; try { const o = MARKET.calc().open; if (o) wait = Math.min(wait, Math.max(60000, o - Date.now() + 5000)); } catch {}
    return wait;
  }
  return closed ? Math.max(every(), 30000) : every();
}

async function poll() {
  if (P.busy || !P.syms.length) return;
  P.busy = true;
  const id = P.id, p = PROVIDERS[id], cost = p.cost('quotes', P.syms.length);
  let r;
  try {
    if (p.needsKey && !keyFor(id)) throw new Error(`brak klucza API ${p.label} — ustaw go w menu Dane → Klucze API`);
    if (!afford(id, cost)) {
      const L = limitsOf(id);
      throw Object.assign(new Error(L.perDay && used(id) + cost > L.perDay ? `wyczerpany dzienny limit ${p.label} (${used(id)}/${L.perDay})` : `limit minutowy ${p.label} — poczekam`), { budget: true });
    }
    pay(id, cost);
    const quotes = (await p.quotes(P.syms, keyFor(id), P.names)).filter(q => q.sym && q.price > 0);
    if (!quotes.length) throw new Error(`${p.label} nie zwróciło notowań`);
    for (const q of quotes) if (q.name && q.name !== q.sym) P.names[q.sym] = q.name;
    P.errors = 0;
    const st = quotes.find(q => q.state)?.state || marketState();
    r = { ok: true, provider: id, label: p.label, t: Date.now(), every: every(), market: st, budget: budget(id), note: p.delayNote || '', quotes };
  } catch (e) {
    if (!e.budget) P.errors++;
    r = { ok: false, provider: id, label: p.label, t: Date.now(), every: every(), budget: budget(id), error: String(e && e.message || e).slice(0, 200), quotes: [] };
  }
  P.busy = false;
  P.last = r.ok ? r : { ...r, market: (P.last && P.last.market) || marketState() };
  try { P.sink && P.sink(r); } catch {}
  P.waiters.splice(0).forEach(f => f(r));
}

function loop() { clearTimeout(P.timer); poll().finally(() => { P.timer = setTimeout(loop, delay()); P.timer.unref && P.timer.unref(); }); }

// start(symbole, dostawca) — idempotentne; zwraca bieżącą lub najbliższą rundę
function start(list, id) {
  id = PROVIDERS[id] ? id : 'yahoo';
  const syms = (Array.isArray(list) ? list : []).map(s => String(s).toUpperCase()).filter(s => VALID.test(s)).slice(0, 25);
  const changed = syms.join() !== P.syms.join() || id !== P.id;
  P.syms = syms;
  if (changed) { P.id = id; P.errors = 0; P.last = null; }
  if (!P.timer || changed) { const pr = new Promise(r => P.waiters.push(r)); loop(); return pr; }
  if (P.last && P.last.ok) return Promise.resolve(P.last);
  return new Promise(r => P.waiters.push(r));
}
function setEvery(msec) { P.every = Math.max(2000, msec | 0); if (P.timer) { clearTimeout(P.timer); P.timer = setTimeout(loop, delay()); } }
function pollNow() { if (P.timer) loop(); }
function onRound(fn) { P.sink = fn; }
function configure({ keys, limits, usage }) { if (keys) P.keys = keys; if (limits) P.limits = limits; if (usage) { Object.assign(P.usage, usage); } }

// historia świec: [{t,o,h,l,c,v}]. Dostawcy z limitami mają pamięć podręczną, a gdy interwał jest niedostępny
// albo budżet się kończy, historia przychodzi z Yahoo (darmowe) — strona dostaje informację, skąd są dane.
const TTL = { yahoo: 0, alpaca: 30e3, twelvedata: 60e3, eodhd: 30 * 60e3, stooq: 60 * 60e3 };
async function chart(sym, iv, opts = {}) {
  sym = String(sym || '').toUpperCase();
  if (!VALID.test(sym) || !PROVIDERS.yahoo.intervals.includes(iv)) return { ok: false, error: 'zły symbol lub interwał' };
  const want = opts.backfill ? 'yahoo' : P.id; // historia startowa zawsze z Yahoo, żeby nie zużywać limitów
  let id = want, note = '';
  const p = PROVIDERS[id];
  if (id !== 'yahoo') {
    const cost = p.cost('chart', 1, iv);
    if (!p.intervals.includes(iv)) { id = 'yahoo'; note = `${p.label} nie ma interwału ${iv}`; }
    else if (p.needsKey && !keyFor(id)) { id = 'yahoo'; note = `brak klucza ${p.label}`; }
    else {
      const k = `${id}|${sym}|${iv}`, c = P.cache.get(k);
      const ttl = ['1d', '1wk'].includes(iv) ? Math.max(TTL[id], 6 * 3600e3) : TTL[id];
      if (c && Date.now() - c.t < ttl) return { ok: true, candles: c.candles, source: p.label, cached: true };
      if (!afford(id, cost)) { if (c) return { ok: true, candles: c.candles, source: p.label, cached: true }; id = 'yahoo'; note = `limit ${p.label} — historia z Yahoo`; }
      else {
        try { pay(id, cost); const candles = await p.chart(sym, iv, keyFor(id)); P.cache.set(k, { t: Date.now(), candles }); return { ok: true, candles, source: p.label }; }
        catch (e) { id = 'yahoo'; note = `${p.label}: ${String(e.message || e).slice(0, 120)}`; }
      }
    }
  }
  try { return { ok: true, candles: await PROVIDERS.yahoo.chart(sym, iv), source: 'Yahoo Finance' + (want !== 'yahoo' ? ' (zapas)' : ''), note }; }
  catch (e) { return { ok: false, error: (note ? note + '; ' : '') + String(e && e.message || e).slice(0, 200) }; }
}

// wyszukiwarka do listy spółek: Twelve Data ma darmową wyszukiwarkę, pozostali korzystają z Yahoo (oszczędza limity)
async function search(q) {
  q = String(q || '').trim().slice(0, 40);
  if (!q) return { ok: true, items: [] };
  const p = PROVIDERS[P.id];
  try {
    if (p.id === 'twelvedata' && keyFor('twelvedata')) return { ok: true, items: await p.search(q, keyFor('twelvedata')), source: p.label };
    return { ok: true, items: await PROVIDERS.yahoo.search(q), source: 'Yahoo Finance' };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e).slice(0, 200), items: [] };
  }
}

const info = () => Object.values(PROVIDERS).map(p => ({ id: p.id, label: p.label, needsKey: !!p.needsKey, keyOptional: !!p.keyOptional, keyUrl: p.keyUrl || '', hasKey: !!keyFor(p.id), limits: p.cost('quotes', 1) ? limitsOf(p.id) : null, used: used(p.id), intervals: p.intervals }));

module.exports = { PROVIDERS, start, setEvery, pollNow, onRound, configure, chart, search, minEvery, info, budget, get last() { return P.last; }, get provider() { return P.id; } };
