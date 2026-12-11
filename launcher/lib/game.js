'use strict';
// Descarga, instalacion, verificacion y arranque de un juego de la biblioteca (releases de su repo de GitHub).
// Todas las funciones reciben la entrada del juego (def, ver lib/games.js): nada esta fijado a un juego concreto.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');
const { once } = require('events');
const AdmZip = require('adm-zip');
const verify = require('./verify');

const UA = 'Vesperal-Launcher';
const MAX_UNPACKED = 2 * 1024 * 1024 * 1024;

class GameError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

// ---------------------------------------------------------------- versiones
function normVersion(v) { return String(v || '').trim().replace(/^v/i, ''); }
function parts(v) { return normVersion(v).split('.').map((n) => parseInt(n, 10) || 0); }
// > 0 si a es mas nueva que b
function compareVersions(a, b) {
  const pa = parts(a), pb = parts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}
function maxVersion(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return compareVersions(a, b) >= 0 ? a : b;
}

// ---------------------------------------------------------------- GitHub
// Vesperal y Vesperal Online comparten repositorio pero se publican por separado: v1.0.30 es del juego normal y
// online-v1.0.0 de Vesperal Online. Cada juego solo ve las releases cuyo tag es <tagPrefix><version>.
const TAG_VERSION_RE = /^\d+(\.\d+){0,3}(-[0-9A-Za-z.]+)?$/;
function tagPrefixOf(def) { return def && typeof def.tagPrefix === 'string' && def.tagPrefix ? def.tagPrefix : 'v'; }
// Version de un tag segun el prefijo del juego, o null si el tag no es de este juego.
function tagVersion(tag, prefix) {
  if (typeof tag !== 'string' || typeof prefix !== 'string' || !tag.startsWith(prefix)) return null;
  const v = tag.slice(prefix.length);
  return TAG_VERSION_RE.test(v) ? v : null;
}
// Se queda con las releases del juego (por el prefijo del tag) y las ordena de la más nueva a la más vieja por número de
// versión: GitHub las devuelve a veces por orden alfabético del tag, y entonces online-v1.8.9 salía antes que online-v1.8.16.
function filterByTagPrefix(list, prefix) {
  return list.filter((r) => r && tagVersion(r.tag, prefix) !== null)
    .map((r, i) => ({ r, i }))
    .sort((a, b) => compareVersions(tagVersion(b.r.tag, prefix), tagVersion(a.r.tag, prefix)) || a.i - b.i)
    .map((x) => x.r);
}

function downloadPrefix(repo) { return 'https://github.com/' + repo + '/releases/download/'; }

// Nombre del archivo de la release para este sistema, o null si el juego no lo soporta.
function assetFor(def, platform, arch) {
  const name = def && def.assets && def.assets[platform];
  if (!name) return null;
  const archs = def.archs && def.archs[platform];
  if (Array.isArray(archs) && archs.length && !archs.includes(arch)) return null;
  return name;
}

function parseRelease(j, repo, tagPrefix) {
  if (!j || typeof j !== 'object' || typeof j.tag_name !== 'string') return null;
  const prefix = typeof tagPrefix === 'string' ? tagPrefix : 'v';
  const tver = tagVersion(j.tag_name, prefix);
  const dlPrefix = downloadPrefix(repo);
  const assets = [];
  for (const a of Array.isArray(j.assets) ? j.assets : []) {
    if (a && typeof a.name === 'string' && typeof a.browser_download_url === 'string' && a.browser_download_url.startsWith(dlPrefix)) {
      assets.push({ name: a.name, size: Number(a.size) || 0, url: a.browser_download_url });
    }
  }
  const htmlUrl = typeof j.html_url === 'string' && j.html_url.startsWith('https://github.com/') ? j.html_url : 'https://github.com/' + repo + '/releases/latest';
  return {
    tag: j.tag_name,
    version: tver !== null ? tver : normVersion(j.tag_name),
    name: typeof j.name === 'string' && j.name ? j.name : j.tag_name,
    body: typeof j.body === 'string' ? j.body.slice(0, 20000) : '',
    published: typeof j.published_at === 'string' ? j.published_at : null,
    prerelease: !!j.prerelease,
    url: htmlUrl,
    assets,
  };
}

