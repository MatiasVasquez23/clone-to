'use strict';
/**
 * Clones de Chrome con extensiones.
 *
 * Una extensión de Chrome no guarda su sesión en sus archivos sino en el PERFIL de Chrome donde está instalada
 * (y algunas, como la de Claude, ligan su inicio de sesión al identificador de la extensión). Por eso el clon no
 * copia la extensión: es un Chrome con perfil propio (--user-data-dir) donde se instala la MISMA extensión desde
 * la tienda oficial. Cada clon tiene así su propia sesión y su propia cuenta, y la extensión se actualiza sola.
 *
 * Este módulo: lee las extensiones que ya tienes en Chrome, detecta si una app es Chrome y calcula los argumentos.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');

const ID_RE = /^[a-p]{32}$/;
const STORE_URL = (id) => `https://chromewebstore.google.com/detail/${id}`;
const FLAGS = ['--no-first-run', '--no-default-browser-check'];

const exists = (p) => { try { return fs.existsSync(p); } catch { return false; } };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

/** ¿Esta app es Google Chrome? (ejecutable de Windows, .app de macOS o binario de Linux) */
function isChromeApp(a) {
  if (!a) return false;
  const p = String(a.path || a.execPath || '').replace(/\\/g, '/');
  if (/\/google\/chrome\/application\/chrome\.exe$/i.test(p)) return true;
  if (/\/google chrome\.app$/i.test(p)) return true;
  if (/\/(google-chrome(-stable)?|chrome)$/i.test(p) && /google/i.test(p + ' ' + (a.name || ''))) return true;
  if (/\/opt\/google\/chrome\/(google-)?chrome$/i.test(p)) return true;
  return false;
}

/** Carpeta de datos de Chrome del usuario (donde están sus perfiles). */
function chromeUserData(platform = process.platform, env = process.env, home = os.homedir()) {
  if (env.CLONETO_CHROME_USERDATA) return env.CLONETO_CHROME_USERDATA;
  if (platform === 'win32') return path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Google', 'Chrome', 'User Data');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Google', 'Chrome');
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'google-chrome');
}

/** Perfiles de Chrome: [{ dir, name }] */
function listProfiles(userData) {
  const out = []; const seen = new Set();
  const ls = readJson(path.join(userData, 'Local State'));
  const cache = (ls && ls.profile && ls.profile.info_cache) || {};
  for (const [dir, info] of Object.entries(cache)) {
    if (exists(path.join(userData, dir))) { out.push({ dir, name: (info && info.name) || dir, email: String((info && info.user_name) || '') }); seen.add(dir); }
  }
  let names = []; try { names = fs.readdirSync(userData); } catch {}
  for (const n of names) if ((n === 'Default' || /^Profile \d+$/.test(n)) && !seen.has(n) && exists(path.join(userData, n, 'Extensions'))) out.push({ dir: n, name: n, email: '' });
  return out;
}

function pickVersionDir(extRoot) {
  let vs = []; try { vs = fs.readdirSync(extRoot).filter((v) => exists(path.join(extRoot, v, 'manifest.json'))); } catch {}
  vs.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return vs.length ? path.join(extRoot, vs[vs.length - 1]) : null;
}

/** Resuelve nombres tipo __MSG_appName__ con la carpeta _locales de la extensión. */
function resolveMsg(verDir, manifest, value) {
  const m = /^__MSG_(.+)__$/.exec(String(value || ''));
  if (!m) return String(value || '');
  const key = m[1].toLowerCase();
  const order = [manifest.default_locale, 'en', 'en_US', 'es'].filter(Boolean);
  let all = []; try { all = fs.readdirSync(path.join(verDir, '_locales')); } catch {}
  for (const loc of [...order, ...all]) {
    const j = readJson(path.join(verDir, '_locales', loc, 'messages.json'));
    if (!j) continue;
    const hit = Object.keys(j).find((k) => k.toLowerCase() === key);
    if (hit && j[hit] && j[hit].message) return String(j[hit].message);
  }
  return m[1];
}

