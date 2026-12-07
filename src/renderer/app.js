'use strict';
const api = window.cloneto;
const $ = (s, r = document) => r.querySelector(s);
// Traductor: el diccionario lo entrega el proceso principal (src/i18n). Los textos con HTML son estáticos; lo que viene del usuario se escapa en cada llamada.
let DICT = {};
const T = (k, p) => String(DICT[k] !== undefined ? DICT[k] : k).replace(/\{(\w+)\}/g, (m, n) => (p && p[n] !== undefined ? p[n] : m));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ICONS = {
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', play: '<path d="M7 4.5v15l12-7.5-12-7.5Z"/>',
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>', folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>', trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', check: '<path d="m5 12 5 5 9-10"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M5 20h14"/>', eyedrop: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3"/><circle cx="12" cy="12" r="3"/>',
  reveal: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
};
const ic = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const hydrateIcons = (root = document) => root.querySelectorAll('[data-i]').forEach((e) => { if (!e.firstChild) e.innerHTML = ic(e.dataset.i); });

const COLORS = ['#3fd6b5', '#5b8cff', '#a86bff', '#ff6bb0', '#ff7a59', '#ffb84d', '#8bd450', '#9aa6b2'];
const EMOJIS = ['💼', '🏠', '🧪', '🚀', '🎮', '🎧', '📚', '💡', '🔒', '⭐', '🧠', '🛠️', '🎨', '📈', '🌍', '☕', '🔥', '🧩', '👤', '🏢'];

const S = { view: 'clones', list: [], apps: null, appIcons: new Map(), settings: { theme: 'dark' }, info: {}, fresh: null, langs: [], upd: { status: 'idle' }, chrome: null };

/* ---------- utilidades ---------- */
function toast(msg, err = false) {
  const box = $('#toasts'); while (box.children.length >= 3) box.firstChild.remove();
  const t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.textContent = msg; box.append(t);
  setTimeout(() => t.remove(), err ? 14000 : 3200);
}
async function call(p, { quiet = false } = {}) {
  const r = await p;
  if (!r.ok) { if (!quiet) toast(r.error, true); throw new Error(r.error); }
  return r.data;
}
function rel(ts) {
  if (!ts) return T('time.never');
  const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return T('time.now');
  if (s < 3600) return T('time.min', { n: Math.round(s / 60) });
  if (s < 86400) return T('time.hour', { n: Math.round(s / 3600) });
  return T('time.day', { n: Math.round(s / 86400) });
}
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(T('err.image'))); i.src = src; });
const roundRect = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };

