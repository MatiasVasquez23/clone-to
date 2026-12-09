'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { buildLaunch, splitArgs, dirsFor } = require('../src/core/launcher');
const { Store } = require('../src/core/store');
const { pngToIco } = require('../src/core/ico');
const plist = require('../src/core/plist');
const { cloneBundle, wrapperScript } = require('../src/core/macclone');
const { createWindowsShortcut } = require('../src/core/shortcuts');
const { describePath } = require('../src/core/discover');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ct-'));
const base = { id: 'abc123', appPath: '/Applications/Claude.app', execPath: '/Applications/Claude.app/Contents/MacOS/Claude', mode: 'electron', extraArgs: '' };

test('splitArgs respeta comillas', () => {
  assert.deepEqual(splitArgs('--a "b c" \'d e\' f'), ['--a', 'b c', 'd e', 'f']);
  assert.deepEqual(splitArgs(''), []);
});
test('Windows + Electron: --user-data-dir propio y cwd del exe', () => {
  const s = buildLaunch({ platform: 'win32', inst: { ...base, appPath: 'C:\\A\\claude.exe', execPath: 'C:\\A\\claude.exe' }, root: 'R', env: {} });
  assert.equal(s.command, 'C:\\A\\claude.exe');
  assert.ok(s.args[0].startsWith('--user-data-dir=') && s.args[0].includes('abc123'));
});
test('Windows + aislamiento: redirige APPDATA/LOCALAPPDATA/USERPROFILE', () => {
  const s = buildLaunch({ platform: 'win32', inst: { ...base, mode: 'isolated', appPath: 'C:\\A\\x.exe', execPath: 'C:\\A\\x.exe' }, root: 'R', env: { PATH: 'p' } });
  const d = dirsFor('R', 'abc123');
  assert.equal(s.env.APPDATA, d.roaming); assert.equal(s.env.LOCALAPPDATA, d.local); assert.equal(s.env.USERPROFILE, d.home); assert.equal(s.env.PATH, 'p');
  assert.deepEqual(s.args, []);
});
test('Windows MSIX: activa por AUMID con argumentos', () => {
  const s = buildLaunch({ platform: 'win32', inst: { ...base, msix: { aumid: 'Pkg_x!App' }, appPath: null }, root: 'R', env: {} });
  assert.equal(s.via, 'msix'); assert.equal(s.env.CLONETO_AUMID, 'Pkg_x!App'); assert.match(s.env.CLONETO_ARGS, /--user-data-dir=/);
});
test('macOS: open -n -a con --args; con clon abre el bundle clonado', () => {
  let s = buildLaunch({ platform: 'darwin', inst: base, root: 'R', env: {} });
  assert.equal(s.command, 'open'); assert.deepEqual(s.args.slice(0, 4), ['-n', '-a', base.appPath, '--args']);
  s = buildLaunch({ platform: 'darwin', inst: { ...base, macClonePath: '/x/Claude 2.app' }, root: 'R', env: {} });
  assert.deepEqual(s.args, ['-n', '/x/Claude 2.app']);
  s = buildLaunch({ platform: 'darwin', inst: { ...base, mode: 'isolated' }, root: 'R', env: {} });
  assert.equal(s.command, base.execPath); assert.equal(s.env.HOME, dirsFor('R', 'abc123').home);
});
test('argumentos extra se conservan', () => {
  const s = buildLaunch({ platform: 'linux', inst: { ...base, appPath: '/x/y', execPath: '/x/y', extraArgs: '--foo "a b"' }, root: 'R', env: {} });
  assert.deepEqual(s.args.slice(1), ['--foo', 'a b']);
});
test('Store: persiste, actualiza, borra y se recupera de JSON corrupto', () => {
  const f = path.join(tmp(), 's.json'); let st = new Store(f);
  st.add({ id: '1', name: 'a' }); st.update('1', { name: 'b' });
  st = new Store(f); assert.equal(st.get('1').name, 'b');
  assert.ok(st.remove('1')); assert.equal(new Store(f).list().length, 0);
  fs.writeFileSync(f, '{roto'); st = new Store(f); assert.equal(st.list().length, 0);
  assert.ok(fs.readdirSync(path.dirname(f)).some((n) => n.includes('corrupt')));
});
test('ICO: cabecera válida con PNG incrustado', () => {
  const png = fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.png'));
  const ico = pngToIco(png);
  assert.equal(ico.readUInt16LE(2), 1); assert.equal(ico.readUInt32LE(14), png.length); assert.equal(ico.readUInt32LE(18), 22);
  assert.ok(ico.slice(22).equals(png));
});
const fakeApp = (dir) => {
  const app = path.join(dir, 'Foo.app'); fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true }); fs.mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true });
  fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), `<?xml version="1.0"?><plist><dict><key>CFBundleExecutable</key><string>Foo</string><key>CFBundleIdentifier</key><string>com.foo.app</string><key>CFBundleName</key><string>Foo</string><key>CFBundleIconFile</key><string>foo</string></dict></plist>`);
  fs.writeFileSync(path.join(app, 'Contents', 'MacOS', 'Foo'), '#!/bin/bash\necho original\n', { mode: 0o755 });
  return app;
};
test('Mac: clonar bundle (wrapper, plist, icono) con herramientas simuladas', { skip: process.platform === 'win32' && 'prueba del flujo de Mac (script bash y rutas POSIX): solo corre en Mac/Linux' }, () => {
  const d = tmp(); const app = fakeApp(d); const calls = [];
  const dirs = dirsFor(path.join(d, 'data'), 'zz11');
  const dest = cloneBundle({ appPath: app, destDir: path.join(d, 'out'), name: 'Foo · Work', id: 'zz11', mode: 'electron', dirs, extraArgs: [], iconPng: Buffer.from('png'),
    tools: { copy: (s, t) => fs.cpSync(s, t, { recursive: true, verbatimSymlinks: true }), sign: (a) => calls.push(['sign', a]), icns: (png, out) => { calls.push(['icns', out]); fs.writeFileSync(out, 'icns'); } } });
  assert.ok(dest.endsWith('Foo · Work.app'));
  const exe = path.join(dest, 'Contents', 'MacOS', 'Foo'); const launcher = path.join(dest, 'Contents', 'MacOS', 'Foo Launcher');
  assert.equal(fs.readFileSync(exe, 'utf8'), '#!/bin/bash\necho original\n', 'el ejecutable original conserva su nombre (Electron deriva de él los helpers)'); const w = fs.readFileSync(launcher, 'utf8');
  assert.match(w, /exec "\$DIR\/Foo" --user-data-dir='.*zz11\/profile'/); assert.ok((fs.statSync(launcher).mode & 0o111) !== 0);
  const k = plist.readKeys(path.join(dest, 'Contents', 'Info.plist'), ['CFBundleIdentifier', 'CFBundleName', 'CFBundleIconFile', 'CFBundleExecutable']);
  assert.equal(k.CFBundleExecutable, 'Foo Launcher');
  assert.equal(k.CFBundleIdentifier, 'com.foo.app.cloneto.zz11'); assert.equal(k.CFBundleName, 'Foo', 'CFBundleName no cambia: Electron lo usa para hallar «Foo Helper.app»'); assert.equal(k.CFBundleIconFile, 'foo.icns');
  assert.ok(fs.existsSync(path.join(dest, 'Contents', 'Resources', 'foo.icns'))); assert.deepEqual(calls.map((c) => c[0]), ['icns', 'sign']);
  // el original no se modificó
  assert.equal(fs.readFileSync(path.join(app, 'Contents', 'MacOS', 'Foo'), 'utf8'), '#!/bin/bash\necho original\n');
});
test('Mac: el wrapper generado ejecuta de verdad y pasa perfil y argumentos', { skip: process.platform === 'win32' && 'prueba del flujo de Mac (script bash y rutas POSIX): solo corre en Mac/Linux' }, () => {
  const d = tmp(); const app = fakeApp(d);
  fs.writeFileSync(path.join(app, 'Contents', 'MacOS', 'Foo'), '#!/bin/bash\necho "HOME=$HOME ARGS=$@"\n', { mode: 0o755 });
  const dirs = dirsFor(path.join(d, 'data'), 'q1');
  const dest = cloneBundle({ appPath: app, destDir: path.join(d, 'o'), name: 'W', id: 'q1', mode: 'isolated', dirs, extraArgs: ['--x', 'a b'], tools: { copy: (s, t) => fs.cpSync(s, t, { recursive: true }), sign() {}, icns() {} } });
  const out = require('child_process').execFileSync(path.join(dest, 'Contents', 'MacOS', 'Foo Launcher'), ['extra'], { encoding: 'utf8' });
  assert.ok(out.includes('HOME=' + dirs.home)); assert.ok(out.includes('--x a b extra'));
  assert.ok(fs.existsSync(dirs.profile));
});
test('Windows: el acceso directo se pide con ruta, icono y argumentos correctos', () => {
  const d = tmp(); let seen;
  createWindowsShortcut({ lnkPath: path.join(d, 'Desk', 'X.lnk'), target: 'C:\\A\\claude.exe', args: '--user-data-dir="C:\\d"', iconPng: Buffer.from('png'), iconDir: path.join(d, 'i'), description: 'x',
    run: (cmd, args, o) => { seen = { cmd, args, env: o.env }; fs.writeFileSync(path.join(d, 'Desk', 'X.lnk'), ''); } });
  assert.equal(seen.cmd, 'powershell.exe'); assert.equal(seen.env.CT_TARGET, 'C:\\A\\claude.exe'); assert.equal(seen.env.CT_ARGS, '--user-data-dir="C:\\d"');
  assert.match(seen.env.CT_ICON, /icon-\d+\.ico,0$/); assert.equal(fs.readdirSync(path.join(d, 'i')).filter((f) => f.endsWith('.ico')).length, 1);
});
test('describePath rechaza rutas inexistentes y carpetas', () => {
  assert.throws(() => describePath('/no/existe', 'linux'));
  assert.throws(() => describePath(tmp(), 'linux'), /ejecutable/);
});

