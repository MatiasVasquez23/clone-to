'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('cloneto', {
  info: call('app:info'),
  discover: call('apps:discover'),
  appIcon: call('apps:icon'),
  logPath: call('log:path'),
  browseApp: call('apps:browse'),
  pickLogo: call('logo:pick'),
  list: call('inst:list'),
  create: call('inst:create'),
  update: call('inst:update'),
  remove: call('inst:remove'),
  duplicate: call('inst:duplicate'),
  launch: call('inst:launch'),
  openData: call('inst:openData'),
  shortcut: call('inst:shortcut'),
  reveal: call('inst:reveal'),
  i18n: call('i18n:get'),
  settings: call('settings:get'),
  setSettings: call('settings:set'),
  openExternal: call('open:external'),
  onStatus: (fn) => ipcRenderer.on('inst:status', (_e, d) => fn(d)),
});