/* ---------- compositor de iconos ---------- */
async function composeIcon({ baseUrl, logoUrl, emoji, color, name, style, hue = 0 }) {
  const N = 512, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const c = cv.getContext('2d');
  const letter = (name || '?').trim().charAt(0).toUpperCase();
  if (style === 'emoji' && emoji) {
    roundRect(c, 0, 0, N, N, 112); c.fillStyle = color; c.fill();
    c.font = '270px "Segoe UI Emoji","Apple Color Emoji",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(emoji, N / 2, N / 2 + 18);
  } else if (style === 'logo' && logoUrl) {
    const img = await loadImg(logoUrl);
    roundRect(c, 0, 0, N, N, 112); c.fillStyle = '#ffffff'; c.fill();
    c.save(); roundRect(c, 0, 0, N, N, 112); c.clip();
    const k = Math.min((N * 0.82) / img.width, (N * 0.82) / img.height);
    c.drawImage(img, (N - img.width * k) / 2, (N - img.height * k) / 2, img.width * k, img.height * k); c.restore();
    roundRect(c, 10, 10, N - 20, N - 20, 104); c.lineWidth = 20; c.strokeStyle = color; c.stroke();
  } else {
    if (baseUrl) { try { const img = await loadImg(baseUrl); const pad = style === 'original' ? 0 : 28; c.save(); if (hue) c.filter = `hue-rotate(${hue}deg)`; c.drawImage(img, pad, pad, N - pad * 2, N - pad * 2); c.restore(); } catch { baseUrl = null; } }
    if (!baseUrl) { roundRect(c, 28, 28, N - 56, N - 56, 100); c.fillStyle = '#2a323a'; c.fill(); c.fillStyle = '#e8eef2'; c.font = '700 230px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(letter, N / 2, N / 2 + 10); }
    if (style === 'original' && baseUrl) return cv.toDataURL('image/png');
    const r = 118, cx = N - r - 6, cy = N - r - 6;
    c.beginPath(); c.arc(cx, cy, r + 14, 0, 7); c.fillStyle = '#0d1114'; c.fill();
    c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fillStyle = color; c.fill();
    c.fillStyle = luminance(color) > 0.55 ? '#10171c' : '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    if (emoji) { c.font = '120px "Segoe UI Emoji","Apple Color Emoji",sans-serif'; c.fillText(emoji, cx, cy + 8); }
    else { c.font = '700 130px system-ui,sans-serif'; c.fillText(letter, cx, cy + 8); }
  }
  return cv.toDataURL('image/png');
}
function luminance(hex) { const n = parseInt(hex.slice(1), 16); const f = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(n >> 16) + .7152 * f((n >> 8) & 255) + .0722 * f(n & 255); }

/* ---------- vistas ---------- */
function render() {
  document.documentElement.dataset.theme = S.settings.theme === 'light' ? 'light' : 'dark';
  staticText();
  $('#navCount').textContent = S.list.length;
  document.querySelectorAll('.nav-item').forEach((b) => b.setAttribute('aria-current', b.dataset.nav === S.view ? 'page' : 'false'));
  $('#main').innerHTML = S.view === 'clones' ? viewClones() : viewSettings();
  hydrateIcons();
}
function viewClones() {
  const head = `<div class="page-head"><div class="grow"><h1>${T('clones.title')}</h1><p>${T('clones.sub')}</p></div>
    <button class="btn primary" data-act="new">${ic('plus')}${T('clones.new')}</button></div>`;
  if (!S.list.length) {
    const how = T(S.info.platform === 'darwin' ? 'empty.how.mac' : S.info.platform === 'linux' ? 'empty.how.linux' : 'empty.how.win');
    return head + `<section class="empty"><div><h2>${T('empty.title')}</h2><p>${T('empty.body')}</p>
      <button class="btn primary" data-act="new">${ic('plus')}${T('empty.cta')}</button></div>
      <div class="steps"><div class="step"><div><b>${T('empty.step1.t')}</b>${T('empty.step1.b')}</div></div><div class="step"><div><b>${T('empty.step2.t')}</b>${T('empty.step2.b')}</div></div><div class="step"><div><b>${T('empty.step3.t')}</b>${how}</div></div></div></section>`;
  }
  return head + `<div class="list">${S.list.map(rowHtml).join('')}</div>`;
}
function rowHtml(i) {
  const mode = T(i.mode === 'isolated' ? 'row.mode.isolated' : 'row.mode.own');
  return `<div class="row${S.fresh === i.id ? ' fresh' : ''}" data-id="${esc(i.id)}">
    ${i.iconDataUrl ? `<img class="row-icon" src="${i.iconDataUrl}" alt="">` : `<div class="row-icon ph" style="background:${esc(i.color)};color:#10171c">${esc(i.name.charAt(0).toUpperCase())}</div>`}
    <div style="min-width:0"><div class="row-title"><span class="dot" style="background:${esc(i.color)}"></span><span>${esc(i.name)}</span>${i.running ? `<span class="tag live">${T('row.live')}</span>` : ''}</div>
      <div class="row-meta"><span>${esc(i.appName)}</span><span>${mode}</span>${i.kind === 'chrome' ? `<span>${T('ext.count', { n: (i.chromeExts || []).length })}</span><span>${esc(i.chromeProfile ? i.chromeProfile.name : T('ext.profile.newShort'))}</span>` : ''}<span>${rel(i.lastLaunched)}</span></div></div>
    <div class="row-actions">${i.kind === 'chrome' ? `<button class="btn primary sm" data-act="exts" data-id="${esc(i.id)}">${ic('link')}${T('row.configure')}</button><button class="btn sm" data-act="launch" data-id="${esc(i.id)}">${ic('play')}${T('row.open')}</button>` : `<button class="btn primary sm" data-act="launch" data-id="${esc(i.id)}">${ic('play')}${T('row.open')}</button>`}
      <button class="iconbtn" data-act="edit" data-id="${esc(i.id)}" title="${T('row.edit')}" aria-label="${esc(T('row.editAria', { name: i.name }))}">${ic('edit')}</button>
      <button class="iconbtn" data-act="menu" data-id="${esc(i.id)}" title="${T('row.more')}" aria-label="${esc(T('row.moreAria', { name: i.name }))}" aria-haspopup="menu">${ic('more')}</button></div></div>`;
}
function viewSettings() {
  const mac = S.info.platform === 'darwin';
  const vars = T(mac ? 'set.how.vars.mac' : 'set.how.vars.win');
  const langs = [{ code: 'auto', name: T('set.languageAuto') }, ...S.langs];
  const cur = S.settings.language || 'auto';
  return `<div class="page-head"><div class="grow"><h1>${T('set.title')}</h1><p>${T('set.sub')}</p></div></div>
  <section class="panel"><h3>${T('set.general')}</h3>
    <div class="setting"><div class="grow"><b>${T('set.theme')}</b><small>${T('set.themeSub')}</small></div><div class="seg" role="group" aria-label="${esc(T('set.theme'))}"><button data-act="theme" data-v="dark" aria-pressed="${S.settings.theme !== 'light'}">${T('set.dark')}</button><button data-act="theme" data-v="light" aria-pressed="${S.settings.theme === 'light'}">${T('set.light')}</button></div></div>
    <div class="setting"><div class="grow"><b>${T('set.language')}</b><small>${T('set.languageSub')}</small></div><select id="fLang" class="select" aria-label="${esc(T('set.language'))}">${langs.map((l) => `<option value="${esc(l.code)}"${l.code === cur ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div>
    <div class="setting"><div class="grow"><b>${T('upd.title')}</b><small id="updLine">${esc(updLine())}</small></div>${updControls()}</div>
    <div class="setting"><div class="grow"><b>${T('set.dataDir')}</b><small class="mono">${esc(S.info.dataDir || '')}</small></div></div>
    <div class="setting"><div class="grow"><b>${T('set.log')}</b><small class="mono">${esc(S.logPath || '')}</small></div></div></section>
  <section class="panel"><h3>${T('set.how')}</h3><ul class="notes">
    <li>${T('set.how.own')}</li>
    <li>${T('set.how.iso', { vars })}</li>
    <li>${T(mac ? 'set.how.mac' : S.info.platform === 'linux' ? 'set.how.linux' : 'set.how.win')}</li>
    <li>${T('set.how.msix')}</li></ul></section>
  <section class="panel"><div class="setting"><div class="grow"><b>${esc(T('set.about', { version: S.info.version || '' }))}</b><small>Made by Matías Vásquez Gatica</small></div></div></section>`;
}

/* ---------- actualizaciones ---------- */
function updLine() {
  const u = S.upd; const v = u.version || '';
  switch (u.status) {
    case 'checking': return T('upd.checking');
    case 'none': return T('upd.none', { version: S.info.version });
    case 'available': return T('upd.available', { version: v });
    case 'downloading': return T('upd.downloading', { version: v, n: u.percent || 0 });
    case 'ready': return T('upd.ready', { version: v });
    case 'error': return T('upd.error', { error: u.error || '' });
    case 'dev': return T('upd.dev');
    default: return T('upd.idle', { version: S.info.version });
  }
}
function updControls() {
  const u = S.upd; const auto = S.settings.autoUpdate !== false;
  const btn = u.status === 'ready' ? `<button class="btn primary sm" data-act="updInstall">${T('upd.restart')}</button>`
    : u.status === 'available' ? `<button class="btn primary sm" data-act="updDownload">${T(u.canAuto ? 'upd.download' : 'upd.openPage')}</button>`
    : `<button class="btn sm" data-act="updCheck"${['checking', 'downloading', 'dev'].includes(u.status) ? ' disabled' : ''}>${T('upd.check')}</button>`;
  return `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;justify-content:flex-end">${u.canAuto === false ? '' : `<div class="seg" role="group" aria-label="${esc(T('upd.auto'))}" title="${esc(T('upd.autoSub'))}"><button data-act="updAuto" data-v="1" aria-pressed="${auto}">${T('upd.autoOn')}</button><button data-act="updAuto" data-v="0" aria-pressed="${!auto}">${T('upd.autoOff')}</button></div>`}${btn}</div>`;
}
function updBar() {
  const u = S.upd; const el = $('#updBar'); if (!el) return;
  const show = u.status === 'ready' || u.status === 'available' || u.status === 'downloading';
  el.hidden = !show; if (!show) return;
  el.innerHTML = u.status === 'ready' ? `<div><b>${T('upd.bar.ready', { version: esc(u.version || '') })}</b></div><button class="btn primary sm" data-act="updInstall">${T('upd.restart')}</button>`
    : u.status === 'available' ? `<div><b>${T('upd.bar.available', { version: esc(u.version || '') })}</b></div><button class="btn primary sm" data-act="updDownload">${T(u.canAuto ? 'upd.download' : 'upd.openPage')}</button>`
    : `<div><b>${T('upd.bar.downloading', { n: u.percent || 0 })}</b></div>`;
}
function onUpdate(u) { S.upd = u; updBar(); if (S.view === 'settings' && !D) render(); }

/* ---------- menú y confirmaciones ---------- */
function showMenu(id, anchor) {
  const i = S.list.find((x) => x.id === id); if (!i) return;
  const m = $('#menu'); const mac = S.info.platform === 'darwin';
  m.innerHTML = `${i.kind === 'chrome' ? '' : `<button role="menuitem" data-act="shortcut" data-id="${id}">${ic('link')}${mac ? T('menu.shortcut.mac') : T('menu.shortcut.win')}</button>`}
    ${i.kind !== 'chrome' && /claude/i.test(i.appName || '') ? `<button role="menuitem" data-act="browser" data-id="${id}">${ic('link')}${T('menu.browser')}</button>` : ''}
    <button role="menuitem" data-act="data" data-id="${id}">${ic('folder')}${T('menu.data')}</button>
    <button role="menuitem" data-act="reveal" data-id="${id}">${ic('reveal')}${T(mac ? 'menu.reveal.mac' : 'menu.reveal.win')}</button>
    <button role="menuitem" data-act="dup" data-id="${id}">${ic('copy')}${T('menu.dup')}</button><div class="sep"></div>
    <button role="menuitem" class="del" data-act="del" data-id="${id}">${ic('trash')}${T('menu.del')}</button>`;
  m.hidden = false;
  const r = anchor.getBoundingClientRect(); const mw = m.offsetWidth, mh = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(innerWidth - mw - 8, r.right - mw)) + 'px';
  m.style.top = (r.bottom + mh + 12 > innerHeight ? Math.max(8, r.top - mh - 4) : r.bottom + 4) + 'px';
  m.querySelector('button').focus();
}
const hideMenu = () => { $('#menu').hidden = true; };
function confirmDlg({ title, body, ok = T('dlg.ok'), danger = false, check = null }) {
  return new Promise((res) => {
    const d = $('#confirm');
    d.innerHTML = `<h3 id="confirmTitle">${esc(title)}</h3><p>${esc(body)}</p>${check ? `<label><input type="checkbox" id="cfChk" style="accent-color:var(--accent);margin-top:4px"><span>${esc(check)}</span></label>` : ''}
      <div class="actions"><button class="btn" value="cancel">${esc(T('dlg.cancel'))}</button><button class="btn ${danger ? 'danger' : 'primary'}" value="ok">${esc(ok)}</button></div>`;
    d.onclose = null;
    d.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { const c = $('#cfChk'); const v = b.value === 'ok'; d.close(); res(v ? { checked: !!(c && c.checked) } : null); }));
    d.addEventListener('cancel', () => res(null), { once: true });
    d.showModal();
  });
}