// Reduce las releases guardadas en cache: el cuerpo de las antiguas se recorta para no inflar el archivo.
function slimReleases(list) {
  return list.map((r, i) => Object.assign({}, r, { body: r.body.slice(0, i === 0 ? 20000 : 6000) }));
}

// Elige la "ultima" release segun el canal: estable = la primera que no es prerelease; beta = la primera de todas.
function pickLatest(releases, channel) {
  if (channel === 'beta') return releases[0] || null;
  return releases.find((r) => !r.prerelease) || null;
}

async function fetchReleases(fetchFn, def, channel) {
  if (!def || !def.repo) return { ok: false, code: 'norelease' };
  try {
    // 100 (el maximo de GitHub): varios juegos comparten repo y los de un prefijo poco publicado no deben quedar fuera
    const res = await fetchFn('https://api.github.com/repos/' + def.repo + '/releases?per_page=100', {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': UA, 'X-GitHub-Api-Version': '2022-11-28' },
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 403 || res.status === 429) return { ok: false, code: 'rate' };
    if (res.status === 404) return { ok: false, code: 'norelease' };
    if (!res.ok) return { ok: false, code: 'http', status: res.status };
    const json = await res.json();
    if (!Array.isArray(json)) return { ok: false, code: 'badresponse' };
    // las releases de los otros juegos del repositorio (otro prefijo de tag) se descartan
    const releases = filterByTagPrefix(json.filter((j) => j && !j.draft).map((j) => parseRelease(j, def.repo, tagPrefixOf(def))).filter(Boolean), tagPrefixOf(def));
    const latest = pickLatest(releases, channel);
    if (!latest) return { ok: false, code: 'norelease' };
    return { ok: true, releases: slimReleases(releases), latest };
  } catch (e) {
    return { ok: false, code: 'network' };
  }
}

// ---------------------------------------------------------------- descarga
async function download(fetchFn, url, dest, opts) {
  opts = opts || {};
  if (typeof url !== 'string' || typeof opts.prefix !== 'string' || !opts.prefix || !url.startsWith(opts.prefix)) throw new GameError('badurl');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  let out;
  try {
    const res = await fetchFn(url, { headers: { 'User-Agent': UA, Accept: 'application/octet-stream' }, redirect: 'follow', signal: opts.signal });
    if (!res.ok || !res.body) throw new GameError('http', 'HTTP ' + res.status);
    const total = Number(res.headers.get('content-length')) || opts.expectedSize || 0;
    out = fs.createWriteStream(dest);
    const failed = new Promise((_, rej) => out.once('error', rej));
    failed.catch(() => {});
    const reader = res.body.getReader();
    let received = 0, lastEmit = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!out.write(value)) await Promise.race([once(out, 'drain'), failed]);
      received += value.length;
      const now = Date.now();
      if (opts.onProgress && now - lastEmit > 100) { lastEmit = now; opts.onProgress(received, total); }
    }
    await new Promise((resolve, reject) => { out.once('error', reject); out.end(resolve); });
    if (opts.onProgress) opts.onProgress(received, total);
    if (opts.expectedSize && received !== opts.expectedSize) throw new GameError('size');
    return received;
  } catch (e) {
    try { if (out) out.destroy(); } catch (e2) { /* nada */ }
    try { fs.rmSync(dest, { force: true }); } catch (e2) { /* nada */ }
    if (e instanceof GameError) throw e;
    if (e && (e.name === 'AbortError' || (opts.signal && opts.signal.aborted))) throw new GameError('cancelled');
    throw new GameError('network', String(e && e.message || e));
  }
}

function hasMagic(file, bytes) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(bytes.length);
    fs.readSync(fd, b, 0, b.length, 0);
    return b.equals(Buffer.from(bytes));
  } catch (e) { return false; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch (e) { /* nada */ } }
}

