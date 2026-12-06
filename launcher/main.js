'use strict';
// Vesperal Launcher: proceso principal de Electron.
const { app, BrowserWindow, WebContentsView, ipcMain, dialog, shell, net, Menu, session, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Settings, Cache } = require('./lib/settings');
const paths = require('./lib/paths');
const mods = require('./lib/mods');
const game = require('./lib/game');
const { loadGames } = require('./lib/games');
const { DownloadQueue } = require('./lib/queue');
const { createUpdater, isAllowedUrl } = require('./lib/updater');
const onlineConfig = require('./lib/online-config');
const { createSupa } = require('./lib/supa');
const { createAuth } = require('./lib/auth');
const { createOnline } = require('./lib/online');

const EDITOR_PARTITION = 'persist:vesperal-editor';
const RELEASES_TTL_MS = 10 * 60 * 1000;
let win = null;
let editorView = null;
let editorShown = false;
let settings = null;
let cache = null;
let queue = null;
let updater = null;
let auth = null;          // sesion de Vesperal Online (lib/auth.js)
let online = null;        // cuenta, amigos y presencia (lib/online.js)
let GAMES = [];            // biblioteca (games.json, ya validada)
const BY_ID = new Map();

// ------------------------------------------------------------------ utilidades
function fetchFn(url, init) { return net.fetch(url, init); }

function openExternalSafe(url) {
  try {
    const u = new URL(String(url));
    if (u.protocol === 'https:') { shell.openExternal(u.toString()); return true; }
  } catch (e) { /* url no valida */ }
  return false;
}

function send(ch, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(ch, payload);
}

// Juego de la biblioteca por id (lanza si no existe: los ids vienen del renderer y no se fian).
function gameOf(id) {
  const def = typeof id === 'string' ? BY_ID.get(id) : null;
  if (!def) { const e = new Error('unknown_game'); e.code = 'unknown_game'; throw e; }
  return def;
}
// Juego con el que habla el editor de mods (el primero que lo declara y admite mods).
function editorGame() { return GAMES.find((g) => g.editor && g.mods) || null; }

// ---- carpetas
function libraryRoot() { return settings.get('libraryDir') || path.join(app.getPath('userData'), 'games'); }
function defaultBaseDir(def) {
  // instalaciones de versiones anteriores del launcher (<datos>/game): se siguen usando mientras existan
  if (def.legacyDirName) {
    const legacy = path.join(app.getPath('userData'), def.legacyDirName);
    if (fs.existsSync(legacy)) return legacy;
  }
  return path.join(libraryRoot(), def.folder);
}
function baseDirOf(def) { return settings.getGame(def.id).installDir || defaultBaseDir(def); }
function saveDirsOf(def) { return def.saveIdentity ? paths.saveDirs(def.saveIdentity) : null; }
function modsDirsOf(def) { const d = saveDirsOf(def); return d ? [d.mergedMods, d.loveMods] : []; }
// donde se instalan los mods: carpeta fusionada, salvo que solo exista la de LOVE/
function modsTargetDirOf(def) {
  const d = saveDirsOf(def);
  if (!d) return null;
  return fs.existsSync(d.merged) || !fs.existsSync(d.love) ? d.mergedMods : d.loveMods;
}

function resolveOf(def) {
  return game.resolveGame(def, {
    gs: settings.getGame(def.id), baseDir: baseDirOf(def), platform: process.platform,
    env: process.env, home: os.homedir(), saveDirs: saveDirsOf(def),
  });
}

// Carpeta con el editor empaquetado (recursos del instalador) o, en desarrollo, launcher/editor o tools/editor.
function editorIndex() {
  const cands = [];
  if (app.isPackaged) cands.push(path.join(process.resourcesPath, 'editor', 'index.html'));
  cands.push(path.join(__dirname, 'editor', 'index.html'));
  cands.push(path.join(__dirname, '..', 'tools', 'editor', 'index.html'));
  return cands.find((p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }) || null;
}