/** Guía para cargar la segunda copia de Claude (Chrome no permite hacerlo por línea de comandos ni desde fuera). */
function loadGuideDlg(dir) {
  const d = $('#confirm');
  d.innerHTML = `<h3 id="confirmTitle">${esc(T('guide.title'))}</h3><ol style="margin:8px 0 12px 18px;line-height:1.6"><li>${esc(T('guide.s1'))}</li><li>${esc(T('guide.s2'))}</li><li>${esc(T('guide.s3'))}</li><li>${esc(T('guide.s4'))}</li></ol>
    <div class="actions" style="flex-wrap:wrap;gap:8px"><button class="btn" data-copy="chrome://extensions">${esc(T('guide.copyUrl'))}</button><button class="btn" data-copy="${esc(dir)}">${esc(T('guide.copyPath'))}</button><button class="btn primary" value="ok">${esc(T('guide.done'))}</button></div>`;
  d.onclose = null;
  d.querySelectorAll('button[data-copy]').forEach((b) => b.addEventListener('click', async () => { await call(api.copyText(b.dataset.copy)); toast(T('guide.copied')); }));
  d.querySelector('button[value=ok]').addEventListener('click', () => d.close());
  d.showModal();
}

/** Control del navegador: conecta esta app de Claude con tu Chrome (servidor MCP + extensión propios de Clone To). */
async function browserDlg(id) {
  const st = await call(api.browserState(id)); if (!st) return;
  const d = $('#confirm'); const steps = (n) => [T('bc.s1'), T('bc.s2'), T('bc.s3')].slice(0, n).map((x) => `<li>${esc(x)}</li>`).join('');
  const draw = (s) => {
    d.innerHTML = `<h3 id="confirmTitle">${esc(T('bc.title'))}</h3><p>${esc(T(s.enabled ? 'bc.on' : 'bc.off'))}</p>${s.enabled ? `<ol style="margin:8px 0 12px 18px;line-height:1.6">${steps(3)}</ol>` : ''}
      <div class="actions" style="flex-wrap:wrap;gap:8px">${s.enabled ? `<button class="btn" data-copy="${esc(s.extDir)}">${esc(T('bc.copyPath'))}</button><button class="btn" data-copy="chrome://extensions">${esc(T('guide.copyUrl'))}</button><button class="btn" data-bc="off">${esc(T('bc.disable'))}</button>` : `<button class="btn primary" data-bc="on">${esc(T('bc.enable'))}</button>`}<button class="btn" value="ok">${esc(T('guide.done'))}</button></div>`;
    d.onclose = null;
    d.querySelectorAll('button[data-copy]').forEach((b) => b.addEventListener('click', async () => { await call(api.copyText(b.dataset.copy)); toast(T('guide.copied')); }));
    d.querySelectorAll('button[data-bc]').forEach((b) => b.addEventListener('click', async () => { const r = await call(b.dataset.bc === 'on' ? api.browserEnable(id) : api.browserDisable(id)); if (r) { draw(r); toast(T(r.enabled ? 'bc.enabledToast' : 'bc.disabledToast')); } }));
    d.querySelector('button[value=ok]').addEventListener('click', () => d.close());
  };
  draw(st); d.showModal();
}

