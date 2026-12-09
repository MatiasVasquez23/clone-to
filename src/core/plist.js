'use strict';
const fs = require('fs');
const { execFileSync } = require('child_process');

/** Lee claves string de un Info.plist (XML directo; binario vía plutil en macOS). */
function readPlistText(file) {
  const buf = fs.readFileSync(file);
  if (buf.slice(0, 5).toString() === '<?xml' || buf.slice(0, 6).toString() === '<!DOCT') return buf.toString('utf8');
  return execFileSync('plutil', ['-convert', 'xml1', '-o', '-', file], { encoding: 'utf8' });
}
function unesc(s) {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function readKeys(file, keys) {
  const t = readPlistText(file);
  const out = {};
  for (const k of keys) {
    const m = t.match(new RegExp('<key>' + k + '</key>\\s*<string>([\\s\\S]*?)</string>'));
    if (m) out[k] = unesc(m[1]);
  }
  return out;
}
/** Cambia (o agrega) una clave string. En macOS usa plutil (soporta binarios); si no, edita el XML. */
function setString(file, key, value) {
  if (process.platform === 'darwin') {
    try { execFileSync('plutil', ['-replace', key, '-string', value, file]); return; } catch {}
  }
  let t = readPlistText(file);
  const re = new RegExp('(<key>' + key + '</key>\\s*<string>)[\\s\\S]*?(</string>)');
  if (re.test(t)) t = t.replace(re, (_, a, b) => a + esc(value) + b);
  else t = t.replace(/<dict>/, '<dict>\n\t<key>' + key + '</key>\n\t<string>' + esc(value) + '</string>');
  fs.writeFileSync(file, t);
}
/** Quita una clave (con su valor string). Si no existe, no hace nada. */
function removeKey(file, key) {
  if (process.platform === 'darwin') { try { execFileSync('plutil', ['-remove', key, file], { stdio: 'ignore' }); return; } catch {} }
  const t = readPlistText(file);
  const out = t.replace(new RegExp('\\s*<key>' + key + '</key>\\s*<string>[\\s\\S]*?</string>'), '');
  if (out !== t) fs.writeFileSync(file, out);
}
module.exports = { readKeys, setString, removeKey };
