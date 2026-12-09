'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, nativeImage, Menu, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const { Store } = require('./core/store');
const { buildLaunch, launch, dirsFor, splitArgs } = require('./core/launcher');
const { discoverApps, describePath } = require('./core/discover');
const { createWindowsShortcut, prepareIcon, cleanupIcons } = require('./core/shortcuts');
const { pngToIco } = require('./core/ico');
const { extractIcon } = require('./core/icons');
const { launchWindows } = require('./core/winlaunch');
const { findProcs, startTaskbarHelper, msixInfo } = require('./core/winproc');
const winclone = require('./core/winclone');
const linuxdesktop = require('./core/linuxdesktop');
const chromeext = require('./core/chromeext');
const claudeclone = require('./core/claudeclone');
const browsermcp = require('./core/browsermcp');
const { createUpdater } = require('./core/updater');
const i18n = require('./i18n');
const { t } = i18n;

const BUILD = '2026-12-07.15';
app.setName('Clone To');
if (process.platform === 'win32') app.setAppUserModelId('com.madebypro.cloneto'); // identidad propia de Clone To: ningún acceso de un clon puede confundirse con ella
if (process.env.CLONETO_DATA) app.setPath('userData', process.env.CLONETO_DATA);

const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';
const launchIdx = process.argv.indexOf('--launch');
const headlessLaunchId = launchIdx > -1 ? process.argv[launchIdx + 1] : null;

let win = null;
let store = null;
let updater = null;
const running = new Map(); // id -> pid (solo lanzamientos directos, donde el proceso es el de la app)
let discoverCache = null;

const root = () => app.getPath('userData');
const iconFile = (id) => path.join(dirsFor(root(), id).base, 'icon.png');
function logLine(m) { try { fs.appendFileSync(path.join(root(), 'launch.log'), `${new Date().toISOString()} ${m}\n`); } catch {} }
const macAppsDir = () => path.join(os.homedir(), 'Applications', 'Clone To');

function toView(i) {
  let iconDataUrl = null;
  try { iconDataUrl = 'data:image/png;base64,' + fs.readFileSync(iconFile(i.id)).toString('base64'); } catch {}
  return { ...i, iconDataUrl, running: running.has(i.id), dataDir: dirsFor(root(), i.id).base };
}

function notifyStatus(id) { if (win && !win.isDestroyed()) win.webContents.send('inst:status', { id, running: running.has(id) }); }

const localRoot = () => path.join(process.env.LOCALAPPDATA || path.join(app.getPath('home'), 'AppData', 'Local'), 'Clone To');
function iconPng256(id) { try { return nativeImage.createFromBuffer(fs.readFileSync(iconFile(id))).resize({ width: 256, height: 256, quality: 'best' }).toPNG(); } catch { return null; } }
/** Windows: deja lista la copia independiente de la app (su propio .exe con tu icono y nombre). */
const cloneJobs = new Map(); // id -> promesa en curso (evita copiar dos veces a la vez)
function ensureClone(inst, info = {}) {
  if (!isWin || inst.mode === 'isolated' || inst.kind === 'chrome') return Promise.resolve(null); // Chrome no se copia: se abre el original con perfil propio (así sigue actualizándose solo)
  if (cloneJobs.has(inst.id)) return cloneJobs.get(inst.id);
  const job = ensureCloneNow(inst, info).finally(() => cloneJobs.delete(inst.id));
  cloneJobs.set(inst.id, job);
  return job;
}
async function ensureCloneNow(inst, info = {}) {
  const srcExe = inst.msix ? info.exe : (inst.execPath || inst.appPath);
  if (!srcExe) return null;
  const r = await winclone.ensureWinClone({ inst, srcExe, iconPng: iconPng256(inst.id), localRoot: localRoot(), log: logLine });
  if (store.get(inst.id) && store.get(inst.id).winCloneExe !== r.exe) store.update(inst.id, { winCloneExe: r.exe });
  return r;
}

/** Las páginas de la tienda de un clon de Chrome se abren una sola vez (el primer arranque); luego se limpian. */
function clearFirstRun(id) { const i = store.get(id); if (i && (i.firstRunUrls || []).length) store.update(id, { firstRunUrls: [] }); }
const storeUrls = (exts) => (exts || []).map((e) => chromeext.STORE_URL(e.id));

