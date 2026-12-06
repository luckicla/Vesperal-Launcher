'use strict';
// Descarga, instalacion y arranque del juego (releases de github.com/luckicla/Vesperal).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');
const { once } = require('events');
const AdmZip = require('adm-zip');

const REPO = 'luckicla/Vesperal';
const API_LATEST = 'https://api.github.com/repos/' + REPO + '/releases/latest';
const DOWNLOAD_PREFIX = 'https://github.com/' + REPO + '/releases/download/';
const UA = 'Vesperal-Launcher';
const ASSETS = { win32: 'Vesperal-Windows.zip', darwin: 'Vesperal-Mac.zip', linux: 'Vesperal-Linux.AppImage' };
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
function assetFor(platform, arch) {
  if (platform === 'linux' && arch !== 'x64') return null; // el AppImage del juego es x86_64
  if (platform === 'win32' && arch !== 'x64' && arch !== 'arm64') return null;
  return ASSETS[platform] || null;
}

function parseRelease(j) {
  if (!j || typeof j !== 'object' || typeof j.tag_name !== 'string') return null;
  const assets = [];
  for (const a of Array.isArray(j.assets) ? j.assets : []) {
    if (a && typeof a.name === 'string' && typeof a.browser_download_url === 'string' && a.browser_download_url.startsWith(DOWNLOAD_PREFIX)) {
      assets.push({ name: a.name, size: Number(a.size) || 0, url: a.browser_download_url });
    }
  }
  const htmlUrl = typeof j.html_url === 'string' && j.html_url.startsWith('https://github.com/') ? j.html_url : 'https://github.com/' + REPO + '/releases/latest';
  return {
    tag: j.tag_name,
    version: normVersion(j.tag_name),
    name: typeof j.name === 'string' ? j.name : j.tag_name,
    body: typeof j.body === 'string' ? j.body.slice(0, 20000) : '',
    published: typeof j.published_at === 'string' ? j.published_at : null,
    url: htmlUrl,
    assets,
  };
}

async function fetchLatest(fetchFn) {
  try {
    const res = await fetchFn(API_LATEST, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': UA, 'X-GitHub-Api-Version': '2022-11-28' },
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 403 || res.status === 429) return { ok: false, code: 'rate' };
    if (res.status === 404) return { ok: false, code: 'norelease' };
    if (!res.ok) return { ok: false, code: 'http', status: res.status };
    const rel = parseRelease(await res.json());
    if (!rel) return { ok: false, code: 'badresponse' };
    return { ok: true, release: rel };
  } catch (e) {
    return { ok: false, code: 'network' };
  }
}

// ---------------------------------------------------------------- descarga
async function download(fetchFn, url, dest, opts) {
  opts = opts || {};
  if (typeof url !== 'string' || !url.startsWith(DOWNLOAD_PREFIX)) throw new GameError('badurl');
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
    execFile(cmd, args, { timeout: 120000 }, (err) => resolve(!err));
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
function managedExe(baseDir, platform) {
  if (platform === 'win32') return path.join(baseDir, 'current', 'Vesperal.exe');
  if (platform === 'darwin') return path.join(baseDir, 'current', 'Vesperal.app');
  return path.join(baseDir, 'Vesperal-Linux.AppImage');
}

function rmQuiet(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) { /* nada */ } }

function renameWithHint(from, to) {
  try { fs.renameSync(from, to); } catch (e) {
    if (e && (e.code === 'EBUSY' || e.code === 'EPERM' || e.code === 'EACCES' || e.code === 'ETXTBSY')) throw new GameError('busy');
    throw e;
  }
}

