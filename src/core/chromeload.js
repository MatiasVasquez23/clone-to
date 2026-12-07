'use strict';
/** Carga la extensión sin empaquetar en el Chrome del usuario (Windows) manejando su página de extensiones con UI Automation. */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

function run({ folder, workDir, timeoutSec = 45 }) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve({ ok: false, log: 'solo Windows' });
    fs.mkdirSync(workDir, { recursive: true });
    const script = path.join(workDir, 'chromeload.ps1'); const log = path.join(workDir, 'chromeload.log');
    const override = path.join(workDir, 'override-chromeload.ps1');
    try { fs.writeFileSync(script, '﻿' + fs.readFileSync(fs.existsSync(override) ? override : path.join(__dirname, 'chromeload.ps1'), 'utf8').replace(/^﻿/, '')); fs.writeFileSync(log, ''); } catch (e) { return resolve({ ok: false, log: String(e.message || e) }); }
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Folder', folder, '-Log', log, '-TimeoutSec', String(timeoutSec)], { windowsHide: true, timeout: (timeoutSec + 15) * 1000 }, (err, so, se) => {
      let text = ''; try { text = fs.readFileSync(log, 'utf8'); } catch {}
      resolve({ ok: !err, log: (text + (err ? '\nERROR ' + String(se || err.message).slice(0, 500) : '')).trim() });
    });
  });
}
module.exports = { run };
