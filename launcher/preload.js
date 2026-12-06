'use strict';
// Puente seguro entre la ventana del launcher y el proceso principal (contextIsolation activado).
const { contextBridge, ipcRenderer } = require('electron');

function on(channel, cb) {
  const handler = (_e, data) => { try { cb(data); } catch (err) { /* el oyente no debe romper el puente */ } };
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('launcher', {
  getState: () => ipcRenderer.invoke('app:state'),
  checkLatest: () => ipcRenderer.invoke('app:latest'),
  setLang: (lang) => ipcRenderer.invoke('app:set-lang', String(lang)),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', String(url)),

  game: {
    install: () => ipcRenderer.invoke('game:install'),
    cancel: () => ipcRenderer.invoke('game:cancel'),
    play: () => ipcRenderer.invoke('game:play'),
    choosePath: () => ipcRenderer.invoke('game:choose-path'),
    clearPath: () => ipcRenderer.invoke('game:clear-path'),
    openFolder: () => ipcRenderer.invoke('game:open-folder'),
    onProgress: (cb) => on('game:progress', cb),
  },

  mods: {
    list: () => ipcRenderer.invoke('mods:list'),
    install: (fileName, data) => ipcRenderer.invoke('mods:install', String(fileName), data),
    remove: (file) => ipcRenderer.invoke('mods:remove', String(file)),
    openFolder: () => ipcRenderer.invoke('mods:open-folder'),
    onChanged: (cb) => on('mods:changed', cb),
  },

  win: {
    minimize: () => ipcRenderer.invoke('win:minimize'),
    maximize: () => ipcRenderer.invoke('win:maximize'),
    close: () => ipcRenderer.invoke('win:close'),
    onState: (cb) => on('win:state', cb),
  },

  editor: {
    show: (bounds) => ipcRenderer.invoke('editor:show', bounds),
    hide: () => ipcRenderer.invoke('editor:hide'),
    reload: () => ipcRenderer.invoke('editor:reload'),
  },
});
