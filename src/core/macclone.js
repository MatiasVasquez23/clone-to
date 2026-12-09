'use strict';
/**
 * Clona un .app de macOS en un bundle independiente con su propio icono, nombre e identificador.
 * El ejecutable original conserva su nombre (Electron deriva de él y de CFBundleName el nombre de sus «helpers»);
 * CFBundleExecutable pasa a apuntar a un wrapper «<exe> Launcher» que fija el perfil y ejecuta el original.
 * Resultado: un .app que se abre con doble clic, con su propio Dock/Launchpad y su propia cuenta.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const plist = require('./plist');

const shq = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

function wrapperScript({ exeName, mode, dirs, extraArgs }) {
  const lines = ['#!/bin/bash', 'DIR="$(cd "$(dirname "$0")" && pwd)"'];
  if (mode === 'isolated') {
    lines.push(`export HOME=${shq(dirs.home)}`, `export XDG_CONFIG_HOME=${shq(path.join(dirs.home, '.config'))}`, `export XDG_DATA_HOME=${shq(path.join(dirs.home, '.local/share'))}`, `export XDG_CACHE_HOME=${shq(path.join(dirs.home, '.cache'))}`);
  }
  lines.push(`mkdir -p ${shq(dirs.profile)} ${shq(dirs.home)}`);
  const args = [];
  if (mode === 'electron') args.push(`--user-data-dir=${shq(dirs.profile)}`);
  for (const a of extraArgs || []) args.push(shq(a));
  lines.push(`exec "$DIR/${exeName}" ${args.join(' ')} "$@"`.replace(/\s+"\$@"$/, ' "$@"'));
  return lines.join('\n') + '\n';
}

function buildIcns(png, outIcns, tmpDir, run = execFileSync) {
  const set = path.join(tmpDir, 'icon.iconset');
  fs.mkdirSync(set, { recursive: true });
  const src = path.join(tmpDir, 'src.png');
  fs.writeFileSync(src, png);
  const sizes = [16, 32, 64, 128, 256, 512];
  for (const s of sizes) {
    run('sips', ['-z', String(s), String(s), src, '--out', path.join(set, `icon_${s}x${s}.png`)], { stdio: 'ignore' });
    if (s <= 256) run('sips', ['-z', String(s * 2), String(s * 2), src, '--out', path.join(set, `icon_${s}x${s}@2x.png`)], { stdio: 'ignore' });
  }
  run('sips', ['-z', '1024', '1024', src, '--out', path.join(set, 'icon_512x512@2x.png')], { stdio: 'ignore' });
  run('iconutil', ['-c', 'icns', set, '-o', outIcns], { stdio: 'ignore' });
}

/**
 * @param opts { appPath, destDir, name, id, mode, dirs, extraArgs, iconPng(Buffer|null), tools? }
 * tools permite inyectar run/copy/sign para pruebas en plataformas distintas de macOS.
 */
function cloneBundle(opts) {
  const tools = Object.assign({
    copy: (src, dst) => { try { execFileSync('cp', ['-Rc', src, dst]); } catch { execFileSync('cp', ['-R', src, dst]); } },
    sign: (app) => {
      try { execFileSync('xattr', ['-cr', app], { stdio: 'ignore' }); } catch {}
      execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'pipe' });
    },
    icns: buildIcns,
  }, opts.tools || {});

  const safe = opts.name.replace(/[\\/:*?"<>|]/g, '').trim() || 'Clon';
  fs.mkdirSync(opts.destDir, { recursive: true });
  let dest = path.join(opts.destDir, `${safe}.app`);
  if (fs.existsSync(dest) && opts.replace !== dest) { let n = 2; while (fs.existsSync(path.join(opts.destDir, `${safe} ${n}.app`))) n++; dest = path.join(opts.destDir, `${safe} ${n}.app`); }
  if (opts.replace && fs.existsSync(opts.replace)) { fs.rmSync(opts.replace, { recursive: true, force: true }); dest = opts.replace; }

  tools.copy(opts.appPath, dest);
  const infoPath = path.join(dest, 'Contents', 'Info.plist');
  const info = plist.readKeys(infoPath, ['CFBundleExecutable', 'CFBundleIdentifier', 'CFBundleIconFile']);
  if (!info.CFBundleExecutable) throw new Error('El Info.plist no declara CFBundleExecutable.');
  const macos = path.join(dest, 'Contents', 'MacOS');
  const exe = path.join(macos, info.CFBundleExecutable);
  const launcherName = `${info.CFBundleExecutable} Launcher`;
  const launcher = path.join(macos, launcherName);
  fs.writeFileSync(launcher, wrapperScript({ exeName: info.CFBundleExecutable, mode: opts.mode, dirs: opts.dirs, extraArgs: opts.extraArgs }), { mode: 0o755 });
  fs.chmodSync(launcher, 0o755);
  plist.setString(infoPath, 'CFBundleExecutable', launcherName);

  plist.setString(infoPath, 'CFBundleIdentifier', `${info.CFBundleIdentifier || 'app'}.cloneto.${opts.id}`);
  // CFBundleName NO se cambia: Electron la usa para localizar «<nombre> Helper.app»; el nombre visible va en CFBundleDisplayName.
  plist.setString(infoPath, 'CFBundleDisplayName', safe);
  // Evita que el actualizador del original sobrescriba o confunda al clon.
  for (const k of ['SUFeedURL']) { try { plist.setString(infoPath, k, 'about:blank'); } catch {} }

  if (opts.iconPng) {
    let iconName = info.CFBundleIconFile || 'AppIcon';
    if (!iconName.endsWith('.icns')) iconName += '.icns';
    const res = path.join(dest, 'Contents', 'Resources');
    fs.mkdirSync(res, { recursive: true });
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'cloneto-icon-'));
    try { tools.icns(opts.iconPng, path.join(res, iconName), tmp); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    plist.setString(infoPath, 'CFBundleIconFile', iconName);
    // Las apps modernas declaran el icono en Assets.car (CFBundleIconName) y macOS lo prefiere al .icns: se quita para que se vea el icono del clon.
    plist.removeKey(infoPath, 'CFBundleIconName');
  }
  tools.sign(dest);
  return dest;
}

module.exports = { cloneBundle, wrapperScript, buildIcns };