function readIcon(verDir, manifest) {
  const icons = manifest.icons || (manifest.action && manifest.action.default_icon) || (manifest.browser_action && manifest.browser_action.default_icon) || null;
  if (!icons || typeof icons !== 'object') return null;
  const sizes = Object.keys(icons).map(Number).filter((n) => n > 0).sort((a, b) => a - b);
  const pick = sizes.filter((n) => n >= 48)[0] || sizes[sizes.length - 1];
  const rel = icons[String(pick)];
  if (!rel || typeof rel !== 'string') return null;
  try {
    const f = path.join(verDir, rel.replace(/^\//, ''));
    if (!f.startsWith(verDir) || fs.statSync(f).size > 400 * 1024) return null;
    const ext = path.extname(f).slice(1).toLowerCase();
    const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' ? 'image/jpeg' : 'image/' + (ext || 'png');
    return `data:${mime};base64,${fs.readFileSync(f).toString('base64')}`;
  } catch { return null; }
}

/**
 * Extensiones instaladas en tus perfiles de Chrome, sin repetir (mismo identificador = una sola).
 * Cada una: { id, name, version, icon, store, enabled, profiles[] }.
 * store = viene de la Chrome Web Store (solo esas se pueden instalar en un clon: las cargadas a mano no tienen página).
 */
function readExtensions(userData) {
  const byId = new Map();
  for (const prof of listProfiles(userData)) {
    const pdir = path.join(userData, prof.dir);
    const settings = {};
    // En Chrome moderno los datos de cada extensión están en «Secure Preferences»; «Preferences» es el respaldo.
    for (const f of ['Preferences', 'Secure Preferences']) {
      const j = readJson(path.join(pdir, f));
      const s = j && j.extensions && j.extensions.settings;
      if (s && typeof s === 'object') Object.assign(settings, s);
    }
    let ids = []; try { ids = fs.readdirSync(path.join(pdir, 'Extensions')); } catch {}
    for (const id of ids) {
      if (!ID_RE.test(id)) continue;
      const verDir = pickVersionDir(path.join(pdir, 'Extensions', id));
      if (!verDir) continue;
      const manifest = readJson(path.join(verDir, 'manifest.json'));
      if (!manifest || manifest.app || manifest.theme) continue;
      const st = settings[id] || {};
      if (st.location === 5 || st.location === 10) continue; // componentes internos de Chrome
      const entry = byId.get(id);
      if (entry) { entry.profiles.push(prof.name); continue; }
      const store = /(^|\.)google\.com\//.test(String(manifest.update_url || '').replace(/^https?:\/\//, '')) || st.from_webstore === true;
      byId.set(id, {
        id, name: resolveMsg(verDir, manifest, manifest.name) || id, version: String(manifest.version || ''),
        icon: readIcon(verDir, manifest), store, enabled: st.state === undefined ? true : st.state === 1 || st.state === true, profiles: [prof.name],
      });
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
}

/** Extrae el identificador de una extensión de un texto: el ID suelto o un enlace de la tienda. */
function parseExtensionId(s) {
  const m = /(?:^|[^a-p])([a-p]{32})(?![a-p])/.exec(String(s || '').trim().toLowerCase());
  return m ? m[1] : null;
}

/** Limpia la lista elegida: solo identificadores válidos, sin repetir. */
function cleanSelection(list) {
  const out = []; const seen = new Set();
  for (const e of Array.isArray(list) ? list : []) {
    const id = parseExtensionId(e && e.id);
    if (!id || seen.has(id)) continue;
    seen.add(id); out.push({ id, name: String((e && e.name) || id).slice(0, 80) });
  }
  return out;
}

/** Argumentos propios de un clon de Chrome. withUrls: añade las páginas de la tienda pendientes (solo el primer arranque). */
function chromeArgs(inst, { withUrls = true } = {}) {
  if (!inst || inst.kind !== 'chrome') return [];
  const urls = withUrls ? (inst.firstRunUrls || []).filter((u) => /^https:\/\/chromewebstore\.google\.com\/detail\/[a-p]{32}$/.test(u)) : [];
  return [...FLAGS, ...urls];
}


/** ¿Este perfil de Chrome ya tiene instalada la extensión? */
function profileHasExt(userData, profileDir, id) {
  return !!(ID_RE.test(String(id || '')) && /^[\w .-]+$/.test(String(profileDir || '')) && pickVersionDir(path.join(userData, profileDir, 'Extensions', id)));
}

/**
 * Abrir Chrome en un perfil que ya tienes (sin carpeta de datos propia): ventana aparte con la sesión y la cuenta de ese perfil.
 * urls: páginas de la tienda de las extensiones que se quieren agregar.
 */
function buildProfileLaunch({ platform = process.platform, appPath, profileDir, urls = [], loadExt = '' }) {
  const args = [`--profile-directory=${profileDir}`, '--no-default-browser-check', ...(loadExt ? ['--disable-features=DisableLoadExtensionCommandLineSwitch', `--load-extension=${loadExt}`] : []), ...urls.filter((u) => u === 'chrome://extensions' || /^https:\/\/chromewebstore\.google\.com\/detail\/[a-p]{32}$/.test(u))];
  const command = platform === 'darwin' && /\.app\/?$/i.test(appPath) ? path.join(appPath, 'Contents', 'MacOS', 'Google Chrome') : appPath;
  return { command, args };
}

/** ¿El perfil tiene cargada (modo desarrollador) la extensión sin empaquetar de esa carpeta? */
function profileHasUnpacked(userData, profileDir, dir) {
  const norm = (p) => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  for (const f of ['Secure Preferences', 'Preferences']) {
    const j = readJson(path.join(userData, profileDir, f));
    const st = j && j.extensions && j.extensions.settings;
    if (st) for (const v of Object.values(st)) if (v && norm(v.path) === norm(dir)) return true;
  }
  return false;
}

module.exports = { profileHasUnpacked, pickVersionDir, profileHasExt, buildProfileLaunch, isChromeApp, chromeUserData, listProfiles, readExtensions, parseExtensionId, cleanSelection, chromeArgs, STORE_URL, ID_RE, FLAGS };
