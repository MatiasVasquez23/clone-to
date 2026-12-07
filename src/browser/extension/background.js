'use strict';
// Clone To Browser: puente entre el servidor MCP local (que usa tu app de Claude clonada) y este Chrome.
// Conexión: WebSocket a 127.0.0.1 (puertos 47821-47840). El servidor valida el origen de esta extensión y un token.
const PORTS = Array.from({ length: 20 }, (_, i) => 47821 + i);
const conns = new Map(); // puerto -> WebSocket
let config = null;
const attached = new Set(); const logs = new Map(); const nets = new Map();

async function loadConfig() { if (!config) { try { config = await (await fetch(chrome.runtime.getURL('config.json'))).json(); } catch { config = { token: '' }; } } return config; }

function connect(port) {
  if (conns.has(port)) return;
  let ws; try { ws = new WebSocket(`ws://127.0.0.1:${port}/?t=${encodeURIComponent(config.token)}`); } catch { return; }
  conns.set(port, ws);
  ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', version: chrome.runtime.getManifest().version }));
  ws.onmessage = async (ev) => {
    let msg; try { msg = JSON.parse(ev.data); } catch { return; }
    if (!msg || msg.id === undefined) return;
    try { ws.send(JSON.stringify({ id: msg.id, result: await handle(msg.method, msg.params || {}) })); }
    catch (e) { ws.send(JSON.stringify({ id: msg.id, error: String((e && e.message) || e) })); }
  };
  const drop = () => { if (conns.get(port) === ws) conns.delete(port); };
  ws.onclose = drop; ws.onerror = drop;
}
async function scan() { await loadConfig(); for (const p of PORTS) connect(p); }
chrome.alarms.create('scan', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'scan') scan(); });
chrome.runtime.onStartup.addListener(scan); chrome.runtime.onInstalled.addListener(scan);
scan(); setInterval(scan, 5000);

// ---------- CDP ----------
const cdp = (tabId, method, params) => chrome.debugger.sendCommand({ tabId }, method, params || {});
async function ensure(tabId) {
  if (attached.has(tabId)) { try { await cdp(tabId, 'Runtime.evaluate', { expression: '1' }); return; } catch { attached.delete(tabId); } }
  const tab = await chrome.tabs.get(tabId);
  if (/^(chrome|edge|devtools|chrome-extension):/.test(tab.url || '') || /chromewebstore\.google\.com|chrome\.google\.com\/webstore/.test(tab.url || '')) throw new Error('Chrome no permite controlar esta página (' + (tab.url || '').slice(0, 40) + ').');
  try { await chrome.debugger.attach({ tabId }, '1.3'); } catch (e) { if (!/already attached/i.test(String(e.message))) throw e; }
  attached.add(tabId); logs.set(tabId, []); nets.set(tabId, []);
  for (const m of ['Runtime.enable', 'Page.enable', 'Network.enable', 'Log.enable']) await cdp(tabId, m).catch(() => {});
}
chrome.debugger.onDetach.addListener((src) => { attached.delete(src.tabId); });
chrome.tabs.onRemoved.addListener((id) => { attached.delete(id); logs.delete(id); nets.delete(id); });
chrome.debugger.onEvent.addListener((src, method, p) => {
  const L = logs.get(src.tabId), N = nets.get(src.tabId); if (!L) return;
  const push = (arr, x) => { arr.push(x); if (arr.length > 500) arr.shift(); };
  if (method === 'Runtime.consoleAPICalled') push(L, { level: p.type, text: (p.args || []).map((a) => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' '), ts: Date.now() });
  else if (method === 'Runtime.exceptionThrown') push(L, { level: 'error', text: (p.exceptionDetails && (p.exceptionDetails.exception && p.exceptionDetails.exception.description || p.exceptionDetails.text)) || 'excepción', ts: Date.now() });
  else if (method === 'Log.entryAdded') push(L, { level: p.entry.level, text: p.entry.text + (p.entry.url ? ' (' + p.entry.url + ')' : ''), ts: Date.now() });
  else if (method === 'Network.requestWillBeSent') push(N, { id: p.requestId, method: p.request.method, url: p.request.url, type: p.type, ts: Date.now() });
  else if (method === 'Network.responseReceived') { const r = N.find((x) => x.id === p.requestId); if (r) { r.status = p.response.status; r.mime = p.response.mimeType; } }
});
async function evalIn(tabId, expression, extra) {
  const r = await cdp(tabId, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true, ...extra });
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text || 'error en la página');
  return r.result.value;
}