test('Windows: regenerar el acceso directo reemplaza el icono (nombre nuevo) y no deja iconos viejos', () => {
  const d = tmp(); const mk = () => createWindowsShortcut({ lnkPath: path.join(d, 'X.lnk'), target: 'C:\\a.exe', iconPng: Buffer.from('p'), iconDir: path.join(d, 'i'), run: () => fs.writeFileSync(path.join(d, 'X.lnk'), '') });
  mk(); const first = fs.readdirSync(path.join(d, 'i'))[0]; const t = Date.now(); while (Date.now() === t) {} mk();
  const now = fs.readdirSync(path.join(d, 'i')); assert.equal(now.length, 1); assert.notEqual(now[0], first);
});

/* ---- Windows: estrategias y verificación (con dependencias simuladas) ---- */
const { strategies, launchWindows, hasSessionData } = require('../src/core/winlaunch');
const msixInst = { id: 'm1', name: 'Claude 2', mode: 'electron', msix: { aumid: 'Claude_x!Claude' }, extraArgs: '' };
test('estrategias MSIX: activar → exe aislado → exe directo; recuerda la última que funcionó', () => {
  const info = { exe: 'C:\\WA\\Claude\\app\\Claude.exe', exeExists: true };
  assert.deepEqual(strategies(msixInst, 'R', info).map((s) => s.name), ['exe-directo', 'activar-con-argumentos']);
  assert.equal(strategies({ ...msixInst, winStrategy: 'activar-con-argumentos' }, 'R', info)[0].name, 'activar-con-argumentos');
  const dx = strategies(msixInst, 'R', info)[0].spec;
  assert.equal(dx.command, info.exe); assert.ok(dx.args[0].startsWith('--user-data-dir=')); assert.equal(dx.env.APPDATA, process.env.APPDATA);
  assert.deepEqual(strategies({ ...msixInst, mode: 'isolated' }, 'R', info).map((s) => s.name), ['exe-directo-aislado']);
  assert.deepEqual(strategies(msixInst, 'R', {}).map((s) => s.name), ['activar-con-argumentos']);
  const dirsz = dirsFor('R', 'm1'); assert.equal(strategies({ ...msixInst, mode: 'isolated' }, 'R', info)[0].spec.env.APPDATA, dirsz.roaming);
});
test('estrategias app clásica y modo aislamiento', () => {
  const c = { id: 'c1', name: 'X', mode: 'electron', execPath: 'C:\\X\\x.exe', appPath: 'C:\\X\\x.exe' };
  assert.deepEqual(strategies(c, 'R').map((s) => s.name), ['perfil-propio', 'perfil-propio-aislado']);
  assert.deepEqual(strategies({ ...c, mode: 'isolated' }, 'R').map((s) => s.name), ['aislamiento']);
});
test('hasSessionData reconoce la sesión real de Claude (Local Storage/Network sin Local State)', () => {
  const r = tmp(); const d = dirsFor(r, 'q'); fs.mkdirSync(d.profile, { recursive: true }); assert.equal(hasSessionData(d), null);
  for (const n of ['Cache', 'Crashpad', 'Local Storage', 'Network']) fs.mkdirSync(path.join(d.profile, n));
  assert.equal(hasSessionData(d), 'perfil');
});
test('hasSessionData detecta sesión en perfil o en APPDATA redirigido', () => {
  const r = tmp(); const d = dirsFor(r, 'z'); fs.mkdirSync(d.roaming, { recursive: true }); fs.mkdirSync(d.profile, { recursive: true });
  assert.equal(hasSessionData(d), null);
  fs.mkdirSync(path.join(d.roaming, 'Claude')); fs.writeFileSync(path.join(d.roaming, 'Claude', 'Local State'), '{}');
  assert.equal(hasSessionData(d), 'roaming');
});
test('launchWindows: si la 1ª estrategia no escribe sesión propia, prueba la 2ª y la verifica', async () => {
  const r = tmp(); const d = dirsFor(r, 'm1'); let calls = 0; const picked = []; const logs = [];
  const deps = {
    msixInfo: async () => ({ exe: 'C:\\WA\\Claude\\app\\Claude.exe', exeExists: true }),
    launch: async () => { calls++; if (calls === 2) { fs.mkdirSync(path.join(d.profile, 'Local Storage'), { recursive: true }); } return { pid: 4000 + calls, exitedEarly: null }; },
    findProcs: async () => (calls >= 2 ? [{ ProcessId: 777, Name: 'Claude.exe' }] : []),
  };
  const res = await launchWindows({ inst: msixInst, root: r, log: (m) => logs.push(m), setStrategy: (n) => picked.push(n), deps, timing: { settle: 400, noProc: 150, poll: 30 } });
  assert.equal(res.strategy, 'activar-con-argumentos'); assert.deepEqual(picked, ['activar-con-argumentos']); assert.equal(res.pid, 777);
  assert.ok(logs.some((l) => /NO verificado/.test(l)));
});
test('launchWindows: un clon ya abierto (bandeja) se relanza una vez para mostrar su ventana, sin error', async () => {
  let launched = 0;
  const deps = { msixInfo: async () => ({}), launch: async () => { launched++; return { pid: 1, exitedEarly: null }; }, findProcs: async () => [{ ProcessId: 55, Name: 'Claude.exe' }] };
  const res = await launchWindows({ inst: msixInst, root: tmp(), log() {}, setStrategy() {}, deps });
  assert.equal(launched, 1); assert.equal(res.already, true); assert.equal(res.pid, 55);
});
test('launchWindows: éxito a la primera con la sesión que realmente escribe Claude', async () => {
  const r = tmp(); const d = dirsFor(r, 'm1'); const picked = [];
  const deps = { msixInfo: async () => ({ exe: 'C:\\WA\\app\\Claude.exe', exeExists: true }), launch: async () => { fs.mkdirSync(path.join(d.profile, 'Network'), { recursive: true }); return { pid: 9, exitedEarly: null }; }, findProcs: async () => (fs.existsSync(path.join(d.profile, 'Network')) ? [{ ProcessId: 31 }] : []) };
  const res = await launchWindows({ inst: msixInst, root: r, log() {}, setStrategy: (n) => picked.push(n), deps, timing: { settle: 400, noProc: 150, poll: 30 } });
  assert.equal(res.strategy, 'exe-directo'); assert.deepEqual(picked, ['exe-directo']);
});
test('launchWindows: si ninguna estrategia funciona, error claro con el motivo de cada intento', async () => {
  const deps = { msixInfo: async () => ({ exe: 'C:\\x\\Claude.exe', exeExists: true }), launch: async (spec) => { if (spec.via === 'direct') throw new Error('EACCES'); return { pid: 1, exitedEarly: null }; }, findProcs: async () => [] };
  await assert.rejects(() => launchWindows({ inst: msixInst, root: tmp(), log() {}, setStrategy() {}, deps, timing: { settle: 200, noProc: 80, poll: 20 } }), /exe-directo: EACCES.*activar-con-argumentos: no apareció ningún proceso/s);
});
test('launchWindows: un proceso que se cierra enseguida (cede el control) cuenta como fallo', async () => {
  const deps = { launch: async () => ({ pid: 9, exitedEarly: { code: 0 } }), findProcs: async () => [] };
  await assert.rejects(() => launchWindows({ inst: { id: 'c', name: 'X', mode: 'electron', execPath: 'C:\\x.exe', appPath: 'C:\\x.exe' }, root: tmp(), log() {}, setStrategy() {}, deps }), /se cerró enseguida/);
});

