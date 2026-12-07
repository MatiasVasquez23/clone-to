'use strict';
/**
 * Servidor MCP (stdio) de Clone To Browser.
 * Tu app de Claude lo inicia; él abre un WebSocket local (127.0.0.1) al que se conecta la extensión «Clone To Browser» de tu Chrome.
 * Variables: CT_TOKEN (secreto compartido con la extensión), CT_EXT_ID (ID de la extensión, se exige en el Origin), CT_PORT_BASE (por defecto 47821).
 */
const { createServer } = require('./ws-lite');
const TOKEN = process.env.CT_TOKEN || '';
const EXT_ID = process.env.CT_EXT_ID || '';
const BASE = Number(process.env.CT_PORT_BASE) || 47821;
const TIMEOUT = 60000;

// ---------- enlace con la extensión ----------
const peers = new Set(); let nextId = 1; const pending = new Map();
function verify(req) {
  try {
    const u = new URL(req.url, 'http://x'); if (TOKEN && u.searchParams.get('t') !== TOKEN) return false;
    const o = req.headers.origin || ''; if (EXT_ID && o !== `chrome-extension://${EXT_ID}`) return false;
    return true;
  } catch { return false; }
}
function listen(i = 0) {
  if (i >= 20) { process.stderr.write('Clone To Browser: no hay puertos libres\n'); return; }
  const srv = createServer({ verify, onConnection(conn) {
    const peer = { conn, version: '' }; peers.add(peer);
    conn.onMessage = (m) => { let j; try { j = JSON.parse(m); } catch { return; } if (j.type === 'hello') { peer.version = j.version; return; } const p = pending.get(j.id); if (p) { pending.delete(j.id); clearTimeout(p.t); j.error ? p.rej(new Error(j.error)) : p.res(j.result); } };
    conn.onClose = () => peers.delete(peer);
  } });
  srv.once('error', () => listen(i + 1));
  srv.listen(BASE + i, '127.0.0.1', () => process.stderr.write(`Clone To Browser: escuchando en 127.0.0.1:${BASE + i}\n`));
}
function call(method, params) {
  const peer = [...peers].pop();
  if (!peer) return Promise.reject(new Error('La extensión «Clone To Browser» no está conectada. Abre Chrome (con la extensión cargada) y vuelve a intentarlo en unos segundos.'));
  const id = nextId++;
  return new Promise((res, rej) => { const t = setTimeout(() => { pending.delete(id); rej(new Error('La extensión no respondió a tiempo (' + method + ').')); }, TIMEOUT); pending.set(id, { res, rej, t }); peer.conn.send(JSON.stringify({ id, method, params })); });
}

