'use strict';
const { t } = require('../i18n');
/**
 * Lanzamiento en Windows con VERIFICACIÓN real: no basta con que Windows acepte la orden;
 * comprobamos que exista un proceso del clon y que su sesión se esté escribiendo en la carpeta del clon.
 * Si una estrategia falla, se limpia y se prueba la siguiente. La que funciona se recuerda.
 */
const fs = require('fs');
const path = require('path');
const { buildLaunch, launch: realLaunch, dirsFor, splitArgs } = require('./launcher');
const winproc = require('./winproc');
const { chromeArgs } = require('./chromeext');

const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SESSION_MARKS = ['Local State', 'Preferences', 'Local Storage', 'Network', 'IndexedDB', 'Session Storage', 'Cache', 'blob_storage'];
/** ¿Hay datos de sesión de Chromium/Electron escritos dentro de la carpeta del clon? */
function hasSessionData(d) {
  const hit = (dir) => SESSION_MARKS.some((m) => exists(path.join(dir, m)));
  if (hit(d.profile)) return 'perfil';
  for (const [label, base] of [['roaming', d.roaming], ['local', d.local]]) {
    try { for (const n of fs.readdirSync(base)) if (hit(path.join(base, n))) return label; } catch {}
  }
  return null;
}

function direct(command, args, env, d) {
  return { dirs: d, command, args, env, cwd: path.dirname(command), via: 'direct', warnings: [] };
}

/** Lista ordenada de estrategias para una instancia (función pura, probada en los tests). */
function strategies(inst, root, info = {}, platform = 'win32') {
  const d = dirsFor(root, inst.id);
  const extra = [...splitArgs(inst.extraArgs || ''), ...chromeArgs(inst)];
  const argUD = [`--user-data-dir=${d.profile}`, ...extra];
  const iso = { ...process.env, APPDATA: d.roaming, LOCALAPPDATA: d.local, USERPROFILE: d.home, HOME: d.home };
  const out = [];
  const electron = inst.mode !== 'isolated';
  // La copia independiente de la aplicación (su propio .exe con tu icono y nombre) va siempre primero.
  if (electron && info.cloneExe) out.push({ name: 'clon-independiente', spec: direct(info.cloneExe, argUD, { ...process.env }, d) });
  if (inst.msix) {
    const exeOk = info.exe && info.exeExists !== false;
    if (electron) {
      if (exeOk) out.push({ name: 'exe-directo', spec: direct(info.exe, argUD, { ...process.env }, d) });
      out.push({ name: 'activar-con-argumentos', spec: buildLaunch({ platform, inst, root }) });
    } else if (exeOk) out.push({ name: 'exe-directo-aislado', spec: direct(info.exe, extra, iso, d) });
  } else {
    const exe = inst.execPath || inst.appPath;
    if (electron) { out.push({ name: 'perfil-propio', spec: direct(exe, argUD, { ...process.env }, d) }); out.push({ name: 'perfil-propio-aislado', spec: direct(exe, argUD, iso, d) }); }
    else out.push({ name: 'aislamiento', spec: direct(exe, extra, iso, d) });
  }
  if (inst.winStrategy && out[0] && out[0].name !== 'clon-independiente') { const i = out.findIndex((s) => s.name === inst.winStrategy); if (i > 0) out.unshift(...out.splice(i, 1)); }
  return out;
}

async function launchWindows({ inst, root, log, setStrategy, deps = {}, timing = {} }) {
  const D = { findProcs: winproc.findProcs, msixInfo: winproc.msixInfo, launch: realLaunch, ...deps };
  const T = { settle: 30000, noProc: 9000, poll: 1000, ...timing };
  const d = dirsFor(root, inst.id);
  for (const k of Object.values(d)) fs.mkdirSync(k, { recursive: true });
  const existing = await D.findProcs(d.base);
  let info = {};
  if (inst.msix) { info = await D.msixInfo(inst.msix.aumid); log('  MSIX: ' + JSON.stringify(info).slice(0, 500)); }
  if (!existing.length && D.ensureClone && inst.mode !== 'isolated') {
    try { const c = await D.ensureClone(inst, info); if (c) { info = { ...info, cloneExe: c.exe }; log('  Copia independiente: ' + c.action + ' → ' + c.exe); } }
    catch (e) { log('  Copia independiente NO disponible (se usa el método anterior): ' + e.message); }
  } else if (existing.length && inst.winCloneExe && exists(inst.winCloneExe)) info = { ...info, cloneExe: inst.winCloneExe };
  if (existing.length) {
    // El clon sigue vivo (p. ej. en la bandeja). Relanzar con el mismo perfil hace que la app muestre su ventana.
    log('  El clon ya estaba en ejecución (' + existing.length + ' proceso/s): se pide mostrar su ventana.');
    const first = strategies(inst, root, info)[0];
    if (first) { try { await D.launch(first.spec, null, { watchMs: 800 }); } catch (e) { log('    aviso: ' + e.message); } }
    return { pid: existing[0].ProcessId, strategy: 'ya-abierta', baseDir: d.base, already: true };
  }
  const list = strategies(inst, root, info);
  if (!list.length) throw new Error(t('core.noExe'));
  const tried = [];
  for (const st of list) {
    log(`  Intento «${st.name}»: ${st.spec.command} ${st.spec.args.join(' ').slice(0, 220)}`);
    let r;
    try { r = await D.launch(st.spec, null, { watchMs: 1500 }); }
    catch (e) { log('    no se pudo iniciar: ' + e.message); tried.push(`${st.name}: ${String(e.message).slice(0, 160)}`); continue; }
    if (r.exitedEarly) { log(`    el proceso terminó enseguida (código ${r.exitedEarly.code})`); tried.push(`${st.name}: se cerró enseguida (código ${r.exitedEarly.code})`); continue; }
    let ok = false, procs = [], data = null; const t0 = Date.now();
    const needData = inst.mode !== 'isolated';
    const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    while (Date.now() - t0 < T.settle) {
      const el = Date.now() - t0;
      procs = await D.findProcs(d.base);
      data = needData ? hasSessionData(d) : null;
      if (needData ? (procs.length > 0 && data) : (el > T.noProc && r.pid && (D.alive || alive)(r.pid))) { ok = true; break; }
      if (needData && !procs.length && el > T.noProc) break;
      if (!needData && el > T.noProc) break;
      await sleep(T.poll);
    }
    if (ok) {
      const main = procs[0] || { ProcessId: r.pid };
      log(`    OK: ${procs.length} proceso(s) del clon, sesión en «${data}».`);
      setStrategy(st.name);
      return { pid: main.ProcessId, strategy: st.name, baseDir: d.base };
    }
    log(`    NO verificado: procesos=${procs.length} datos=${data || 'ninguno'} tras ${Math.round((Date.now() - t0) / 1000)} s`);
    tried.push(`${st.name}: ${procs.length ? 'abrió pero no escribió su sesión en la carpeta del clon' : 'no apareció ningún proceso del clon'}`);
    for (const p of procs) { try { process.kill(p.ProcessId); } catch {} }
    await sleep(800);
  }
  throw new Error(t('core.noIndep', { tried: tried.join(' | ') }));
}

module.exports = { launchWindows, strategies, hasSessionData };
