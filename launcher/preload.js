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

  // Vesperal Online: cuenta, amigos y presencia. Los tokens viven solo en el proceso principal.
  online: {
    state: () => inv('online:state'),
    onState: (cb) => on('online:state', cb),
    onEvent: (cb) => on('online:event', cb),
    signIn: (who, password) => inv('online:sign-in', String(who), String(password)),
    signUp: (name, password, email) => inv('online:sign-up', String(name), String(password), String(email || '')),
    nameAvailable: (name) => inv('online:name-available', String(name)),
    setEmail: (email, password) => inv('online:set-email', String(email), String(password)),
    setPassword: (password) => inv('online:set-password', String(password)),
    magicLink: (email) => inv('online:magic-link', String(email)),
    recover: (email) => inv('online:recover', String(email)),
    cancelFlow: () => inv('online:cancel-flow'),
    signOut: () => inv('online:sign-out'),
    checkUsername: (name) => inv('online:check-username', String(name)),
    claimUsername: (name) => inv('online:claim-username', String(name)),
    avatar: (uid, path) => inv('online:avatar', String(uid), path ? String(path) : ''),
    friends: {
      list: () => inv('online:friends'),
      search: (prefix) => inv('online:search', String(prefix)),
      request: (id) => inv('online:friend-request', String(id)),
      respond: (id, accept) => inv('online:friend-respond', String(id), !!accept),
      remove: (id) => inv('online:friend-remove', String(id)),
      profile: (id) => inv('online:profile', String(id)),
      findProfile: (name) => inv('online:find-profile', String(name || '')),
      invite: (id) => inv('online:invite', String(id)),
      join: (roomId) => inv('online:join', String(roomId)),
    },
  },

  editor: {
    show: (bounds) => inv('editor:show', bounds),
    hide: () => inv('editor:hide'),
    reload: () => inv('editor:reload'),
  },
});
