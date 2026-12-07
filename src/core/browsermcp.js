'use strict';
/**
 * «Control del navegador»: conecta una app de Claude clonada con tu Chrome mediante un servidor MCP propio de Clone To
 * y una extensión propia («Clone To Browser»). No usa ni imita la extensión oficial de Claude.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const EXT_ID = 'bnmgngopknbjblikagjblodnjifoaflh';
const SERVER_NAME = 'clone-to-browser';
const SRC = path.join(__dirname, '..', 'browser');

function copyDir(from, to) { fs.mkdirSync(to, { recursive: true }); for (const e of fs.readdirSync(from, { withFileTypes: true })) { const a = path.join(from, e.name), b = path.join(to, e.name); e.isDirectory() ? copyDir(a, b) : fs.writeFileSync(b, fs.readFileSync(a)); } }

/** Deja listos el servidor y la extensión en la carpeta de datos de Clone To. Devuelve rutas y token. */
function prepare(userData) {
  const base = path.join(userData, 'browser'); fs.mkdirSync(base, { recursive: true });
  const tokenFile = path.join(base, 'token');
  let token = ''; try { token = fs.readFileSync(tokenFile, 'utf8').trim(); } catch {}
  if (!/^[0-9a-f]{48}$/.test(token)) { token = crypto.randomBytes(24).toString('hex'); fs.writeFileSync(tokenFile, token); }
  const serverDir = path.join(base, 'server'); fs.mkdirSync(serverDir, { recursive: true });
  for (const f of ['mcp-server.js', 'ws-lite.js']) fs.writeFileSync(path.join(serverDir, f), fs.readFileSync(path.join(SRC, f)));
  const extDir = path.join(base, 'extension');
  copyDir(path.join(SRC, 'extension'), extDir);
  fs.writeFileSync(path.join(extDir, 'config.json'), JSON.stringify({ token }));
  return { base, serverPath: path.join(serverDir, 'mcp-server.js'), extDir, token, extId: EXT_ID };
}

function readJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch { return null; } }

/** Añade (o quita) el servidor MCP en el claude_desktop_config.json de la app clonada, sin tocar el resto. */
function setRegistered(profileDir, on, info, nodeCmd) {
  const file = path.join(profileDir, 'claude_desktop_config.json');
  let cfg = readJson(file); if (cfg === null) { if (fs.existsSync(file)) throw new Error('No se pudo leer ' + file); cfg = {}; }
  if (fs.existsSync(file) && !fs.existsSync(file + '.antes-de-clone-to')) fs.copyFileSync(file, file + '.antes-de-clone-to');
  cfg.mcpServers = cfg.mcpServers && typeof cfg.mcpServers === 'object' ? cfg.mcpServers : {};
  if (on) cfg.mcpServers[SERVER_NAME] = { command: nodeCmd, args: [info.serverPath], env: { ELECTRON_RUN_AS_NODE: '1', CT_TOKEN: info.token, CT_EXT_ID: info.extId } };
  else delete cfg.mcpServers[SERVER_NAME];
  if (!Object.keys(cfg.mcpServers).length) delete cfg.mcpServers;
  fs.mkdirSync(profileDir, { recursive: true });
  const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2)); fs.renameSync(tmp, file);
  return file;
}
function isRegistered(profileDir) { const c = readJson(path.join(profileDir, 'claude_desktop_config.json')); return !!(c && c.mcpServers && c.mcpServers[SERVER_NAME]); }

module.exports = { EXT_ID, SERVER_NAME, prepare, setRegistered, isRegistered };
