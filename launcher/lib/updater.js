'use strict';
// Autoactualizacion del propio launcher (releases de github.com/luckicla/Vesperal-Launcher).
//
//  - modo "auto":   Windows instalado con NSIS y Linux AppImage. Usa electron-updater: descarga en segundo plano y
//                   queda listo para "Reiniciar para actualizar".
//  - modo "manual": Windows portable, macOS sin firmar (Squirrel.Mac exige firma) y cualquier copia que no pueda
//                   actualizarse sola (p. ej. deb/zip, AppImage sin permisos de escritura). Se consulta GitHub y, si hay
//                   una version nueva, se ofrece abrir la descarga correcta para este sistema.
//  - modo "off":    en desarrollo (sin empaquetar).
const REPO = 'luckicla/Vesperal-Launcher';
const API = 'https://api.github.com/repos/' + REPO + '/releases?per_page=10';
const DOWNLOAD_PREFIX = 'https://github.com/' + REPO + '/releases/';
const UA = 'Vesperal-Launcher';
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000; // cada 4 horas
const FIRST_CHECK_MS = 8000;               // poco despues de arrancar, sin competir con la carga inicial

function normVersion(v) { return String(v || '').trim().replace(/^v/i, ''); }
// Comparacion semver sencilla (mayor.menor.parche[-prerelease]); una prerelease es menor que su version final.
function compareVersions(a, b) {
  const pa = normVersion(a).split('-'), pb = normVersion(b).split('-');
  const na = pa[0].split('.').map((n) => parseInt(n, 10) || 0), nb = pb[0].split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(na.length, nb.length); i++) {
    const x = na[i] || 0, y = nb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  const ra = pa.slice(1).join('-'), rb = pb.slice(1).join('-');
  if (ra === rb) return 0;
  if (!ra) return 1;
  if (!rb) return -1;
  const sa = ra.split('.'), sb = rb.split('.');
  for (let i = 0; i < Math.max(sa.length, sb.length); i++) {
    if (sa[i] === undefined) return -1;
    if (sb[i] === undefined) return 1;
    const x = /^\d+$/.test(sa[i]) ? parseInt(sa[i], 10) : sa[i], y = /^\d+$/.test(sb[i]) ? parseInt(sb[i], 10) : sb[i];
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x > y ? 1 : -1;
    if (typeof x === 'number') return -1;
    if (typeof y === 'number') return 1;
    return x > y ? 1 : -1;
  }
  return 0;
}

// Que modo corresponde a esta copia del launcher.
//   info: { packaged, platform, env, hasUpdateConfig (existe app-update.yml), hasLib (electron-updater cargado) }
function detectMode(info) {
  if (!info.packaged) return { mode: 'off', reason: 'dev' };
  const env = info.env || {};
  if (info.platform === 'darwin') return { mode: 'manual', reason: 'mac-unsigned' };
  if (info.platform === 'win32') {
    if (env.PORTABLE_EXECUTABLE_FILE) return { mode: 'manual', reason: 'portable' };
    return info.hasLib && info.hasUpdateConfig ? { mode: 'auto', reason: 'nsis' } : { mode: 'manual', reason: 'no-updater' };
  }
  if (info.platform === 'linux') {
    if (env.APPIMAGE) return info.hasLib && info.hasUpdateConfig ? { mode: 'auto', reason: 'appimage' } : { mode: 'manual', reason: 'no-updater' };
    return { mode: 'manual', reason: 'not-appimage' };
  }
  return { mode: 'manual', reason: 'other' };
}

// Nombre del archivo de la release que le corresponde a esta copia (nombres de launcher/package.json).
function manualAssetName(platform, arch, env) {
  env = env || {};
  if (platform === 'win32') return env.PORTABLE_EXECUTABLE_FILE ? 'Vesperal-Launcher-Portable.exe' : 'Vesperal-Launcher-Setup.exe';
  if (platform === 'darwin') return 'Vesperal-Launcher-Mac-' + (arch === 'arm64' ? 'arm64' : 'x64') + '.dmg';
  if (platform === 'linux') return 'Vesperal-Launcher-Linux-' + (arch === 'arm64' ? 'arm64' : 'x86_64') + '.AppImage';
  return null;
}

// Mira el listado de releases de GitHub y decide si hay una version mas nueva. Devuelve null si no la hay.
function pickUpdate(list, current, channel, platform, arch, env) {
  if (!Array.isArray(list)) return null;
  let best = null;
  for (const j of list) {
    if (!j || typeof j.tag_name !== 'string' || j.draft) continue;
    if (j.prerelease && channel !== 'beta') continue;
    if (!best || compareVersions(j.tag_name, best.tag_name) > 0) best = j;
  }
  if (!best || compareVersions(best.tag_name, current) <= 0) return null;
  const want = manualAssetName(platform, arch, env);
  let url = null;
  for (const a of Array.isArray(best.assets) ? best.assets : []) {
    if (a && a.name === want && typeof a.browser_download_url === 'string' && a.browser_download_url.startsWith(DOWNLOAD_PREFIX)) url = a.browser_download_url;
  }
  const page = typeof best.html_url === 'string' && best.html_url.startsWith(DOWNLOAD_PREFIX) ? best.html_url : 'https://github.com/' + REPO + '/releases/latest';
  return { version: normVersion(best.tag_name), url: url || page, direct: !!url, page };
}

function isAllowedUrl(url) { return typeof url === 'string' && url.startsWith(DOWNLOAD_PREFIX); }

