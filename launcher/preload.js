'use strict';
// Puente seguro entre la ventana del launcher y el proceso principal (contextIsolation activado).
const { contextBridge, ipcRenderer } = require('electron');

function on(channel, cb) {
  const handler = (_e, data) => { try { cb(data); } catch (err) { /* el oyente no debe romper el puente */ } };
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}
const inv = (ch, ...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('launcher', {
  getState: () => inv('app:state'),
  setLang: (lang) => inv('app:set-lang', String(lang)),
  setPref: (key, value) => inv('app:set-pref', String(key), value === null ? null : String(value)),
  chooseLibraryDir: () => inv('app:choose-library-dir'),
  resetLibraryDir: () => inv('app:reset-library-dir'),
  openExternal: (url) => inv('app:open-external', String(url)),
  releasesCached: (id) => inv('app:releases-cached', String(id)),
  releases: (id, force) => inv('app:releases', String(id), !!force),

  queue: {
    add: (id) => inv('queue:add', String(id)),
    cancel: (jobId) => inv('queue:cancel', String(jobId)),
    retry: (jobId) => inv('queue:retry', String(jobId)),
    clear: () => inv('queue:clear'),
    onUpdate: (cb) => on('queue:update', cb),
  },

  game: {
    play: (id) => inv('game:play', String(id)),
    choosePath: (id) => inv('game:choose-path', String(id)),
    clearPath: (id) => inv('game:clear-path', String(id)),
    openFolder: (id) => inv('game:open-folder', String(id)),
    chooseInstallDir: (id) => inv('game:choose-install-dir', String(id)),
    resetInstallDir: (id) => inv('game:reset-install-dir', String(id)),
    verify: (id) => inv('game:verify', String(id)),
    uninstall: (id) => inv('game:uninstall', String(id)),
  },

  mods: {
    list: (id) => inv('mods:list-for', String(id)),
    install: (id, fileName, data) => inv('mods:install-for', String(id), String(fileName), data),
    remove: (id, file) => inv('mods:remove-for', String(id), String(file)),
    openFolder: (id) => inv('mods:open-folder-for', String(id)),
    media: (id, file) => inv('mods:media-for', String(id), String(file)),
    onChanged: (cb) => on('mods:changed', cb),
  },

  updater: {
    state: () => inv('updater:state'),
    check: () => inv('updater:check'),
    install: () => inv('updater:install'),
    openDownload: () => inv('updater:open-download'),
    onState: (cb) => on('updater:state', cb),
  },

  win: {
    minimize: () => inv('win:minimize'),
    maximize: () => inv('win:maximize'),
    close: () => inv('win:close'),
    onState: (cb) => on('win:state', cb),
  },

  editor: {
    show: (bounds) => inv('editor:show', bounds),
    hide: () => inv('editor:hide'),
    reload: () => inv('editor:reload'),
  },
});