function gameState(def) {
  if (def.runs) { // sin instalacion propia: el estado es el del juego base
    const base = BY_ID.get(def.runs);
    if (base) return Object.assign(gameState(base), { id: def.id });
  }
  const gs = settings.getGame(def.id);
  const asset = game.assetFor(def, process.platform, process.arch);
  const base = baseDirOf(def);
  const out = {
    id: def.id,
    assetName: asset,
    supported: !!asset,
    queued: queue ? queue.busy(def.id) : false,
    modsDir: def.mods ? modsTargetDirOf(def) : null,
  };
  if (def.status !== 'available') return Object.assign(out, { source: null, exe: null, version: null, customMissing: false, customPath: null, running: false, installDir: null, defaultDir: null, customDir: false });
  const g = resolveOf(def);
  return Object.assign(out, {
    source: g.source, exe: g.exe, version: g.version, customMissing: g.customMissing,
    customPath: gs.customPath, running: game.isRunning(def.id),
    installDir: base, defaultDir: defaultBaseDir(def), customDir: !!gs.installDir,
  });
}

function buildState() {
  return {
    launcherVersion: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    lang: settings.get('lang'),
    prefs: {
      closeOnPlay: settings.get('closeOnPlay'),
      channel: settings.get('channel'),
      libraryDir: settings.get('libraryDir'),
      defaultLibraryDir: path.join(app.getPath('userData'), 'games'),
      lastGame: settings.get('lastGame'),
    },
    games: GAMES.map((def) => Object.assign({}, def, { state: gameState(def) })),
    queue: queue.snapshot(),
    updater: updater ? updater.state() : { mode: 'off', phase: 'idle' },
    editorAvailable: !!editorIndex(),
    editorGameId: editorGame() ? editorGame().id : null,
  };
}

// ------------------------------------------------------------------ cola de descargas
async function runInstall(job, report, signal) {
  const def = gameOf(job.gameId);
  const assetName = game.assetFor(def, process.platform, process.arch);
  if (!assetName) throw new game.GameError('unsupported');
  report({ phase: 'check' });
  const channel = settings.get('channel');
  const r = await game.fetchReleases(fetchFn, def, channel);
  let release;
  if (r.ok) { cache.set(def.id, r.releases); release = r.latest; }
  else {
    const c = cache.get(def.id);
    release = c ? game.pickLatest(c.releases, channel) : null;
    if (!release) throw new game.GameError(r.code || 'network');
  }
  const asset = release.assets.find((a) => a.name === assetName);
  if (!asset) throw new game.GameError('noasset');
  const res = await game.installManaged({
    def, fetchFn, baseDir: baseDirOf(def), platform: process.platform, release, asset, signal, report,
  });
  // quien instala la copia del launcher quiere usarla: se deja la ruta elegida a mano
  settings.setGame(def.id, { installed: { version: res.version, asset: assetName, at: new Date().toISOString() }, customPath: null });
  return { version: res.version };
}

// ------------------------------------------------------------------ IPC
function isMain(e) { return !!win && !win.isDestroyed() && e.sender === win.webContents; }
function isEditor(e) { return !!editorView && !editorView.webContents.isDestroyed() && e.sender === editorView.webContents; }
function handleMain(ch, fn) {
  ipcMain.handle(ch, (e, ...a) => { if (!isMain(e)) throw new Error('forbidden'); return fn(e, ...a); });
}
function handleAny(ch, fn) {
  ipcMain.handle(ch, (e, ...a) => { if (!isMain(e) && !isEditor(e)) throw new Error('forbidden'); return fn(e, ...a); });
}
// Igual que handleMain pero devolviendo {ok:false, code} si el id del juego no existe.
// Un juego con "runs" (Vesperal Online) no tiene instalacion propia: salvo que se pida lo contrario (keepRuns, game:play),
// todo lo que se le pide (instalar, verificar, novedades...) se aplica al juego base.
function handleGame(ch, fn, opts) {
  handleMain(ch, async (e, id, ...a) => {
    let def;
    try { def = gameOf(id); } catch (err) { return { ok: false, code: 'unknown_game' }; }
    if (def.runs && !(opts && opts.keepRuns)) def = BY_ID.get(def.runs) || def;
    return fn(def, e, ...a);
  });
}