/** Recolorea un PNG al tono del color del clon (conserva transparencia y luminosidad). */
function tintPng(buf, hex) {
  const img = nativeImage.createFromBuffer(buf); const { width, height } = img.getSize();
  const bm = Buffer.from(img.toBitmap()); const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '')); if (!m) return buf;
  const n = parseInt(m[1], 16); const r0 = ((n >> 16) & 255) / 255, g0 = ((n >> 8) & 255) / 255, b0 = (n & 255) / 255;
  const mx0 = Math.max(r0, g0, b0), mn0 = Math.min(r0, g0, b0); let h = 0; const d0 = mx0 - mn0;
  if (d0) { h = mx0 === r0 ? ((g0 - b0) / d0) % 6 : mx0 === g0 ? (b0 - r0) / d0 + 2 : (r0 - g0) / d0 + 4; h = (h * 60 + 360) % 360; }
  for (let i = 0; i < bm.length; i += 4) { // BGRA
    const b = bm[i] / 255, g = bm[i + 1] / 255, r = bm[i + 2] / 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); const l = (mx + mn) / 2; const d = mx - mn;
    const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)); const c = (1 - Math.abs(2 * l - 1)) * Math.max(sat, d0 ? 0.55 : 0); const x = c * (1 - Math.abs(((h / 60) % 2) - 1)); const mm = l - c / 2;
    const [rr, gg, bb] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    bm[i] = Math.round((bb + mm) * 255); bm[i + 1] = Math.round((gg + mm) * 255); bm[i + 2] = Math.round((rr + mm) * 255);
  }
  return nativeImage.createFromBitmap(bm, { width, height }).toPNG();
}

/** Perfil de Chrome elegido para el clon (null = perfil nuevo y vacío con sesión aparte). */
function pickChromeProfile(dir) {
  if (!dir || dir === '__new') return null;
  const pr = chromeext.listProfiles(chromeext.chromeUserData()).find((x) => x.dir === dir);
  return pr ? { dir: pr.dir, name: pr.name, email: pr.email || '' } : null;
}
/** Clon de Chrome sobre un perfil que ya existe: se abre Chrome en ese perfil; la tienda solo para lo que aún no tiene (o todo, con «Configurar»). */
async function launchChromeProfile(id) {
  const inst = store.get(id);
  const ud = chromeext.chromeUserData();
  const prof = chromeext.listProfiles(ud).find((x) => x.dir === inst.chromeProfile.dir);
  if (!prof) throw new Error(t('main.chromeProfileGone', { name: inst.chromeProfile.name }));
  const missing = (inst.chromeExts || []).filter((e) => !chromeext.profileHasExt(ud, prof.dir, e.id));
  let loadExt = ''; let needsLoad = false;
  if (inst.claudeSecond) {
    // Segunda copia de Claude (otra cuenta) en el mismo perfil: se regenera desde la extensión instalada y se carga al abrir.
    const src = chromeext.pickVersionDir(path.join(ud, prof.dir, 'Extensions', claudeclone.ORIGINAL_ID));
    if (src) {
      loadExt = claudeclone.buildSecondCopy(src, path.join(root(), 'claude-copies', id), 'Claude (2)', (buf) => tintPng(buf, inst.color)).dir;
      // Chrome reciente ignora --load-extension: si la copia aún no está cargada en el perfil, se abre chrome://extensions y se deja la carpeta lista.
      if (!chromeext.profileHasUnpacked(ud, prof.dir, loadExt)) needsLoad = true;
    }
    else if (!missing.some((e) => e.id === claudeclone.ORIGINAL_ID)) missing.push({ id: claudeclone.ORIGINAL_ID });
  }
  const spec = chromeext.buildProfileLaunch({ platform: process.platform, appPath: inst.execPath || inst.appPath, profileDir: prof.dir, urls: [...missing.map((e) => chromeext.STORE_URL(e.id)), ...(needsLoad ? ['chrome://extensions'] : [])], loadExt });
  logLine(`LANZAR ${inst.name} [perfil de Chrome ${prof.dir}] ${spec.args.join(' ').slice(0, 300)}`);
  await new Promise((resolve, reject) => {
    const child = spawn(spec.command, spec.args, { detached: true, stdio: 'ignore' });
    child.once('error', reject); child.once('spawn', () => { child.unref(); resolve(); });
  });
  store.update(id, { lastLaunched: Date.now(), firstRunUrls: [] });
  // Chrome no permite cargar extensiones sin empaquetar desde la línea de comandos: se deja la carpeta lista para «Cargar descomprimida».
  if (needsLoad) { try { shell.openPath(loadExt); } catch {} }
  return { profile: prof.dir, allInstalled: !missing.length, copyDir: loadExt, needsLoad };
}

