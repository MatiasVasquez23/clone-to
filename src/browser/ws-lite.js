'use strict';
/** Servidor WebSocket mínimo (RFC 6455) sin dependencias: solo texto, para el enlace local con la extensión. */
const http = require('http');
const crypto = require('crypto');
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function frame(opcode, payload) {
  const len = payload.length; let head;
  if (len < 126) head = Buffer.from([0x80 | opcode, len]);
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | opcode; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  return Buffer.concat([head, payload]);
}

class Conn {
  constructor(socket) {
    this.socket = socket; this.buf = Buffer.alloc(0); this.parts = []; this.closed = false; this.onMessage = null; this.onClose = null;
    socket.on('data', (d) => { this.buf = Buffer.concat([this.buf, d]); this._parse(); });
    const end = () => { if (!this.closed) { this.closed = true; this.onClose && this.onClose(); } };
    socket.on('close', end); socket.on('error', end);
  }
  send(text) { if (!this.closed) this.socket.write(frame(1, Buffer.from(String(text)))); }
  close() { try { this.socket.write(frame(8, Buffer.alloc(0))); this.socket.end(); } catch {} }
  _parse() {
    for (;;) {
      const b = this.buf; if (b.length < 2) return;
      const fin = !!(b[0] & 0x80); const op = b[0] & 0x0f; const masked = !!(b[1] & 0x80); let len = b[1] & 0x7f; let off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
      if (len > 64 * 1024 * 1024) { this.close(); return; }
      const need = off + (masked ? 4 : 0) + len; if (b.length < need) return;
      let payload = b.subarray(off + (masked ? 4 : 0), need);
      if (masked) { const m = b.subarray(off, off + 4); payload = Buffer.from(payload); for (let i = 0; i < payload.length; i++) payload[i] ^= m[i % 4]; }
      this.buf = b.subarray(need);
      if (op === 8) { this.close(); return; }
      if (op === 9) { this.socket.write(frame(10, payload)); continue; }
      if (op === 10) continue;
      this.parts.push(payload);
      if (fin) { const msg = Buffer.concat(this.parts).toString('utf8'); this.parts = []; try { this.onMessage && this.onMessage(msg); } catch {} }
    }
  }
}

/** verify(req) -> boolean decide si se acepta la conexión (se usa para Origin y token). */
function createServer({ verify, onConnection }) {
  const server = http.createServer((req, res) => { res.writeHead(404); res.end(); });
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    if (!key || !verify(req)) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
    const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    onConnection(new Conn(socket));
  });
  return server;
}
module.exports = { createServer };
