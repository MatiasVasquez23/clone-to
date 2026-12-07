'use strict';
// Prueba de extremo a extremo: maneja la UI real de Clone To y abre dos instancias simultáneas de una app Electron.
const { _electron: electron } = require('playwright-core');
const fs = require('fs'); const os = require('os'); const path = require('path');
const assert = require('assert/strict');

const ROOT = path.join(__dirname, '..');
const electronBin = require('electron');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-e2e-'));
const DATA = path.join(tmp, 'data'), OUT = path.join(tmp, 'probe-out');
const probeSh = path.join(tmp, 'probe.sh');
fs.writeFileSync(probeSh, `#!/bin/bash\nexec "${electronBin}" --no-sandbox "${path.join(__dirname, 'probe')}" "$@"\n`, { mode: 0o755 });
const SHOT = path.join(__dirname, 'shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Chrome falso: dos extensiones (una de la tienda con nombre traducido y una cargada a mano)
const CHROME_UD = path.join(tmp, 'chrome-ud'); const chromeSh = path.join(tmp, 'chrome.sh');
fs.writeFileSync(chromeSh, `#!/bin/bash\nexec "${electronBin}" --no-sandbox "${path.join(__dirname, 'probe')}" "$@"\n`, { mode: 0o755 });
const EID = 'fcoeoabgfenejglbffodgkkbkcdhcgfn', EID2 = 'aaaaaaaaaaaaaaaabbbbbbbbbbbbbbbb';
const wj = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)); };
wj(path.join(CHROME_UD, 'Local State'), { profile: { info_cache: { Default: { name: 'Personal' } } } });
wj(path.join(CHROME_UD, 'Default', 'Extensions', EID, '1.0_0', 'manifest.json'), { manifest_version: 3, name: '__MSG_appName__', default_locale: 'en', version: '1.0', update_url: 'https://clients2.google.com/service/update2/crx' });
wj(path.join(CHROME_UD, 'Default', 'Extensions', EID, '1.0_0', '_locales', 'en', 'messages.json'), { appName: { message: 'Claude Test Ext' } });
wj(path.join(CHROME_UD, 'Default', 'Extensions', EID2, '1.0_0', 'manifest.json'), { manifest_version: 3, name: 'Extension manual', version: '1.0' });
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
let step = 0; const ok = (m) => console.log(`  ✔ ${++step}. ${m}`);

