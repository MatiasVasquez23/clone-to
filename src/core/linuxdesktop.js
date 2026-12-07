'use strict';
// Lanzador de escritorio (.desktop) para un clon en Linux: aparece en el menú de aplicaciones con su nombre e icono
// y se puede anclar al dock. No depende de que Clone To esté abierto.
const fs = require('fs');
const os = require('os');
const path = require('path');

// Especificación Desktop Entry: los argumentos con espacios o caracteres especiales van entre comillas dobles
// y se escapan \ " ` $ ; el % literal se escribe %%.
const quoteExec = (a) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(a) && !a.includes('%') ? a : '"' + String(a).replace(/[\\"`$]/g, '\\$&').replace(/%/g, '%%') + '"');
const esc = (v) => String(v).replace(/\\/g, '\\\\').replace(/\r?\n/g, ' ');

function desktopEntry({ name, comment, command, args = [], env = {}, icon, workDir }) {
  const envPairs = Object.entries(env).map(([k, v]) => `${k}=${v}`);
  const exec = [...(envPairs.length ? ['env', ...envPairs] : []), command, ...args].map(quoteExec).join(' ');
  return ['[Desktop Entry]', 'Type=Application', 'Version=1.0', `Name=${esc(name)}`, `Comment=${esc(comment || name)}`, `Exec=${exec}`,
    ...(workDir ? [`Path=${esc(workDir)}`] : []), ...(icon ? [`Icon=${esc(icon)}`] : []), 'Terminal=false', 'Categories=Utility;', 'StartupNotify=true', ''].join('\n');
}

const applicationsDir = (home = os.homedir()) => path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'applications');

function writeLauncher({ id, name, comment, command, args, env, icon, workDir, dir = applicationsDir() }) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `clone-to-${id}.desktop`);
  fs.writeFileSync(file, desktopEntry({ name, comment, command, args, env, icon, workDir }), { mode: 0o755 });
  fs.chmodSync(file, 0o755);
  return file;
}
module.exports = { desktopEntry, writeLauncher, applicationsDir, quoteExec };
