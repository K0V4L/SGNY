// Dostawca: Stooq.pl — pliki CSV, bez oficjalnego API JSON.
// Notowania: https://stooq.com/q/l/?s=aapl.us+msft.us&f=sd2t2ohlcvn&h&e=csv  (jedno zapytanie dla wszystkich symboli)
// Historia:  https://stooq.com/q/d/l/?s=aapl.us&i=d  (tylko świece dzienne i tygodniowe)
// Od 2026 Stooq wymaga klucza (parametr apikey) do pobierania CSV — klucz bierze się ze strony
// https://stooq.com/q/d/?s=spy.us&get_apikey. Stooq ogranicza też liczbę zapytań z jednego IP, więc odpytujemy rzadko.
// Czas notowań Stooq jest w strefie Europe/Warsaw.
const { num, get, csv, zoned } = require('./util');
const BASE = 'https://stooq.com';
const toS = s => s.toLowerCase().replace(/\./g, '-') + '.us';
const fromS = s => String(s || '').replace(/\.us$/i, '').toUpperCase();

async function text(url, key) {
  const t = await get(url + (key ? '&apikey=' + encodeURIComponent(key) : ''), { as: 'text' });
  if (/^\s*</.test(t)) throw new Error(key ? 'Stooq zwrócił stronę zamiast CSV (weryfikacja przeglądarki lub zły klucz)' : 'Stooq wymaga klucza API — ustaw go w menu Dane → Klucze API');
  if (/brak danych|no data/i.test(t) && t.length < 40) throw new Error('Stooq: brak danych');
  return t;
}

module.exports = {
  id: 'stooq', label: 'Stooq', needsKey: false, keyOptional: true, keyUrl: 'https://stooq.com/q/d/?s=spy.us&get_apikey',
  intervals: ['1d', '1wk'],
  defaults: { perDay: 0, perMin: 2 },          // ostrożnie: najwyżej 2 zapytania na minutę
  delayNote: 'notowania opóźnione (Stooq)',
  cost: () => 1,
  async quotes(syms, key) {
    const rows = csv(await text(`${BASE}/q/l/?s=${syms.map(toS).join('+')}&f=sd2t2ohlcvn&h&e=csv`, key));
    return rows.map(r => {
      const [y, m, d] = (r.Date || '').split('-').map(Number), [hh, mm, ss] = (r.Time || '0:0:0').split(':').map(Number);
      const price = num(r.Close);
      return { sym: fromS(r.Symbol), price, time: y ? zoned(y, m, d, hh || 0, mm || 0, ss || 0, 'Europe/Warsaw') : 0, ext: false, state: '',
        bid: null, ask: null, bidSize: null, askSize: null, volume: num(r.Volume), prevClose: null, changePct: null,
        name: r.Name || fromS(r.Symbol), currency: 'USD' };
    }).filter(q => q.price > 0);
  },
  async chart(sym, iv, key) {
    if (!this.intervals.includes(iv)) throw new Error('Stooq udostępnia tylko świece dzienne i tygodniowe');
    const rows = csv(await text(`${BASE}/q/d/l/?s=${toS(sym)}&i=${iv === '1d' ? 'd' : 'w'}`, key));
    return rows.map(r => ({ t: Date.parse((r.Date || r.Data) + 'T00:00:00Z'), o: num(r.Open || r.Otwarcie), h: num(r.High || r.Najwyzszy), l: num(r.Low || r.Najnizszy), c: num(r.Close || r.Zamkniecie), v: num(r.Volume || r.Wolumen) || 0 }))
      .filter(c => c.t && c.c > 0).slice(-1000);
  },
  search: null // Stooq nie ma wyszukiwarki — używamy Yahoo
};