// ---------- script dentro de la página ----------
const PAGE = `(() => {
  const W = window.__ct = window.__ct || { n: 0, map: new Map(), rev: new WeakMap() };
  const INTER = 'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=menuitem],[role=tab],[role=switch],[role=textbox],[role=combobox],[role=option],[contenteditable=""],[contenteditable=true],[onclick],[tabindex]:not([tabindex="-1"])';
  const ref = (e) => { let r = W.rev.get(e); if (!r) { r = 'ref_' + (++W.n); W.rev.set(e, r); W.map.set(r, new WeakRef(e)); } return r; };
  const get = (r) => { const w = W.map.get(r); const e = w && w.deref(); if (!e || !e.isConnected) throw new Error('Elemento ' + r + ' ya no existe: vuelve a leer la página.'); return e; };
  const vis = (e) => { const r = e.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return false; const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'; };
  const nm = (e) => { const t = (v) => (v || '').replace(/\\s+/g, ' ').trim().slice(0, 100); let n = e.getAttribute('aria-label') || ''; if (!n && e.getAttribute('aria-labelledby')) n = e.getAttribute('aria-labelledby').split(' ').map((i) => (document.getElementById(i) || {}).textContent || '').join(' ');
    if (!n && e.labels && e.labels[0]) n = e.labels[0].textContent; if (!n) n = e.getAttribute('alt') || e.getAttribute('title') || e.getAttribute('placeholder') || ''; if (!n) n = e.innerText || e.textContent || ''; if (!n && e.value && e.type !== 'password') n = e.value; return t(n); };
  const role = (e) => e.getAttribute('role') || ({ A: 'link', BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox', SUMMARY: 'button', H1: 'heading', H2: 'heading', H3: 'heading', H4: 'heading', IMG: 'img', LI: 'listitem', P: 'text' })[e.tagName] || (e.tagName === 'INPUT' ? ({ checkbox: 'checkbox', radio: 'radio', submit: 'button', button: 'button', range: 'slider' })[e.type] || 'textbox' : e.tagName.toLowerCase());
  const snap = (filter, maxChars) => {
    const lines = []; let count = 0;
    const walk = (root, depth) => {
      for (const e of root.children) {
        if (count > 4000) return; if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'PATH'].includes(e.tagName.toUpperCase())) continue;
        const inter = e.matches(INTER); const head = /^H[1-6]$/.test(e.tagName); const textish = filter === 'all' && (head || e.tagName === 'P' || e.tagName === 'LI' || e.tagName === 'IMG' || e.tagName === 'LABEL');
        if ((inter || textish) && vis(e)) {
          count++; let line = '  '.repeat(Math.min(depth, 8)) + '[' + ref(e) + '] ' + role(e);
          const n = nm(e); if (n) line += ' "' + n + '"'; if (e.tagName === 'A' && e.href) line += ' href=' + e.href.slice(0, 120);
          if (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.tagName === 'SELECT') { line += ' type=' + (e.type || e.tagName.toLowerCase()); if (e.type !== 'password' && e.value) line += ' value="' + String(e.value).slice(0, 60) + '"'; if (e.checked) line += ' checked'; if (e.disabled) line += ' disabled'; }
          lines.push(line);
        }
        if (e.shadowRoot) walk(e.shadowRoot, depth + 1);
        walk(e, depth + (inter || textish ? 1 : 0));
      }
    };
    walk(document.documentElement, 0);
    let out = lines.join('\\n'); if (out.length > maxChars) out = out.slice(0, maxChars) + '\\n…(recortado)';
    return { title: document.title, url: location.href, viewport: innerWidth + 'x' + innerHeight, tree: out, scrollY: Math.round(scrollY), scrollHeight: document.documentElement.scrollHeight };
  };
  const find = (q) => { q = q.toLowerCase(); const res = []; const all = document.querySelectorAll('*'); for (const e of all) { if (res.length >= 30) break; if (!vis(e)) continue; const own = nm(e).toLowerCase(); const tx = (e.matches(INTER) ? own : ((e.childNodes.length && [...e.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join(' ').toLowerCase()) || '')); if (tx.includes(q) || (e.matches(INTER) && own.includes(q))) res.push('[' + ref(e) + '] ' + role(e) + ' "' + nm(e) + '"'); } return res; };
  const text = () => { const sel = document.querySelector('article') || document.querySelector('main') || document.body; return (sel.innerText || '').trim(); };
  const center = (r) => { const e = get(r); e.scrollIntoView({ block: 'center', inline: 'center' }); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const setValue = (r, v) => { const e = get(r); e.scrollIntoView({ block: 'center' }); if (e.tagName === 'SELECT') { const o = [...e.options].find((o) => o.value === String(v) || o.text.trim() === String(v)); if (!o) throw new Error('Opción no encontrada: ' + v + ' (' + [...e.options].map((o) => o.text.trim()).slice(0, 15).join(' | ') + ')'); e.value = o.value; }
    else if (e.type === 'checkbox' || e.type === 'radio') e.checked = (v === true || v === 'true'); else if (e.isContentEditable) e.textContent = String(v);
    else { const proto = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, String(v)); }
    e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; };
  return { snap, find, text, center, setValue, get };
})()`;
const P = (tabId, call) => evalIn(tabId, `(${PAGE}).${call}`);