/* ---------- drawer: crear / editar ---------- */
let D = null; // estado del drawer
async function openDrawer(inst) {
  const editing = !!inst;
  D = {
    editing, id: inst?.id, app: inst ? { name: inst.appName, path: inst.appPath, msix: inst.msix, electron: inst.mode === 'electron' } : null,
    name: inst?.name || '', color: inst?.color || COLORS[0], emoji: inst?.emoji || '', style: inst ? (inst.iconStyle || 'badge') : 'original', hue: inst?.hue || 0, logoUrl: null, baseUrl: null,
    tab: 'app', profile: inst ? (inst.chromeProfile ? inst.chromeProfile.dir : '__new') : undefined, nameTouched: !!inst, second: inst ? !!inst.claudeSecond : undefined, chrome: inst?.kind === 'chrome', exts: (inst?.chromeExts || []).map((e) => ({ ...e })), extErr: '',
    mode: inst?.mode || 'electron', extraArgs: inst?.extraArgs || '', notes: inst?.notes || '', makeShortcut: true, filter: '', busy: false, previewTick: 0, iconTouched: !editing,
  };
  if (editing) { D.baseUrl = null; D.existingIcon = inst.iconDataUrl; D.iconTouched = false; }
  $('#scrim').hidden = false; $('#drawer').hidden = false;
  drawDrawer(); setTimeout(() => ($(editing ? '#fName' : '#fSearch') || $('#fName'))?.focus(), 60);
  if (!editing && !S.apps) loadApps();
  if (D.chrome) loadChromeExts();
  if (editing && (inst.appPath || inst.msix)) api.appIcon({ path: inst.appPath, msix: inst.msix }).then((r) => { if (r.ok && r.data && D) { D.baseUrl = r.data; refreshPreview(); } });
}
function closeDrawer() { $('#drawer').hidden = true; $('#scrim').hidden = true; D = null; }

async function loadChromeExts(force = false) {
  if (S.chrome && !force) return;
  S.chrome = null; if (D) drawDrawer();
  const r = await api.chromeExtensions();
  S.chrome = r.ok ? r.data : { list: [], found: false, userData: '' };
  if (D && D.chrome) drawDrawer();
}
const hasExt = (id) => D.exts.some((e) => e.id === id);
/** Pestaña «Extensiones de Chrome»: usa Chrome solo, lee tus extensiones y deja el clon listo con el nombre e icono de la extensión. */
async function enterExtTab() {
  D.tab = 'ext'; D.chrome = true; drawDrawer();
  if (S.apps === null) await loadApps();
  if (D && D.tab === 'ext' && !(D.app && D.app.chrome)) { const c = (S.apps || []).find((a) => a.chrome); if (c) { D.app = c; D.mode = 'electron'; const ico = await api.appIcon(c); if (ico.ok && ico.data) S.appIcons.set(c.id, ico.data); } }
  if (D) { drawDrawer(); loadChromeExts(); }
}
/** Al marcar la primera extensión: nombre e icono del clon salen de ella (si no los cambiaste a mano). */
function applyExtDefaults(ext) {
  if (!ext) return;
  if (!D.nameTouched) D.name = `${ext.name} · 2`;
  if (ext.icon) { D.baseUrl = ext.icon; D.style = 'badge'; D.iconTouched = true; }
}
function extOptHtml(e) {
  const on = hasExt(e.id); const ok = e.store !== false;
  return `<label class="ext-opt${ok ? '' : ' off'}">${e.icon ? `<img src="${esc(e.icon)}" alt="">` : `<span class="ph">${esc((e.name || '?').charAt(0).toUpperCase())}</span>`}
    <span class="nm"><b>${esc(e.name)}</b><small>${esc(e.version ? 'v' + e.version : '')}${e.enabled === false ? ' · ' + esc(T('ext.disabled')) : ''}${ok ? '' : ' · ' + esc(T('ext.noStore'))}</small></span>
    <input type="checkbox" class="ext-chk" data-eid="${esc(e.id)}" ${on ? 'checked' : ''} ${ok ? '' : 'disabled'} aria-label="${esc(e.name)}"></label>`;
}
const CLAUDE_EXT = 'fcoeoabgfenejglbffodgkkbkcdhcgfn';
const secondOn = () => (D.second !== undefined ? !!D.second : (D.exts || []).some((e) => e.id === CLAUDE_EXT));
function extSection() {
  const list = (S.chrome && S.chrome.list) || [];
  const extra = D.exts.filter((x) => !list.some((e) => e.id === x.id)).map((x) => ({ ...x, version: '', store: true, icon: null }));
  const body = S.chrome === null ? `<div style="padding:16px;color:var(--muted)"><span class="spin"></span>&nbsp; ${T('ext.loading')}</div>`
    : (list.length || extra.length) ? [...list, ...extra].map(extOptHtml).join('')
    : `<div style="padding:16px;color:var(--muted)">${T(S.chrome.found ? 'ext.none' : 'ext.noChrome')}</div>`;
  const pick = !D.editing && D.tab === 'ext';
  const noChrome = pick && !D.app ? `<div class="hint warn" style="margin:0 0 10px">${T('ext.noChromeApp')} <button class="btn sm" data-act="browse">${ic('folder')}${T('dr.browse')}</button></div>` : '';
  const profs = (S.chrome && S.chrome.profiles) || [];
  const profSel = S.chrome === null ? '' : `<section class="sec"><h4>${T('ext.profile.title')}</h4><div class="hint" style="margin:0 0 10px">${T('ext.profile.sub')}</div>
    <select id="fProfile" aria-label="${esc(T('ext.profile.title'))}">${D.profile === undefined ? `<option value="" selected disabled>${esc(T('ext.profile.pick'))}</option>` : ''}${profs.map((x) => `<option value="${esc(x.dir)}" ${D.profile === x.dir ? 'selected' : ''}>${esc(x.name)}${x.email ? ' · ' + esc(x.email) : ''}</option>`).join('')}<option value="__new" ${D.profile === '__new' ? 'selected' : ''}>${esc(T('ext.profile.new'))}</option></select></section>`;
  const secSel = S.chrome === null ? '' : `<section class="sec"><h4>${T('ext.second.title')}</h4><label class="check"><input type="checkbox" id="fSecond" ${secondOn() ? 'checked' : ''}><span>${T('ext.second.label')}</span></label><div class="hint" style="margin:8px 0 0">${T('ext.second.sub')}</div></section>`;
  return profSel + secSel + `<section class="sec"><h4>${T(pick ? 'ext.pick.title' : 'ext.title')}</h4><div class="hint" style="margin:0 0 10px">${T(pick ? 'ext.pick.sub' : 'ext.sub')}</div>${noChrome}
    <div class="ext-list" id="extBox" role="group" aria-label="${esc(T('ext.title'))}">${body}</div>
    <div style="display:flex;gap:8px;margin-top:10px"><input id="fExtId" type="text" placeholder="${esc(T('ext.add.ph'))}" autocomplete="off" aria-label="${esc(T('ext.add.aria'))}" style="flex:1"><button class="btn sm" data-act="addext">${T('ext.add.btn')}</button><button class="btn sm ghost" data-act="rescanext">${T('dr.rescan')}</button></div>
    ${D.extErr ? `<div class="hint warn">${esc(D.extErr)}</div>` : ''}
    <div class="hint">${T('ext.hint')}</div></section>`;
}