function afterLaunch() {
  const mode = settings.get('closeOnPlay');
  if (mode === 'minimize') { if (win && !win.isDestroyed()) win.minimize(); }
  else if (mode === 'close') {
    // con descargas en curso no se cierra: se minimiza para no cortarlas
    if (queue.snapshot().some((j) => j.status === 'active' || j.status === 'queued')) { if (win) win.minimize(); return; }
    // en Linux se espera un poco: si el AppImage del juego falla por FUSE, el reintento lo hace este proceso.
    // Antes se espera (hasta 15 s) a que el juego lea su archivo de sesion de Vesperal Online.
    (online ? online.waitHandoff(15000) : Promise.resolve()).then(() => setTimeout(() => app.quit(), process.platform === 'linux' ? 6000 : 1200));
  }
}

function registerIpc() {
  handleMain('app:state', () => buildState());

  handleMain('app:set-lang', (e, lang) => {
    if (lang === 'es' || lang === 'en') settings.set('lang', lang);
    return settings.get('lang');
  });
  handleMain('app:set-pref', (e, key, value) => {
    if (key === 'closeOnPlay' || key === 'channel') {
      settings.set(key, value);
      if (key === 'channel' && updater) updater.check(false);
    } else if (key === 'lastGame') {
      if (value === null || BY_ID.has(value)) settings.set('lastGame', value);
    }
    return true;
  });
  handleMain('app:choose-library-dir', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Vesperal', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths.length) return { ok: false, code: 'cancelled' };
    const p = r.filePaths[0];
    if (!path.isAbsolute(p) || path.parse(p).root === p) return { ok: false, code: 'badpath' };
    pinInstalledGames(); // las copias ya instaladas no se pierden al cambiar la carpeta por defecto
    settings.set('libraryDir', p);
    return { ok: true };
  });
  handleMain('app:reset-library-dir', () => { pinInstalledGames(); settings.set('libraryDir', null); return true; });
  handleMain('app:open-external', (e, url) => { openExternalSafe(url); return true; });

  // ---- novedades (releases de GitHub) de cada juego
  handleGame('app:releases-cached', (def) => {
    const c = cache.get(def.id);
    if (!c) return { ok: false, code: 'nocache' };
    return { ok: true, cached: true, at: c.at, releases: c.releases, latest: game.pickLatest(c.releases, settings.get('channel')) };
  });
  handleGame('app:releases', async (def, e, force) => {
    if (!def.repo) return { ok: false, code: 'norelease' };
    const channel = settings.get('channel');
    const c = cache.get(def.id);
    if (!force && c && Date.now() - c.at < RELEASES_TTL_MS) {
      return { ok: true, cached: true, at: c.at, releases: c.releases, latest: game.pickLatest(c.releases, channel) };
    }
    const r = await game.fetchReleases(fetchFn, def, channel);
    if (r.ok) { cache.set(def.id, r.releases); return { ok: true, at: Date.now(), releases: r.releases, latest: r.latest }; }
    return { ok: false, code: r.code, cached: c ? { at: c.at, releases: c.releases, latest: game.pickLatest(c.releases, channel) } : null };
  });

  // ---- cola de descargas
  handleGame('queue:add', (def) => {
    if (def.status !== 'available' || !game.assetFor(def, process.platform, process.arch)) return { ok: false, code: 'unsupported' };
    if (game.isRunning(def.id)) return { ok: false, code: 'running' };
    const r = queue.add(def.id);
    return { ok: true, id: r.job.id };
  });
  handleMain('queue:cancel', (e, id) => queue.cancel(String(id)));
  handleMain('queue:retry', (e, id) => queue.retry(String(id)));
  handleMain('queue:clear', () => { queue.clearFinished(); return true; });

  // ---- juego
  handleGame('game:play', async (card) => {
    if (card.status !== 'available') return { ok: false, code: 'unsupported' };
    // una ficha con "runs" lanza el juego base (su ejecutable y su proceso) con la variable de arranque de la ficha
    const def = card.runs ? BY_ID.get(card.runs) : card;
    if (!def) return { ok: false, code: 'unsupported' };
    const g = resolveOf(def);
    if (!g.exe) return { ok: false, code: 'notinstalled' };
    // con sesion de Vesperal Online, el juego recibe su archivo temporal (VESPERAL_SESSION_FILE); sin sesion, todo igual que antes
    const wasRunning = game.isRunning(def.id);
    let extraEnv = null;
    if (online && !wasRunning) { try { extraEnv = await online.prepareLaunch(def); } catch (e) { extraEnv = null; } }
    if (card.runs && card.start) extraEnv = Object.assign({}, extraEnv, { VESPERAL_START: card.start });
    // la presencia depende de la ficha desde la que se abrio (se fija antes: el aviso de "juego abierto" llega durante el lanzamiento)
    const prevCard = launchedAs;
    if (!wasRunning) launchedAs = card;
    const r = await game.launch(def.id, g.exe, process.platform, extraEnv);
    if (!wasRunning && (!r || !r.ok)) launchedAs = prevCard;
    if (online && (!r || !r.ok || r.already)) online.abortLaunch();
    if (r && r.ok) afterLaunch();
    return r;
  }, { keepRuns: true });

  handleGame('game:choose-path', async (def) => {
    if (def.status !== 'available') return { ok: false, code: 'unsupported' };
    const p = process.platform;
    const exe = def.exe[p] || 'game';
    const opts = { title: def.name, properties: p === 'darwin' ? ['openFile', 'openDirectory'] : ['openFile'] };
    if (p === 'win32') opts.filters = [{ name: exe, extensions: ['exe'] }];
    if (p === 'darwin') opts.filters = [{ name: exe, extensions: ['app'] }];
    const r = await dialog.showOpenDialog(win, opts);
    if (r.canceled || !r.filePaths.length) return { ok: false, code: 'cancelled' };
    const err = game.checkGamePath(r.filePaths[0], p);
    if (err) return { ok: false, code: err };
    settings.setGame(def.id, { customPath: r.filePaths[0] });
    return { ok: true };
  });
  handleGame('game:clear-path', (def) => { settings.setGame(def.id, { customPath: null }); return { ok: true }; });

  handleGame('game:open-folder', (def) => {
    const g = resolveOf(def);
    if (!g.exe) return { ok: false };
    shell.showItemInFolder(g.exe);
    return { ok: true };
  });

  // carpeta de instalacion propia de este juego (solo si no hay copia del launcher: no se mueven archivos)
  handleGame('game:choose-install-dir', async (def) => {
    if (def.status !== 'available') return { ok: false, code: 'unsupported' };
    if (resolveOf(def).source === 'managed') return { ok: false, code: 'installed' };
    if (queue.busy(def.id)) return { ok: false, code: 'busy' };
    const r = await dialog.showOpenDialog(win, { title: def.name, properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths.length) return { ok: false, code: 'cancelled' };
    const p = r.filePaths[0];
    if (!path.isAbsolute(p) || path.parse(p).root === p || p === os.homedir()) return { ok: false, code: 'badpath' };
    // siempre dentro de una subcarpeta propia: el launcher solo toca lo que instala
    const target = path.basename(p) === def.folder ? p : path.join(p, def.folder);
    settings.setGame(def.id, { installDir: target });
    return { ok: true, dir: target };
  });
  handleGame('game:reset-install-dir', (def) => {
    if (resolveOf(def).source === 'managed') return { ok: false, code: 'installed' };
    settings.setGame(def.id, { installDir: null });
    return { ok: true };
  });

  handleGame('game:verify', async (def) => {
    if (def.status !== 'available') return { ok: false, code: 'unsupported' };
    if (queue.busy(def.id)) return { ok: false, code: 'busy' };
    const g = resolveOf(def);
    if (g.source !== 'managed') return { ok: false, code: 'notmanaged' };
    return game.verifyManaged(def, baseDirOf(def), process.platform, g.version);
  });

  handleGame('game:uninstall', (def) => {
    if (def.status !== 'available') return { ok: false, code: 'unsupported' };
    if (queue.busy(def.id)) return { ok: false, code: 'busy' };
    if (resolveOf(def).source !== 'managed') return { ok: false, code: 'notmanaged' };
    const r = game.uninstallManaged(def, baseDirOf(def), process.platform);
    if (r.ok) settings.setGame(def.id, { installed: null });
    return r;
  });

  // ---- mods (ventana del launcher, por juego)
  handleGame('mods:list-for', (def) => (def.mods ? mods.listMods(modsDirsOf(def)) : []));
  handleGame('mods:open-folder-for', async (def) => {
    const dir = def.mods ? modsTargetDirOf(def) : null;
    if (!dir) return { ok: false };
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { return { ok: false }; }
    const err = await shell.openPath(dir);
    return { ok: !err, dir };
  });
  handleGame('mods:media-for', (def, e, file) => (def.mods ? mods.readMedia(modsDirsOf(def), file) : { ok: false, code: 'not_found' }));
  handleGame('mods:install-for', (def, e, fileName, data) => {
    if (!def.mods) return { ok: false, code: 'unsupported' };
    const r = mods.installMod(modsTargetDirOf(def), fileName, data, modsDirsOf(def));
    if (r.ok) send('mods:changed', { gameId: def.id, file: r.file });
    return r;
  });
  handleGame('mods:remove-for', (def, e, name) => {
    if (!def.mods) return { ok: false, code: 'unsupported' };
    const r = mods.removeMod(modsDirsOf(def), name, true);
    if (r.ok) send('mods:changed', { gameId: def.id, file: name });
    return r;
  });

  // ---- mods (contrato con la web de diseno: window.vesperal; siempre el juego del editor)
  handleAny('mods:install', (e, fileName, data) => {
    const def = editorGame();
    if (!def) return { ok: false, code: 'unsupported' };
    const r = mods.installMod(modsTargetDirOf(def), fileName, data, modsDirsOf(def));
    if (r.ok) send('mods:changed', { gameId: def.id, file: r.file });
    return r;
  });
  handleAny('mods:remove', (e, name) => {
    const def = editorGame();
    if (!def) return { ok: false, code: 'unsupported' };
    const r = mods.removeMod(modsDirsOf(def), name, isMain(e));
    if (r.ok) send('mods:changed', { gameId: def.id, file: name });
    return r;
  });
  handleAny('web:list', () => { const def = editorGame(); return def ? mods.listForWeb(modsDirsOf(def)) : []; });

  // ---- autoactualizacion del launcher
  handleMain('updater:state', () => updater.state());
  handleMain('updater:check', async () => { await updater.check(true); return updater.state(); });
  handleMain('updater:install', () => updater.install());
  handleMain('updater:open-download', () => {
    const st = updater.state();
    if (st.phase === 'manual' && isAllowedUrl(st.url)) { openExternalSafe(st.url); return true; }
    return false;
  });

  // ---- Vesperal Online: cuenta, amigos y presencia (el renderer nunca ve tokens; ver lib/online.js)
  const handleOnline = (ch, fn) => handleMain(ch, async (e, ...a) => {
    if (!auth || !online) return { ok: false, code: 'not_configured' };
    try { return await fn(...a); } catch (err) { return { ok: false, code: 'unknown' }; }
  });
  const S = (v, n) => String(v === undefined || v === null ? '' : v).slice(0, n);
  handleMain('online:state', () => (auth ? auth.state() : { configured: false, signedIn: false, user: null, needsUsername: false, needsPassword: false, flow: null, secure: false }));
  handleOnline('online:sign-in', (who, pw) => auth.signIn(S(who, 320), S(pw, 200)));
  handleOnline('online:sign-up', (name, pw, email) => auth.signUp(S(name, 40), S(pw, 200), S(email, 320)));
  handleOnline('online:name-available', (name) => auth.nameAvailable(S(name, 40)));
  handleOnline('online:set-email', (email, pw) => auth.setEmail(S(email, 320), S(pw, 200)));
  handleOnline('online:set-password', (pw) => auth.setPassword(S(pw, 200)));
  handleOnline('online:magic-link', (email) => auth.magicLink(S(email, 320)));
  handleOnline('online:recover', (email) => auth.recover(S(email, 320)));
  handleOnline('online:cancel-flow', () => auth.cancelFlow());
  handleOnline('online:sign-out', () => auth.signOut());
  handleOnline('online:check-username', (name) => online.checkUsername(S(name, 40)));
  handleOnline('online:claim-username', (name) => online.claimUsername(S(name, 40)));
  handleOnline('online:friends', () => online.friends());
  handleOnline('online:search', (prefix) => online.search(S(prefix, 40)));
  handleOnline('online:friend-request', (id) => online.request(S(id, 40)));
  handleOnline('online:friend-respond', (id, accept) => online.respond(S(id, 40), !!accept));
  handleOnline('online:friend-remove', (id) => online.remove(S(id, 40)));
  handleOnline('online:profile', (id) => online.profile(S(id, 40)));
  handleOnline('online:invite', (id) => online.invite(S(id, 40)));
  handleOnline('online:join', (roomId) => online.join(S(roomId, 40)));
  handleOnline('online:avatar', (uid, avatarPath) => online.avatar(S(uid, 40), S(avatarPath, 120)));

  // ---- ventana
  handleMain('win:minimize', () => { win.minimize(); });
  handleMain('win:maximize', () => { if (win.isMaximized()) win.unmaximize(); else win.maximize(); });
  handleMain('win:close', () => { win.close(); });

  // ---- editor incrustado
  handleMain('editor:show', (e, b) => {
    const view = ensureEditor();
    if (!view || !b) return false;
    const n = (v) => Math.max(0, Math.round(Number(v) || 0));
    view.setBounds({ x: n(b.x), y: n(b.y), width: n(b.width), height: n(b.height) });
    view.setVisible(true);
    editorShown = true;
    return true;
  });
  handleMain('editor:hide', () => {
    if (editorView) editorView.setVisible(false);
    editorShown = false;
    return true;
  });
  handleMain('editor:reload', () => {
    if (editorView) editorView.webContents.reload();
    return true;
  });
}

