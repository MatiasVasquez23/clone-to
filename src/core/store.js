'use strict';
const fs = require('fs');
const path = require('path');

const DEFAULTS = { version: 1, settings: { theme: 'dark', language: 'auto', autoUpdate: true, confirmDelete: true }, instances: [] };

/** Persistencia JSON atómica (escribe a .tmp y renombra). Si el archivo está corrupto, lo respalda. */
class Store {
  constructor(file) {
    this.file = file;
    this.data = JSON.parse(JSON.stringify(DEFAULTS));
    this.load();
  }
  load() {
    let raw;
    try { raw = fs.readFileSync(this.file, 'utf8'); } catch { return; }
    try {
      const j = JSON.parse(raw);
      this.data = {
        version: 1,
        settings: { ...DEFAULTS.settings, ...(j.settings || {}) },
        instances: Array.isArray(j.instances) ? j.instances : [],
      };
    } catch {
      try { fs.renameSync(this.file, this.file + '.corrupt-' + Date.now()); } catch {}
    }
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
  list() { return this.data.instances; }
  get(id) { return this.data.instances.find((i) => i.id === id) || null; }
  add(inst) { this.data.instances.push(inst); this.save(); return inst; }
  update(id, patch) {
    const i = this.get(id);
    if (!i) return null;
    Object.assign(i, patch);
    this.save();
    return i;
  }
  remove(id) {
    const n = this.data.instances.length;
    this.data.instances = this.data.instances.filter((i) => i.id !== id);
    this.save();
    return this.data.instances.length < n;
  }
  settings() { return this.data.settings; }
  setSettings(p) { Object.assign(this.data.settings, p); this.save(); return this.data.settings; }
}
module.exports = { Store };