// ---------------------------------------------------------------- extraccion
// Extraccion propia con adm-zip: rechaza rutas absolutas, ".." y exceso de tamano.
function extractZipSafe(zipFile, dest) {
  const zip = new AdmZip(zipFile);
  const entries = zip.getEntries();
  if (entries.length > 20000) throw new GameError('badzip');
  const root = path.resolve(dest);
  fs.mkdirSync(root, { recursive: true });
  let total = 0;
  for (const e of entries) {
    const name = e.entryName.replace(/\\/g, '/');
    if (!name || name.includes('\0') || name.startsWith('/') || /^[a-zA-Z]:/.test(name)) throw new GameError('badzip');
    const segs = name.split('/').filter(Boolean);
    if (segs.some((s) => s === '..')) throw new GameError('badzip');
    const target = path.resolve(root, ...segs);
    if (target !== root && !target.startsWith(root + path.sep)) throw new GameError('badzip');
    if (e.isDirectory) { fs.mkdirSync(target, { recursive: true }); continue; }
    total += e.header.size;
    if (total > MAX_UNPACKED) throw new GameError('badzip');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, e.getData());
  }
}

function run(cmd, args) {
  return new Promise((resolve) => {
    // el juego pesa cientos de MB: 2 minutos no bastaban para descomprimirlo en algunos Mac y quedaba a medias
    execFile(cmd, args, { timeout: 30 * 60 * 1000 }, (err) => resolve(!err));
  });
}

async function extractMac(zipFile, dest) {
  fs.mkdirSync(dest, { recursive: true });
  // ditto conserva los enlaces simbolicos y permisos del .app; con adm-zip se perderian
  if (await run('ditto', ['-x', '-k', zipFile, dest])) return;
  if (await run('unzip', ['-q', '-o', zipFile, '-d', dest])) return;
  extractZipSafe(zipFile, dest);
}

function findFile(dir, name, depth) {
  const direct = path.join(dir, name);
  if (fs.existsSync(direct)) return direct;
  if (depth <= 0) return null;
  let list;
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return null; }
  for (const d of list) {
    if (d.isDirectory()) { const r = findFile(path.join(dir, d.name), name, depth - 1); if (r) return r; }
  }
  return null;
}

// ---------------------------------------------------------------- instalacion gestionada
function managedExe(def, baseDir, platform) {
  const exe = def.exe[platform];
  if (platform === 'win32' || platform === 'darwin') return path.join(baseDir, 'current', exe);
  return path.join(baseDir, exe);
}
// Lo que se vigila con el manifiesto: la carpeta "current" o el AppImage
function managedRoot(def, baseDir, platform) {
  return platform === 'linux' ? path.join(baseDir, def.exe[platform]) : path.join(baseDir, 'current');
}

function rmQuiet(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) { /* nada */ } }

function renameWithHint(from, to) {
  try { fs.renameSync(from, to); } catch (e) {
    if (e && (e.code === 'EBUSY' || e.code === 'EPERM' || e.code === 'EACCES' || e.code === 'ETXTBSY')) throw new GameError('busy');
    throw e;
  }
}