// opts: { currentVersion, platform, arch, env, packaged, hasUpdateConfig, loadLib() -> autoUpdater|null, fetchFn,
//         getChannel() -> 'stable'|'beta', emit(state), log(msg) }
function createUpdater(opts) {
  const log = opts.log || (() => {});
  let au = null;
  try { au = opts.loadLib ? opts.loadLib() : null; } catch (e) { au = null; log('electron-updater no disponible: ' + (e && e.message)); }
  const det = detectMode({ packaged: opts.packaged, platform: opts.platform, env: opts.env, hasUpdateConfig: opts.hasUpdateConfig, hasLib: !!au });
  let mode = det.mode;
  const st = { mode, reason: det.reason, phase: 'idle', version: null, percent: 0, speed: 0, url: null, page: null, direct: false, error: null, lastCheck: 0, manual: false };
  let timer = null;
  let checking = false;

  const emit = () => { try { opts.emit(Object.assign({}, st)); } catch (e) { /* nada */ } };
  function set(patch) { Object.assign(st, patch); emit(); }

  // ---- consulta manual a GitHub (Windows portable, macOS, o respaldo si el modo auto falla)
  async function checkManual(userInitiated) {
    let res;
    try {
      res = await opts.fetchFn(API, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': UA, 'X-GitHub-Api-Version': '2022-11-28' },
        signal: AbortSignal.timeout(15000),
      });
    } catch (e) { return { ok: false, code: 'network' }; }
    if (res.status === 403 || res.status === 429) return { ok: false, code: 'rate' };
    if (!res.ok) return { ok: false, code: 'http' };
    let json;
    try { json = await res.json(); } catch (e) { return { ok: false, code: 'badresponse' }; }
    const up = pickUpdate(json, opts.currentVersion, opts.getChannel(), opts.platform, opts.arch, opts.env);
    return { ok: true, update: up };
  }

  function applyManualResult(r, userInitiated) {
    if (!r.ok) { set({ phase: userInitiated ? 'error' : 'idle', error: r.code, lastCheck: Date.now() }); return; }
    if (r.update) set({ phase: 'manual', version: r.update.version, url: r.update.url, page: r.update.page, direct: r.update.direct, error: null, lastCheck: Date.now() });
    else set({ phase: 'uptodate', version: null, error: null, lastCheck: Date.now() });
  }

  // ---- electron-updater
  function wireAuto() {
    au.autoDownload = true;
    au.autoInstallOnAppQuit = true;
    au.allowDowngrade = false;
    au.channel = 'latest'; // el workflow publica siempre latest*.yml, tambien para prereleases
    try { au.logger = null; } catch (e) { /* nada */ }
    au.on('checking-for-update', () => set({ phase: 'checking' }));
    au.on('update-available', (info) => set({ phase: 'downloading', version: normVersion(info && info.version), percent: 0, speed: 0, error: null }));
    au.on('update-not-available', () => set({ phase: 'uptodate', version: null, lastCheck: Date.now() }));
    au.on('download-progress', (p) => set({ phase: 'downloading', percent: Math.max(0, Math.min(100, Math.round(Number(p && p.percent) || 0))), speed: Number(p && p.bytesPerSecond) || 0 }));
    au.on('update-downloaded', (info) => set({ phase: 'ready', version: normVersion((info && info.version) || st.version), percent: 100, error: null, lastCheck: Date.now() }));
    au.on('error', (err) => { log('electron-updater: ' + (err && err.message)); fallback(); });
  }
  if (mode === 'auto') wireAuto();

  // Si la actualizacion automatica falla (red, permisos del AppImage, descarga cortada...) se prueba el aviso manual.
  let fallingBack = false;
  async function fallback() {
    if (fallingBack || (st.phase !== 'checking' && st.phase !== 'downloading')) return;
    fallingBack = true;
    try {
      const r = await checkManual();
      if (r.ok && r.update) applyManualResult(r, true);
      else set({ phase: st.manual ? 'error' : 'idle', error: r.ok ? 'updater' : r.code, lastCheck: Date.now() });
    } finally { fallingBack = false; }
  }

  async function check(userInitiated) {
    if (mode === 'off') { if (userInitiated) set({ phase: 'uptodate', manual: true }); return st; }
    if (checking || st.phase === 'downloading' || st.phase === 'ready') return st;
    checking = true;
    try {
      st.manual = !!userInitiated;
      if (mode === 'auto') {
        au.allowPrerelease = opts.getChannel() === 'beta';
        set({ phase: 'checking', error: null });
        try {
          await au.checkForUpdates();
        } catch (e) {
          log('checkForUpdates fallo: ' + (e && e.message));
          await fallback();
        }
        // si checkForUpdates acabo sin eventos (p. ej. canal sin yml), no se deja en "checking"
        if (st.phase === 'checking') set({ phase: 'uptodate', lastCheck: Date.now() });
      } else {
        set({ phase: 'checking', error: null });
        applyManualResult(await checkManual(userInitiated), userInitiated);
      }
    } finally { checking = false; }
    return st;
  }

  function install() {
    if (mode !== 'auto' || st.phase !== 'ready' || !au) return false;
    try {
      // silencioso y relanzando: el instalador NSIS asistido no vuelve a preguntar
      au.quitAndInstall(true, true);
      return true;
    } catch (e) { log('quitAndInstall: ' + (e && e.message)); return false; }
  }

  function start() {
    if (mode === 'off') return;
    const first = setTimeout(() => { check(false); }, FIRST_CHECK_MS);
    if (first.unref) first.unref();
    timer = setInterval(() => { check(false); }, CHECK_EVERY_MS);
    if (timer.unref) timer.unref();
  }
  function stop() { if (timer) { clearInterval(timer); timer = null; } }

  return { state: () => Object.assign({}, st), check, install, start, stop };
}

module.exports = { REPO, compareVersions, detectMode, manualAssetName, pickUpdate, isAllowedUrl, createUpdater, CHECK_EVERY_MS };