test('Barra de tareas: el script del ayudante usa claves AppUserModel correctas y no usa parámetros inexistentes', () => {
  const { TASKBAR_SCRIPT } = require('../src/core/winproc');
  for (const piece of ['9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3', 'SetStr(ps, 5, aumid)', 'SetStr(ps, 2, rcmd)', 'SHGetPropertyStoreForWindow', 'WM_SETICON'.length ? '0x80' : '']) assert.ok(TASKBAR_SCRIPT.includes(piece), piece);
  assert.ok(!/PackageFamilyName\s*\$/.test(TASKBAR_SCRIPT));
  const { TASKBAR_SCRIPT: t2 } = require('../src/core/winproc'); assert.ok(t2.includes("Local\\\\CloneToTaskbar_") || t2.includes('CloneToTaskbar_'));
});
test('Ningún script de PowerShell usa Get-AppxPackage -PackageFamilyName (no existe)', () => {
  for (const f of ['../src/core/winproc.js', '../src/core/icons.js']) assert.ok(!/Get-AppxPackage\s+-PackageFamilyName/.test(fs.readFileSync(path.join(__dirname, f), 'utf8')), f);
});

/* ---- Clon real de Windows (copia independiente del .exe) ---- */
const { ensureWinClone, cloneExe } = require('../src/core/winclone');
test('clon real: copia la carpeta, renombra el .exe, incrusta icono/nombre y es idempotente', async () => {
  const d = tmp(); const src = path.join(d, 'WA', 'app'); fs.mkdirSync(src, { recursive: true });
  fs.writeFileSync(path.join(src, 'Claude.exe'), 'EXE'); fs.mkdirSync(path.join(src, 'resources')); fs.writeFileSync(path.join(src, 'resources', 'app.asar'), 'ASAR');
  const calls = []; const deps = { rcedit: 'rcedit.exe', copy: async (a, b) => { fs.cpSync(a, b, { recursive: true }); }, run: async (c, a) => { calls.push(a); } };
  const inst = { id: 'k1', name: 'Claude SR' }; const png = Buffer.from('PNGDATA-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx');
  const local = path.join(d, 'L');
  const r1 = await ensureWinClone({ inst, srcExe: path.join(src, 'Claude.exe'), iconPng: png, localRoot: local, deps });
  assert.equal(r1.action, 'creada'); assert.equal(r1.exe, cloneExe(local, inst)); assert.ok(r1.exe.endsWith('Claude SR.exe'));
  assert.ok(fs.existsSync(r1.exe)); assert.ok(!fs.existsSync(path.join(local, 'apps', 'k1', 'Claude.exe')));
  assert.ok(fs.existsSync(path.join(local, 'apps', 'k1', 'resources', 'app.asar')));
  assert.equal(calls.length, 1); assert.ok(calls[0].includes('--set-icon')); assert.ok(calls[0].includes('Claude SR'));
  assert.equal(fs.readFileSync(path.join(src, 'Claude.exe'), 'utf8'), 'EXE'); // el original no se toca
  const r2 = await ensureWinClone({ inst, srcExe: path.join(src, 'Claude.exe'), iconPng: png, localRoot: local, deps });
  assert.equal(r2.action, 'sin-cambios'); assert.equal(calls.length, 1);
  const r3 = await ensureWinClone({ inst: { ...inst, name: 'Claude Rocket' }, srcExe: path.join(src, 'Claude.exe'), iconPng: png, localRoot: local, deps });
  assert.equal(r3.action, 'actualizada'); assert.equal(r3.exe, r1.exe); assert.ok(fs.existsSync(r3.exe)); assert.equal(calls.length, 2); assert.ok(calls[1].includes('Claude Rocket'));
  const r4 = await ensureWinClone({ inst: { ...inst, name: 'Claude Rocket' }, srcExe: path.join(src, 'Claude.exe'), iconPng: Buffer.from('OTHER-ICON-yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy'), localRoot: local, deps });
  assert.equal(r4.action, 'actualizada'); assert.equal(calls.length, 3);
});
test('clon real: falla con mensaje claro si falta el original o rcedit', async () => {
  const d = tmp();
  await assert.rejects(() => ensureWinClone({ inst: { id: 'z', name: 'X' }, srcExe: path.join(d, 'no.exe'), localRoot: d }), /ejecutable original/);
  fs.mkdirSync(path.join(d, 'S')); fs.writeFileSync(path.join(d, 'S', 'a.exe'), 'x');
  await assert.rejects(() => ensureWinClone({ inst: { id: 'z', name: 'X' }, srcExe: path.join(d, 'S', 'a.exe'), localRoot: path.join(d, 'L'), deps: { rcedit: null, copy: async (a, b) => fs.cpSync(a, b, { recursive: true }) } }), /rcedit/);
});