async function loadApps(force = false) {
  const r = await api.discover(force);
  if (!r.ok) { toast(r.error, true); S.apps = []; } else S.apps = r.data;
  if (D && !D.editing) drawDrawer(true);
}
function filteredApps() {
  const q = D.filter.trim().toLowerCase();
  return (S.apps || []).filter((a) => !q || a.name.toLowerCase().includes(q)).slice(0, 200);
}
function appOptHtml(a) {
  const sel = D.app && D.app.id === a.id;
  const icon = S.appIcons.get(a.id);
  return `<button class="app-opt" role="radio" aria-checked="${sel}" data-act="pickapp" data-aid="${esc(a.id)}">${icon ? `<img src="${icon}" alt="">` : `<span class="ph">${esc(a.name.charAt(0).toUpperCase())}</span>`}<span class="nm">${esc(a.name)}</span>${a.electron ? '<span class="tag">Electron</span>' : ''}</button>`;
}
function drawDrawer(listOnly = false) {
  if (!D) return;
  if (listOnly && $('#appsBox')) { $('#appsBox').innerHTML = appsBoxInner(); lazyIcons(); return; }
  const mac = S.info.platform === 'darwin';
  const hasApp = !!D.app;
  const el = $('#drawer');
  // Al redibujar el panel se conserva dónde estabas (desplazamiento y casilla enfocada): marcar una extensión no debe llevarte arriba.
  const keep = { body: el.querySelector('.d-body')?.scrollTop || 0, ext: el.querySelector('#extBox')?.scrollTop || 0, eid: document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('ext-chk') ? document.activeElement.dataset.eid : null };
  el.innerHTML = `<div class="d-head"><h2 id="drawerTitle">${T(D.editing ? 'dr.edit' : 'dr.new')}</h2><button class="iconbtn" data-act="close" aria-label="${esc(T('dr.close'))}">${ic('x')}</button></div>
  <div class="d-body">
    ${D.editing ? '' : `<div class="tabs"><div class="seg" role="group" aria-label="${esc(T('dr.tab.aria'))}"><button data-act="tab" data-v="app" aria-pressed="${D.tab === 'app'}">${T('dr.tab.apps')}</button><button data-act="tab" data-v="ext" aria-pressed="${D.tab === 'ext'}">${T('dr.tab.ext')}</button></div></div>`}
    ${D.editing || D.tab === 'ext' ? '' : `<section class="sec"><h4>${T('dr.sec.app')}</h4>${hasApp ? pickedHtml() : ''}
      <div class="applist" id="appsWrap" ${hasApp ? 'hidden' : ''}><div class="search">${ic('search')}<input id="fSearch" type="text" placeholder="${esc(T('dr.search'))}" value="${esc(D.filter)}" autocomplete="off" aria-label="${esc(T('dr.searchAria'))}"></div><div class="apps" id="appsBox" role="radiogroup" aria-label="${esc(T('dr.appsAria'))}">${appsBoxInner()}</div></div>
      <div style="display:flex;gap:8px;margin-top:10px"><button class="btn sm" data-act="browse">${ic('folder')}${T('dr.browse')}</button><button class="btn sm ghost" data-act="rescan">${T('dr.rescan')}</button></div></section>`}
    ${D.chrome || D.tab === 'ext' ? extSection() : ''}
    <section class="sec"><h4>${T(D.editing ? 'dr.sec.identity.edit' : 'dr.sec.identity.new')}</h4>
      <div class="preview"><canvas id="pv" width="512" height="512" aria-label="${esc(T('dr.pvAria'))}"></canvas><div style="min-width:0"><div class="pn" id="pvName">${esc(D.name || T('dr.pvName'))}</div><div class="ps">${esc(D.app ? D.app.name : T('dr.pvApp'))}</div></div></div>
      <div class="field" style="margin-top:14px"><label for="fName">${T('dr.name')}</label><input id="fName" type="text" maxlength="60" value="${esc(D.name)}" placeholder="${esc(T('dr.namePh'))}" autocomplete="off"></div>
      <div class="field"><label>${T('dr.color')}</label><div class="swatches" role="group" aria-label="${esc(T('dr.color'))}">${COLORS.map((c) => `<button class="sw" style="background:${c}" data-act="color" data-v="${c}" aria-pressed="${D.color === c}" aria-label="${esc(T('dr.colorAria', { c }))}"></button>`).join('')}
        <label class="sw-custom" title="${esc(T('dr.colorCustom'))}">${ic('eyedrop')}<input type="color" id="fColor" value="${esc(D.color)}" aria-label="${esc(T('dr.colorCustom'))}"></label></div></div>
      <div class="field"><label>${T('dr.icon')}</label><div class="seg" role="group" aria-label="${esc(T('dr.iconAria'))}">
        <button data-act="style" data-v="original" aria-pressed="${D.style === 'original'}">${T('dr.style.original')}</button><button data-act="style" data-v="badge" aria-pressed="${D.style === 'badge'}">${T('dr.style.badge')}</button><button data-act="style" data-v="logo" aria-pressed="${D.style === 'logo'}">${T('dr.style.logo')}</button><button data-act="style" data-v="emoji" aria-pressed="${D.style === 'emoji'}">${T('dr.style.emoji')}</button></div>
        ${D.style === 'original' || D.style === 'badge' ? `<div class="hue-row"><label for="fHue">${T('dr.hue')}</label><input id="fHue" type="range" min="0" max="360" step="1" value="${D.hue}" aria-label="${esc(T('dr.hueAria'))}"><button class="btn sm ghost" data-act="huereset">${T('dr.hueReset')}</button></div>` : ''}
        ${D.style === 'logo' ? `<div class="logo-row"><button class="btn sm" data-act="logo">${ic('upload')}${T(D.logoUrl ? 'dr.logoChange' : 'dr.logoPick')}</button><small style="color:var(--muted)">${T('dr.logoHint')}</small></div>` : ''}
        ${D.style === 'emoji' || D.style === 'badge' ? `<div class="emoji-grid" role="group" aria-label="${esc(T('dr.emojiAria'))}">${EMOJIS.map((e) => `<button data-act="emoji" data-v="${e}" aria-pressed="${D.emoji === e}" aria-label="${esc(T('dr.emojiItem', { e }))}">${e}</button>`).join('')}</div>${D.style === 'badge' ? `<div class="hint">${T('dr.badgeHint')}</div>` : ''}` : ''}
        ${D.editing && !D.iconTouched ? `<div class="hint">${T('dr.keepIcon')}</div>` : ''}</div>
    </section>
    <section class="sec"><details class="adv" ${D.editing && (D.extraArgs || D.notes) ? 'open' : ''}><summary>${T('dr.adv')}</summary><div class="inner">
      <div class="field"><label>${T('dr.mode')}</label>
        <div class="radio" role="radio" tabindex="0" aria-checked="${D.mode === 'electron'}" data-act="mode" data-v="electron"><div><b>${T('dr.mode.own.t')}</b><small>${T('dr.mode.own.d')}</small></div></div>
        <div class="radio" role="radio" tabindex="0" aria-checked="${D.mode === 'isolated'}" data-act="mode" data-v="isolated"><div><b>${T('dr.mode.iso.t')}</b><small>${T('dr.mode.iso.d', { vars: T(mac ? 'set.how.vars.mac' : 'set.how.vars.win') })}</small></div></div>
        ${modeHint()}</div>
      <div class="field"><label for="fArgs">${T('dr.args')}</label><input id="fArgs" type="text" value="${esc(D.extraArgs)}" placeholder="--disable-gpu" autocomplete="off"><small>${T('dr.argsHint')}</small></div>
      <div class="field"><label for="fNotes">${T('dr.notes')}</label><textarea id="fNotes" maxlength="500" placeholder="${esc(T('dr.notesPh'))}">${esc(D.notes)}</textarea></div></div></details></section>
  </div>
  <div class="d-foot">${D.editing || D.chrome || D.tab === 'ext' ? '<span class="grow"></span>' : `<label class="check grow"><input type="checkbox" id="fShort" ${D.makeShortcut ? 'checked' : ''}><span>${T(mac ? 'dr.makeShort.mac' : S.info.platform === 'linux' ? 'dr.makeShort.linux' : 'dr.makeShort.win')}</span></label>`}
    <button class="btn" data-act="close">${T('dlg.cancel')}</button><button class="btn primary" data-act="save" id="saveBtn">${T(D.editing ? 'dr.save.edit' : 'dr.save.new')}</button></div>`;
  hydrateIcons(el); lazyIcons(); refreshPreview();
  const b = el.querySelector('.d-body'); if (b) b.scrollTop = keep.body;
  const x = el.querySelector('#extBox'); if (x) x.scrollTop = keep.ext;
  if (keep.eid) { const c = [...el.querySelectorAll('.ext-chk')].find((i) => i.dataset.eid === keep.eid); if (c) c.focus({ preventScroll: true }); }
}
function modeHint() {
  if (!D.app) return '';
  if (D.app.msix && D.mode === 'isolated') return `<div class="hint warn">${T('dr.hint.msix')}</div>`;
  if (D.mode === 'electron' && D.app.electron === false) return `<div class="hint warn">${T('dr.hint.notElectron')}</div>`;
  if (D.mode === 'isolated') return `<div class="hint">${T('dr.hint.iso')}</div>`;
  return '';
}
function appsBoxInner() {
  if (S.apps === null) return '<div style="padding:18px;color:var(--muted)"><span class="spin"></span>&nbsp; ' + T('dr.searching') + '</div>';
  const l = filteredApps();
  return l.length ? l.map(appOptHtml).join('') : `<div style="padding:18px;color:var(--muted)">${T('dr.none')}</div>`;
}
function pickedHtml() {
  const a = D.app; const ico = S.appIcons.get(a.id) || D.baseUrl;
  return `<div class="picked">${ico ? `<img src="${ico}" alt="">` : `<span class="ph">${esc(a.name.charAt(0).toUpperCase())}</span>`}<div class="grow"><b>${esc(a.name)}</b><div class="p">${esc(a.path || T('dr.storeApp'))}</div></div><button class="btn sm" data-act="changeapp">${T('dr.change')}</button></div>`;
}
const iconQueue = new Set();
function lazyIcons() {
  if (!S.apps || !D || D.editing) return;
  const need = filteredApps().filter((a) => (a.path || a.msix) && !S.appIcons.has(a.id) && !iconQueue.has(a.id)).slice(0, 40);
  need.forEach((a) => iconQueue.add(a.id));
  need.forEach(async (a) => {
    const r = await api.appIcon(a); iconQueue.delete(a.id);
    S.appIcons.set(a.id, r.ok && r.data ? r.data : '');
    if (r.ok && r.data && D && !D.editing) { const b = document.querySelector(`.app-opt[data-aid="${CSS.escape(a.id)}"]`); if (b) b.outerHTML = appOptHtml(a); if (D.app && D.app.id === a.id) { D.baseUrl = r.data; refreshPreview(); } }
  });
}
let pvToken = 0;
async function refreshPreview() {
  if (!D) return; const tok = ++pvToken; const cv = $('#pv'); if (!cv) return;
  const c = cv.getContext('2d'); c.clearRect(0, 0, 512, 512);
  if (D.editing && !D.iconTouched && D.existingIcon) { try { c.drawImage(await loadImg(D.existingIcon), 0, 0, 512, 512); } catch {} return; }
  try {
    const url = await composeIcon({ baseUrl: D.baseUrl || (D.app && S.appIcons.get(D.app.id)) || null, logoUrl: D.logoUrl, emoji: D.emoji, color: D.color, name: D.name || (D.app && D.app.name), style: D.style === 'logo' && !D.logoUrl ? 'badge' : D.style === 'emoji' && !D.emoji ? 'badge' : D.style, hue: D.hue });
    if (tok !== pvToken) return; c.drawImage(await loadImg(url), 0, 0, 512, 512); D.lastIcon = url;
  } catch {}
}
function touch() { if (D) { D.iconTouched = true; } }