// Descarga e instala el asset de la release. report({phase, received, total}).
// Fases: download, extract, install, verify (huella de la instalacion).
async function installManaged(opts) {
  const { def, fetchFn, baseDir, platform, release, asset, signal, report } = opts;
  if (!def || !def.repo || !def.exe[platform]) throw new GameError('unsupported');
  const dlDir = path.join(baseDir, 'downloads');
  const part = path.join(dlDir, asset.name + '.part');
  fs.mkdirSync(baseDir, { recursive: true });
  rmQuiet(part);
  report({ phase: 'download', received: 0, total: asset.size });
  await download(fetchFn, asset.url, part, {
    prefix: downloadPrefix(def.repo), expectedSize: asset.size, signal,
    onProgress: (r, t) => report({ phase: 'download', received: r, total: t }),
  });
  if (signal && signal.aborted) { rmQuiet(part); throw new GameError('cancelled'); }

  if (platform === 'linux') {
    if (!hasMagic(part, [0x7f, 0x45, 0x4c, 0x46])) { rmQuiet(part); throw new GameError('badfile'); }
    report({ phase: 'install' });
    fs.chmodSync(part, 0o755);
    const dest = managedExe(def, baseDir, platform);
    try { renameWithHint(part, dest); } catch (e) { rmQuiet(part); throw e; }
  } else {
    if (!hasMagic(part, [0x50, 0x4b])) { rmQuiet(part); throw new GameError('badfile'); }
    report({ phase: 'extract' });
    const staging = path.join(baseDir, 'staging-' + Date.now());
    const finalDir = path.join(baseDir, 'current');
    try {
      if (platform === 'darwin') await extractMac(part, staging); else extractZipSafe(part, staging);
      let moveFrom;
      if (platform === 'darwin') {
        const app = fs.readdirSync(staging).find((n) => n.toLowerCase().endsWith('.app'));
        if (!app) throw new GameError('badzip');
        moveFrom = path.join(staging, app);
      } else {
        const exe = findFile(staging, def.exe[platform], 2);
        if (!exe) throw new GameError('badzip');
        moveFrom = path.dirname(exe);
      }
      report({ phase: 'install' });
      const old = path.join(baseDir, 'old-' + Date.now());
      if (fs.existsSync(finalDir)) renameWithHint(finalDir, old);
      try {
        if (platform === 'darwin') {
          fs.mkdirSync(finalDir, { recursive: true });
          fs.renameSync(moveFrom, path.join(finalDir, def.exe[platform]));
        } else {
          fs.renameSync(moveFrom, finalDir);
        }
      } catch (e) {
        // si falla, se restaura la copia anterior
        rmQuiet(finalDir);
        if (fs.existsSync(old)) { try { fs.renameSync(old, finalDir); } catch (e2) { /* nada */ } }
        throw e;
      }
      rmQuiet(old);
    } finally {
      rmQuiet(staging);
      rmQuiet(part);
    }
    if (platform === 'darwin') {
      // sin red de seguridad de Gatekeeper para un .app modificado: firma ad hoc y sin cuarentena (mejor esfuerzo)
      await run('xattr', ['-dr', 'com.apple.quarantine', managedExe(def, baseDir, platform)]);
      await run('codesign', ['--force', '--deep', '--sign', '-', managedExe(def, baseDir, platform)]);
    }
  }
  const exe = managedExe(def, baseDir, platform);
  // huella de la instalacion para "Verificar archivos" (si falla no se aborta: la instalacion ya esta hecha)
  report({ phase: 'verify' });
  try {
    verify.writeManifest(baseDir, await verify.buildManifest(managedRoot(def, baseDir, platform), release.version));
  } catch (e) { /* nada */ }
  return { exe, version: release.version };
}

// Comprueba los archivos de la copia gestionada. Sin huella previa (instalaciones antiguas) solo hace una
// comprobacion basica y crea la huella actual como referencia.
async function verifyManaged(def, baseDir, platform, version, onProgress) {
  const exe = managedExe(def, baseDir, platform);
  if (!fs.existsSync(exe)) return { ok: false, code: 'notinstalled' };
  const root = managedRoot(def, baseDir, platform);
  const man = verify.readManifest(baseDir);
  if (!man) {
    try {
      verify.writeManifest(baseDir, await verify.buildManifest(root, version));
      return { ok: true, baseline: true, checked: verify.listFiles(root).length, missing: [], changed: [], extra: 0 };
    } catch (e) { return { ok: false, code: 'io' }; }
  }
  const r = await verify.checkManifest(root, man, onProgress);
  return Object.assign({ baseline: false }, r);
}