test('estrategias: la copia independiente va primero y no la desplaza la estrategia recordada', () => {
  const info = { exe: 'C:\\WA\\Claude\\app\\Claude.exe', exeExists: true, cloneExe: 'C:\\L\\apps\\m1\\Claude 2.exe' };
  const l = strategies({ ...msixInst, winStrategy: 'activar-con-argumentos' }, 'R', info);
  assert.equal(l[0].name, 'clon-independiente'); assert.equal(l[0].spec.command, info.cloneExe); assert.ok(l[0].spec.args[0].startsWith('--user-data-dir='));
  assert.deepEqual(l.map((s) => s.name), ['clon-independiente', 'exe-directo', 'activar-con-argumentos']);
});

// ---- idiomas
test('i18n: los catálogos tienen exactamente las mismas claves y los mismos {parámetros}', () => {
  const { LOCALES } = require('../src/i18n');
  const base = LOCALES.es; const ph = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join();
  for (const [code, d] of Object.entries(LOCALES)) {
    assert.deepEqual(Object.keys(d).sort(), Object.keys(base).sort(), `claves distintas en ${code}`);
    for (const k of Object.keys(base)) { assert.ok(String(d[k]).trim(), `${code}.${k} vacío`); assert.equal(ph(d[k]), ph(base[k]), `parámetros distintos en ${code}.${k}`); }
  }
});
test('i18n: resolve sigue el idioma del sistema y respeta la elección', () => {
  const i = require('../src/i18n');
  assert.equal(i.resolve('auto', 'es-CL'), 'es'); assert.equal(i.resolve(undefined, 'es_ES'), 'es');
  assert.equal(i.resolve('auto', 'en-US'), 'en'); assert.equal(i.resolve('auto', 'ja-JP'), 'en'); assert.equal(i.resolve('auto', ''), 'en');
  assert.equal(i.resolve('en', 'es-CL'), 'en'); assert.equal(i.resolve('xx', 'es-CL'), 'es');
});
test('i18n: t() sustituye parámetros, cae al inglés y devuelve la clave si no existe', () => {
  const i = require('../src/i18n'); const prev = i.getLang();
  i.setLang('en'); assert.equal(i.t('toast.opened', { name: 'Claude' }), 'Claude opened');
  i.setLang('es'); assert.equal(i.t('toast.opened', { name: 'Claude' }), 'Claude abierta');
  assert.equal(i.t('no.existe'), 'no.existe'); assert.equal(i.setLang('zz'), 'en'); i.setLang(prev);
});
test('i18n: todas las claves T()/t() usadas en el código existen en el catálogo', () => {
  const fs = require('fs'); const path = require('path'); const { LOCALES } = require('../src/i18n');
  const files = ['src/renderer/app.js', 'src/main.js', ...fs.readdirSync(path.join(__dirname, '../src/core')).map((f) => 'src/core/' + f)];
  const html = fs.readFileSync(path.join(__dirname, '../src/renderer/index.html'), 'utf8');
  const used = new Set([...html.matchAll(/data-t(?:-aria)?="([\w.]+)"/g)].map((m) => m[1]));
  for (const f of files) { const s = fs.readFileSync(path.join(__dirname, '..', f), 'utf8'); for (const m of s.matchAll(/\bT\('([\w.]+)'|\bt\('([\w.]+)'/g)) used.add(m[1] || m[2]); }
  for (const k of used) assert.ok(k in LOCALES.es, 'falta la clave ' + k);
  // una clave cuenta como usada si aparece entre comillas en el código (cubre T(cond ? 'a' : 'b'))
  const src = files.map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8')).join('\n') + html;
  const unused = Object.keys(LOCALES.es).filter((k) => k !== '_name' && !src.includes(`'${k}'`) && !src.includes(`"${k}"`)); assert.deepEqual(unused, [], 'claves sin usar: ' + unused.join(', '));
});

test('Linux: el lanzador .desktop usa nombre, icono, perfil propio y escapa bien los argumentos', () => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const { desktopEntry, writeLauncher, quoteExec } = require('../src/core/linuxdesktop');
  assert.equal(quoteExec('/opt/Claude/claude'), '/opt/Claude/claude'); assert.equal(quoteExec('/home/a b/x'), '"/home/a b/x"'); assert.equal(quoteExec('50%'), '"50%%"'); assert.equal(quoteExec('a$b"c'), '"a\\$b\\"c"');
  const e = desktopEntry({ name: 'Claude Trabajo', command: '/opt/Claude/claude', args: ['--user-data-dir=/home/u/.local/share/Clone To/profile'], icon: '/x/icon.png', workDir: '/opt/Claude' });
  assert.match(e, /^\[Desktop Entry\]\nType=Application/); assert.match(e, /\nName=Claude Trabajo\n/); assert.match(e, /\nExec=\/opt\/Claude\/claude "--user-data-dir=\/home\/u\/\.local\/share\/Clone To\/profile"\n/); assert.match(e, /\nIcon=\/x\/icon\.png\n/);
  const iso = desktopEntry({ name: 'X', command: '/bin/app', env: { HOME: '/h/x' } }); assert.match(iso, /\nExec=env HOME=\/h\/x \/bin\/app\n/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-desk-')); const f = writeLauncher({ id: 'ab12', name: 'X', command: '/bin/app', dir });
  assert.equal(path.basename(f), 'clone-to-ab12.desktop'); if (process.platform !== 'win32') assert.ok(fs.statSync(f).mode & 0o100, 'ejecutable'); // Windows no tiene bit de ejecución
});

// ---- actualizaciones
function fakeUpdater(res = { updateInfo: { version: '1.0.1' } }) {
  const EventEmitter = require('events'); const u = new EventEmitter();
  u.calls = []; u.checkForUpdates = async () => { u.calls.push('check'); u.emit('checking-for-update'); if (res === 'err') { const e = new Error('net::ERR_INTERNET_DISCONNECTED\n at x'); u.emit('error', e); throw e; } if (res.updateInfo.version === '1.0.0') u.emit('update-not-available', res.updateInfo); else u.emit('update-available', res.updateInfo); return res; };
  u.downloadUpdate = async () => { u.calls.push('download'); u.emit('download-progress', { percent: 42.4 }); u.emit('update-downloaded', { version: '1.0.1' }); };
  u.quitAndInstall = (...a) => u.calls.push('install:' + a.join(','));
  return u;
}
const mkUpd = (au, o = {}) => { const { createUpdater } = require('../src/core/updater'); const sent = []; const opened = []; let auto = o.auto !== false; const up = createUpdater({ autoUpdater: au, packaged: o.packaged !== false, canAuto: o.canAuto !== false, getAuto: () => auto, send: (s) => sent.push(s), openPage: (u) => opened.push(u) }); return { up, sent, opened, setAuto: (v) => { auto = v; } }; };

test('actualizador: con «automático» descarga sola y queda lista para instalar', async () => {
  const au = fakeUpdater(); const { up, sent } = mkUpd(au);
  assert.equal(au.autoDownload, true);
  await up.check();
  assert.equal(sent[sent.length - 1].status, 'downloading'); assert.equal(sent[sent.length - 1].version, '1.0.1');
  au.emit('download-progress', { percent: 63.2 }); assert.equal(up.state().percent, 63);
  au.emit('update-downloaded', { version: '1.0.1' }); assert.equal(up.state().status, 'ready');
  up.install(); assert.deepEqual(au.calls.filter((c) => c.startsWith('install')), ['install:true,true']);
});
test('actualizador: en manual avisa y solo descarga cuando se pide', async () => {
  const au = fakeUpdater(); const { up } = mkUpd(au, { auto: false });
  assert.equal(au.autoDownload, false); await up.check(); assert.equal(up.state().status, 'available');
  await up.download(); assert.equal(up.state().status, 'ready'); assert.ok(au.calls.includes('download'));
});
test('actualizador: sin novedades queda «al día»; un error de red no rompe y se puede reintentar', async () => {
  let au = fakeUpdater({ updateInfo: { version: '1.0.0' } }); let m = mkUpd(au); await m.up.check(); assert.equal(m.up.state().status, 'none');
  au = fakeUpdater('err'); m = mkUpd(au); await m.up.check(); assert.equal(m.up.state().status, 'error'); assert.doesNotMatch(m.up.state().error, /\n/);
  await m.up.check(); assert.equal(au.calls.filter((c) => c === 'check').length, 2, 'reintenta');
});
test('actualizador: en macOS/.deb (sin instalación automática) avisa y abre la página de descarga', async () => {
  const au = fakeUpdater(); const { up, opened } = mkUpd(au, { canAuto: false });
  assert.equal(au.autoDownload, false); await up.check(); assert.equal(up.state().status, 'available');
  await up.download(); assert.deepEqual(opened, [require('../src/core/updater').RELEASES_PAGE]); assert.ok(!au.calls.includes('download'));
});
test('actualizador: en modo desarrollo no hace nada', async () => {
  const au = fakeUpdater(); const { up } = mkUpd(au, { packaged: false }); await up.check(); assert.equal(up.state().status, 'dev'); assert.deepEqual(au.calls, []);
});
test('actualizador: el empaquetado publica en GitHub Releases y la CI sube los metadatos', () => {
  const fs = require('fs'); const pkg = JSON.parse(fs.readFileSync(require('path').join(__dirname, '../package.json'), 'utf8'));
  assert.equal(pkg.build.publish[0].provider, 'github'); assert.ok(pkg.build.publish[0].owner && pkg.build.publish[0].repo); assert.ok(pkg.dependencies['electron-updater']);
  const ci = fs.readFileSync(require('path').join(__dirname, '../ci/build.yml'), 'utf8'); for (const f of ['latest.yml', 'latest-mac.yml', 'latest-linux.yml', '.blockmap']) assert.ok(ci.includes(f), 'CI debe subir ' + f);
});
test('actualizador: compara versiones y, sin instalación automática, consulta la última publicada', async () => {
  const { cmpVersion, createUpdater } = require('../src/core/updater');
  assert.ok(cmpVersion('1.0.10', '1.0.9') > 0); assert.ok(cmpVersion('v2.0.0', '1.9.9') > 0); assert.equal(cmpVersion('1.0.0', 'v1.0.0'), 0); assert.ok(cmpVersion('1.0.0', '1.0.1') < 0);
  const mk = (latest, canAuto = false) => { const sent = []; const au = fakeUpdater(); const up = createUpdater({ autoUpdater: au, packaged: true, canAuto, getAuto: () => true, send: (s) => sent.push(s), openPage() {}, version: '1.0.0', fetchLatest: async () => { if (latest === 'err') throw new Error('GitHub 403'); return latest; } }); return { up, au }; };
  let m = mk('v1.1.0'); await m.up.check(); assert.equal(m.up.state().status, 'available'); assert.equal(m.up.state().version, '1.1.0'); assert.deepEqual(m.au.calls, [], 'no usa electron-updater');
  m = mk('v1.0.0'); await m.up.check(); assert.equal(m.up.state().status, 'none');
  m = mk('err'); await m.up.check(); assert.equal(m.up.state().status, 'error');
});

/* ---------- Clon de Chrome con extensiones ---------- */
const chromeext = require('../src/core/chromeext');
const ID_A = 'fcoeoabgfenejglbffodgkkbkcdhcgfn', ID_B = 'aaaaaaaaaaaaaaaabbbbbbbbbbbbbbbb', ID_C = 'cccccccccccccccccccccccccccccccc', ID_D = 'dddddddddddddddddddddddddddddddd', ID_E = 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
const w = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof v === 'string' || Buffer.isBuffer(v) ? v : JSON.stringify(v)); };
function fakeChrome() {
  const ud = tmp(); const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  w(path.join(ud, 'Local State'), { profile: { info_cache: { Default: { name: 'Personal' }, 'Profile 1': { name: 'ServiceRocket' } } } });
  const ext = (prof, id, ver, manifest, extra = {}) => { const d = path.join(ud, prof, 'Extensions', id, ver); w(path.join(d, 'manifest.json'), manifest); if (extra.msgs) w(path.join(d, '_locales', 'en', 'messages.json'), extra.msgs); w(path.join(d, 'i.png'), png); };
  // Perfil Default
  ext('Default', ID_A, '1.0.9_0', { manifest_version: 3, name: '__MSG_appName__', default_locale: 'en', version: '1.0.9', icons: { 16: 'i.png', 128: 'i.png' }, update_url: 'https://clients2.google.com/service/update2/crx' }, { msgs: { appName: { message: 'Claude' } } });
  ext('Default', ID_A, '1.0.110_0', { manifest_version: 3, name: '__MSG_appName__', default_locale: 'en', version: '1.0.110', icons: { 128: 'i.png' }, update_url: 'https://clients2.google.com/service/update2/crx' }, { msgs: { appName: { message: 'Claude' } } });
  ext('Default', ID_B, '2.0_0', { manifest_version: 3, name: 'Mi extensión local', version: '2.0' });
  ext('Default', ID_C, '1.0_0', { manifest_version: 3, name: 'Componente', version: '1.0', update_url: 'https://clients2.google.com/service/update2/crx' });
  ext('Default', ID_D, '1.0_0', { manifest_version: 3, name: 'Tema', version: '1.0', theme: {}, update_url: 'https://clients2.google.com/service/update2/crx' });
  ext('Default', ID_E, '3.1_0', { manifest_version: 3, name: 'Apagada', version: '3.1', update_url: 'https://clients2.google.com/service/update2/crx' });
  w(path.join(ud, 'Default', 'Secure Preferences'), { extensions: { settings: { [ID_A]: { state: 1, location: 1 }, [ID_B]: { state: 1, location: 4 }, [ID_C]: { state: 1, location: 5 }, [ID_E]: { state: 0, location: 1, from_webstore: true } } } });
  // Segundo perfil: la misma extensión de Claude (no debe repetirse)
  ext('Profile 1', ID_A, '1.0.110_0', { manifest_version: 3, name: '__MSG_appName__', default_locale: 'en', version: '1.0.110', update_url: 'https://clients2.google.com/service/update2/crx' }, { msgs: { appName: { message: 'Claude' } } });
  return ud;
}

