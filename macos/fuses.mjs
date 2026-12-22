// Wyłącza w zbudowanych paczkach tryby deweloperskie Electron, przez które inny program na Macu mógłby uruchomić
// własny kod jako Signal Grid US i sięgnąć po klucze z pęku kluczy. Uruchamiane po electron-packager, przed podpisem.
import { flipFuses, getCurrentFuseWire, FuseVersion, FuseV1Options as F } from '@electron/fuses';
import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';

// kod aplikacji tylko z app.asar (podrzucony folder „app” obok jest ignorowany)
const ON = [F.OnlyLoadAppFromAsar];
const OFF = [F.RunAsNode, F.EnableNodeOptionsEnvironmentVariable, F.EnableNodeCliInspectArguments];
const out = path.resolve(process.argv[2] || 'out');
const apps = readdirSync(out).filter(d => d.includes('-darwin-')).map(d => path.join(out, d, 'Signal Grid US.app')).filter(existsSync);
if (!apps.length) throw new Error('Brak paczek .app w ' + out);
for (const app of apps) {
  await flipFuses(app, { version: FuseVersion.V1, resetAdHocDarwinSignature: process.platform === 'darwin', ...Object.fromEntries([...OFF.map(f => [f, false]), ...ON.map(f => [f, true])]) });
  const now = await getCurrentFuseWire(app);
  for (const f of OFF) if (String.fromCharCode(now[f]) !== '0') throw new Error(`Bezpiecznik ${F[f]} nadal włączony: ${app}`);
  for (const f of ON) if (String.fromCharCode(now[f]) !== '1') throw new Error(`Bezpiecznik ${F[f]} nie włączony: ${app}`);
  console.log('Bezpieczniki ustawione:', app);
}