// ---------- teclado ----------
const KEYS = { Enter: [13, 'Enter', '\r'], Tab: [9, 'Tab'], Escape: [27, 'Escape'], Backspace: [8, 'Backspace'], Delete: [46, 'Delete'], ArrowUp: [38, 'ArrowUp'], ArrowDown: [40, 'ArrowDown'], ArrowLeft: [37, 'ArrowLeft'], ArrowRight: [39, 'ArrowRight'], Home: [36, 'Home'], End: [35, 'End'], PageUp: [33, 'PageUp'], PageDown: [34, 'PageDown'], Space: [32, 'Space', ' '] };
async function pressKey(tabId, spec) {
  const parts = String(spec).split('+'); const key = parts.pop(); let mod = 0;
  for (const m of parts) mod |= ({ alt: 1, ctrl: 2, control: 2, meta: 4, cmd: 4, command: 4, shift: 8 })[m.toLowerCase()] || 0;
  const def = KEYS[key] || KEYS[key[0].toUpperCase() + key.slice(1)];
  const k = def ? { key: def[1] === 'Space' ? ' ' : def[1], code: def[1], windowsVirtualKeyCode: def[0], text: def[2] } : { key, code: key.length === 1 ? 'Key' + key.toUpperCase() : key, windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0, text: key.length === 1 && !(mod & 6) ? key : undefined };
  await cdp(tabId, 'Input.dispatchKeyEvent', { type: k.text ? 'keyDown' : 'rawKeyDown', modifiers: mod, ...k });
  await cdp(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', modifiers: mod, key: k.key, code: k.code, windowsVirtualKeyCode: k.windowsVirtualKeyCode });
}
async function mouse(tabId, x, y, button = 'left', count = 1) {
  await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  for (let i = 1; i <= count; i++) { await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: i }); await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: i }); }
}
async function activate(tabId) { const t = await chrome.tabs.get(tabId); await chrome.windows.update(t.windowId, { focused: true }).catch(() => {}); await chrome.tabs.update(tabId, { active: true }); }
async function target(tabId, p) { if (p.ref) return P(tabId, `center(${JSON.stringify(p.ref)})`); if (typeof p.x === 'number' && typeof p.y === 'number') return { x: p.x, y: p.y }; throw new Error('Indica ref o coordenadas x,y.'); }
async function waitLoad(tabId, ms = 15000) { const end = Date.now() + ms; while (Date.now() < end) { const t = await chrome.tabs.get(tabId); if (t.status === 'complete') return; await new Promise((r) => setTimeout(r, 200)); } }

