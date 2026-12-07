'use strict';
const { t } = require('../i18n');
/**
 * Clon REAL de una aplicación Electron en Windows.
 *
 * No lanza el ejecutable original con otra carpeta de datos: fabrica una COPIA de la aplicación
 * (carpeta completa) con su propio .exe renombrado y con el icono y el nombre del clon incrustados
 * en el propio ejecutable. Esa copia es una aplicación más de Windows: se ancla, se agrupa y se abre
 * por separado, sin depender de Clone To ni de la app original.
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { pngToIco } = require('./ico');

const safeName = (n) => String(n || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Clon';

function cloneDir(localRoot, id) { return path.join(localRoot, 'apps', id); }
function cloneExe(localRoot, inst, exeName) { return path.join(cloneDir(localRoot, inst.id), (exeName || safeName(inst.name)) + '.exe'); }

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => execFile(cmd, args, { windowsHide: true, maxBuffer: 1 << 25, ...opts }, (e, stdout, stderr) => (e ? reject(Object.assign(e, { stdout, stderr })) : resolve({ stdout, stderr }))));
}

/** robocopy: códigos 0-7 son éxito (distintos grados de "se copió algo"), 8 o más es fallo. */
async function robocopy(src, dest, runner = run) {
  try { await runner('robocopy', [src, dest, '/E', '/R:1', '/W:1', '/MT:8', '/NFL', '/NDL', '/NJH', '/NJS', '/NP']); }
  catch (e) {
    if (typeof e.code === 'number' && e.code < 8) return;
    throw new Error(t('core.robocopy', { code: e.code, detail: String(e.stdout || e.stderr || e.message).trim().slice(-300) }));
  }
}

function findRcedit(extra = []) {
  const rel = ['assets', 'tools', 'rcedit-x64.exe'];
  const cands = [...extra,
    path.join(__dirname, '..', '..', ...rel),                                              // desarrollo
    path.join(process.resourcesPath || '', 'app.asar.unpacked', ...rel),                   // instalado
    path.join(__dirname, '..', '..', '..', 'app.asar.unpacked', ...rel)];
  return cands.find((p) => { try { return fs.existsSync(p); } catch { return false; } }) || null;
}

/**
 * Deja lista la copia independiente. Idempotente: si no cambió nada (origen, nombre, icono), no hace nada.
 * Devuelve { dir, exe, action } donde action = 'sin-cambios' | 'creada' | 'actualizada'.
 */
async function ensureWinClone({ inst, srcExe, iconPng, localRoot, log = () => {}, deps = {} }) {
  const D = { copy: robocopy, run, rcedit: findRcedit(), ...deps };
  if (!srcExe || !fs.existsSync(srcExe)) throw new Error(t('core.noOrigExe'));
  const dir = cloneDir(localRoot, inst.id);
  const stampFile = path.join(dir, '.cloneto.json');
  const srcStat = fs.statSync(srcExe);
  const srcSig = `${srcExe}|${srcStat.size}|${Math.floor(srcStat.mtimeMs)}`;
  const iconSig = iconPng ? `${iconPng.length}:${iconPng.subarray(0, 64).toString('hex')}:${iconPng.subarray(-64).toString('hex')}` : 'none';
  let stamp = null; try { stamp = JSON.parse(fs.readFileSync(stampFile, 'utf8')); } catch {}
  // El nombre del .exe se fija al crear la copia y no cambia (así los accesos directos y anclajes siguen válidos);
  // el nombre visible que cambia es el que va dentro del ejecutable.
  const exeName = (stamp && stamp.exeName) || safeName(inst.name);
  const want = { srcSig, iconSig, name: inst.name, exeName };
  const exe = path.join(dir, exeName + '.exe');

  if (stamp && stamp.srcSig === want.srcSig && stamp.iconSig === want.iconSig && stamp.name === want.name && fs.existsSync(exe)) return { dir, exe, action: 'sin-cambios' };

  let action = 'actualizada';
  if (!stamp || stamp.srcSig !== want.srcSig || !fs.existsSync(exe)) {
    // Copia nueva (primera vez, o la app original se actualizó).
    action = 'creada';
    want.exeName = (stamp && stamp.exeName) || safeName(inst.name);
    log('  Copiando la aplicación a una carpeta propia del clon… (solo la primera vez, puede tardar un minuto)');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    await D.copy(path.dirname(srcExe), dir);
    const copied = path.join(dir, path.basename(srcExe));
    if (!fs.existsSync(copied)) throw new Error(t('core.copyIncomplete', { file: path.basename(srcExe) }));
    if (copied.toLowerCase() !== exe.toLowerCase()) fs.renameSync(copied, exe);
  }

  // Icono y nombre dentro del propio .exe.
  if (!D.rcedit) throw new Error(t('core.noRcedit'));
  const args = [exe];
  if (iconPng) { const ico = path.join(dir, '.cloneto.ico'); fs.writeFileSync(ico, pngToIco(iconPng)); args.push('--set-icon', ico); }
  for (const k of ['ProductName', 'FileDescription', 'InternalName', 'OriginalFilename']) args.push('--set-version-string', k, k === 'OriginalFilename' ? exeName + '.exe' : inst.name);
  log('  Incrustando icono y nombre en ' + path.basename(exe));
  await D.run(D.rcedit, args);

  fs.writeFileSync(stampFile, JSON.stringify(want));
  return { dir, exe, action };
}

module.exports = { ensureWinClone, cloneDir, cloneExe, safeName, robocopy, findRcedit };
