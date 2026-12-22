// Zabezpieczenia: okna pokazują tylko strony aplikacji, aktualizacja musi mieć zgodny skrót, strona ma CSP.
const test = require('node:test'), assert = require('node:assert');
const Module = require('module'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const { isAppPage } = require('../navigation');

test('okno aplikacji przyjmuje tylko własną stronę', () => {
  const page = path.join(__dirname, '..', 'app', 'index.html'), url = pathToFileURL(page).href;
  assert.equal(isAppPage(url + '#auto', page), true);
  assert.equal(isAppPage(url + '?view=settings', page), true);
  for (const bad of ['file:///tmp/index.html', 'https://example.com/app/index.html', 'file://serwer/app/index.html', 'javascript:1', '', url + '/../x.html'])
    assert.equal(isAppPage(bad, page), false, bad);
});

// updater.js z atrapami electron, sieci i ditto
async function update(t, patch = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-upd-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const body = Buffer.from('paczka'), name = 'Signal-Grid-US-macOS-' + (process.arch === 'arm64' ? 'arm64' : 'x64') + '.zip';
  const asset = { name, url: 'https://api.github.com/repos/o/r/releases/assets/1', digest: 'sha256:' + crypto.createHash('sha256').update(body).digest('hex'), ...patch };
  const load = Module._load, tmpdir = os.tmpdir, file = require.resolve('../updater');
  let unpacked = 0;
  Module._load = function (id, ...a) {
    if (id === 'electron') return { app: { isPackaged: true, getVersion: () => '1.0.0', getPath: () => root }, dialog: { showMessageBox: async () => ({ response: 1 }) }, safeStorage: { isEncryptionAvailable: () => false }, Notification: { isSupported: () => false } };
    if (id === 'child_process') return { execFile: (c, args, cb) => { unpacked++; fs.mkdirSync(path.join(args[3], 'Signal Grid US.app')); cb(null); } };
    return load.call(this, id, ...a);
  };
  os.tmpdir = () => root; delete require.cache[file];
  t.mock.method(globalThis, 'fetch', async u => String(u).endsWith('/releases/latest')
    ? { ok: true, status: 200, json: async () => ({ tag_name: patch.tag || 'v9.9.9', assets: [asset] }) } : { ok: true, arrayBuffer: async () => body });
  try { const { U, check } = require('../updater'); await check(); return { state: U.state, error: U.error, unpacked }; }
  finally { Module._load = load; os.tmpdir = tmpdir; delete require.cache[file]; }
}
test('aktualizacja ze zgodnym skrótem SHA-256 jest przyjmowana', async t => {
  assert.deepEqual(await update(t), { state: 'ready', error: '', unpacked: 1 });
});
for (const [name, patch] of [['zły skrót', { digest: 'sha256:' + '0'.repeat(64) }], ['brak skrótu', { digest: null }], ['obcy adres', { url: 'https://example.com/x.zip' }],
  ['ścieżka w nazwie', { name: '/../../x-Signal-Grid-US-macOS-x64.zip' }], ['zły numer wersji', { tag: 'v9.9.9/../x' }]])
  test('aktualizacja odrzucona przed rozpakowaniem: ' + name, async t => {
    const r = await update(t, patch); assert.equal(r.state, 'error'); assert.equal(r.unpacked, 0);
  });

test('strona aplikacji ma CSP z hashem każdego skryptu', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-csp-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'index.html'); execFileSync(path.join(__dirname, '../../web/build.sh'), [out]);
  const html = fs.readFileSync(out, 'utf8'), csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  const scriptSrc = /script-src ([^;]+)/.exec(csp)[1];
  assert.doesNotMatch(scriptSrc, /unsafe|https:/);
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.ok(scriptSrc.includes(crypto.createHash('sha256').update(m[1]).digest('base64')));
});

test('nazwa spółki od dostawcy jest wstawiana jako tekst (Wykres historyczny)', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../web/panels/history.js'), 'utf8');
  const name = '</select><img src=x onerror=alert(1)>', root = { className: '', set innerHTML(v) { this.html = v; throw new Error('stop'); } };
  let panel; const doc = { getElementById: () => ({}), createElement: () => root };
  new Function('Panels', 'SYMBOLS', 'NAMES', 'document', src)({ register: (n, p) => { panel = p; } }, ['AAPL'], { AAPL: name }, doc);
  assert.throws(() => panel.init({}), /stop/);
  assert.ok(!root.html.includes('<img')); assert.ok(root.html.includes('&lt;img'));
});