test('Chrome: isChromeApp reconoce Chrome en Windows, macOS y Linux, y no otras apps', () => {
  assert.ok(chromeext.isChromeApp({ path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' }));
  assert.ok(chromeext.isChromeApp({ path: 'C:\\Users\\x\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe' }));
  assert.ok(chromeext.isChromeApp({ path: '/Applications/Google Chrome.app' }));
  assert.ok(chromeext.isChromeApp({ path: '/usr/bin/google-chrome-stable', name: 'Google Chrome' }));
  assert.ok(!chromeext.isChromeApp({ path: 'C:\\Program Files\\Slack\\slack.exe' }));
  assert.ok(!chromeext.isChromeApp({ path: 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe' }));
  assert.ok(!chromeext.isChromeApp(null));
});
test('Chrome: carpeta de datos por sistema y por variable de entorno', () => {
  assert.equal(chromeext.chromeUserData('win32', { LOCALAPPDATA: 'C:\\L' }, 'H'), path.join('C:\\L', 'Google', 'Chrome', 'User Data'));
  assert.equal(chromeext.chromeUserData('darwin', {}, '/Users/x'), path.join('/Users/x', 'Library', 'Application Support', 'Google', 'Chrome'));
  assert.equal(chromeext.chromeUserData('linux', {}, '/home/x'), path.join('/home/x', '.config', 'google-chrome'));
  assert.equal(chromeext.chromeUserData('win32', { CLONETO_CHROME_USERDATA: '/tmp/z' }, 'H'), '/tmp/z');
});
test('Chrome: lee extensiones (nombre traducido, última versión, icono, sin repetir, sin componentes ni temas)', () => {
  const ud = fakeChrome();
  assert.deepEqual(chromeext.listProfiles(ud).map((p) => p.name), ['Personal', 'ServiceRocket']);
  const list = chromeext.readExtensions(ud); const by = Object.fromEntries(list.map((e) => [e.id, e]));
  assert.deepEqual(Object.keys(by).sort(), [ID_A, ID_B, ID_E].sort(), 'solo A, B y E (C es componente, D es tema)');
  assert.equal(by[ID_A].name, 'Claude'); assert.equal(by[ID_A].version, '1.0.110', 'usa la versión más nueva');
  assert.ok(by[ID_A].icon && by[ID_A].icon.startsWith('data:image/png;base64,'));
  assert.deepEqual(by[ID_A].profiles, ['Personal', 'ServiceRocket'], 'una sola entrada aunque esté en dos perfiles');
  assert.equal(by[ID_A].store, true); assert.equal(by[ID_A].enabled, true);
  assert.equal(by[ID_B].store, false, 'una extensión cargada a mano no es de la tienda');
  assert.equal(by[ID_E].enabled, false); assert.equal(by[ID_E].store, true);
});
test('Chrome: sin carpeta de Chrome devuelve lista vacía, sin error', () => {
  assert.deepEqual(chromeext.readExtensions(path.join(tmp(), 'no-existe')), []);
});
test('Chrome: parseExtensionId acepta el ID suelto o el enlace de la tienda', () => {
  assert.equal(chromeext.parseExtensionId(ID_A), ID_A);
  assert.equal(chromeext.parseExtensionId(`https://chromewebstore.google.com/detail/claude/${ID_A}?hl=es`), ID_A);
  assert.equal(chromeext.parseExtensionId(`  ${ID_A.toUpperCase()} `), ID_A);
  assert.equal(chromeext.parseExtensionId('hola'), null);
  assert.equal(chromeext.parseExtensionId(ID_A + 'a'), null, 'más de 32 letras no es un identificador');
});
test('Chrome: cleanSelection descarta identificadores inválidos y repetidos', () => {
  assert.deepEqual(chromeext.cleanSelection([{ id: ID_A, name: 'Claude' }, { id: ID_A, name: 'otra' }, { id: 'xx' }, null, { id: `https://x/${ID_B}` }]), [{ id: ID_A, name: 'Claude' }, { id: ID_B, name: ID_B }]);
  assert.deepEqual(chromeext.cleanSelection(undefined), []);
});
test('Chrome: chromeArgs solo en clones de Chrome; las URLs solo en el primer arranque', () => {
  const urls = [`https://chromewebstore.google.com/detail/${ID_A}`, 'https://malo.example/x'];
  assert.deepEqual(chromeext.chromeArgs({ kind: undefined, firstRunUrls: urls }), []);
  assert.deepEqual(chromeext.chromeArgs({ kind: 'chrome', firstRunUrls: urls }), ['--no-first-run', '--no-default-browser-check', urls[0]], 'solo URLs de la tienda');
  assert.deepEqual(chromeext.chromeArgs({ kind: 'chrome', firstRunUrls: urls }, { withUrls: false }), ['--no-first-run', '--no-default-browser-check']);
  assert.deepEqual(chromeext.chromeArgs({ kind: 'chrome', firstRunUrls: [] }), ['--no-first-run', '--no-default-browser-check']);
});
test('Chrome: el lanzamiento lleva perfil propio, banderas y las páginas de la tienda (Windows y Linux)', () => {
  const inst = { ...base, id: 'ch01', kind: 'chrome', appPath: 'C:\\C\\chrome.exe', execPath: 'C:\\C\\chrome.exe', extraArgs: '', firstRunUrls: [`https://chromewebstore.google.com/detail/${ID_A}`] };
  const s = buildLaunch({ platform: 'win32', inst, root: 'R', env: {} });
  assert.ok(s.args[0].startsWith('--user-data-dir=') && s.args[0].includes('ch01'));
  assert.ok(s.args.includes('--no-first-run') && s.args.includes(`https://chromewebstore.google.com/detail/${ID_A}`));
  const sh = buildLaunch({ platform: 'linux', inst, root: 'R', env: {}, withUrls: false });
  assert.ok(sh.args.includes('--no-first-run') && !sh.args.some((a) => a.startsWith('https://')), 'los accesos directos no abren la tienda cada vez');
  const st = strategies(inst, 'R');
  assert.equal(st[0].name, 'perfil-propio', 'Chrome no se copia: se abre el original con perfil propio');
  assert.ok(st[0].spec.args.includes('--no-first-run') && st[0].spec.args.some((a) => a.includes('chromewebstore')));
  const plain = strategies({ ...inst, kind: undefined }, 'R');
  assert.ok(!plain[0].spec.args.includes('--no-first-run'), 'una app normal no recibe banderas de Chrome');
});
test('Chrome: describePath marca Chrome como clonable con perfil propio', () => {
  const dir = path.join(tmp(), 'Google', 'Chrome', 'Application'); fs.mkdirSync(dir, { recursive: true });
  const exe = path.join(dir, 'chrome.exe'); fs.writeFileSync(exe, 'x');
  const a = describePath(exe, 'win32'); assert.equal(a.chrome, true); assert.equal(a.electron, true); assert.equal(a.name, 'Google Chrome');
});

test('Chrome: perfiles con correo, extensión por perfil y apertura en un perfil existente', () => {
  const ud = fakeChrome();
  assert.equal(chromeext.profileHasExt(ud, 'Default', ID_A), true);
  assert.equal(chromeext.profileHasExt(ud, 'Profile 1', ID_B), false, 'ese perfil no tiene la extensión B');
  assert.equal(chromeext.profileHasExt(ud, '../x', ID_A), false, 'rechaza rutas raras');
  const url = `https://chromewebstore.google.com/detail/${ID_A}`;
  assert.deepEqual(chromeext.buildProfileLaunch({ platform: 'win32', appPath: 'C:\\C\\chrome.exe', profileDir: 'Profile 1', urls: [url, 'https://malo.example/'] }),
    { command: 'C:\\C\\chrome.exe', args: ['--profile-directory=Profile 1', '--no-default-browser-check', url] });
  assert.equal(chromeext.buildProfileLaunch({ platform: 'darwin', appPath: '/Applications/Google Chrome.app', profileDir: 'Default' }).command, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  w(path.join(ud, 'Local State'), { profile: { info_cache: { Default: { name: 'Personal', user_name: 'yo@ejemplo.com' } } } });
  assert.equal(chromeext.listProfiles(ud).find((p) => p.dir === 'Default').email, 'yo@ejemplo.com');
});

test('segunda copia de Claude: se adapta y marca el inicio de sesión', () => {
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const cc = require('../src/core/claudeclone'); const ce = require('../src/core/chromeext');
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-src-')); const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ct-out-')), 'c');
  fs.mkdirSync(path.join(src, 'assets'));
  fs.writeFileSync(path.join(src, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Claude', version: '1.0.1', key: 'K', update_url: 'u', commands: { a: { suggested_key: { default: 'Ctrl+E' } } }, content_scripts: [{ js: ['assets/panel-zoom-keys.ts-loader-x.js'], matches: ['https://claude.ai/*'] }, { js: ['assets/c.js'], matches: ['https://claude.ai/*'] }] }));
  fs.writeFileSync(path.join(src, 'assets', 'earlyRequests-x.js'), 'x=1;u=`${t.oauth.AUTHORIZE_URL}?${c.toString()}`;chrome.tabs.create({url:u})};'); fs.writeFileSync(path.join(src, 'assets', 'boot-x.js'), 'var yx="https://claude.ai/cic/new?surface=cic_sidepanel";');
  const r = cc.buildSecondCopy(src, out);
  const m = JSON.parse(fs.readFileSync(path.join(r.dir, 'manifest.json'), 'utf8'));
  assert.equal(m.key, undefined); assert.equal(m.update_url, undefined); assert.equal(m.commands.a.suggested_key, undefined);
  assert.ok(!m.content_scripts.some((c) => c.js.some((j) => /panel-zoom/.test(j))));
  assert.equal(m.content_scripts.at(-1).world, 'MAIN');
  assert.match(fs.readFileSync(path.join(r.dir, 'assets', 'earlyRequests-x.js'), 'utf8'), /&ct_ext=\$\{chrome\.runtime\.id\}`;chrome\.tabs\.create/);
  assert.match(fs.readFileSync(path.join(r.dir, 'assets', 'boot-x.js'), 'utf8'), /cic_sidepanel&ct_ext=\$\{chrome\.runtime\.id\}/);
  assert.throws(() => cc.buildSecondCopy(src.replace('ct-src-', 'ct-src-') , out) && fs.writeFileSync(path.join(src, 'assets', 'earlyRequests-x.js'), 'nada') || cc.buildSecondCopy(src, out), /cambi/);
  const spec = ce.buildProfileLaunch({ platform: 'win32', appPath: 'C:\\chrome.exe', profileDir: 'Profile 1', loadExt: 'C:\\x' });
  assert.ok(spec.args.includes('--load-extension=C:\\x'));
});

test('detecta la extensión sin empaquetar cargada en el perfil', () => {
  const fs = require('fs'); const os = require('os'); const path = require('path'); const ce = require('../src/core/chromeext');
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-ud-')); fs.mkdirSync(path.join(ud, 'Default'));
  assert.equal(ce.profileHasUnpacked(ud, 'Default', 'C:\\a\\b'), false);
  fs.writeFileSync(path.join(ud, 'Default', 'Secure Preferences'), JSON.stringify({ extensions: { settings: { x: { path: 'c:\\a\\b\\' } } } }));
  assert.equal(ce.profileHasUnpacked(ud, 'Default', 'C:\\a\\b'), true);
});

test('control del navegador: prepara servidor y extensión, registra y desregistra sin tocar el resto de la configuración', () => {
  const fs = require('fs'); const os = require('os'); const path = require('path'); const bm = require('../src/core/browsermcp');
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-bm-u-')); const prof = path.join(ud, 'profile'); fs.mkdirSync(prof);
  fs.writeFileSync(path.join(prof, 'claude_desktop_config.json'), JSON.stringify({ preferences: { a: 1 }, mcpServers: { otro: { command: 'x' } } }));
  const info = bm.prepare(ud);
  assert.ok(fs.existsSync(info.serverPath)); assert.equal(JSON.parse(fs.readFileSync(path.join(info.extDir, 'config.json'), 'utf8')).token, info.token);
  assert.equal(JSON.parse(fs.readFileSync(path.join(info.extDir, 'manifest.json'), 'utf8')).name, 'Clone To Browser');
  assert.equal(bm.prepare(ud).token, info.token, 'el token se conserva');
  bm.setRegistered(prof, true, info, 'C:\\Clone To.exe');
  let c = JSON.parse(fs.readFileSync(path.join(prof, 'claude_desktop_config.json'), 'utf8'));
  assert.equal(c.preferences.a, 1); assert.ok(c.mcpServers.otro); assert.equal(c.mcpServers['clone-to-browser'].env.CT_EXT_ID, info.extId); assert.equal(c.mcpServers['clone-to-browser'].env.ELECTRON_RUN_AS_NODE, '1');
  assert.ok(bm.isRegistered(prof)); assert.ok(fs.existsSync(path.join(prof, 'claude_desktop_config.json.antes-de-clone-to')));
  bm.setRegistered(prof, false, info, 'x'); c = JSON.parse(fs.readFileSync(path.join(prof, 'claude_desktop_config.json'), 'utf8'));
  assert.ok(!bm.isRegistered(prof)); assert.ok(c.mcpServers.otro); assert.equal(c.preferences.a, 1);
});

test('Mac: con icono propio se quita CFBundleIconName (Assets.car) para que macOS use el .icns del clon', () => {
  const plist = require('../src/core/plist'); const d = tmp(); const f = path.join(d, 'Info.plist');
  fs.writeFileSync(f, '<?xml version="1.0"?><plist><dict><key>CFBundleIconName</key><string>Claude</string><key>CFBundleIconFile</key><string>x</string></dict></plist>');
  plist.removeKey(f, 'CFBundleIconName'); const t = fs.readFileSync(f, 'utf8');
  assert.ok(!t.includes('CFBundleIconName')); assert.ok(t.includes('CFBundleIconFile')); plist.removeKey(f, 'NoExiste');
});

test('launch: «open» de macOS que termina con código 0 es éxito; otro lanzamiento directo que muere enseguida no', async () => {
  const { launch } = require('../src/core/launcher'); const d = tmp(); const dirs = { profile: path.join(d, 'p') };
  const ok = await launch({ command: process.execPath, args: ['-e', ''], dirs, via: 'open-clone' }, null, { watchMs: 3000 });
  assert.equal(ok.exitedEarly, null);
  const bad = await launch({ command: process.execPath, args: ['-e', ''], dirs, via: 'direct' }, null, { watchMs: 3000 });
  assert.equal(bad.exitedEarly.code, 0);
  const fail = await launch({ command: process.execPath, args: ['-e', 'process.exit(3)'], dirs, via: 'open' }, null, { watchMs: 3000 });
  assert.equal(fail.exitedEarly.code, 3);
});
