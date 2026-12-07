'use strict';
// Se ejecuta como proceso aparte (ELECTRON_RUN_AS_NODE) para no bloquear la ventana mientras se copia el .app.
const { cloneBundle } = require('./macclone');
try {
  const o = JSON.parse(process.argv[2]);
  if (o.iconPngB64) o.iconPng = Buffer.from(o.iconPngB64, 'base64');
  const dest = cloneBundle(o);
  process.stdout.write(JSON.stringify({ ok: true, dest }));
} catch (e) {
  process.stdout.write(JSON.stringify({ ok: false, error: String(e && e.message || e) }));
  process.exitCode = 1;
}