async function doLaunch(id) {
  const inst = store.get(id);
  if (!inst) throw new Error(t('main.noInstance'));
  if (inst.kind === 'chrome' && inst.chromeProfile) return launchChromeProfile(id);
  if (!fs.existsSync(inst.appPath || '') && !inst.msix) throw new Error(t('main.appMissing', { path: inst.appPath }));
  if (running.has(id) && process.platform !== 'win32' && !(inst.firstRunUrls || []).length) return { already: true, pid: running.get(id) };
  if (isWin) {
    logLine(`LANZAR ${inst.name} (Windows${inst.msix ? ', MSIX ' + inst.msix.aumid : ''})`);
    try {
      const r = await launchWindows({ inst, root: root(), log: logLine, deps: { ensureClone }, setStrategy: (n) => store.update(id, { winStrategy: n }) });
      store.update(id, { lastLaunched: Date.now() });
      clearFirstRun(id);
      try { launchTaskbarHelper(store.get(id) || inst); } catch (e) { logLine('  ayudante de barra de tareas no iniciado: ' + e.message); }
      running.set(id, r.pid); notifyStatus(id);
      const iv = setInterval(async () => { const p = await findProcs(r.baseDir); if (!p.length) { clearInterval(iv); running.delete(id); notifyStatus(id); } }, 8000);
      return { pid: r.pid, strategy: r.strategy, already: !!r.already };
    } catch (e) { logLine('  ERROR ' + e.message); throw e; }
  }
  const spec = buildLaunch({ platform: process.platform, inst, root: root() });
  logLine(`LANZAR ${inst.name} [${spec.via}] ${spec.command} ${spec.args.join(' ').slice(0, 400)}`);
  let r;
  try { r = await launch(spec, () => { running.delete(id); notifyStatus(id); }); }
  catch (e) { logLine('  ERROR ' + e.message); throw e; }
  if (r.exitedEarly) {
    logLine(`  La app terminó a los pocos segundos (código ${r.exitedEarly.code}).`);
    throw new Error(t('main.exitedEarly', { code: r.exitedEarly.code }));
  }
  logLine(`  OK pid ${r.pid}`);
  if (spec.via === 'direct') { running.set(id, r.pid); notifyStatus(id); }
  store.update(id, { lastLaunched: Date.now() });
  clearFirstRun(id);
  return { pid: r.pid, warnings: spec.warnings };
}

function runMacClone(inst, iconPng, replace) {
  return new Promise((resolve, reject) => {
    const payload = {
      appPath: inst.appPath, destDir: macAppsDir(), name: inst.name, id: inst.id, mode: inst.mode,
      dirs: dirsFor(root(), inst.id), extraArgs: splitArgs(inst.extraArgs || ''), iconPngB64: iconPng ? iconPng.toString('base64') : null, replace: replace || null,
    };
    execFile(process.execPath, [path.join(__dirname, 'core', 'macclone-cli.js'), JSON.stringify(payload)], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, maxBuffer: 8 * 1024 * 1024, timeout: 15 * 60 * 1000 }, (err, out) => {
      let r = null; try { r = JSON.parse(out || '{}'); } catch {}
      if (r && r.ok) resolve(r.dest); else reject(new Error((r && r.error) || (err && err.message) || t('main.cloneFail')));
    });
  });
}

