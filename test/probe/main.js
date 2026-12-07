// App Electron mínima que imita a Claude/Slack: bloqueo de instancia única + sesión (localStorage) propia.
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const out = process.env.PROBE_OUT;
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(async () => {
  const w = new BrowserWindow({ width: 300, height: 200, show: true, webPreferences: { contextIsolation: true } });
  await w.loadFile(path.join(__dirname, 'index.html'));
  await w.webContents.executeJavaScript(`localStorage.setItem('who', ${JSON.stringify(path.basename(app.getPath('userData')))})`);
  const info = { pid: process.pid, userData: app.getPath('userData'), argv: process.argv.slice(1), who: await w.webContents.executeJavaScript("localStorage.getItem('who')"), home: process.env.HOME };
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `probe-${process.pid}.json`), JSON.stringify(info));
});