// Fija la carpeta actual de los juegos ya instalados por el launcher antes de cambiar la carpeta por defecto.
function pinInstalledGames() {
  for (const def of GAMES) {
    if (def.status !== 'available') continue;
    try {
      if (!settings.getGame(def.id).installDir && resolveOf(def).source === 'managed') settings.setGame(def.id, { installDir: baseDirOf(def) });
    } catch (e) { /* nada */ }
  }
}

// ------------------------------------------------------------------ Vesperal Online
// Ficha desde la que se abrio el juego en marcha (Vesperal Online abre Vesperal, pero con presencia "online").
let launchedAs = null;
function runningGame() {
  for (const def of GAMES) {
    if (def.status === 'available' && !def.runs && game.isRunning(def.id)) {
      const card = launchedAs && launchedAs.runs === def.id ? launchedAs : def;
      return { id: def.id, presence: card.presence };
    }
  }
  launchedAs = null;
  return null;
}
function initOnline() {
  const supa = createSupa({ config: onlineConfig, fetchFn });
  const storage = {
    // la sesion solo se guarda si el sistema cifra de verdad (en Linux sin llavero, safeStorage usa un "basic_text" que no protege nada)
    available() {
      try {
        if (!safeStorage.isEncryptionAvailable()) return false;
        if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend && safeStorage.getSelectedStorageBackend() === 'basic_text') return false;
        return true;
      } catch (e) { return false; }
    },
    encrypt: (text) => safeStorage.encryptString(text),
    decrypt: (buf) => safeStorage.decryptString(buf),
  };
  auth = createAuth({
    supa, storage,
    file: path.join(app.getPath('userData'), 'online-session.bin'),
    openExternal: openExternalSafe,
    lang: () => settings.get('lang'),
    anonKey: () => onlineConfig.ANON_KEY,
    emit: (st) => { send('online:state', st); if (online) online.onAuthChange(st); },
    event: (ev) => send('online:event', ev),
    log: (m) => console.log('[online] ' + m),
  });
  online = createOnline({ supa, auth, tmpDir: os.tmpdir(), runningGame, log: (m) => console.log('[online] ' + m) });
  game.setRunningListener(() => online.onGameChange());
  auth.init().catch(() => {});
}