// Borra solo lo que el launcher instalo (current, el AppImage, descargas, huella). Nunca el resto de la carpeta,
// ni las partidas guardadas ni los mods.
function uninstallManaged(def, baseDir, platform) {
  if (isRunning(def.id)) return { ok: false, code: 'running' };
  try {
    const exe = managedExe(def, baseDir, platform);
    if (!fs.existsSync(baseDir)) return { ok: true };
    if (platform === 'linux') rmQuiet(exe); else rmQuiet(path.join(baseDir, 'current'));
    rmQuiet(path.join(baseDir, 'downloads'));
    rmQuiet(verify.manifestPath(baseDir));
    let names = [];
    try { names = fs.readdirSync(baseDir); } catch (e) { names = []; }
    for (const n of names) if (/^(staging|old)-\d+$/.test(n)) rmQuiet(path.join(baseDir, n));
    try { fs.rmdirSync(baseDir); } catch (e) { /* la carpeta no esta vacia: se deja */ }
    return fs.existsSync(exe) ? { ok: false, code: 'busy' } : { ok: true };
  } catch (e) {
    return { ok: false, code: 'io' };
  }
}

// ---------------------------------------------------------------- deteccion
function detectInstalled(def, platform, env, home) {
  env = env || process.env;
  home = home || os.homedir();
  const exe = def.exe[platform];
  if (!exe) return null;
  const folder = def.folder;
  let list = [];
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    list = [path.join(local, 'Programs', folder, exe)];
    if (env.ProgramFiles) list.push(path.join(env.ProgramFiles, folder, exe));
    if (env['ProgramFiles(x86)']) list.push(path.join(env['ProgramFiles(x86)'], folder, exe));
  } else if (platform === 'darwin') {
    list = [path.join('/Applications', exe), path.join(home, 'Applications', exe)];
  } else {
    list = ['Applications', '.local/bin', 'Descargas', 'Downloads'].map((d) => path.join(home, d, exe));
  }
  return list.find((p) => { try { return fs.existsSync(p); } catch (e) { return false; } }) || null;
}

// null si la ruta sirve como juego instalado; si no, un codigo de error.
function checkGamePath(p, platform) {
  if (typeof p !== 'string' || !p || !path.isAbsolute(p)) return 'badpath';
  let st;
  try { st = fs.statSync(p); } catch (e) { return 'badpath'; }
  if (platform === 'darwin') return st.isDirectory() && p.toLowerCase().endsWith('.app') ? null : 'badpath';
  if (!st.isFile()) return 'badpath';
  if (platform === 'win32') return p.toLowerCase().endsWith('.exe') ? null : 'badpath';
  return null;
}

// Version bajada por versiones antiguas del juego (update/<archivo>.love en la carpeta de guardado). El juego actual ya
// no se actualiza solo, pero las instalaciones viejas detectadas pueden tener una version mas nueva ahi.
const updCache = new Map(); // archivo -> { mtimeMs, size, ver }
function updateVersion(saveDirs, fileName) {
  if (!saveDirs || !fileName) return null;
  let best = null;
  for (const dir of [saveDirs.merged, saveDirs.love]) {
    try {
      const f = path.join(dir, 'update', fileName);
      let st;
      try { st = fs.statSync(f); } catch (e) { continue; }
      let hit = updCache.get(f);
      if (!hit || hit.mtimeMs !== st.mtimeMs || hit.size !== st.size) {
        const txt = new AdmZip(f).readAsText('version.lua');
        const m = /"([\d.]+)"/.exec(txt || '');
        hit = { mtimeMs: st.mtimeMs, size: st.size, ver: m ? m[1] : null };
        updCache.set(f, hit);
      }
      if (hit.ver) best = maxVersion(best, hit.ver);
    } catch (e) { /* archivo a medias */ }
  }
  return best;
}

// ctx: { gs (ajustes del juego), baseDir, platform, env, home, saveDirs }
function resolveGame(def, ctx) {
  const { gs, baseDir, platform, env, home, saveDirs } = ctx;
  const custom = gs.customPath;
  const customOk = custom && fs.existsSync(custom);
  let source = null, exe = null;
  if (customOk) { source = 'custom'; exe = custom; }
  else if (def.exe[platform]) {
    const m = managedExe(def, baseDir, platform);
    if (fs.existsSync(m)) { source = 'managed'; exe = m; }
    else {
      const d = detectInstalled(def, platform, env, home);
      if (d) { source = 'detected'; exe = d; }
    }
  }
  const upd = source ? updateVersion(saveDirs, def.legacySelfUpdateFile) : null;
  const inst = gs.installed;
  const version = source === 'managed' ? maxVersion(inst && inst.version, upd) : upd;
  return { source, exe, version: version || null, customMissing: !!custom && !customOk };
}