(async () => {
  const app = await electron.launch({ executablePath: electronBin, args: ['--no-sandbox', ROOT], env: { ...process.env, CLONETO_LANG: 'es', CLONETO_DATA: DATA, PROBE_OUT: OUT, CLONETO_CHROME_USERDATA: CHROME_UD, CLONETO_TEST_APPS: JSON.stringify([{ id: probeSh, name: 'Probe App', path: probeSh, execPath: probeSh, electron: true, msix: null }, { id: chromeSh, name: 'Chrome Probe', path: chromeSh, execPath: chromeSh, electron: true, chrome: true, msix: null }]) } });
  const page = await app.firstWindow();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setViewportSize({ width: 1120, height: 740 }).catch(() => {});
  await page.waitForFunction(() => window.__ready === true);
  await page.screenshot({ path: `${SHOT}/01-vacio.png` }); ok('arranca y muestra el estado vacío');
  assert.ok(await page.locator('.empty').isVisible());

  async function crear(name, color, emoji) {
    await page.locator('[data-act=new]').first().click();
    await page.locator('.app-opt', { hasText: 'Probe App' }).click();
    await page.locator('#fName').fill(name);
    await page.locator(`.sw[data-v="${color}"]`).click();
    assert.ok(await page.locator('#fHue').isVisible(), 'hay control de matiz con el icono original');
    await page.locator('[data-act=style][data-v=badge]').click();
    if (emoji) await page.locator(`.emoji-grid [data-v="${emoji}"]`).click();
    await page.waitForTimeout(250);
    return;
  }
  await crear('Probe · Trabajo', '#5b8cff', '💼');
  await page.screenshot({ path: `${SHOT}/02-nuevo-clon.png` });
  await page.locator('#fShort').uncheck();
  await page.locator('#saveBtn').click();
  await page.waitForSelector('.row');
  await crear('Probe · Personal', '#ff6bb0', '🏠');
  await page.locator('#fShort').uncheck();
  await page.locator('#saveBtn').click();
  await page.waitForFunction(() => document.querySelectorAll('.row').length === 2);
  await page.waitForTimeout(1700);
  await page.screenshot({ path: `${SHOT}/03-lista.png` }); ok('crea dos clones desde la UI (nombre, color, emoji)');

  const store = JSON.parse(fs.readFileSync(path.join(DATA, 'clone-to.json'), 'utf8'));
  assert.equal(store.instances.length, 2); assert.notEqual(store.instances[0].id, store.instances[1].id);
  for (const i of store.instances) assert.ok(fs.existsSync(path.join(DATA, 'instances', i.id, 'icon.png')), 'icono guardado');
  const png = fs.readFileSync(path.join(DATA, 'instances', store.instances[0].id, 'icon.png')); assert.equal(png.slice(1, 4).toString(), 'PNG'); ok('persisten en disco con su icono PNG');

  // Abrir ambos
  for (const n of ['Probe · Trabajo', 'Probe · Personal']) await page.locator('.row', { hasText: n }).locator('[data-act=launch]').click();
  const deadline = Date.now() + 40000; let files = [];
  while (Date.now() < deadline) { files = fs.existsSync(OUT) ? fs.readdirSync(OUT).filter((f) => f.endsWith('.json')) : []; if (files.length >= 2) break; await sleep(500); }
  assert.equal(files.length, 2, 'se abrieron las dos instancias a la vez');
  const infos = files.map((f) => JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8')));
  assert.notEqual(infos[0].pid, infos[1].pid); assert.notEqual(infos[0].userData, infos[1].userData);
  for (const inf of infos) { assert.ok(inf.userData.startsWith(path.join(DATA, 'instances'))); assert.ok(alive(inf.pid)); }
  ok(`dos procesos simultáneos (pids ${infos.map((x) => x.pid).join(' y ')}), cada uno con su propio perfil`);
  await sleep(2500);
  for (const inf of infos) assert.ok(fs.existsSync(path.join(inf.userData, 'Local Storage')) || fs.existsSync(path.join(inf.userData, 'Preferences')), 'el perfil se escribió en su carpeta');
  ok('cada sesión escribió datos solo en su carpeta de perfil');

  // Segundo "Abrir" de una ya abierta
  await page.locator('.row', { hasText: 'Probe · Trabajo' }).locator('[data-act=launch]').click();
  await page.waitForSelector('.toast:has-text("Probe · Trabajo abierta")'); ok('Abrir sobre un clon ya abierto responde con normalidad (sin aviso de "ya abierta")');
  await page.waitForSelector('.tag.live'); await page.screenshot({ path: `${SHOT}/04-abiertas.png` });

  // Editar
  await page.locator('.row', { hasText: 'Probe · Personal' }).locator('[data-act=edit]').click();
  await page.locator('#fName').fill('Probe · Familia'); await page.locator('#saveBtn').click();
  await page.waitForSelector('.row:has-text("Probe · Familia")'); ok('editar nombre actualiza la lista');

  // Duplicar y eliminar con datos
  await page.locator('.row', { hasText: 'Probe · Familia' }).locator('[data-act=menu]').click();
  await page.locator('#menu [data-act=dup]').click();
  await page.waitForSelector('.row:has-text("(copia)")'); ok('duplicar crea una copia');
  const copyId = await page.locator('.row:has-text("(copia)")').getAttribute('data-id');
  await page.locator('.row:has-text("(copia)") [data-act=menu]').click(); await page.locator('#menu [data-act=del]').click();
  await page.screenshot({ path: `${SHOT}/05-eliminar.png` });
  await page.locator('#cfChk').check(); await page.locator('#confirm .btn.danger').click();
  await page.waitForFunction(() => ![...document.querySelectorAll('.row')].some((r) => r.textContent.includes('(copia)')));
  assert.ok(!fs.existsSync(path.join(DATA, 'instances', copyId))); ok('eliminar con "borrar datos" quita la carpeta del clon');

  // Clon de Chrome con extensiones: al elegir Chrome aparece la lista de extensiones; la elegida queda en el clon y su página de la tienda se abre solo la primera vez
  await page.locator('[data-act=new]').first().click();
  assert.ok(await page.locator('[data-act=tab][data-v=ext]', { hasText: 'Extensiones de Chrome' }).isVisible(), 'hay una pestaña de extensiones de Chrome al crear un clon');
  await page.locator('[data-act=tab][data-v=ext]').click();
  assert.equal(await page.locator('#appsBox').count(), 0, 'en la pestaña de extensiones no se muestra la lista de apps');
  await page.waitForSelector('#extBox .ext-opt');
  assert.equal(await page.locator('#extBox .ext-opt').count(), 2, 'lista las dos extensiones de Chrome');
  assert.ok(await page.locator('#extBox .ext-opt', { hasText: 'Claude Test Ext' }).isVisible(), 'resuelve el nombre traducido');
  assert.ok(await page.locator('#extBox .ext-opt.off', { hasText: 'Extension manual' }).isVisible(), 'la cargada a mano no se puede elegir');
  assert.ok(await page.locator('#extBox .ext-opt.off input').isDisabled());
  assert.equal(await page.locator('#fShort').count(), 0, 'un clon de extensión no ofrece crear accesos directos');
  await page.evaluate(() => { const b = document.querySelector('.d-body'); b.style.maxHeight = '260px'; b.style.overflow = 'auto'; b.scrollTop = 140; });
  await page.locator('#extBox .ext-opt', { hasText: 'Claude Test Ext' }).scrollIntoViewIfNeeded();
  const topBefore = await page.evaluate(() => document.querySelector('.d-body').scrollTop);
  assert.ok(topBefore > 0, 'la prueba parte con el panel desplazado');
  await page.locator('#extBox .ext-opt', { hasText: 'Claude Test Ext' }).locator('input').check();
  assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('ext-chk')), true, 'la casilla marcada conserva el foco');
  assert.equal(await page.evaluate(() => document.querySelector('.d-body').scrollTop), topBefore, 'marcar una extensión no mueve la lista hacia arriba');
  assert.equal(await page.locator('#fName').inputValue(), 'Claude Test Ext · 2', 'el nombre del clon sale de la extensión');
  assert.equal(await page.locator('#fProfile option').count(), 3, 'pide elegir perfil: el de Chrome, "nuevo" y la indicación');
  await page.locator('#saveBtn').click();
  assert.ok(await page.locator('.toast', { hasText: 'Elige el perfil' }).first().isVisible(), 'no deja crear sin elegir un perfil');
  assert.equal(await page.locator('#fSecond').isChecked(), true, 'con la extensión de Claude marcada, la segunda copia viene activada'); await page.locator('#fSecond').uncheck();
  await page.locator('#fProfile').selectOption('__new');
  await page.locator('#fName').fill('Chrome · ServiceRocket');
  await page.screenshot({ path: `${SHOT}/08-clon-chrome.png` });
  const before = new Set(fs.readdirSync(OUT));
  await page.locator('#saveBtn').click();
  await page.waitForSelector('.row:has-text("Chrome · ServiceRocket")');
  assert.ok(await page.locator('.row:has-text("Chrome · ServiceRocket")', { hasText: '1 extensión' }).isVisible(), 'la fila muestra cuántas extensiones lleva');
  let st = JSON.parse(fs.readFileSync(path.join(DATA, 'clone-to.json'), 'utf8')); let ci = st.instances.find((i) => i.name === 'Chrome · ServiceRocket');
  assert.equal(ci.kind, 'chrome'); assert.equal(ci.mode, 'electron'); assert.deepEqual(ci.chromeExts.map((e) => e.id), [EID]); assert.deepEqual(ci.firstRunUrls, [`https://chromewebstore.google.com/detail/${EID}`]);
  assert.deepEqual(ci.shortcuts || [], [], 'un clon de Chrome no crea accesos directos');
  // Al crear el clon se abre solo (sin pulsar «Abrir»)
  let cinf = null; const dl = Date.now() + 40000;
  while (Date.now() < dl && !cinf) { const nf = fs.readdirSync(OUT).filter((f) => f.endsWith('.json') && !before.has(f)); if (nf.length) cinf = JSON.parse(fs.readFileSync(path.join(OUT, nf[0]), 'utf8')); else await sleep(400); }
  assert.ok(cinf, 'el clon de Chrome se abrió');
  assert.ok(cinf.userData.includes(ci.id), 'con su propio perfil'); assert.ok(cinf.argv.includes('--no-first-run'), 'con las banderas de Chrome'); assert.ok(cinf.argv.includes(`https://chromewebstore.google.com/detail/${EID}`), 'y la página de la extensión en la tienda');
  const rd = () => JSON.parse(fs.readFileSync(path.join(DATA, 'clone-to.json'), 'utf8')).instances.find((i) => i.name === 'Chrome · ServiceRocket');
  const d2 = Date.now() + 12000; while (Date.now() < d2 && rd().firstRunUrls.length) await sleep(300); ci = rd();
  assert.deepEqual(ci.firstRunUrls, [], 'la tienda se abre solo la primera vez');
  try { process.kill(cinf.pid); } catch {}
  await sleep(600);
  // Editar: desmarcar la extensión y marcar otra por enlace
  await page.locator('.row:has-text("Chrome · ServiceRocket") [data-act=edit]').click();
  await page.waitForSelector('#extBox .ext-opt');
  assert.ok(await page.locator('#extBox .ext-opt', { hasText: 'Claude Test Ext' }).locator('input').isChecked(), 'la extensión elegida aparece marcada al editar');
  await page.locator('#fExtId').fill('https://chromewebstore.google.com/detail/otra/pppppppppppppppppppppppppppppppp');
  await page.locator('[data-act=addext]').click();
  await page.waitForSelector('#extBox .ext-opt:has-text("pppppppp")');
  await page.locator('#fExtId').fill('esto no es un id'); await page.locator('[data-act=addext]').click();
  await page.waitForSelector('.hint.warn:has-text("identificador")');
  await page.locator('#saveBtn').click(); await page.waitForFunction(() => !document.querySelector('#drawer') || document.querySelector('#drawer').hidden);
  st = JSON.parse(fs.readFileSync(path.join(DATA, 'clone-to.json'), 'utf8')); ci = st.instances.find((i) => i.name === 'Chrome · ServiceRocket');
  assert.equal(ci.chromeExts.length, 2); assert.deepEqual(ci.firstRunUrls, ['https://chromewebstore.google.com/detail/pppppppppppppppppppppppppppppppp'], 'solo la extensión nueva queda pendiente');
  ok('clon de Chrome: lista extensiones, elige una, abre con su perfil y la tienda solo la primera vez, y se puede editar');

  // Clon de Chrome sobre un perfil que ya existe: abre Chrome en ese perfil (sin carpeta de datos propia); la tienda solo con «Configurar»
  await page.locator('[data-act=new]').first().click();
  await page.locator('[data-act=tab][data-v=ext]').click();
  await page.waitForSelector('#extBox .ext-opt');
  assert.ok((await page.locator('#fProfile').innerText()).includes('Personal'), 'lista los perfiles de Chrome que ya tienes');
  await page.locator('#fProfile').selectOption('Default');
  await page.locator('#extBox .ext-opt', { hasText: 'Claude Test Ext' }).locator('input').check();
  await page.waitForTimeout(400); await page.locator('#fSecond').uncheck(); await page.waitForTimeout(300); assert.equal(await page.locator('#fSecond').isChecked(), false, 'se puede desmarcar la segunda copia');
  await page.locator('#fName').fill('Claude · Personal');
  const beforeP = new Set(fs.readdirSync(OUT));
  await page.locator('#saveBtn').click();
  await page.waitForSelector('.row:has-text("Claude · Personal")');
  let pinf = null; const dp = Date.now() + 40000;
  while (Date.now() < dp && !pinf) { pinf = fs.readdirSync(OUT).filter((f) => f.endsWith('.json') && !beforeP.has(f)).map((f) => JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8'))).find((j) => j.argv.some((a) => a.startsWith('--profile-directory'))) || null; if (!pinf) await sleep(400); }
  assert.ok(pinf, 'el clon abre Chrome en el perfil elegido ' + JSON.stringify(JSON.parse(fs.readFileSync(path.join(DATA, 'clone-to.json'), 'utf8')).instances.find((i) => i.name === 'Claude · Personal')) + ' ' + fs.readdirSync(OUT).join(','));
  assert.ok(pinf.argv.includes('--profile-directory=Default'), 'con el perfil elegido ' + JSON.stringify(pinf.argv));
  assert.ok(!pinf.argv.some((a) => a.startsWith('--user-data-dir')), 'sin carpeta de datos propia: usa tu sesión real de ese perfil');
  assert.ok(!pinf.argv.some((a) => a.includes('chromewebstore')), 'la extensión ya está en ese perfil: no abre la tienda');
  try { process.kill(pinf.pid); } catch {}
  const beforeC = new Set(fs.readdirSync(OUT));
  await page.locator('.row:has-text("Claude · Personal") [data-act=exts]').click();
  assert.ok(await page.locator('.toast', { hasText: 'ya está instalada' }).first().waitFor({ timeout: 20000 }).then(() => true), '«Configurar» avisa que la extensión ya está en ese perfil y no abre la tienda');
  let cfg = null; const dc = Date.now() + 40000;
  while (Date.now() < dc && !cfg) { cfg = fs.readdirSync(OUT).filter((f) => f.endsWith('.json') && !beforeC.has(f)).map((f) => JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8'))).find((j) => j.argv.some((a) => a.startsWith('--profile-directory'))) || null; if (!cfg) await sleep(400); }
  assert.ok(cfg && cfg.argv.includes('--profile-directory=Default') && !cfg.argv.some((a) => a.includes('chromewebstore')), '«Configurar» abre ese perfil sin ir a la tienda cuando la extensión ya está');
  try { process.kill(cfg.pid); } catch {}
  await sleep(600);
  // Un clon con «perfil nuevo» no tiene perfil elegido: «Configurar» abre la edición para elegirlo
  await page.locator('.row:has-text("Chrome · ServiceRocket") [data-act=exts]').click();
  await page.waitForSelector('#fProfile');
  assert.ok(await page.locator('.toast', { hasText: 'Elige primero el perfil' }).first().isVisible(), 'pide elegir un perfil');
  await page.locator('[data-act=close]').first().click();
  ok('clon de Chrome con un perfil existente: lo elige, abre Chrome en ese perfil y «Configurar» abre la extensión');

  // Ajustes + tema claro
  await page.locator('[data-nav=settings]').click(); await page.locator('[data-act=theme][data-v=light]').click();
  await page.screenshot({ path: `${SHOT}/06-ajustes-claro.png` });
  await page.locator('[data-act=theme][data-v=dark]').click(); await page.locator('[data-nav=clones]').click(); ok('ajustes y cambio de tema');

  // Actualizaciones: en desarrollo la sección existe pero indica que solo funciona instalada
  await page.locator('[data-nav=settings]').click();
  assert.ok(await page.locator('#updLine', { hasText: 'app instalada' }).isVisible(), 'sección de actualizaciones visible');
  assert.ok(await page.locator('[data-act=updCheck][disabled]').isVisible()); await page.locator('[data-nav=clones]').click(); ok('ajustes: sección de actualizaciones');

  // Idioma: español por defecto (CLONETO_LANG=es) → cambiar a inglés → volver a automático
  assert.equal(await page.locator('html').getAttribute('lang'), 'es');
  await page.locator('[data-nav=settings]').click();
  assert.ok(await page.locator('h1', { hasText: 'Ajustes' }).isVisible());
  await page.locator('#fLang').selectOption('en');
  await page.waitForSelector('h1:has-text("Settings")');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.ok(await page.locator('[data-nav=clones]', { hasText: 'My clones' }).isVisible(), 'el menú lateral se traduce');
  assert.ok(await page.locator('.brand-sub', { hasText: 'Several accounts, one app' }).isVisible(), 'el texto fijo del HTML se traduce');
  await page.locator('[data-nav=clones]').click();
  assert.ok(await page.locator('.row', { hasText: 'Opened' }).first().isVisible(), 'los textos de la lista se traducen');
  await page.screenshot({ path: `${SHOT}/07-ingles.png` });
  await page.locator('.row', { hasText: 'Probe · Trabajo' }).locator('[data-act=edit]').click();
  assert.ok(await page.locator('#drawerTitle', { hasText: 'Edit clone' }).isVisible()); await page.locator('[data-act=close]').first().click();
  await page.locator('[data-nav=settings]').click(); await page.locator('#fLang').selectOption('auto');
  await page.waitForSelector('h1:has-text("Ajustes")'); await page.locator('[data-nav=clones]').click();
  ok('idioma: español → inglés (menú, textos fijos, lista, panel) → automático');

  assert.deepEqual(errors, [], 'sin errores en consola: ' + errors.join(' | ')); ok('sin errores en la consola de la interfaz');
  for (const inf of infos) { try { process.kill(inf.pid); } catch {} }
  await app.close();
  console.log('\nE2E OK'); process.exit(0);
})().catch((e) => { console.error('\nE2E FALLÓ:', e); process.exit(1); });