// ------------------------------------------------------------------ editor (web de diseno de mods)
function ensureEditor() {
  if (editorView) return editorView;
  const index = editorIndex();
  if (!index || !win) return null;
  editorView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'editor-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      partition: EDITOR_PARTITION,
      spellcheck: false,
    },
  });
  editorView.setBackgroundColor('#0e0a14');
  editorView.setVisible(false);
  win.contentView.addChildView(editorView);
  const wc = editorView.webContents;
  const here = require('url').pathToFileURL(index).toString();
  wc.on('will-navigate', (ev, url) => {
    // el editor solo puede moverse dentro de sus propios archivos
    const ok = url.startsWith(here.slice(0, here.lastIndexOf('/') + 1));
    if (!ok) { ev.preventDefault(); openExternalSafe(url); }
  });
  wc.setWindowOpenHandler(({ url }) => { openExternalSafe(url); return { action: 'deny' }; });
  wc.loadFile(index).catch(() => {});
  return editorView;
}

// ------------------------------------------------------------------ ventana
function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 720,
    minWidth: 960,
    minHeight: 600,
    frame: false,
    show: false,
    backgroundColor: '#0e0a14',
    title: 'Vesperal Launcher',
    icon: path.join(__dirname, 'renderer', 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.on('maximize', () => send('win:state', { maximized: true }));
  win.on('unmaximize', () => send('win:state', { maximized: false }));
  win.on('closed', () => {
    try { if (editorView && !editorView.webContents.isDestroyed()) editorView.webContents.close(); } catch (e) { /* nada */ }
    win = null;
    editorView = null;
  });
  const wc = win.webContents;
  wc.on('will-navigate', (ev) => ev.preventDefault());
  wc.setWindowOpenHandler(({ url }) => { openExternalSafe(url); return { action: 'deny' }; });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function start() {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { if (online) online.shutdown(); if (auth) auth.close(); });

  app.whenReady().then(() => {
    const data = app.getPath('userData');
    settings = new Settings(path.join(data, 'settings.json'), { legacyGameId: 'vesperal' });
    cache = new Cache(path.join(data, 'cache.json'));
    GAMES = loadGames();
    for (const g of GAMES) BY_ID.set(g.id, g);
    queue = new DownloadQueue({ run: runInstall, onChange: (snap) => send('queue:update', snap) });
    updater = createUpdater({
      currentVersion: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      env: process.env,
      packaged: app.isPackaged,
      hasUpdateConfig: app.isPackaged && fs.existsSync(path.join(process.resourcesPath, 'app-update.yml')),
      loadLib: () => (app.isPackaged ? require('electron-updater').autoUpdater : null),
      fetchFn,
      getChannel: () => settings.get('channel'),
      emit: (st) => send('updater:state', st),
      log: (m) => console.log('[updater] ' + m),
    });
    const deny = (wc, permission, cb) => cb(false);
    session.defaultSession.setPermissionRequestHandler(deny);
    session.fromPartition(EDITOR_PARTITION).setPermissionRequestHandler(deny);
    if (process.platform === 'darwin') {
      Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
    } else {
      Menu.setApplicationMenu(null);
    }
    initOnline();
    registerIpc();
    createWindow();
    updater.start();
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else start();
