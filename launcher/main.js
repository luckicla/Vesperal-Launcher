'use strict';
// Vesperal Launcher: proceso principal de Electron.
const { app, BrowserWindow, WebContentsView, ipcMain, dialog, shell, net, Menu, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Settings } = require('./lib/settings');
const paths = require('./lib/paths');
const mods = require('./lib/mods');
const game = require('./lib/game');

const EDITOR_PARTITION = 'persist:vesperal-editor';
let win = null;
let editorView = null;
let editorShown = false;
let settings = null;
let baseDir = null;      // <userData>/game
let installing = null;   // AbortController de la descarga en curso

// ------------------------------------------------------------------ utilidades
function fetchFn(url, init) { return net.fetch(url, init); }

function openExternalSafe(url) {
  try {
    const u = new URL(String(url));
    if (u.protocol === 'https:') shell.openExternal(u.toString());
  } catch (e) { /* url no valida */ }
}

function gameCtx() {
  return { settings, baseDir, platform: process.platform, env: process.env, home: os.homedir(), saveDirs: paths.saveDirs() };
}
function modsDirs() { const d = paths.saveDirs(); return [d.mergedMods, d.loveMods]; }
// donde se instalan los mods: carpeta fusionada, salvo que solo exista la de LOVE/
function modsTargetDir() {
  const d = paths.saveDirs();
  return fs.existsSync(d.merged) || !fs.existsSync(d.love) ? d.mergedMods : d.loveMods;
}

// Carpeta con el editor empaquetado (recursos del instalador) o, en desarrollo, launcher/editor o tools/editor.
function editorIndex() {
  const cands = [];
  if (app.isPackaged) cands.push(path.join(process.resourcesPath, 'editor', 'index.html'));
  cands.push(path.join(__dirname, 'editor', 'index.html'));
  cands.push(path.join(__dirname, '..', 'tools', 'editor', 'index.html'));
  return cands.find((p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }) || null;
}

function send(ch, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(ch, payload);
}

function buildState() {
  const g = game.resolveGame(gameCtx());
  const asset = game.assetFor(process.platform, process.arch);
  return {
    launcherVersion: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    lang: settings.get('lang'),
    assetName: asset,
    supported: !!asset,
    game: {
      source: g.source, exe: g.exe, version: g.version, customMissing: g.customMissing,
      customPath: settings.get('customGamePath'), running: game.isRunning(),
    },
    release: settings.get('lastRelease'),
    installing: !!installing,
    modsDir: modsTargetDir(),
    editorAvailable: !!editorIndex(),
  };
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

function registerIpc() {
  handleMain('app:state', () => buildState());

  handleMain('app:latest', async () => {
    const r = await game.fetchLatest(fetchFn);
    if (r.ok) settings.set('lastRelease', r.release);
    return Object.assign({}, r, { cached: !r.ok ? settings.get('lastRelease') : null });
  });

  handleMain('app:set-lang', (e, lang) => {
    if (lang === 'es' || lang === 'en') settings.set('lang', lang);
    return settings.get('lang');
  });

  handleMain('app:open-external', (e, url) => { openExternalSafe(url); return true; });

  // ---- juego
  handleMain('game:install', async () => {
    if (installing) return { ok: false, code: 'busy' };
    const assetName = game.assetFor(process.platform, process.arch);
    if (!assetName) return { ok: false, code: 'unsupported' };
    installing = new AbortController();
    const ctl = installing;
    try {
      send('game:progress', { phase: 'check' });
      let rel = await game.fetchLatest(fetchFn);
      let release = rel.ok ? rel.release : settings.get('lastRelease');
      if (rel.ok) settings.set('lastRelease', release);
      if (!release) return { ok: false, code: rel.code || 'network' };
      const asset = release.assets.find((a) => a.name === assetName);
      if (!asset) return { ok: false, code: 'noasset' };
      const r = await game.installManaged({
        fetchFn, baseDir, platform: process.platform, release, asset, signal: ctl.signal,
        report: (p) => send('game:progress', p),
      });
      settings.set('installed', { version: r.version, asset: assetName, at: new Date().toISOString() });
      // quien instala la copia del launcher quiere usarla
      if (settings.get('customGamePath')) settings.set('customGamePath', null);
      send('game:progress', { phase: 'done' });
      return { ok: true, version: r.version };
    } catch (err) {
      send('game:progress', { phase: 'error' });
      return { ok: false, code: err && err.code ? err.code : 'unknown', detail: String(err && err.message || err) };
    } finally {
      installing = null;
    }
  });

  handleMain('game:cancel', () => { if (installing) installing.abort(); return true; });

  handleMain('game:play', async () => {
    const g = game.resolveGame(gameCtx());
    if (!g.exe) return { ok: false, code: 'notinstalled' };
    return game.launch(g.exe, process.platform);
  });

  handleMain('game:choose-path', async () => {
    const p = process.platform;
    const opts = { title: 'Vesperal', properties: p === 'darwin' ? ['openFile', 'openDirectory'] : ['openFile'] };
    if (p === 'win32') opts.filters = [{ name: 'Vesperal.exe', extensions: ['exe'] }];
    if (p === 'darwin') opts.filters = [{ name: 'Vesperal.app', extensions: ['app'] }];
    const r = await dialog.showOpenDialog(win, opts);
    if (r.canceled || !r.filePaths.length) return { ok: false, code: 'cancelled' };
    const err = game.checkGamePath(r.filePaths[0], p);
    if (err) return { ok: false, code: err };
    settings.set('customGamePath', r.filePaths[0]);
    return { ok: true };
  });

  handleMain('game:clear-path', () => { settings.set('customGamePath', null); return true; });

  handleMain('game:open-folder', () => {
    const g = game.resolveGame(gameCtx());
    if (!g.exe) return false;
    shell.showItemInFolder(g.exe);
    return true;
  });

  // ---- mods (ventana del launcher)
  handleMain('mods:list', () => mods.listMods(modsDirs()));
  handleMain('mods:open-folder', async () => {
    const dir = modsTargetDir();
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { return { ok: false }; }
    const err = await shell.openPath(dir);
    return { ok: !err, dir };
  });

  // ---- mods (compartido con la web de diseno: window.vesperal)
  handleAny('mods:install', (e, fileName, data) => {
    const r = mods.installMod(modsTargetDir(), fileName, data, modsDirs());
    if (r.ok) send('mods:changed', { file: r.file });
    return r;
  });
  handleAny('mods:remove', (e, name) => {
    const r = mods.removeMod(modsDirs(), name, isMain(e));
    if (r.ok) send('mods:changed', { file: name });
    return r;
  });
  handleAny('web:list', () => mods.listForWeb(modsDirs()));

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
    width: 1100,
    height: 680,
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

  app.whenReady().then(() => {
    settings = new Settings(path.join(app.getPath('userData'), 'settings.json'));
    baseDir = path.join(app.getPath('userData'), 'game');
    const deny = (wc, permission, cb) => cb(false);
    session.defaultSession.setPermissionRequestHandler(deny);
    session.fromPartition(EDITOR_PARTITION).setPermissionRequestHandler(deny);
    if (process.platform === 'darwin') {
      Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
    } else {
      Menu.setApplicationMenu(null);
    }
    registerIpc();
    createWindow();
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else start();