// ---------- métodos ----------
async function handle(method, p) {
  const tabId = p.tabId;
  switch (method) {
    case 'tabs.list': { const ts = await chrome.tabs.query({}); return ts.map((t) => ({ id: t.id, windowId: t.windowId, active: t.active, title: t.title, url: t.url })); }
    case 'tabs.create': { const t = await chrome.tabs.create({ url: p.url || 'about:blank', active: p.active !== false }); if (p.url) await waitLoad(t.id); return { id: t.id }; }
    case 'tabs.close': await chrome.tabs.remove(tabId); return 'ok';
    case 'tabs.select': await activate(tabId); return 'ok';
    case 'navigate': {
      await ensure(tabId);
      if (p.action === 'back') await chrome.tabs.goBack(tabId); else if (p.action === 'forward') await chrome.tabs.goForward(tabId); else if (p.action === 'reload') await chrome.tabs.reload(tabId);
      else { let u = String(p.url || ''); if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u; await chrome.tabs.update(tabId, { url: u }); }
      await new Promise((r) => setTimeout(r, 300)); await waitLoad(tabId); const t = await chrome.tabs.get(tabId); return { title: t.title, url: t.url };
    }
    case 'page.snapshot': await ensure(tabId); return P(tabId, `snap(${JSON.stringify(p.filter === 'all' ? 'all' : 'interactive')}, ${Number(p.maxChars) || 40000})`);
    case 'page.text': await ensure(tabId); return P(tabId, 'text()');
    case 'page.find': await ensure(tabId); return P(tabId, `find(${JSON.stringify(String(p.query || ''))})`);
    case 'input.click': { await ensure(tabId); await activate(tabId); const c = await target(tabId, p); await mouse(tabId, c.x, c.y, p.button || 'left', p.count || 1); return { clicked: c }; }
    case 'input.hover': { await ensure(tabId); const c = await target(tabId, p); await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y }); return 'ok'; }
    case 'input.type': { await ensure(tabId); await activate(tabId); if (p.ref) { const c = await target(tabId, p); await mouse(tabId, c.x, c.y); } await cdp(tabId, 'Input.insertText', { text: String(p.text || '') }); return 'ok'; }
    case 'input.key': { await ensure(tabId); await activate(tabId); for (const k of String(p.keys || '').split(/\s+/).filter(Boolean)) { await pressKey(tabId, k); } return 'ok'; }
    case 'input.scroll': {
      await ensure(tabId); const m = await cdp(tabId, 'Page.getLayoutMetrics'); const vw = m.cssVisualViewport.clientWidth, vh = m.cssVisualViewport.clientHeight;
      let { x = vw / 2, y = vh / 2 } = p; if (p.ref) ({ x, y } = await target(tabId, p)); const a = Number(p.amount) || 5; const d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[p.direction || 'down'];
      await cdp(tabId, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: d[0] * a * 100, deltaY: d[1] * a * 100 }); return 'ok';
    }
    case 'form.input': await ensure(tabId); return P(tabId, `setValue(${JSON.stringify(p.ref)}, ${JSON.stringify(p.value)})`);
    case 'screenshot': {
      await ensure(tabId); await activate(tabId); const params = { format: 'jpeg', quality: 75, fromSurface: true };
      if (p.ref) { const c = await P(tabId, `get(${JSON.stringify(p.ref)}).scrollIntoView({block:'center'}) || (()=>{const b=get(${JSON.stringify(p.ref)}).getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height}})()`); params.clip = { x: c.x, y: c.y, width: c.width, height: c.height, scale: 1 }; }
      const r = await cdp(tabId, 'Page.captureScreenshot', params); return { image: r.data, mime: 'image/jpeg' };
    }
    case 'js': await ensure(tabId); { const v = await evalIn(tabId, `(async () => { ${p.code.includes('return') || /;\s*$/.test(p.code) || p.code.includes('\n') ? p.code : 'return (' + p.code + ')'} })()`); return v === undefined ? 'undefined' : v; }
    case 'console': { await ensure(tabId); let L = logs.get(tabId) || []; if (p.onlyErrors) L = L.filter((x) => /error|warn/i.test(x.level)); if (p.pattern) { const re = new RegExp(p.pattern, 'i'); L = L.filter((x) => re.test(x.text)); } const out = L.slice(-(p.limit || 100)); if (p.clear) logs.set(tabId, []); return out; }
    case 'network': { await ensure(tabId); let N = nets.get(tabId) || []; if (p.urlPattern) N = N.filter((x) => x.url.includes(p.urlPattern)); const out = N.slice(-(p.limit || 100)); if (p.clear) nets.set(tabId, []); return out; }
    case 'window.resize': { const t = await chrome.tabs.get(tabId); await chrome.windows.update(t.windowId, { width: p.width, height: p.height, state: 'normal' }); return 'ok'; }
    case 'file.upload': { await ensure(tabId); const r = await cdp(tabId, 'Runtime.evaluate', { expression: `(${PAGE}).get(${JSON.stringify(p.ref)})` }); await cdp(tabId, 'DOM.enable'); await cdp(tabId, 'DOM.setFileInputFiles', { objectId: r.result.objectId, files: p.paths }); return 'ok'; }
    case 'wait': await new Promise((r) => setTimeout(r, Math.min(Number(p.ms) || 1000, 30000))); return 'ok';
    case 'ping': return 'pong';
    default: throw new Error('Método desconocido: ' + method);
  }
}
