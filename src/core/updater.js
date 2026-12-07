'use strict';
// Actualizaciones de Clone To desde las Releases de GitHub (electron-updater).
//  · Windows y Linux (AppImage): se descargan solas y se instalan al cerrar, o al pulsar «Reiniciar para actualizar».
//  · macOS y Linux (.deb): la app no está firmada / no puede reemplazarse sola, así que solo avisa y abre la página de descarga.
// El objeto autoUpdater se inyecta para poder probar la lógica sin red ni instalador.
const RELEASES_PAGE = 'https://github.com/MatiasVasquez23/clone-to/releases/latest';
const EVERY_MS = 6 * 60 * 60 * 1000;

// Compara versiones tipo 1.2.3 (ignora sufijos como -beta). Devuelve >0 si a es más nueva que b.
function cmpVersion(a, b) {
  const n = (v) => String(v).replace(/^v/, '').split('-')[0].split('.').map((x) => parseInt(x, 10) || 0);
  const x = n(a); const y = n(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
  return 0;
}

// fetchLatest(): para donde electron-updater no puede instalar (macOS, .deb) basta saber cuál es la última versión publicada.
function createUpdater({ autoUpdater, packaged, canAuto, getAuto, send, openPage, version, fetchLatest, log = () => {}, firstCheckMs = 10000 }) {
  const state = { status: packaged ? 'idle' : 'dev', version: null, percent: 0, error: null, canAuto: !!canAuto };
  let timer = null; let checking = false;
  const push = (patch) => { Object.assign(state, patch); send({ ...state }); };

  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  const applyAuto = () => { autoUpdater.autoDownload = !!(canAuto && getAuto()); };
  applyAuto();

  autoUpdater.on('checking-for-update', () => push({ status: 'checking', error: null }));
  autoUpdater.on('update-available', (info) => push({ status: autoUpdater.autoDownload ? 'downloading' : 'available', version: info && info.version, percent: 0 }));
  autoUpdater.on('update-not-available', () => { push({ status: 'none', version: null }); });
  autoUpdater.on('download-progress', (p) => push({ status: 'downloading', percent: Math.round((p && p.percent) || 0) }));
  autoUpdater.on('update-downloaded', (info) => { push({ status: 'ready', version: (info && info.version) || state.version, percent: 100 }); });
  autoUpdater.on('error', (e) => { log('Actualizador: ' + (e && e.message || e)); push({ status: 'error', error: String(e && e.message || e).split('\n')[0].slice(0, 200) }); });

  async function check() {
    if (!packaged || checking || state.status === 'downloading' || state.status === 'ready') return state;
    checking = true; applyAuto();
    if (!canAuto && fetchLatest) {
      push({ status: 'checking', error: null });
      try { const latest = await fetchLatest(); push(latest && cmpVersion(latest, version) > 0 ? { status: 'available', version: String(latest).replace(/^v/, '') } : { status: 'none', version: null }); }
      catch (e) { log('Actualizador: ' + (e && e.message || e)); push({ status: 'error', error: String(e && e.message || e).split('\n')[0].slice(0, 200) }); }
      finally { checking = false; }
      return state;
    }
    try { await autoUpdater.checkForUpdates(); }
    catch (e) { push({ status: 'error', error: String(e && e.message || e).split('\n')[0].slice(0, 200) }); }
    finally { checking = false; }
    return state;
  }
  // «Descargar»: en Windows/AppImage baja la actualización; donde no puede instalarse sola, abre la página de descarga.
  async function download() {
    if (!canAuto) { openPage(RELEASES_PAGE); return state; }
    push({ status: 'downloading', percent: 0 });
    try { await autoUpdater.downloadUpdate(); } catch (e) { push({ status: 'error', error: String(e && e.message || e).split('\n')[0].slice(0, 200) }); }
    return state;
  }
  function install() { if (state.status === 'ready') autoUpdater.quitAndInstall(true, true); return state; }
  function start() {
    if (!packaged) return;
    setTimeout(() => { check(); timer = setInterval(check, EVERY_MS); if (timer.unref) timer.unref(); }, firstCheckMs).unref?.();
  }
  const stop = () => { if (timer) clearInterval(timer); };
  return { state: () => ({ ...state }), check, download, install, start, stop, applyAuto, RELEASES_PAGE };
}
module.exports = { createUpdater, RELEASES_PAGE, cmpVersion };
