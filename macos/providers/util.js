// Wspólne narzędzia dostawców danych (proces główny).
const VALID = /^[A-Z0-9.\-^=]{1,15}$/;
const ms = v => v instanceof Date ? v.getTime() : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : (v ? Date.parse(v) || 0 : 0);
const num = v => { if (typeof v === 'string' && v.trim() !== '') v = Number(v); return typeof v === 'number' && isFinite(v) ? v : null; };

// błąd z czytelnym komunikatem i kodem HTTP
class HttpError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

// fetch z limitem czasu; zwraca tekst lub JSON
async function get(url, { headers = {}, timeout = 12000, as = 'json' } = {}) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'SignalGridUS', ...headers }, signal: ctl.signal });
    const text = await r.text();
    if (!r.ok) throw new HttpError(`HTTP ${r.status}${text && text.length < 200 ? ': ' + text.trim() : ''}`, r.status);
    if (as === 'text') return text;
    try { return JSON.parse(text); } catch { throw new Error('odpowiedź nie jest JSON-em'); }
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('przekroczony czas odpowiedzi');
    throw e;
  } finally { clearTimeout(t); }
}

// prosty parser CSV (bez cudzysłowów zawierających przecinki — wystarcza dla Stooq)
function csv(text) {
  const lines = String(text).trim().split(/\r?\n/).filter(Boolean);
  if (!lines.length) return [];
  const head = lines[0].split(',').map(h => h.trim());
  return lines.slice(1).map(l => { const v = l.split(','); const o = {}; head.forEach((h, i) => o[h] = (v[i] || '').trim()); return o; });
}

// czas lokalny w podanej strefie (np. Europe/Warsaw) → ms UTC
function zoned(y, m, d, hh, mm, ss, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const want = Date.UTC(y, m - 1, d, hh, mm, ss);
  let g = want;
  for (let i = 0; i < 2; i++) { const o = {}; for (const p of f.formatToParts(new Date(g))) o[p.type] = +p.value; g -= Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second) - want; }
  return g;
}

// sklejanie świec do dłuższego interwału (np. 5m → 15m); granice w czasie UTC
function aggregate(candles, sec) {
  const out = []; let cur = null;
  for (const c of candles) {
    const b = Math.floor(c.t / 1000 / sec) * sec * 1000;
    if (!cur || cur.t !== b) { cur && out.push(cur); cur = { t: b, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v }; }
    else { cur.h = Math.max(cur.h, c.h); cur.l = Math.min(cur.l, c.l); cur.c = c.c; cur.v += c.v; }
  }
  cur && out.push(cur);
  return out;
}

module.exports = { VALID, ms, num, get, csv, zoned, aggregate, HttpError };