async function saveDrawer() {
  if (!D || D.busy) return;
  D.name = ($('#fName').value || '').trim(); D.extraArgs = $('#fArgs').value; D.notes = $('#fNotes').value;
  if (!D.editing && D.tab === 'ext' && !D.exts.length) { toast(T('toast.pickExt'), true); return; }
  if (D.chrome && D.profile === undefined) { toast(T('toast.pickProfile'), true); return; }
  if (!D.editing && !D.app) { toast(T(D.tab === 'ext' ? 'ext.noChromeApp' : 'toast.pickApp'), true); return; }
  if (!D.name) { toast(T('toast.needName'), true); $('#fName').focus(); return; }
  if (D.mode === 'isolated' && D.app?.msix) { toast(T('toast.msixOnlyOwn'), true); return; }
  D.busy = true; const btn = $('#saveBtn'); btn.disabled = true; btn.innerHTML = `<span class="spin"></span>${T(D.editing ? 'dr.saving.edit' : (S.info.platform === 'darwin' && $('#fShort')?.checked ? 'dr.saving.mac' : 'dr.saving.new'))}`;
  try {
    let iconPng = null;
    if (D.iconTouched) {
      iconPng = await composeIcon({ baseUrl: D.baseUrl || (D.app && S.appIcons.get(D.app.id)) || null, logoUrl: D.logoUrl, emoji: D.emoji, color: D.color, name: D.name, style: D.style === 'logo' && !D.logoUrl ? 'badge' : D.style === 'emoji' && !D.emoji ? 'badge' : D.style, hue: D.hue });
    }
    let res;
    const wasChromeNew = !D.editing && D.chrome && D.exts.length;
    if (D.editing) res = await call(api.update(D.id, { name: D.name, color: D.color, emoji: D.emoji, mode: D.mode, extraArgs: D.extraArgs, notes: D.notes, iconPng, iconStyle: D.style, hue: D.hue, extensions: D.chrome ? D.exts : undefined, chromeProfile: D.chrome ? D.profile : undefined, claudeSecond: D.chrome ? secondOn() : undefined }));
    else res = await call(api.create({ app: D.app, name: D.name, color: D.color, emoji: D.emoji, mode: D.mode, extraArgs: D.extraArgs, notes: D.notes, iconPng, iconStyle: D.style, hue: D.hue, extensions: D.chrome ? D.exts : undefined, chromeProfile: D.chrome ? D.profile : undefined, claudeSecond: D.chrome ? secondOn() : undefined, makeShortcut: D.chrome ? false : !!$('#fShort')?.checked }));
    const wasEditing = !!D.editing; S.fresh = res.inst.id; closeDrawer(); await refreshList(); setTimeout(() => { S.fresh = null; }, 1500);
    if (res.shortcutError) toast(T('toast.shortcutFail', { error: res.shortcutError }), true); else toast(T(wasEditing ? 'toast.saved' : 'toast.created'));
    if (wasChromeNew) { toast(T('toast.extHint')); call(api.launch(res.inst.id)).then(refreshList).catch(() => {}); }
  } catch { if (D) { D.busy = false; btn.disabled = false; btn.textContent = T(D.editing ? 'dr.save.edit' : 'dr.save.new'); } }
}

