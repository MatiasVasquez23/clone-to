'use strict';
const { t } = require('../i18n');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile, execFileSync } = require('child_process');
const plist = require('./plist');
const { isChromeApp } = require('./chromeext');

const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };
const ps = (script, timeout = 60000) => new Promise((res) => {
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { timeout, maxBuffer: 32 * 1024 * 1024, windowsHide: true }, (e, out) => res(e ? '' : out));
});

/** ¿El directorio del ejecutable parece una app Electron/Chromium? */
function looksElectron(dir) {
  return ['resources/app.asar', 'resources/app', 'chrome_100_percent.pak', 'v8_context_snapshot.bin', 'ffmpeg.dll', 'libffmpeg.so']
    .some((r) => exists(path.join(dir, r)));
}
function macLooksElectron(app) {
  const fw = path.join(app, 'Contents', 'Frameworks');
  return exists(path.join(fw, 'Electron Framework.framework')) || exists(path.join(fw, 'Chromium Embedded Framework.framework')) || exists(path.join(app, 'Contents', 'Resources', 'app.asar'));
}

const SKIP = /(uninstall|unins\d*|update[r]?|setup|installer|crashpad|helper|redist|vc_redist|repair|config(ure)?\b|readme|manual|documentation|help)/i;

/** Describe una ruta elegida a mano (exe / .app / ejecutable). */
function describePath(p, platform = process.platform) {
  if (!exists(p)) throw new Error(t('core.pathMissing'));
  if (platform === 'darwin') {
    if (!p.endsWith('.app')) throw new Error(t('core.needApp'));
    const info = plist.readKeys(path.join(p, 'Contents', 'Info.plist'), ['CFBundleDisplayName', 'CFBundleName', 'CFBundleExecutable', 'CFBundleIdentifier']);
    return {
      id: p, name: info.CFBundleDisplayName || info.CFBundleName || path.basename(p, '.app'), path: p,
      execPath: path.join(p, 'Contents', 'MacOS', info.CFBundleExecutable || ''), bundleId: info.CFBundleIdentifier || '',
      electron: macLooksElectron(p) || isChromeApp({ path: p }), chrome: isChromeApp({ path: p }), msix: null,
    };
  }
  const st = fs.statSync(p);
  if (st.isDirectory()) throw new Error(t('core.needExe'));
  const dir = path.dirname(p);
  if (isChromeApp({ path: p, name: path.basename(p) })) return { id: p, name: 'Google Chrome', path: p, execPath: p, electron: true, chrome: true, msix: null };
  return { id: p, name: path.basename(p).replace(/\.(exe|AppImage)$/i, ''), path: p, execPath: p, electron: looksElectron(dir), msix: /[\\/]WindowsApps[\\/]/i.test(p) ? { aumid: null } : null };
}

async function discoverMac() {
  const roots = ['/Applications', path.join(os.homedir(), 'Applications'), '/System/Applications', '/Applications/Utilities'];
  const out = [];
  for (const r of roots) {
    let names = [];
    try { names = fs.readdirSync(r); } catch { continue; }
    for (const n of names) {
      if (!n.endsWith('.app')) continue;
      const p = path.join(r, n);
      if (/\.cloneto\./.test(p)) continue;
      try { out.push(describePath(p, 'darwin')); } catch {}
    }
  }
  return out;
}

async function discoverWindows() {
  const found = new Map();
  const script = `
$ErrorActionPreference='SilentlyContinue'
$sh=New-Object -ComObject WScript.Shell
$roots=@("$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs","$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs")
$r=@()
foreach($root in $roots){ Get-ChildItem -Path $root -Filter *.lnk -Recurse | ForEach-Object { $l=$sh.CreateShortcut($_.FullName); if($l.TargetPath -like '*.exe'){ $r+=[pscustomobject]@{n=$_.BaseName;t=$l.TargetPath;a=$l.Arguments} } } }
$r | ConvertTo-Json -Compress`;
  const raw = (await ps(script)).trim();
  let list = [];
  try { const j = JSON.parse(raw || '[]'); list = Array.isArray(j) ? j : [j]; } catch {}
  for (const it of list) {
    let target = it.t; const name = it.n;
    if (!target || SKIP.test(name)) continue;
    // Apps Squirrel (Slack, Discord, Teams clásico…): el acceso apunta a Update.exe --processStart X.exe
    if (/update\.exe$/i.test(target)) {
      const m = /--processStart(?:AndWait)?\s+"?([^"\s]+)"?/i.exec(it.a || '');
      if (!m) continue;
      const root = path.dirname(target);
      let dirs = []; try { dirs = fs.readdirSync(root).filter((d) => /^app-/i.test(d)).sort().reverse(); } catch {}
      const hit = dirs.map((d) => path.join(root, d, m[1])).find(exists);
      if (!hit) continue;
      target = hit;
    }
    if (!exists(target) || SKIP.test(path.basename(target))) continue;
    const key = target.toLowerCase();
    if (found.has(key)) continue;
    found.set(key, { id: target, name, path: target, execPath: target, electron: looksElectron(path.dirname(target)), msix: null });
  }
  // Apps empaquetadas (Microsoft Store / MSIX).
  const store = (await ps(`$ErrorActionPreference='SilentlyContinue';Get-StartApps | Where-Object { $_.AppID -match '!' } | Select-Object Name,AppID | ConvertTo-Json -Compress`)).trim();
  try {
    const j = JSON.parse(store || '[]'); const arr = Array.isArray(j) ? j : [j];
    for (const a of arr) {
      if (!a.AppID || SKIP.test(a.Name)) continue;
      found.set('msix:' + a.AppID, { id: 'msix:' + a.AppID, name: a.Name, path: null, execPath: null, electron: true, msix: { aumid: a.AppID } });
    }
  } catch {}
  return [...found.values()];
}

async function discoverLinux() {
  const out = []; const dirs = ['/usr/share/applications', path.join(os.homedir(), '.local/share/applications')];
  for (const d of dirs) {
    let names = []; try { names = fs.readdirSync(d); } catch { continue; }
    for (const n of names.filter((x) => x.endsWith('.desktop'))) {
      try {
        const t = fs.readFileSync(path.join(d, n), 'utf8');
        const name = (/^Name=(.+)$/m.exec(t) || [])[1]; const ex = (/^Exec=(\S+)/m.exec(t) || [])[1];
        if (!name || !ex || /^NoDisplay=true/m.test(t)) continue;
        const bin = ex.startsWith('/') ? ex : (() => { try { return execFileSync('which', [ex], { encoding: 'utf8' }).trim(); } catch { return null; } })();
        if (bin && exists(bin)) out.push({ id: bin, name, path: bin, execPath: bin, electron: looksElectron(path.dirname(bin)), msix: null });
      } catch {}
    }
  }
  return out;
}

async function discoverApps(platform = process.platform) {
  const list = platform === 'darwin' ? await discoverMac() : platform === 'win32' ? await discoverWindows() : await discoverLinux();
  // Chrome no lleva los archivos de Electron junto a su .exe, pero se clona igual con perfil propio: se marca aparte.
  for (const a of list) if (isChromeApp(a)) { a.chrome = true; a.electron = true; }
  const seen = new Set();
  return list.filter((a) => { const k = a.id.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
}

module.exports = { discoverApps, describePath, looksElectron, macLooksElectron };