// ---------------------------------------------------------------- arranque
const children = new Map(); // id del juego -> proceso hijo
function isRunning(id) { const c = children.get(id); return !!c && c.exitCode === null && !c.killed; }
// Aviso de que un juego se ha abierto o cerrado (lo usa la presencia de Vesperal Online).
let onRunningChange = () => {};
function setRunningListener(fn) { onRunningChange = typeof fn === 'function' ? fn : () => {}; }
function notifyRunning() { try { onRunningChange(); } catch (e) { /* el oyente no debe romper el arranque */ } }

function cleanEnv() {
  const env = Object.assign({}, process.env);
  if (env.APPIMAGE) { // el launcher es un AppImage: no se heredan sus variables
    for (const k of ['APPIMAGE', 'APPDIR', 'ARGV0', 'OWD', 'LD_LIBRARY_PATH', 'GSETTINGS_SCHEMA_DIR']) delete env[k];
  }
  return env;
}

function spawnDetached(id, exe, env) {
  return new Promise((resolve) => {
    let c;
    try {
      c = spawn(exe, [], { cwd: path.dirname(exe), detached: true, stdio: 'ignore', env });
    } catch (e) { resolve({ ok: false, code: 'launch' }); return; }
    const started = Date.now();
    c.once('error', () => resolve({ ok: false, code: 'launch' }));
    c.once('spawn', () => { children.set(id, c); c.unref(); notifyRunning(); resolve({ ok: true, child: c, started }); });
    c.once('exit', () => { if (children.get(id) === c) { children.delete(id); notifyRunning(); } });
  });
}

// extraEnv: variables que se suman al entorno del juego (por ejemplo VESPERAL_SESSION_FILE, ver lib/online.js).
async function launch(id, exe, platform, extraEnv) {
  if (!exe || !fs.existsSync(exe)) return { ok: false, code: 'notfound' };
  const extra = extraEnv && typeof extraEnv === 'object' ? extraEnv : {};
  if (platform === 'darwin') {
    // `open --env` pasa variables al juego; si esta version de macOS no lo admite, se abre sin ellas (el juego queda sin sesion)
    const envArgs = [];
    for (const k of Object.keys(extra)) envArgs.push('--env', k + '=' + extra[k]);
    const ok = (envArgs.length && await run('open', envArgs.concat([exe]))) || await run('open', [exe]);
    return ok ? { ok: true } : { ok: false, code: 'launch' };
  }
  if (isRunning(id)) return { ok: true, already: true };
  if (platform === 'linux') {
    try { fs.accessSync(exe, fs.constants.X_OK); } catch (e) { try { fs.chmodSync(exe, 0o755); } catch (e2) { /* nada */ } }
  }
  const r = await spawnDetached(id, exe, Object.assign(cleanEnv(), extra));
  if (!r.ok) return r;
  if (platform === 'linux') {
    // sin FUSE el AppImage se cierra enseguida con error: se reintenta extrayendose solo
    const c = r.child;
    c.once('exit', (code) => {
      if (code && Date.now() - r.started < 5000) {
        const env = Object.assign(cleanEnv(), extra);
        env.APPIMAGE_EXTRACT_AND_RUN = '1';
        spawnDetached(id, exe, env);
      }
    });
  }
  return { ok: true };
}

module.exports = {
  GameError,
  normVersion, compareVersions, maxVersion,
  tagVersion, tagPrefixOf, filterByTagPrefix, downloadPrefix, assetFor, parseRelease, pickLatest, fetchReleases, download,
  extractZipSafe, installManaged, verifyManaged, uninstallManaged, managedExe,
  detectInstalled, checkGamePath, updateVersion, resolveGame,
  launch, isRunning, setRunningListener,
};
