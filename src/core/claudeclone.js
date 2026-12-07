'use strict';
/**
 * Segunda copia de la extensión de Claude dentro del MISMO perfil de Chrome.
 *
 * Chrome identifica una extensión por su ID y el inicio de sesión de Claude está atado al ID original (la dirección de
 * retorno registrada lleva ese ID). Para tener dos sesiones en un perfil se genera una copia "sin clave" (Chrome le
 * asigna otro ID) con tres ajustes:
 *   1. al abrir el inicio de sesión se marca la URL con el ID de la copia (ct_ext);
 *   2. un script en claude.ai redirige el aviso de "inicio de sesión terminado" desde el ID original hacia la copia,
 *      SOLO cuando el inicio de sesión lo empezó la copia (así la extensión original no se ve afectada);
 *   3. se quitan los atajos de teclado y el script de zoom para no chocar con la original.
 * Todo se calcula a partir de la extensión ya instalada: no se descarga nada ni se toca la original.
 */
const fs = require('fs');
const path = require('path');

const ORIGINAL_ID = 'fcoeoabgfenejglbffodgkkbkcdhcgfn';
const SHIM = 'ct-oauth-shim.js';

const SHIM_SRC = `(() => {
  try {
    const KEY = 'ct_ext'; const ORIG = ${JSON.stringify(ORIGINAL_ID)};
    let target = new URLSearchParams(location.search).get(KEY);
    try { if (target) sessionStorage.setItem(KEY, target); else target = sessionStorage.getItem(KEY); } catch (e) {}
    if (!target || !/^[a-p]{32}$/.test(target) || !(window.chrome && chrome.runtime && chrome.runtime.sendMessage)) return;
    const sm = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = function (...a) { if (a[0] === ORIG) a[0] = target; return sm(...a); };
    if (chrome.runtime.connect) { const cn = chrome.runtime.connect.bind(chrome.runtime); chrome.runtime.connect = function (...a) { if (a[0] === ORIG) a[0] = target; return cn(...a); }; }
  } catch (e) {}
})();
`;

function walk(dir) { const out = []; for (const n of fs.readdirSync(dir)) { const p = path.join(dir, n); fs.statSync(p).isDirectory() ? out.push(...walk(p)) : out.push(p); } return out; }

/** Copia srcDir (extensión original) a outDir y la adapta. Devuelve { dir, version }. Lanza error si la extensión cambió y no se puede adaptar. */
const BOOT = 'ct-boot.js';
const BOOT_SRC = `// Permite que el panel lateral de la copia cargue claude.ai: claude.ai solo admite ser incrustado por el ID original.
// La regla se limita a lo que pide la propia copia (initiatorDomains = su ID).
try {
  chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [9001],
    addRules: [{ id: 9001, priority: 1, action: { type: 'modifyHeaders', responseHeaders: [
      { header: 'content-security-policy', operation: 'remove' }, { header: 'x-frame-options', operation: 'remove' }] },
      condition: { requestDomains: ['claude.ai'], resourceTypes: ['sub_frame'], initiatorDomains: [chrome.runtime.id] } }],
  });
} catch (e) { console.warn('ct-boot', e); }
`;

/** Cambia el tono del icono (PNG) al del color del clon; tint(buffer) -> buffer. */
function buildSecondCopy(srcDir, outDir, label = 'Claude (2)', tint = null) {
  const mf = path.join(srcDir, 'manifest.json');
  if (!fs.existsSync(mf)) throw new Error('No se encontró la extensión de Claude instalada.');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.cpSync(srcDir, outDir, { recursive: true });
  fs.rmSync(path.join(outDir, '_metadata'), { recursive: true, force: true });

  const m = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8').replace(/^﻿/, ''));
  delete m.key; delete m.update_url;
  m.name = label;
  m.description = 'Segunda sesión de Claude in Chrome (copia creada por Clone To)';
  if (m.commands) for (const c of Object.values(m.commands)) delete c.suggested_key;
  m.content_scripts = (m.content_scripts || []).filter((c) => !(c.js || []).some((j) => /panel-zoom-keys/.test(j)));
  m.content_scripts.push({ js: [SHIM], matches: ['https://claude.ai/*', 'https://*.claude.ai/*'], run_at: 'document_start', world: 'MAIN', all_frames: true });
  fs.writeFileSync(path.join(outDir, SHIM), SHIM_SRC);
  fs.writeFileSync(path.join(outDir, BOOT), BOOT_SRC);
  const ldr = path.join(outDir, 'service-worker-loader.js');
  if (fs.existsSync(ldr)) fs.writeFileSync(ldr, `import './${BOOT}';\n` + fs.readFileSync(ldr, 'utf8'));
  if (tint) for (const f of fs.readdirSync(outDir).filter((n) => /^icon-.*\.png$/i.test(n))) { try { fs.writeFileSync(path.join(outDir, f), tint(fs.readFileSync(path.join(outDir, f)))); } catch {} }

  // Marcar la URL de inicio de sesión con el ID de la copia.
  const re = /(\w+=`\$\{\w+\.oauth\.AUTHORIZE_URL\}\?\$\{\w+\.toString\(\)\})(`;chrome\.tabs\.create\(\{url:\w+\}\))/;
  let patched = 0;
  for (const f of walk(path.join(outDir, 'assets')).filter((p) => p.endsWith('.js'))) {
    const code = fs.readFileSync(f, 'utf8');
    if (!re.test(code)) continue;
    fs.writeFileSync(f, code.replace(re, (_, a, b) => a + '&ct_ext=${chrome.runtime.id}' + b)); patched++;
  }
  // El panel lateral incrusta claude.ai: se marca esa URL con el ID de la copia para que la página hable con la copia y no con la original.
  let panel = 0;
  for (const f of walk(path.join(outDir, 'assets')).filter((p) => p.endsWith('.js'))) {
    const code = fs.readFileSync(f, 'utf8'); const needle = '"https://claude.ai/cic/new?surface=cic_sidepanel"';
    if (!code.includes(needle)) continue;
    fs.writeFileSync(f, code.split(needle).join('`https://claude.ai/cic/new?surface=cic_sidepanel&ct_ext=${chrome.runtime.id}`')); panel++;
  }
  if (patched !== 1 || panel < 1) throw new Error('Esta versión de la extensión de Claude cambió y la copia no se pudo adaptar.');

  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(m, null, 2));
  return { dir: outDir, version: m.version };
}

module.exports = { ORIGINAL_ID, buildSecondCopy, SHIM };