async function refreshList() { S.list = await call(api.list()); render(); }

/* ---------- eventos ---------- */
document.addEventListener('click', async (e) => {
  const nav = e.target.closest('[data-nav]'); if (nav) { S.view = nav.dataset.nav; render(); return; }
  if (!e.target.closest('#menu') && !e.target.closest('[data-act=menu]')) hideMenu();
  const t = e.target.closest('[data-act]'); if (!t) return;
  const act = t.dataset.act, id = t.dataset.id; const inst = S.list.find((x) => x.id === id);
  try {
    switch (act) {
      case 'new': return openDrawer(null);
      case 'edit': return openDrawer(inst);
      case 'close': return closeDrawer();
      case 'menu': return showMenu(id, t);
      case 'launch': {
        t.disabled = true; t.innerHTML = `<span class="spin"></span>${T('row.opening')}`; toast(T('toast.opening', { name: inst.name }));
        const r = await call(api.launch(id)).catch(() => null); t.disabled = false; if (!r) t.innerHTML = `${ic('play')}${T('row.open')}`;
        if (r) { toast(T('toast.opened', { name: inst.name })); if (r.warnings?.length) toast(r.warnings[0], true); setTimeout(refreshList, 600); }
        return;
      }
      case 'data': hideMenu(); return void (await call(api.openData(id)));
      case 'browser': hideMenu(); return void (await browserDlg(id));
      case 'reveal': hideMenu(); return void (await call(api.reveal(id)));
      case 'shortcut': { hideMenu(); toast(T(S.info.platform === 'darwin' ? 'toast.cloningApp' : 'toast.makingShortcut')); await call(api.shortcut(id)); toast(T('toast.shortcutDone')); return void (await refreshList()); }
      case 'dup': { hideMenu(); const n = await call(api.duplicate(id)); S.fresh = n.id; await refreshList(); toast(T('toast.duplicated')); return; }
      case 'del': {
        hideMenu();
        const r = await confirmDlg({ title: T('del.title', { name: inst.name }), body: T('del.body'), ok: T('del.ok'), danger: true, check: T('del.check') });
        if (!r) return; await call(api.remove(id, { deleteData: r.checked })); await refreshList(); return void toast(T('toast.removed'));
      }
      case 'updCheck': S.upd = { ...S.upd, status: 'checking' }; if (S.view === 'settings') render(); onUpdate(await call(api.updateCheck())); return;
      case 'updDownload': onUpdate(await call(api.updateDownload())); return;
      case 'updInstall': return void (await call(api.updateInstall()));
      case 'updAuto': S.settings = await call(api.setSettings({ autoUpdate: t.dataset.v === '1' })); return render();
      case 'theme': S.settings = await call(api.setSettings({ theme: t.dataset.v })); return render();
      case 'pickapp': { const a = S.apps.find((x) => x.id === t.dataset.aid); D.app = a; D.baseUrl = S.appIcons.get(a.id) || null; if (!D.name) D.name = `${a.name} 2`; D.mode = a.electron || a.msix ? 'electron' : 'isolated'; D.chrome = !!a.chrome; touch(); if (D.chrome) { drawDrawer(); return void loadChromeExts(); } return drawDrawer(); }
      case 'changeapp': D.app = null; D.chrome = false; return drawDrawer();
      case 'browse': { const r = await call(api.browseApp()); if (!r) return; (S.apps ||= []); if (!S.apps.find((x) => x.id === r.id)) S.apps.unshift(r); D.app = r; const ic2 = await api.appIcon(r); if (ic2.ok && ic2.data) { S.appIcons.set(r.id, ic2.data); D.baseUrl = ic2.data; } if (!D.name) D.name = `${r.name} 2`; D.mode = r.electron ? 'electron' : 'isolated'; D.chrome = !!r.chrome; touch(); if (D.chrome) { drawDrawer(); return void loadChromeExts(); } return drawDrawer(); }
      case 'rescan': S.apps = null; S.appIcons.clear(); drawDrawer(true); return void loadApps(true);
      case 'color': D.color = t.dataset.v; touch(); return drawDrawer();
      case 'style': D.style = t.dataset.v; touch(); return drawDrawer();
      case 'huereset': D.hue = 0; touch(); return drawDrawer();
      case 'emoji': D.emoji = D.emoji === t.dataset.v ? '' : t.dataset.v; touch(); return drawDrawer();
      case 'mode': D.mode = t.dataset.v; return drawDrawer();
      case 'logo': { const u = await call(api.pickLogo()); if (!u) return; await loadImg(u); D.logoUrl = u; touch(); return drawDrawer(); }
      case 'exts': { hideMenu(); if (!inst.chromeProfile) { toast(T('toast.pickProfileFirst')); return openDrawer(inst); } toast(T('toast.extOpening', { name: inst.name })); const rr = await call(api.openExtensions(id)); if (rr && rr.needsLoad) loadGuideDlg(rr.copyDir); else toast(T(rr && rr.copyDir ? 'toast.secondOpened' : rr && rr.allInstalled ? 'toast.extInstalled' : 'toast.extOpened')); return void setTimeout(refreshList, 600); }
      case 'addext': {
        const v = $('#fExtId').value; const eid = await call(api.chromeParseId(v)); D.extErr = '';
        if (!eid) { D.extErr = T('ext.badId'); return drawDrawer(); }
        if (!hasExt(eid)) D.exts.push({ id: eid, name: ((S.chrome && S.chrome.list.find((x) => x.id === eid)) || {}).name || eid });
        return drawDrawer();
      }
      case 'tab': { if (t.dataset.v === 'ext') return void (await enterExtTab()); D.tab = 'app'; D.chrome = !!(D.app && D.app.chrome); return drawDrawer(); }
      case 'rescanext': return void loadChromeExts(true);
      case 'save': return saveDrawer();
    }
  } catch (err) { if (!/^Error: /.test(String(err)) || true) { /* los errores ya se muestran en call() */ } }
});
document.addEventListener('change', async (e) => {
  if (D && e.target.classList && e.target.classList.contains('ext-chk')) {
    const eid = e.target.dataset.eid; const known = ((S.chrome && S.chrome.list) || []).find((x) => x.id === eid);
    const first = !D.exts.length;
    D.exts = D.exts.filter((x) => x.id !== eid); if (e.target.checked) D.exts.push({ id: eid, name: known ? known.name : eid });
    if (D.tab === 'ext' && !D.editing) { if (e.target.checked && first) applyExtDefaults(known); drawDrawer(); }
    return;
  }
  if (D && e.target.id === 'fProfile') { D.profile = e.target.value; return; }
  if (D && e.target.id === 'fSecond') { D.second = e.target.checked; return; }
  if (e.target.id !== 'fLang') return;
  try { S.settings = await call(api.setSettings({ language: e.target.value })); await loadI18n(); S.list = await call(api.list()); render(); if (D) drawDrawer(); } catch {}
});
document.addEventListener('input', (e) => {
  if (!D) return;
  if (e.target.id === 'fName') { D.name = e.target.value; D.nameTouched = true; touch(); $('#pvName').textContent = D.name || T('dr.pvName'); clearTimeout(D.t); D.t = setTimeout(refreshPreview, 120); }
  else if (e.target.id === 'fHue') { D.hue = Number(e.target.value); touch(); clearTimeout(D.t); D.t = setTimeout(refreshPreview, 30); }
  else if (e.target.id === 'fSearch') { D.filter = e.target.value; $('#appsBox').innerHTML = appsBoxInner(); lazyIcons(); }
  else if (e.target.id === 'fColor') { D.color = e.target.value; touch(); document.querySelectorAll('.sw[data-act=color]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === D.color))); clearTimeout(D.t); D.t = setTimeout(refreshPreview, 60); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (!$('#menu').hidden) hideMenu(); else if (D) closeDrawer(); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.radio')) { e.preventDefault(); e.target.click(); }
  if (e.key === 'Enter' && D && e.target.id === 'fName') saveDrawer();
});
$('#scrim').addEventListener('click', closeDrawer);
api.onUpdate(onUpdate);
api.onStatus(({ id, running }) => { const i = S.list.find((x) => x.id === id); if (i) { i.running = running; if (S.view === 'clones') render(); } });
setInterval(() => { if (S.view === 'clones' && S.list.length && !D) render(); }, 60000);

// Aplica el idioma a los textos fijos del HTML (data-t = contenido, data-t-aria = aria-label).
function staticText() {
  document.querySelectorAll('[data-t]').forEach((e) => { e.textContent = T(e.dataset.t); });
  document.querySelectorAll('[data-t-aria]').forEach((e) => e.setAttribute('aria-label', T(e.dataset.tAria)));
  updBar();
  if (S.info.version) $('#verLabel').textContent = T('ver.label', { version: S.info.version, build: S.info.build });
}
async function loadI18n() {
  const r = await call(api.i18n()); DICT = r.dict; S.langs = r.languages; document.documentElement.lang = r.lang;
}

(async function init() {
  S.info = await call(api.info()); S.settings = await call(api.settings()); await loadI18n(); S.upd = await call(api.updateState()); updBar();
  S.logPath = await call(api.logPath()); S.list = await call(api.list()); render();
  api.discover(false).then((r) => { if (r.ok) S.apps = r.data; }); // precalienta la lista
  window.__ready = true;
})();
