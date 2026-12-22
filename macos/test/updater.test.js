// Aktualizator z atrapami Electron, sieci i ditto: co przyjmuje, a co odrzuca przed zainstalowaniem.
const test = require('node:test'), assert = require('node:assert/strict');
const Module = require('module'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');

async function update(t, { tag = 'v9.9.9', bundle = 'Signal Grid US.app', ...patch } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-upd-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const body = Buffer.from('paczka'), name = `Signal-Grid-US-macOS-${process.arch === 'arm64' ? 'arm64' : 'x64'}.zip`;
  const asset = { name, url: 'https://api.github.com/repos/K0V4L/SGNY/releases/assets/1', digest: 'sha256:' + crypto.createHash('sha256').update(body).digest('hex'), ...patch };
  const load = Module._load, file = require.resolve('../updater');
  let unpacked = 0;
  Module._load = function (id, ...a) {
    if (id === 'electron') return { app: { isPackaged: true, getVersion: () => '1.0.0', getPath: () => root }, dialog: { showMessageBox: async () => ({ response: 1 }) }, safeStorage: { isEncryptionAvailable: () => false }, Notification: { isSupported: () => false } };
    if (id === 'child_process') return { execFile: (c, args, cb) => { unpacked++; fs.mkdirSync(path.join(args[3], bundle)); cb(null); } };
    return load.call(this, id, ...a);
  };
  t.mock.method(os, 'tmpdir', () => root);
  t.mock.method(globalThis, 'fetch', async u => String(u).endsWith('/releases/latest')
    ? { ok: true, status: 200, json: async () => ({ tag_name: tag, assets: [asset] }) } : { ok: true, arrayBuffer: async () => body });
  delete require.cache[file];
  try { const { U, check } = require('../updater'); await check(); return { state: U.state, unpacked }; }
  finally { Module._load = load; delete require.cache[file]; }
}

test('aktualizator przyjmuje poprawną paczkę', async t => assert.deepEqual(await update(t), { state: 'ready', unpacked: 1 }));
for (const [name, patch] of [['zła suma', { digest: 'sha256:' + '0'.repeat(64) }], ['brak sumy', { digest: null }], ['obcy adres', { url: 'https://example.com/x.zip' }],
  ['inna nazwa paczki', { name: 'x-Signal-Grid-US-macOS-x64.zip' }], ['zły numer wersji', { tag: 'v9.9.9-x' }]])
  test('aktualizator odrzuca przed rozpakowaniem: ' + name, async t => assert.deepEqual(await update(t, patch), { state: 'error', unpacked: 0 }));
test('aktualizator odrzuca paczkę z inną aplikacją w środku', async t => assert.deepEqual(await update(t, { bundle: 'Inna.app' }), { state: 'error', unpacked: 1 }));