// ---------- herramientas ----------
const num = { type: 'number' }; const str = { type: 'string' };
const T = (name, description, properties, required, run) => ({ name, description, inputSchema: { type: 'object', properties, required: required || [] }, run });
const tab = { tabId: { ...num, description: 'ID de la pestaña (usa browser_tabs para verlas)' } };
const asText = (v) => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 1) }] });
const TOOLS = [
  T('browser_tabs', 'Lista las pestañas abiertas de Chrome (id, título, URL, cuál está activa).', {}, [], async () => asText(await call('tabs.list'))),
  T('browser_tab_create', 'Abre una pestaña nueva (opcionalmente con una URL).', { url: str }, [], async (a) => asText(await call('tabs.create', a))),
  T('browser_tab_close', 'Cierra una pestaña.', tab, ['tabId'], async (a) => asText(await call('tabs.close', a))),
  T('browser_tab_select', 'Trae una pestaña al frente.', tab, ['tabId'], async (a) => asText(await call('tabs.select', a))),
  T('browser_navigate', 'Navega una pestaña a una URL, o atrás/adelante/recargar (action: back|forward|reload).', { ...tab, url: str, action: { type: 'string', enum: ['back', 'forward', 'reload'] } }, ['tabId'], async (a) => asText(await call('navigate', a))),
  T('browser_read_page', 'Lee la estructura de la página con referencias (ref_N) para usar en clic/escritura. filter: "interactive" (por defecto) o "all".', { ...tab, filter: { type: 'string', enum: ['interactive', 'all'] }, maxChars: num }, ['tabId'], async (a) => { const r = await call('page.snapshot', a); return asText(`${r.title}\n${r.url}\nviewport ${r.viewport} · scroll ${r.scrollY}/${r.scrollHeight}\n\n${r.tree}`); }),
  T('browser_get_text', 'Devuelve el texto visible de la página (artículo/principal).', tab, ['tabId'], async (a) => asText(await call('page.text', a))),
  T('browser_find', 'Busca elementos por texto o nombre y devuelve sus referencias.', { ...tab, query: str }, ['tabId', 'query'], async (a) => asText(await call('page.find', a))),
  T('browser_click', 'Hace clic en un elemento (ref) o en coordenadas (x,y). button: left|right|middle, count: 1|2.', { ...tab, ref: str, x: num, y: num, button: str, count: num }, ['tabId'], async (a) => asText(await call('input.click', a))),
  T('browser_hover', 'Mueve el ratón sobre un elemento o coordenadas.', { ...tab, ref: str, x: num, y: num }, ['tabId'], async (a) => asText(await call('input.hover', a))),
  T('browser_type', 'Escribe texto en el elemento enfocado (o primero hace clic en ref).', { ...tab, text: str, ref: str }, ['tabId', 'text'], async (a) => asText(await call('input.type', a))),
  T('browser_key', 'Pulsa teclas separadas por espacio, p. ej. "Enter", "Control+a", "Tab Tab".', { ...tab, keys: str }, ['tabId', 'keys'], async (a) => asText(await call('input.key', a))),
  T('browser_scroll', 'Desplaza la página: direction up|down|left|right, amount en pasos (100px).', { ...tab, direction: str, amount: num, ref: str, x: num, y: num }, ['tabId'], async (a) => asText(await call('input.scroll', a))),
  T('browser_form_input', 'Rellena un campo, lista o casilla por referencia.', { ...tab, ref: str, value: { description: 'texto, opción o true/false' } }, ['tabId', 'ref', 'value'], async (a) => asText(await call('form.input', a))),
  T('browser_screenshot', 'Captura de pantalla de la pestaña (o de un elemento con ref).', { ...tab, ref: str }, ['tabId'], async (a) => { const r = await call('screenshot', a); return { content: [{ type: 'image', data: r.image, mimeType: r.mime }] }; }),
  T('browser_javascript', 'Ejecuta JavaScript en la página y devuelve el resultado.', { ...tab, code: str }, ['tabId', 'code'], async (a) => asText(await call('js', a))),
  T('browser_console', 'Mensajes de la consola de la pestaña (desde que se conectó). onlyErrors, pattern, limit, clear.', { ...tab, onlyErrors: { type: 'boolean' }, pattern: str, limit: num, clear: { type: 'boolean' } }, ['tabId'], async (a) => asText(await call('console', a))),
  T('browser_network', 'Peticiones de red de la pestaña (desde que se conectó). urlPattern, limit, clear.', { ...tab, urlPattern: str, limit: num, clear: { type: 'boolean' } }, ['tabId'], async (a) => asText(await call('network', a))),
  T('browser_resize_window', 'Cambia el tamaño de la ventana.', { ...tab, width: num, height: num }, ['tabId', 'width', 'height'], async (a) => asText(await call('window.resize', a))),
  T('browser_file_upload', 'Sube archivos locales a un <input type=file> (rutas absolutas del equipo).', { ...tab, ref: str, paths: { type: 'array', items: str } }, ['tabId', 'ref', 'paths'], async (a) => asText(await call('file.upload', a))),
  T('browser_wait', 'Espera unos milisegundos (máx. 30000).', { ms: num }, [], async (a) => asText(await call('wait', a))),
];

// ---------- MCP (JSON-RPC por stdio) ----------
const send = (o) => process.stdout.write(JSON.stringify(o) + '\n');
async function onRequest(m) {
  const { id, method, params } = m;
  try {
    if (method === 'initialize') return send({ jsonrpc: '2.0', id, result: { protocolVersion: (params && params.protocolVersion) || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'clone-to-browser', version: '1.0.0' } } });
    if (method === 'ping') return send({ jsonrpc: '2.0', id, result: {} });
    if (method === 'tools/list') return send({ jsonrpc: '2.0', id, result: { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) } });
    if (method === 'tools/call') {
      const t = TOOLS.find((x) => x.name === params.name); if (!t) return send({ jsonrpc: '2.0', id, error: { code: -32602, message: 'Herramienta desconocida: ' + params.name } });
      try { return send({ jsonrpc: '2.0', id, result: await t.run(params.arguments || {}) }); }
      catch (e) { return send({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: String(e.message || e) }] } }); }
    }
    if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Método no soportado: ' + method } });
  } catch (e) { if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32603, message: String(e.message || e) } }); }
}
let acc = '';
process.stdin.on('data', (d) => { acc += d; let i; while ((i = acc.indexOf('\n')) >= 0) { const line = acc.slice(0, i).trim(); acc = acc.slice(i + 1); if (line) { try { onRequest(JSON.parse(line)); } catch {} } } });
process.stdin.on('end', () => process.exit(0));
listen();
