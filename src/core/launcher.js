'use strict';
const { t } = require('../i18n');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { chromeArgs } = require('./chromeext');

/** Carpetas de datos de una instancia. */
function dirsFor(root, id) {
  const base = path.join(root, 'instances', id);
  return {
    base,
    profile: path.join(base, 'profile'),   // --user-data-dir
    roaming: path.join(base, 'Roaming'),   // APPDATA
    local: path.join(base, 'Local'),       // LOCALAPPDATA
    home: path.join(base, 'Home'),         // HOME / USERPROFILE
  };
}

/**
 * Calcula, sin ejecutar nada, cómo se lanza una instancia.
 * mode: 'electron' → --user-data-dir (apps Electron/Chromium: Claude, Slack, Discord, VS Code, Teams…)
 *       'isolated' → redirige APPDATA/LOCALAPPDATA/HOME al perfil de la instancia (apps que guardan en el perfil del usuario)
 */
function buildLaunch({ platform, inst, root, env = process.env, withUrls = true }) {
  const d = dirsFor(root, inst.id);
  const extra = [...splitArgs(inst.extraArgs || ''), ...chromeArgs(inst, { withUrls })];
  const isMac = platform === 'darwin';
  const isWin = platform === 'win32';
  const spec = { dirs: d, command: null, args: [], env: { ...env }, cwd: undefined, via: 'direct', warnings: [] };

  const electronArgs = inst.mode === 'electron' ? [`--user-data-dir=${d.profile}`] : [];
  if (inst.mode === 'isolated') {
    if (isWin) {
      Object.assign(spec.env, { APPDATA: d.roaming, LOCALAPPDATA: d.local, USERPROFILE: d.home, HOME: d.home });
    } else {
      Object.assign(spec.env, { HOME: d.home, XDG_CONFIG_HOME: path.join(d.home, '.config'), XDG_DATA_HOME: path.join(d.home, '.local', 'share'), XDG_CACHE_HOME: path.join(d.home, '.cache') });
    }
  }
  const appArgs = [...electronArgs, ...extra];

  if (isMac) {
    if (inst.macClonePath) {
      spec.command = 'open'; spec.args = ['-n', inst.macClonePath, ...(extra.length ? ['--args', ...extra] : [])]; spec.via = 'open-clone';
    } else if (inst.mode === 'electron') {
      spec.command = 'open'; spec.args = ['-n', '-a', inst.appPath, '--args', ...appArgs]; spec.via = 'open';
    } else {
      spec.command = inst.execPath; spec.args = appArgs; spec.via = 'direct';
    }
  } else if (isWin && inst.msix) {
    spec.command = 'powershell.exe';
    spec.args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(msixActivateScript(), 'utf16le').toString('base64')];
    spec.env.CLONETO_AUMID = inst.msix.aumid;
    spec.env.CLONETO_ARGS = appArgs.map(quoteWin).join(' ');
    spec.via = 'msix';
    if (inst.mode === 'isolated') spec.warnings.push(t('core.msixIso'));
  } else {
    spec.command = inst.execPath || inst.appPath; spec.args = appArgs; spec.cwd = path.dirname(spec.command);
  }
  return spec;
}

function quoteWin(a) { return /[\s"]/.test(a) ? '"' + a.replace(/"/g, '\\"') + '"' : a; }

/** Divide una línea de argumentos respetando comillas simples y dobles. */
function splitArgs(s) {
  const out = []; let cur = ''; let q = null; let any = false;
  for (const ch of String(s)) {
    if (q) { if (ch === q) q = null; else cur += ch; }
    else if (ch === '"' || ch === "'") { q = ch; any = true; }
    else if (/\s/.test(ch)) { if (cur || any) out.push(cur); cur = ''; any = false; }
    else cur += ch;
  }
  if (cur || any) out.push(cur);
  return out;
}

/** PowerShell: activa una app empaquetada (MSIX) pasándole argumentos (IApplicationActivationManager). */
function msixActivateScript() {
  return `
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
[ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IApplicationActivationManager { int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string appUserModelId, [MarshalAs(UnmanagedType.LPWStr)] string arguments, int options, out uint processId); }
[ComImport, Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")] class ApplicationActivationManager {}
public static class CloneToActivator { public static uint Run(string aumid, string args){ var m=(IApplicationActivationManager)new ApplicationActivationManager(); uint pid; m.ActivateApplication(aumid,args,0,out pid); return pid; } }
'@
[CloneToActivator]::Run($env:CLONETO_AUMID, $env:CLONETO_ARGS) | Out-Null
`.trim();
}

/**
 * Ejecuta la especificación.
 * - Lanzamientos directos: vigila `watchMs`; si el proceso muere en ese lapso devuelve exitedEarly con su código.
 * - MSIX: espera a que termine el activador y lanza error con su salida si falla.
 */
function launch(spec, onExit, { watchMs = 3500 } = {}) {
  for (const k of Object.values(spec.dirs)) fs.mkdirSync(k, { recursive: true });
  return new Promise((resolve, reject) => {
    let settled = false; let stderr = '';
    const child = spawn(spec.command, spec.args, { env: spec.env, cwd: spec.cwd, detached: true, stdio: ['ignore', 'ignore', spec.via === 'msix' ? 'pipe' : 'ignore'], windowsHide: spec.via === 'msix' });
    if (spec.via === 'msix' && child.stderr) child.stderr.on('data', (d) => { stderr += d; });
    child.once('error', (e) => { if (!settled) { settled = true; reject(e); } });
    child.once('spawn', () => {
      if (spec.via === 'msix') return; // se resuelve al terminar el activador
      setTimeout(() => { if (!settled) { settled = true; child.unref(); resolve({ pid: child.pid, child, exitedEarly: null }); } }, watchMs);
    });
    child.once('exit', (code, sig) => {
      if (onExit) onExit(code, sig);
      if (settled) return;
      settled = true;
      if (spec.via === 'msix') { if (code === 0) resolve({ pid: child.pid, child, exitedEarly: null }); else reject(new Error(t('core.msixFail', { detail: stderr.trim() || t('core.code', { code }) }))); }
      else if (code === 0 && /^open/.test(spec.via || '')) resolve({ pid: child.pid, child, exitedEarly: null }); // macOS «open» lanza la app y termina enseguida con código 0: es éxito
      else resolve({ pid: child.pid, child, exitedEarly: { code, signal: sig } });
    });
  });
}

module.exports = { buildLaunch, launch, dirsFor, splitArgs, msixActivateScript };