// Descarga e instala el asset de la release. report({phase, received, total}).
async function installManaged(opts) {
  const { fetchFn, baseDir, platform, release, asset, signal, report } = opts;
  const dlDir = path.join(baseDir, 'downloads');
  const part = path.join(dlDir, asset.name + '.part');
  fs.mkdirSync(baseDir, { recursive: true });
  rmQuiet(part);
  report({ phase: 'download', received: 0, total: asset.size });
  await download(fetchFn, asset.url, part, { expectedSize: asset.size, signal, onProgress: (r, t) => report({ phase: 'download', received: r, total: t }) });
  if (signal && signal.aborted) { rmQuiet(part); throw new GameError('cancelled'); }

  if (platform === 'linux') {
    if (!hasMagic(part, [0x7f, 0x45, 0x4c, 0x46])) { rmQuiet(part); throw new GameError('badfile'); }
    report({ phase: 'install' });
    fs.chmodSync(part, 0o755);
    const dest = managedExe(baseDir, platform);
    try { renameWithHint(part, dest); } catch (e) { rmQuiet(part); throw e; }
    return { exe: dest, version: release.version };
  }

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
      const exe = findFile(staging, 'Vesperal.exe', 2);
      if (!exe) throw new GameError('badzip');
      moveFrom = path.dirname(exe);
    }
    report({ phase: 'install' });
    const old = path.join(baseDir, 'old-' + Date.now());
    if (fs.existsSync(finalDir)) renameWithHint(finalDir, old);
    try {
      if (platform === 'darwin') {
        fs.mkdirSync(finalDir, { recursive: true });
        fs.renameSync(moveFrom, path.join(finalDir, 'Vesperal.app'));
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
  const exe = managedExe(baseDir, platform);
  if (platform === 'darwin') {
    // sin red de seguridad de Gatekeeper para un .app modificado: firma ad hoc y sin cuarentena (mejor esfuerzo)
    await run('xattr', ['-dr', 'com.apple.quarantine', exe]);
    await run('codesign', ['--force', '--deep', '--sign', '-', exe]);
  }
  return { exe, version: release.version };
}

// ---------------------------------------------------------------- deteccion
function detectInstalled(platform, env, home) {
  env = env || process.env;
  home = home || os.homedir();
  let list = [];
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    list = [path.join(local, 'Programs', 'Vesperal', 'Vesperal.exe')];
    if (env.ProgramFiles) list.push(path.join(env.ProgramFiles, 'Vesperal', 'Vesperal.exe'));
    if (env['ProgramFiles(x86)']) list.push(path.join(env['ProgramFiles(x86)'], 'Vesperal', 'Vesperal.exe'));
  } else if (platform === 'darwin') {
    list = ['/Applications/Vesperal.app', path.join(home, 'Applications', 'Vesperal.app')];
  } else {
    list = ['Applications', '.local/bin', 'Descargas', 'Downloads'].map((d) => path.join(home, d, 'Vesperal-Linux.AppImage'));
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

// Version bajada por el propio juego (update/Vesperal.love en la carpeta de guardado).
const updCache = new Map(); // archivo -> { mtimeMs, size, ver }
function updateVersion(saveDirs) {
  let best = null;
  for (const dir of [saveDirs.merged, saveDirs.love]) {
    try {
      const f = path.join(dir, 'update', 'Vesperal.love');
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

function resolveGame(ctx) {
  const { settings, baseDir, platform, env, home, saveDirs } = ctx;
  const custom = settings.get('customGamePath');
  const customOk = custom && fs.existsSync(custom);
  let source = null, exe = null;
  if (customOk) { source = 'custom'; exe = custom; }
  else {
    const m = managedExe(baseDir, platform);
    if (fs.existsSync(m)) { source = 'managed'; exe = m; }
    else {
      const d = detectInstalled(platform, env, home);
      if (d) { source = 'detected'; exe = d; }
    }
  }
  const upd = source ? updateVersion(saveDirs) : null;
  const inst = settings.get('installed');
  const version = source === 'managed' ? maxVersion(inst && inst.version, upd) : upd;
  return { source, exe, version: version || null, customMissing: !!custom && !customOk };
}

// ---------------------------------------------------------------- arranque
let child = null;
function isRunning() { return !!child && child.exitCode === null && !child.killed; }

function cleanEnv() {
  const env = Object.assign({}, process.env);
  if (env.APPIMAGE) { // el launcher es un AppImage: no se heredan sus variables
    for (const k of ['APPIMAGE', 'APPDIR', 'ARGV0', 'OWD', 'LD_LIBRARY_PATH', 'GSETTINGS_SCHEMA_DIR']) delete env[k];
  }
  return env;
}

function spawnDetached(exe, env) {
  return new Promise((resolve) => {
    let c;
    try {
      c = spawn(exe, [], { cwd: path.dirname(exe), detached: true, stdio: 'ignore', env });
    } catch (e) { resolve({ ok: false, code: 'launch' }); return; }
    const started = Date.now();
    c.once('error', () => resolve({ ok: false, code: 'launch' }));
    c.once('spawn', () => { child = c; c.unref(); resolve({ ok: true, child: c, started }); });
    c.once('exit', () => { if (child === c) child = null; });
  });
}

async function launch(exe, platform) {
  if (!exe || !fs.existsSync(exe)) return { ok: false, code: 'notfound' };
  if (platform === 'darwin') {
    const ok = await run('open', [exe]);
    return ok ? { ok: true } : { ok: false, code: 'launch' };
  }
  if (isRunning()) return { ok: true, already: true };
  if (platform === 'linux') {
    try { fs.accessSync(exe, fs.constants.X_OK); } catch (e) { try { fs.chmodSync(exe, 0o755); } catch (e2) { /* nada */ } }
  }
  const r = await spawnDetached(exe, cleanEnv());
  if (!r.ok) return r;
  if (platform === 'linux') {
    // sin FUSE el AppImage se cierra enseguida con error: se reintenta extrayendose solo
    const c = r.child;
    c.once('exit', (code) => {
      if (code && Date.now() - r.started < 5000) {
        const env = cleanEnv();
        env.APPIMAGE_EXTRACT_AND_RUN = '1';
        spawnDetached(exe, env);
      }
    });
  }
  return { ok: true };
}

module.exports = {
  GameError, REPO, API_LATEST, ASSETS,
  normVersion, compareVersions, maxVersion,
  assetFor, parseRelease, fetchLatest, download,
  extractZipSafe, installManaged, managedExe,
  detectInstalled, checkGamePath, updateVersion, resolveGame,
  launch, isRunning,
};
