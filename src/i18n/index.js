'use strict';
// Traducciones de Clone To. Para añadir un idioma: crea src/i18n/locales/<codigo>.js con las mismas claves
// que es.js (y su nombre en la clave `_name`) y añádelo a LOCALES. El resto de la app lo detecta solo.
const LOCALES = { es: require('./locales/es'), en: require('./locales/en') };
const FALLBACK = 'en';
let current = 'es';

const available = () => Object.keys(LOCALES).map((code) => ({ code, name: LOCALES[code]._name }));

// 'auto' (o un valor desconocido) sigue el idioma del sistema: es-CL, es-ES… → es; cualquier otro con traducción; si no, inglés.
function resolve(setting, systemLocale) {
  if (setting && setting !== 'auto' && LOCALES[setting]) return setting;
  const base = String(systemLocale || '').toLowerCase().split(/[-_]/)[0];
  return LOCALES[base] ? base : FALLBACK;
}
function setLang(code) { current = LOCALES[code] ? code : FALLBACK; return current; }
const getLang = () => current;
const dictFor = (code = current) => ({ ...LOCALES[FALLBACK], ...(LOCALES[code] || {}) });

function format(str, params) {
  return String(str).replace(/\{(\w+)\}/g, (m, k) => (params && params[k] !== undefined ? String(params[k]) : m));
}
function t(key, params, code = current) {
  const d = LOCALES[code] || LOCALES[FALLBACK];
  const s = d[key] !== undefined ? d[key] : LOCALES[FALLBACK][key];
  return s === undefined ? key : format(s, params);
}
module.exports = { t, setLang, getLang, resolve, available, dictFor, format, LOCALES };