/** Identidad propia en la barra de tareas: icono del clon, agrupación aparte y "anclar" con su icono. */
function launchTaskbarHelper(inst) {
  const d = dirsFor(root(), inst.id);
  try { fs.writeFileSync(path.join(d.base, 'show.flag'), String(Date.now())); } catch {}
  let png = null; try { png = fs.readFileSync(iconFile(inst.id)); } catch {}
  if (!png) return;
  const ico = path.join(d.base, 'taskbar.ico');
  fs.writeFileSync(ico, pngToIco(nativeImage.createFromBuffer(png).resize({ width: 256, height: 256, quality: 'best' }).toPNG()));
  const self = process.execPath; const dev = !app.isPackaged;
  const relaunch = (inst.winCloneExe && fs.existsSync(inst.winCloneExe)) ? `"${inst.winCloneExe}" --user-data-dir="${d.profile}"` : `"${self}" ${dev ? `"${app.getAppPath()}" ` : ''}--launch ${inst.id}`;
  startTaskbarHelper({ id: inst.id, base: d.base, ico, name: inst.name, appName: inst.appName, relaunchCmd: relaunch, log: logLine });
}

function winShortcutTargets(inst) {
  const d = dirsFor(root(), inst.id);
  if (inst.winCloneExe && fs.existsSync(inst.winCloneExe)) {
    // La copia independiente es una aplicación por sí sola: el acceso directo la abre a ella, sin pasar por Clone To.
    return { target: inst.winCloneExe, args: [`--user-data-dir="${d.profile}"`, ...[...splitArgs(inst.extraArgs || ''), ...chromeext.chromeArgs(inst, { withUrls: false })].map((a) => (/\s/.test(a) ? `"${a}"` : a))].join(' '), workDir: path.dirname(inst.winCloneExe) };
  }
  const direct = inst.mode === 'electron' && !inst.msix && inst.appPath;
  if (direct) {
    return { target: inst.appPath, args: [`--user-data-dir="${d.profile}"`, ...[...splitArgs(inst.extraArgs || ''), ...chromeext.chromeArgs(inst, { withUrls: false })].map((a) => (/\s/.test(a) ? `"${a}"` : a))].join(' '), workDir: path.dirname(inst.appPath) };
  }
  const self = process.execPath;
  const dev = !app.isPackaged;
  return { target: self, args: `${dev ? `"${app.getAppPath()}" ` : ''}--launch ${inst.id}`, workDir: path.dirname(self) };
}

