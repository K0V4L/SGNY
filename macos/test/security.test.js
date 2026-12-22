const test = require('node:test'), assert = require('node:assert/strict');
const path = require('path'), crypto = require('crypto'), fs = require('fs'), os = require('os');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const sec = require('../security');

const file = path.join(__dirname, '..', 'broker.html'), url = pathToFileURL(file).href;
test('isAppPage: tylko dokładnie ten plik', () => {
  assert.ok(sec.isAppPage(url, file)); assert.ok(sec.isAppPage(url + '#auto', file));
  for (const u of ['https://example.com/broker.html', pathToFileURL(path.join(os.tmpdir(), 'broker.html')).href, 'file://host/broker.html', 'data:text/html,x', '', undefined]) assert.equal(sec.isAppPage(u, file), false, String(u));
});
test('trustedSender: właściwe okno, główna ramka i strona aplikacji', () => {
  const frame = { url }, wc = { mainFrame: frame }, win = { webContents: wc, isDestroyed: () => false };
  assert.ok(sec.trustedSender({ sender: wc, senderFrame: frame }, win, file));
  assert.equal(sec.trustedSender({ sender: wc, senderFrame: { url } }, win, file), false);
  assert.equal(sec.trustedSender({ sender: {}, senderFrame: frame }, win, file), false);
  assert.equal(sec.trustedSender({ sender: wc, senderFrame: null }, win, file), false);
  assert.equal(sec.trustedSender({ sender: wc, senderFrame: frame }, null, file), false);
  const other = { url: 'https://example.com/' }, w2 = { mainFrame: other };
  assert.equal(sec.trustedSender({ sender: w2, senderFrame: other }, { webContents: w2, isDestroyed: () => false }, file), false);
});
test('odnośniki zewnętrzne: tylko dostawcy', () => {
  assert.ok(sec.externalAllowed('https://app.alpaca.markets/signup'));
  for (const u of ['http://eodhd.com/', 'https://eodhd.com.example.com/', 'https://eodhd.com@example.com/', 'file:///etc/hosts', null]) assert.equal(sec.externalAllowed(u), false, String(u));
});
test('aktualizacja: adres paczki i suma kontrolna', () => {
  assert.ok(sec.assetUrlAllowed('https://api.github.com/repos/K0V4L/SGNY/releases/assets/1', 'K0V4L'));
  for (const u of ['https://example.com/repos/K0V4L/x/releases/assets/1', 'https://api.github.com/repos/other/x/releases/assets/1', 'http://api.github.com/repos/K0V4L/x/releases/assets/1', undefined]) assert.equal(sec.assetUrlAllowed(u, 'K0V4L'), false, String(u));
  const b = Buffer.from('paczka'), d = 'sha256:' + crypto.createHash('sha256').update(b).digest('hex');
  assert.ok(sec.digestOk(b, d)); assert.equal(sec.digestOk(Buffer.from('inna'), d), false); assert.equal(sec.digestOk(b, null), false);
});
test('układy i limity ze stron są czyszczone', () => {
  assert.deepEqual(sec.cleanLayouts(null), []); assert.deepEqual(sec.cleanLayouts(['A', 1, {}, '']), ['A']);
  assert.deepEqual(sec.cleanLimits({ perDay: 20, perMin: -1, x: 1 }), { perDay: 20 }); assert.deepEqual(sec.cleanLimits(null), {});
});
test('zbudowana strona ma CSP zgodne ze wszystkimi wklejonymi skryptami', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-')), out = path.join(dir, 'i.html');
  execFileSync(path.join(__dirname, '..', '..', 'web', 'build.sh'), [out]);
  const h = fs.readFileSync(out, 'utf8'), csp = /Content-Security-Policy" content="([^"]+)"/.exec(h)[1];
  assert.match(csp, /default-src 'none'/); assert.match(csp, /connect-src 'none'/); assert.doesNotMatch(/script-src[^;]+/.exec(csp)[0], /unsafe/);
  const scripts = [...h.matchAll(/<script>([\s\S]*?)<\/script>/g)]; assert.ok(scripts.length > 3);
  for (const [, s] of scripts) assert.ok(csp.includes(`'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`));
  fs.rmSync(dir, { recursive: true });
});
