'use strict';
// Autotest de Clone To en TU sistema real: abre dos instancias simultáneas de una app Electron de prueba
// con perfiles separados. En macOS además clona un .app real y verifica firma y arranque.
// Uso:  npm run selftest      (desde la carpeta del proyecto)
const { app } = require('electron');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { buildLaunch, launch, dirsFor } = require('../src/core/launcher');
const { cloneBundle } = require('../src/core/macclone');

const probeDir = path.join(__dirname, '..', 'test', 'probe');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
let failed = 0;
const pass = (m) => console.log('  [OK]    ' + m);
const fail = (m) => { failed++; console.log('  [FALLA] ' + m); };

async function electronTest(root) {
  console.log('\n1) Dos instancias simultáneas con perfil propio (' + process.platform + ')');
  const out = path.join(root, 'probe-out'); process.env.PROBE_OUT = out;
  const noSandbox = process.platform === 'linux' && process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : [];
  const pids = [];
  for (const id of ['aaaa1111', 'bbbb2222']) {
    const inst = { id, mode: 'electron', appPath: process.execPath, execPath: process.execPath, extraArgs: [...noSandbox, `"${probeDir}"`].join(' ') };
    const spec = buildLaunch({ platform: process.platform, inst, root });
    try { const r = await launch(spec); pids.push(r.pid); pass(`lanzada ${id} (pid ${r.pid})`); } catch (e) { fail(`no se pudo lanzar ${id}: ${e.message}`); }
  }
  const t0 = Date.now(); let files = [];
  while (Date.now() - t0 < 30000) { files = fs.existsSync(out) ? fs.readdirSync(out).filter((f) => f.endsWith('.json')) : []; if (files.length >= 2) break; await sleep(500); }
  if (files.length < 2) return fail(`solo ${files.length} de 2 instancias reportaron estar abiertas (¿la segunda chocó con la primera?)`);
  const infos = files.map((f) => JSON.parse(fs.readFileSync(path.join(out, f), 'utf8')));
  pass('las dos instancias están abiertas al mismo tiempo');
  infos[0].userData !== infos[1].userData ? pass('cada una usa su propia carpeta de perfil') : fail('ambas usan la misma carpeta de perfil');
  infos.every((i) => i.userData.startsWith(path.join(root, 'instances'))) ? pass('los perfiles viven dentro de la carpeta de Clone To') : fail('un perfil quedó fuera de la carpeta de Clone To');
  await sleep(2000);
  infos.every((i) => fs.existsSync(path.join(i.userData, 'Local Storage')) || fs.existsSync(path.join(i.userData, 'Preferences'))) ? pass('cada sesión escribió sus datos en su perfil') : fail('no se encontraron datos de sesión en los perfiles');
  for (const i of infos) { try { process.kill(i.pid); } catch {} }
}

async function macTest(root) {
  if (process.platform !== 'darwin') return;
  console.log('\n2) macOS: clonar un .app real (Calculadora) y abrirlo');
  const src = '/System/Applications/Calculator.app';
  if (!fs.existsSync(src)) return console.log('  (Calculadora no encontrada, se omite)');
  const dirs = dirsFor(root, 'cccc3333');
  try {
    const dest = cloneBundle({ appPath: src, destDir: path.join(root, 'mac-clones'), name: 'Calculadora Clon', id: 'cccc3333', mode: 'isolated', dirs, extraArgs: [], iconPng: fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.png')) });
    pass('bundle clonado en ' + dest);
    const v = spawnSync('codesign', ['--verify', '--deep', '--strict', dest]); v.status === 0 ? pass('la firma del clon es válida') : fail('firma inválida: ' + String(v.stderr));
    execFileSync('open', ['-n', dest]); await sleep(4000);
    const ps = execFileSync('ps', ['-axo', 'pid,command'], { encoding: 'utf8' }).split('\n').filter((l) => l.includes('Calculadora Clon.app') && l.includes('.orig'));
    ps.length ? pass('el clon se abrió como proceso propio') : fail('el clon no apareció como proceso');
    for (const l of ps) { try { process.kill(parseInt(l.trim(), 10)); } catch {} }
  } catch (e) { fail('clonado macOS: ' + e.message); }
}

app.whenReady().then(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cloneto-selftest-'));
  try { await electronTest(root); await macTest(root); } catch (e) { fail(String(e && e.stack || e)); }
  console.log(failed ? `\nRESULTADO: ${failed} prueba(s) fallaron.` : '\nRESULTADO: todo OK en este sistema.');
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  app.exit(failed ? 1 : 0);
});