async function makeShortcuts(inst) {
  const made = [];
  if (isWin) {
    try {
      if (inst.mode !== 'isolated' && !(await findProcs(dirsFor(root(), inst.id).base)).length) {
        await ensureClone(inst, inst.msix ? await msixInfo(inst.msix.aumid) : {});
        inst = store.get(inst.id) || inst;
      }
    } catch (e) { logLine('  Copia independiente no preparada para el acceso directo: ' + e.message); }
    const desktop = app.getPath('desktop');
    const start = path.join(process.env.APPDATA || app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    const t = winShortcutTargets(inst);
    let png = null; try { png = fs.readFileSync(iconFile(inst.id)); } catch {}
    if (png) { const ni = nativeImage.createFromBuffer(png); png = ni.resize({ width: 256, height: 256, quality: 'best' }).toPNG(); }
    const safe = inst.name.replace(/[\\/:*?"<>|]/g, '').trim() || 'Clon';
    const prev = inst.shortcuts || [];
    const iconDir = path.join(dirsFor(root(), inst.id).base, 'shortcut');
    const sharedIco = png ? prepareIcon(png, iconDir) : null; // un solo icono para todos los accesos de esta pasada
    for (const dir of [desktop, start]) {
      const wanted = path.join(dir, safe + '.lnk');
      const old = prev.find((p) => path.dirname(p).toLowerCase() === dir.toLowerCase());
      // Si el clon cambió de nombre, se renombra el acceso existente; nunca se crea uno aparte.
      if (old && old.toLowerCase() !== wanted.toLowerCase() && fs.existsSync(old) && !fs.existsSync(wanted)) { try { fs.renameSync(old, wanted); } catch {} }
      made.push(createWindowsShortcut({ lnkPath: wanted, target: t.target, args: t.args, workDir: t.workDir, iconPng: png, iconDir, icoPath: sharedIco, description: `${inst.name} (Clone To)`, aumid: 'MadeBy.CloneTo.' + inst.id, log: logLine }));
    }
    if (sharedIco) cleanupIcons(iconDir, sharedIco);
  } else if (isMac) {
    if (inst.kind === 'chrome') throw new Error(t('main.chromeMacShortcut'));
    let png = null; try { png = fs.readFileSync(iconFile(inst.id)); } catch {}
    const dest = await runMacClone(inst, png, inst.macClonePath);
    store.update(inst.id, { macClonePath: dest });
    made.push(dest);
  } else {
    // Linux: lanzador .desktop con el nombre e icono del clon (menú de aplicaciones; se puede anclar al dock).
    const spec = buildLaunch({ platform: process.platform, inst, root: root(), withUrls: false });
    const env = {}; for (const [k, v] of Object.entries(spec.env)) if (process.env[k] !== v) env[k] = v;
    made.push(linuxdesktop.writeLauncher({ id: inst.id, name: inst.name, comment: `${inst.appName} (Clone To)`, command: spec.command, args: spec.args, env, icon: fs.existsSync(iconFile(inst.id)) ? iconFile(inst.id) : undefined, workDir: spec.cwd }));
  }
  // Elimina accesos antiguos que ya no corresponden (p. ej. el de la carpeta «Clone To» del menú Inicio): nunca quedan duplicados.
  for (const o of (inst.shortcuts || [])) { if (!made.some((m) => m.toLowerCase() === o.toLowerCase()) && /\.lnk$/i.test(o)) { try { fs.rmSync(o, { force: true }); } catch {} } }
  store.update(inst.id, { shortcuts: Array.from(new Set(made)) });
  return made;
}

function cleanName(s) { return String(s || '').trim().slice(0, 60); }
function writeIcon(id, dataUrl) {
  if (!dataUrl) return;
  const m = /^data:image\/png;base64,(.+)$/.exec(dataUrl);
  if (!m) return;
  const f = iconFile(id);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, Buffer.from(m[1], 'base64'));
}

// Idioma efectivo: el elegido en Ajustes, o el del sistema si está en «Automático».
function applyLanguage() {
  const l = i18n.setLang(i18n.resolve(store && store.settings().language, process.env.CLONETO_LANG || app.getLocale()));
  if (win && !win.isDestroyed()) win.webContents.send('i18n:changed', l);
  return l;
}

// Actualizador: solo en la app instalada. Windows y AppImage se actualizan solos; macOS y .deb avisan y abren la descarga.
function setupUpdater() {
  let autoUpdater;
  if (app.isPackaged) { try { ({ autoUpdater } = require('electron-updater')); autoUpdater.logger = { info: (m) => logLine('Actualizador: ' + m), warn: (m) => logLine('Actualizador: ' + m), error: (m) => logLine('Actualizador: ' + m), debug() {} };
    // Decisión del autor: Clone To se publica sin firma de editor. Las actualizaciones se validan por su huella sha512
    // (latest.yml, descargado por HTTPS desde las Releases de este repositorio).
    autoUpdater.verifyUpdateCodeSignature = async () => null; } catch (e) { logLine('Actualizador no disponible: ' + e.message); } }
  const noop = Object.assign(new (require('events'))(), { checkForUpdates: async () => null });
  updater = createUpdater({
    autoUpdater: autoUpdater || noop, packaged: app.isPackaged,
    canAuto: isWin || (process.platform === 'linux' && !!process.env.APPIMAGE),
    getAuto: () => store.settings().autoUpdate !== false, version: app.getVersion(),
    fetchLatest: () => new Promise((resolve, reject) => {
      const rq = require('https').get('https://api.github.com/repos/MatiasVasquez23/clone-to/releases/latest', { headers: { 'User-Agent': 'Clone-To', Accept: 'application/vnd.github+json' }, timeout: 15000 }, (res) => {
        let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => { try { if (res.statusCode !== 200) throw new Error('GitHub ' + res.statusCode); resolve(JSON.parse(b).tag_name); } catch (e) { reject(e); } });
      });
      rq.on('timeout', () => rq.destroy(new Error('timeout'))); rq.on('error', reject);
    }),
    send: (s) => { if (win && !win.isDestroyed()) win.webContents.send('update:status', s); },
    openPage: (u) => shell.openExternal(u), log: logLine,
  });
  updater.start();
}

function registerIpc() {
  const h = (ch, fn) => ipcMain.handle(ch, async (_e, ...a) => { try { return { ok: true, data: await fn(...a) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } });

  h('app:info', () => ({ platform: process.platform, version: app.getVersion(), build: BUILD, dataDir: root(), arch: process.arch }));
  h('settings:get', () => store.settings());
  h('settings:set', (p) => {
    if (p && p.language !== undefined && p.language !== 'auto' && !i18n.LOCALES[p.language]) p = { ...p, language: 'auto' };
    const s = store.setSettings(p); nativeTheme.themeSource = s.theme === 'light' ? 'light' : 'dark'; applyLanguage(); if (updater) updater.applyAuto(); return s;
  });
  h('update:state', () => updater.state());
  h('update:check', () => updater.check());
  h('update:download', () => updater.download());
  h('update:install', () => updater.install());
  h('i18n:get', () => ({ lang: i18n.getLang(), dict: i18n.dictFor(), languages: i18n.available() }));
  h('open:external', (url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

  h('apps:discover', async (force) => {
    if (!discoverCache || force) {
      discoverCache = await discoverApps();
      if (process.env.CLONETO_TEST_APPS) { try { discoverCache = [...JSON.parse(process.env.CLONETO_TEST_APPS), ...discoverCache]; } catch {} }
    }
    return discoverCache;
  });
  h('apps:icon', async (a) => {
    if (!a) return null;
    const hi = await extractIcon(a, logLine);
    if (hi) return hi;
    if (!a.path || process.platform === 'darwin') return null; // en macOS getFileIcon puede cerrar la app
    try { const ni = await app.getFileIcon(a.path, { size: 'large' }); return ni.isEmpty() ? null : ni.toDataURL(); } catch { return null; }
  });
  h('log:path', () => path.join(root(), 'launch.log'));
  h('apps:browse', async () => {
    const r = await dialog.showOpenDialog(win, isMac
      ? { title: t('main.dlg.pickApp'), defaultPath: '/Applications', properties: ['openFile'], filters: [{ name: t('main.dlg.apps'), extensions: ['app'] }] }
      : { title: t('main.dlg.pickExe'), properties: ['openFile'], filters: isWin ? [{ name: t('main.dlg.exes'), extensions: ['exe'] }, { name: t('main.dlg.all'), extensions: ['*'] }] : [] });
    if (r.canceled || !r.filePaths[0]) return null;
    return describePath(r.filePaths[0]);
  });
  h('logo:pick', async () => {
    const r = await dialog.showOpenDialog(win, { title: t('main.dlg.pickLogo'), properties: ['openFile'], filters: [{ name: t('main.dlg.images'), extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'ico', 'svg'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const f = r.filePaths[0];
    if (fs.statSync(f).size > 12 * 1024 * 1024) throw new Error(t('main.logoBig'));
    const ext = path.extname(f).slice(1).toLowerCase();
    const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : ext === 'ico' ? 'image/x-icon' : 'image/' + ext;
    return `data:${mime};base64,${fs.readFileSync(f).toString('base64')}`;
  });

  h('inst:list', () => store.list().map(toView));

  h('inst:create', async (p) => {
    const name = cleanName(p.name);
    if (!name) throw new Error(t('main.needName'));
    const a = p.app;
    if (!a || (!a.path && !a.msix)) throw new Error(t('main.pickApp'));
    const mode = p.mode === 'isolated' ? 'isolated' : 'electron';
    const id = crypto.randomBytes(4).toString('hex');
    const inst = {
      id, name, appName: a.name, appPath: a.path || null, execPath: a.execPath || a.path || null, msix: a.msix || null, bundleId: a.bundleId || '',
      mode, extraArgs: String(p.extraArgs || '').trim(), color: p.color || '#3fd6b5', emoji: p.emoji || '', iconStyle: p.iconStyle || 'original', hue: Number(p.hue) || 0, notes: String(p.notes || '').slice(0, 500),
      createdAt: Date.now(), lastLaunched: null, shortcuts: [],
    };
    if (a.chrome) {
      // Clon de Chrome: perfil propio + las extensiones elegidas, que se instalan desde la tienda en el primer arranque.
      const exts = chromeext.cleanSelection(p.extensions);
      Object.assign(inst, { kind: 'chrome', mode: 'electron', chromeExts: exts, firstRunUrls: storeUrls(exts), chromeProfile: pickChromeProfile(p.chromeProfile), claudeSecond: p.claudeSecond !== undefined ? !!p.claudeSecond : exts.some((e) => e.id === claudeclone.ORIGINAL_ID) });
    }
    const d = dirsFor(root(), id);
    for (const k of Object.values(d)) fs.mkdirSync(k, { recursive: true });
    writeIcon(id, p.iconPng);
    store.add(inst);
    let shortcutError = null;
    if (p.makeShortcut && inst.kind !== 'chrome') { try { await makeShortcuts(store.get(id)); } catch (e) { shortcutError = String(e.message || e); } }
    return { inst: toView(store.get(id)), shortcutError };
  });

  h('inst:update', async (id, p) => {
    const cur = store.get(id);
    if (!cur) throw new Error(t('main.noInstance'));
    const patch = {};
    if (p.name !== undefined) { patch.name = cleanName(p.name); if (!patch.name) throw new Error(t('main.nameEmpty')); }
    if (p.iconStyle) patch.iconStyle = String(p.iconStyle); if (p.hue !== undefined) patch.hue = Number(p.hue) || 0;
    for (const k of ['color', 'emoji', 'notes', 'extraArgs']) if (p[k] !== undefined) patch[k] = k === 'notes' ? String(p[k]).slice(0, 500) : String(p[k]);
    if (p.mode) patch.mode = p.mode === 'isolated' ? 'isolated' : 'electron';
    if (p.iconPng) writeIcon(id, p.iconPng);
    if (cur.kind === 'chrome') {
      patch.mode = 'electron';
      if (p.chromeProfile !== undefined) patch.chromeProfile = pickChromeProfile(p.chromeProfile);
      if (p.claudeSecond !== undefined) patch.claudeSecond = !!p.claudeSecond;
      if (p.extensions !== undefined) {
        const exts = chromeext.cleanSelection(p.extensions); const had = new Set((cur.chromeExts || []).map((e) => e.id));
        patch.chromeExts = exts;
        patch.firstRunUrls = Array.from(new Set([...(cur.firstRunUrls || []), ...storeUrls(exts.filter((e) => !had.has(e.id)))])).filter((u) => exts.some((e) => u.endsWith(e.id)));
      }
    }
    store.update(id, patch);
    let shortcutError = null;
    const after = store.get(id);
    if ((after.shortcuts || []).length || after.macClonePath) {
      try {
        await makeShortcuts(store.get(id));
      } catch (e) { shortcutError = String(e.message || e); }
    }
    return { inst: toView(store.get(id)), shortcutError };
  });

  h('inst:duplicate', (id) => {
    const cur = store.get(id);
    if (!cur) throw new Error(t('main.noInstance'));
    const nid = crypto.randomBytes(4).toString('hex');
    const copy = { ...cur, id: nid, name: cleanName(cur.name + ' (copia)'), createdAt: Date.now(), lastLaunched: null, shortcuts: [], macClonePath: undefined };
    if (cur.kind === 'chrome') copy.firstRunUrls = storeUrls(cur.chromeExts); // el perfil de la copia está vacío: hay que volver a instalar las extensiones
    for (const k of Object.values(dirsFor(root(), nid))) fs.mkdirSync(k, { recursive: true });
    try { fs.copyFileSync(iconFile(id), iconFile(nid)); } catch {}
    store.add(copy);
    return toView(copy);
  });

  h('inst:remove', async (id, opts = {}) => {
    const cur = store.get(id);
    if (!cur) return true;
    const pid = running.get(id);
    if (pid) throw new Error(t('main.closeFirst'));
    for (const s of cur.shortcuts || []) { try { fs.rmSync(s, { recursive: true, force: true }); } catch {} }
    if (opts.deleteData) { try { fs.rmSync(dirsFor(root(), id).base, { recursive: true, force: true }); } catch {} }
    else { try { fs.rmSync(iconFile(id), { force: true }); } catch {} }
    try { fs.rmSync(path.join(localRoot(), 'apps', id), { recursive: true, force: true }); } catch {}
    store.remove(id);
    return true;
  });

  h('chrome:extensions', () => {
    const ud = chromeext.chromeUserData();
    return { userData: ud, found: fs.existsSync(ud), list: chromeext.readExtensions(ud), profiles: chromeext.listProfiles(ud) };
  });
  h('chrome:parseId', (s) => chromeext.parseExtensionId(s));
  // Vuelve a abrir en el clon la página de la tienda de cada extensión elegida (si el clon está abierto, las abre en él).
  h('inst:openExtensions', async (id) => {
    const inst = store.get(id);
    if (!inst) throw new Error(t('main.noInstance'));
    if (inst.kind !== 'chrome') throw new Error(t('main.notChrome'));
    if (!(inst.chromeExts || []).length && !inst.claudeSecond) throw new Error(t('main.extNone'));
    store.update(id, { firstRunUrls: storeUrls(inst.chromeExts) });
    return doLaunch(id);
  });
  // Control del navegador: servidor MCP + extensión propios de Clone To para una app de Claude clonada.
  const bmState = (id) => { const i = store.get(id); if (!i) throw new Error(t('main.noInstance')); const d = dirsFor(root(), id); return { inst: i, profile: d.profile, info: browsermcp.prepare(root()) }; };
  h('browser:state', (id) => { const { profile, info } = bmState(id); return { enabled: browsermcp.isRegistered(profile), extDir: info.extDir, extId: info.extId }; });
  h('browser:enable', (id) => { const { profile, info } = bmState(id); const file = browsermcp.setRegistered(profile, true, info, process.execPath); logLine(`CONTROL NAVEGADOR activado en ${id}: ${file}`); return { enabled: true, extDir: info.extDir, extId: info.extId }; });
  h('browser:disable', (id) => { const { profile, info } = bmState(id); browsermcp.setRegistered(profile, false, info, process.execPath); logLine(`CONTROL NAVEGADOR desactivado en ${id}`); return { enabled: false, extDir: info.extDir, extId: info.extId }; });
  h('clip:write', (s) => { clipboard.writeText(String(s || '').slice(0, 1000)); return true; });
  h('inst:launch', (id) => doLaunch(id));
  h('inst:openData', async (id) => { const d = dirsFor(root(), id).base; fs.mkdirSync(d, { recursive: true }); const r = await shell.openPath(d); if (r) throw new Error(r); return true; });
  h('inst:reveal', (id) => { const i = store.get(id); const t = (i && (i.macClonePath || i.appPath)) || null; if (t) shell.showItemInFolder(t); return true; });
  h('inst:shortcut', async (id) => {
    const i = store.get(id);
    if (!i) throw new Error(t('main.noInstance'));
    return makeShortcuts(store.get(id));
  });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1120, height: 740, minWidth: 900, minHeight: 620, show: false,
    backgroundColor: '#0d1114', title: 'Clone To', autoHideMenuBar: true,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => { win = null; });
}

async function boot() {
  store = new Store(path.join(root(), 'clone-to.json'));
  applyLanguage();
  logLine(`ARRANQUE Clone To ${app.getVersion()} build ${BUILD} (${process.platform})`);
  if (headlessLaunchId) {
    try { await doLaunch(headlessLaunchId); } catch (e) { dialog.showErrorBox('Clone To', String(e.message || e)); }
    setTimeout(() => app.quit(), 800);
    return;
  }
  nativeTheme.themeSource = store.settings().theme === 'light' ? 'light' : 'dark';
  registerIpc();
  setupUpdater();
  if (!isMac) Menu.setApplicationMenu(null);
  createWindow();
  // Una vez por versión: regenera los accesos directos de Windows (icono nuevo con nombre único + refresco de caché de iconos).
  if (isWin) {
    for (const i of store.list()) {
      if (i.shortcuts && i.shortcuts.length && i.shortcutsBuild !== BUILD) {
        makeShortcuts(i).then(() => { store.update(i.id, { shortcutsBuild: BUILD }); logLine('Accesos directos de «' + i.name + '» regenerados con el icono actual'); }).catch((e) => logLine('Accesos directos no regenerados: ' + e.message));
      }
    }
  }
}

if (!headlessLaunchId && !app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(boot);
  app.on('window-all-closed', () => { if (!headlessLaunchId) app.quit(); });
  app.on('activate', () => { if (!win && store && !headlessLaunchId) createWindow(); });
}
