'use strict';
// Vesperal Launcher para Android: implementa window.launcher (la misma forma que launcher/preload.js) dentro del WebView,
// sin Electron ni Node. La logica pura (versiones, releases, cola de descargas, Supabase, sesion, amigos) es una copia
// adaptada de launcher/lib/{game,queue,updater,supa,auth,online}.js; lo nativo (descargar, instalar, lanzar, preferencias)
// va por window.VesperalAndroid (metodos sincronos que devuelven String) y los eventos nativos llegan a window.vesperalNative(json).
// Se carga ANTES de i18n.js: aqui no se usan textos del launcher hasta que haya una accion del usuario.
(function () {
  const N = window.VesperalAndroid;
  const ASSETS = new URL('../', location.href);           // https://appassets.androidplatform.net/assets/ (o la carpeta de pruebas)
  const GAMES_URL = new URL('games.json', ASSETS).toString();
  const EDITOR_URL = new URL('editor/index.html', ASSETS).toString();

  // ------------------------------------------------------------ puente nativo
  function nat(name) {
    try {
      const f = N && N[name];
      if (typeof f !== 'function') return '';
      const v = f.apply(N, Array.prototype.slice.call(arguments, 1));
      return v === undefined || v === null ? '' : String(v);
    } catch (e) { return ''; }
  }
  const nativeSubs = new Set();
  window.vesperalNative = function (raw) {
    let ev = raw;
    try { if (typeof raw === 'string') ev = JSON.parse(raw); } catch (e) { return; }
    if (!ev || typeof ev !== 'object') return;
    for (const f of Array.from(nativeSubs)) { try { f(ev); } catch (e) { /* un oyente no rompe a los demas */ } }
  };
  const pget = (k) => nat('prefGet', k);
  const pset = (k, v) => nat('prefSet', k, String(v));
  const prem = (k) => nat('prefRemove', k);
  const pjson = (k) => { try { const s = pget(k); return s ? JSON.parse(s) : null; } catch (e) { return null; } };
  function emitter() {
    const subs = new Set();
    return { on(cb) { subs.add(cb); return () => subs.delete(cb); }, emit(v) { for (const f of Array.from(subs)) { try { f(v); } catch (e) { /* nada */ } } } };
  }
  const infoNative = (() => { try { return JSON.parse(nat('info')) || {}; } catch (e) { return {}; } })();
  const APP_VERSION = String(infoNative.appVersion || '0.0.0');

  // el WebView de Android no siempre trae el viewport: sin el, las medidas de mobile.css no valen
  if (!document.querySelector('meta[name="viewport"]')) {
    const m = document.createElement('meta');
    m.name = 'viewport';
    m.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
    document.head.appendChild(m);
  }

  function timeoutSignal(ms) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    return { signal: ctl.signal, done() { clearTimeout(timer); } };
  }
  class GameError extends Error { constructor(code, message) { super(message || code); this.code = code; } }
  const ERR = (code) => ({ ok: false, code });
  const unsupported = () => Promise.resolve(ERR('unsupported'));

  // ------------------------------------------------------------ ajustes (SharedPreferences del lado nativo)
  const CHANNELS = ['stable', 'beta'];
  const prefs = {
    get lang() { const v = pget('lang'); return v === 'en' || v === 'es' ? v : (/^en/i.test(navigator.language || '') ? 'en' : 'es'); },
    set lang(v) { if (v === 'es' || v === 'en') pset('lang', v); },
    get channel() { const v = pget('channel'); return CHANNELS.includes(v) ? v : 'stable'; },
    set channel(v) { if (CHANNELS.includes(v)) pset('channel', v); },
    get lastGame() { const v = pget('lastGame'); return /^[a-z0-9_-]{1,40}$/.test(v) ? v : null; },
    set lastGame(v) { if (v === null) prem('lastGame'); else pset('lastGame', v); },
  };

  // ------------------------------------------------------------ biblioteca (games.json)
  const HEX_RE = /^#[0-9a-fA-F]{6}$/;
  const SCENES = ['hub', 'collection', 'shop'];
  const SCENE_KEYS = ['play', 'news', 'mods', 'design', 'settings'];
  const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  function i18nText(v, max) {
    const out = { es: '', en: '' };
    if (typeof v === 'string') { out.es = out.en = v.slice(0, max); return out; }
    if (v && typeof v === 'object') { out.es = text(v.es, max); out.en = text(v.en, max); if (!out.es) out.es = out.en; if (!out.en) out.en = out.es; }
    return out;
  }
  const artPath = (p) => (typeof p === 'string' && /^assets\/[A-Za-z0-9_\/.-]{1,150}\.(png|webp|jpg|jpeg|svg)$/.test(p) && !p.includes('..') ? p : null);
  function normGame(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{1,30}$/.test(raw.id)) return null;
    const name = text(raw.name, 40).trim();
    if (!name) return null;
    const c = raw.colors && typeof raw.colors === 'object' ? raw.colors : {};
    const a = raw.art && typeof raw.art === 'object' ? raw.art : {};
    const scenes = {};
    if (c.scenes && typeof c.scenes === 'object') for (const k of SCENE_KEYS) if (SCENES.includes(c.scenes[k])) scenes[k] = c.scenes[k];
    const button = Array.isArray(c.button) && c.button.length === 3 && c.button.every((x) => typeof x === 'string' && HEX_RE.test(x)) ? c.button.map((x) => x.toLowerCase()) : ['#e65c29', '#ff8540', '#85290f'];
    let palette = null;
    if (c.palette && typeof c.palette === 'object' && ['c0', 'c1', 'c2', 'gold'].every((k) => typeof c.palette[k] === 'string' && HEX_RE.test(c.palette[k]))) palette = c.palette;
    const an = raw.android && typeof raw.android === 'object' && /^[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,98}$/.test(String(raw.android.asset)) && /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(String(raw.android.package))
      ? { asset: raw.android.asset, package: raw.android.package } : null;
    return {
      id: raw.id, name, subtitle: i18nText(raw.subtitle, 80), description: i18nText(raw.description, 400),
      status: raw.status === 'available' ? 'available' : 'soon',
      repo: typeof raw.repo === 'string' && /^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/.test(raw.repo) ? raw.repo : null,
      tagPrefix: typeof raw.tagPrefix === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/.test(raw.tagPrefix) ? raw.tagPrefix : 'v',
      folder: text(raw.folder, 60) || name, legacyDirName: null, assets: {}, exe: {}, archs: {},
      saveIdentity: typeof raw.saveIdentity === 'string' ? raw.saveIdentity : null, legacySelfUpdateFile: null,
      mods: !!raw.mods, editor: !!raw.editor, presence: raw.presence === 'online' ? 'online' : 'offline',
      art: { logo: artPath(a.logo), hero: artPath(a.hero), icon: artPath(a.icon), badge: text(a.badge, 16) || null, screenshots: Array.isArray(a.screenshots) ? a.screenshots.map(artPath).filter(Boolean).slice(0, 16) : [] },
      colors: { accent: typeof c.accent === 'string' && HEX_RE.test(c.accent) ? c.accent.toLowerCase() : '#ffc76b', button, scenes, palette },
      android: an,
    };
  }
  let GAMES = [];
  const BY_ID = new Map();
  const ready = (async () => {
    try {
      const res = await fetch(GAMES_URL, { cache: 'no-cache' });
      const json = await res.json();
      const seen = new Set();
      for (const raw of json && Array.isArray(json.games) ? json.games : []) {
        const g = normGame(raw);
        if (g && !seen.has(g.id)) { seen.add(g.id); GAMES.push(g); BY_ID.set(g.id, g); }
      }
    } catch (e) { /* sin biblioteca: la interfaz queda vacia, como en el escritorio con games.json roto */ }
  })();
  function gameOf(id) { const d = typeof id === 'string' ? BY_ID.get(id) : null; if (!d) throw new GameError('unknown_game'); return d; }
  async function withGame(id, fn) {
    await ready;
    let d;
    try { d = gameOf(id); } catch (e) { return ERR('unknown_game'); }
    return fn(d);
  }
  const editorGame = () => GAMES.find((g) => g.editor && g.mods) || null;

  // ------------------------------------------------------------ versiones y releases de GitHub (lib/game.js)
  const normVersion = (v) => String(v || '').trim().replace(/^v/i, '');
  const TAG_VERSION_RE = /^\d+(\.\d+){0,3}(-[0-9A-Za-z.]+)?$/;
  function tagVersion(tag, prefix) {
    if (typeof tag !== 'string' || typeof prefix !== 'string' || !tag.startsWith(prefix)) return null;
    const v = tag.slice(prefix.length);
    return TAG_VERSION_RE.test(v) ? v : null;
  }
  const filterByTagPrefix = (list, prefix) => list.filter((r) => r && tagVersion(r.tag, prefix) !== null);
  const downloadPrefix = (repo) => 'https://github.com/' + repo + '/releases/download/';
  function parseRelease(j, repo, tagPrefix) {
    if (!j || typeof j !== 'object' || typeof j.tag_name !== 'string') return null;
    const tver = tagVersion(j.tag_name, typeof tagPrefix === 'string' ? tagPrefix : 'v');
    const dl = downloadPrefix(repo);
    const assets = [];
    for (const a of Array.isArray(j.assets) ? j.assets : []) {
      if (a && typeof a.name === 'string' && typeof a.browser_download_url === 'string' && a.browser_download_url.startsWith(dl)) assets.push({ name: a.name, size: Number(a.size) || 0, url: a.browser_download_url });
    }
    return {
      tag: j.tag_name, version: tver !== null ? tver : normVersion(j.tag_name), name: typeof j.name === 'string' && j.name ? j.name : j.tag_name,
      body: typeof j.body === 'string' ? j.body.slice(0, 20000) : '', published: typeof j.published_at === 'string' ? j.published_at : null,
      prerelease: !!j.prerelease,
      url: typeof j.html_url === 'string' && j.html_url.startsWith('https://github.com/') ? j.html_url : 'https://github.com/' + repo + '/releases/latest',
      assets,
    };
  }
  const slimReleases = (list) => list.map((r, i) => Object.assign({}, r, { body: r.body.slice(0, i === 0 ? 20000 : 6000) }));
  function pickLatest(releases, channel) {
    if (channel === 'beta') return releases[0] || null;
    return releases.find((r) => !r.prerelease) || null;
  }
  async function fetchReleases(def, channel) {
    if (!def || !def.repo) return { ok: false, code: 'norelease' };
    const to = timeoutSignal(15000);
    try {
      const res = await fetch('https://api.github.com/repos/' + def.repo + '/releases?per_page=100', { headers: { Accept: 'application/vnd.github+json' }, signal: to.signal });
      if (res.status === 403 || res.status === 429) return { ok: false, code: 'rate' };
      if (res.status === 404) return { ok: false, code: 'norelease' };
      if (!res.ok) return { ok: false, code: 'http', status: res.status };
      const json = await res.json();
      if (!Array.isArray(json)) return { ok: false, code: 'badresponse' };
      const releases = filterByTagPrefix(json.filter((j) => j && !j.draft).map((j) => parseRelease(j, def.repo, def.tagPrefix)).filter(Boolean), def.tagPrefix);
      const latest = pickLatest(releases, channel);
      if (!latest) return { ok: false, code: 'norelease' };
      return { ok: true, releases: slimReleases(releases), latest };
    } catch (e) { return { ok: false, code: 'network' }; } finally { to.done(); }
  }
  // cache de novedades (10 min, como main.js)
  const RELEASES_TTL_MS = 10 * 60 * 1000;
  const relCache = {
    get(id) {
      const e = pjson('rel.' + id);
      if (!e || typeof e !== 'object' || !Array.isArray(e.releases)) return null;
      return { at: Number(e.at) || 0, releases: e.releases.filter((r) => r && typeof r.tag === 'string' && typeof r.version === 'string').slice(0, 10) };
    },
    set(id, releases) { pset('rel.' + id, JSON.stringify({ at: Date.now(), releases: releases.slice(0, 10) })); },
  };

  // ------------------------------------------------------------ cola de descargas (lib/queue.js)
  const WINDOW_MS = 4000, EMIT_MS = 200, KEEP_FINISHED = 12;
  class DownloadQueue {
    constructor(opts) { this.run = opts.run; this.onChange = opts.onChange || (() => {}); this.now = opts.now || Date.now; this.jobs = []; this.active = null; this.ctl = null; this.seq = 0; this.lastEmit = 0; this.timer = null; }
    snapshot() {
      return this.jobs.map((j) => ({ id: j.id, gameId: j.gameId, status: j.status, phase: j.phase, received: j.received, total: j.total, speed: j.speed, eta: j.eta, code: j.code || null, version: j.version || null, addedAt: j.addedAt }));
    }
    _emit(force) {
      const t = this.now();
      if (!force && t - this.lastEmit < EMIT_MS) { if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this._emit(true); }, EMIT_MS); return; }
      this.lastEmit = t;
      try { this.onChange(this.snapshot()); } catch (e) { /* nada */ }
    }
    busy(gameId) { return this.jobs.some((j) => j.gameId === gameId && (j.status === 'queued' || j.status === 'active')); }
    get(id) { return this.jobs.find((j) => j.id === id) || null; }
    add(gameId) {
      const dup = this.jobs.find((j) => j.gameId === gameId && (j.status === 'queued' || j.status === 'active'));
      if (dup) return { ok: true, job: dup, existing: true };
      this.jobs = this.jobs.filter((j) => !(j.gameId === gameId && j.status !== 'queued' && j.status !== 'active'));
      const job = { id: 'j' + (++this.seq), gameId, status: 'queued', phase: null, received: 0, total: 0, speed: 0, eta: null, code: null, version: null, addedAt: this.now(), samples: [] };
      this.jobs.push(job);
      this._emit(true);
      this._pump();
      return { ok: true, job };
    }
    cancel(id) {
      const j = this.get(id);
      if (!j) return false;
      if (j.status === 'queued') { j.status = 'cancelled'; j.code = 'cancelled'; this._emit(true); return true; }
      if (j.status === 'active' && this.ctl) { this.ctl.abort(); return true; }
      return false;
    }
    retry(id) { const j = this.get(id); if (!j || (j.status !== 'error' && j.status !== 'cancelled')) return { ok: false }; return this.add(j.gameId); }
    clearFinished() { this.jobs = this.jobs.filter((j) => j.status === 'queued' || j.status === 'active'); this._emit(true); }
    _trim() {
      const fin = this.jobs.filter((j) => j.status !== 'queued' && j.status !== 'active');
      if (fin.length > KEEP_FINISHED) { const drop = new Set(fin.slice(0, fin.length - KEEP_FINISHED).map((j) => j.id)); this.jobs = this.jobs.filter((j) => !drop.has(j.id)); }
    }
    _report(job, p) {
      if (!p) return;
      if (p.phase && p.phase !== job.phase) { job.phase = p.phase; job.samples = []; job.speed = 0; job.eta = null; }
      if (typeof p.received === 'number') job.received = p.received;
      if (typeof p.total === 'number') job.total = p.total;
      if (job.phase === 'download') {
        const t = this.now();
        job.samples.push({ t, r: job.received });
        while (job.samples.length > 2 && t - job.samples[0].t > WINDOW_MS) job.samples.shift();
        const a = job.samples[0], b = job.samples[job.samples.length - 1];
        const dt = (b.t - a.t) / 1000;
        if (dt >= 0.5 && b.r >= a.r) {
          const speed = (b.r - a.r) / dt;
          job.speed = speed;
          job.eta = job.total > 0 && speed > 1 ? Math.max(0, (job.total - job.received) / speed) : null;
        }
      } else { job.speed = 0; job.eta = null; }
      this._emit(false);
    }
    async _pump() {
      if (this.active) return;
      const job = this.jobs.find((j) => j.status === 'queued');
      if (!job) return;
      this.active = job;
      this.ctl = new AbortController();
      job.status = 'active';
      job.phase = 'check';
      this._emit(true);
      try {
        const r = await this.run(job, (p) => this._report(job, p), this.ctl.signal);
        job.status = 'done';
        job.version = r && r.version ? r.version : null;
        job.code = null;
      } catch (e) {
        const code = e && e.code ? String(e.code) : 'unknown';
        job.status = code === 'cancelled' ? 'cancelled' : 'error';
        job.code = code;
        job.detail = String(e && e.message || e).slice(0, 300);
      }
      job.phase = null; job.speed = 0; job.eta = null; job.samples = [];
      this.active = null; this.ctl = null;
      this._trim();
      this._emit(true);
      this._pump();
    }
  }

  // Descarga nativa (DownloadManager o similar del lado Java): eventos dl-progress / dl-done / dl-error por jobId.
  const downloads = new Map();
  nativeSubs.add((ev) => {
    const d = ev && downloads.get(String(ev.jobId));
    if (!d) return;
    if (ev.type === 'dl-progress') d.progress(ev);
    else if (ev.type === 'dl-done') d.done(ev);
    else if (ev.type === 'dl-error') d.error(ev);
  });
  let dlSeq = 0;
  function nativeDownload(prefix, url, fileName, report, signal) {
    const key = prefix + '-' + Date.now().toString(36) + '-' + (++dlSeq);
    return new Promise((resolve, reject) => {
      const finish = (fn, v) => {
        if (!downloads.has(key)) return;
        downloads.delete(key);
        if (signal) signal.removeEventListener('abort', onAbort);
        fn(v);
      };
      const onAbort = () => { nat('cancelDownload', key); finish(reject, new GameError('cancelled')); };
      downloads.set(key, {
        progress: (ev) => report({ phase: 'download', received: Number(ev.received) || 0, total: Number(ev.total) || 0 }),
        done: (ev) => finish(resolve, String(ev.path || '')),
        error: (ev) => finish(reject, new GameError(String(ev.code || 'network'))),
      });
      if (signal) { if (signal.aborted) { onAbort(); return; } signal.addEventListener('abort', onAbort); }
      const r = nat('download', key, url, fileName);
      if (r !== 'ok') finish(reject, new GameError(r || 'network'));
    });
  }

  // Versiones instaladas: tras abrir el instalador de Android (o el desinstalador) se vigila el cambio y se avisa a la interfaz.
  const refreshBus = emitter();
  function installedVersions() { const o = {}; for (const d of GAMES) if (d.android) o[d.id] = nat('packageVersion', d.android.package); return o; }
  let watchTimer = null;
  function watchInstalled() {
    const base = installedVersions();
    let n = 0;
    if (watchTimer) clearInterval(watchTimer);
    watchTimer = setInterval(() => {
      n++;
      const cur = installedVersions();
      const changed = Object.keys(cur).some((k) => cur[k] !== base[k]);
      if (changed || n > 90) { clearInterval(watchTimer); watchTimer = null; if (changed) window.dispatchEvent(new Event('vesperal-refresh')); }
    }, 2000);
  }

  async function runInstall(job, report, signal) {
    await ready;
    const def = gameOf(job.gameId);
    const a = def.android;
    if (!a) throw new GameError('unsupported');
    report({ phase: 'check' });
    const channel = prefs.channel;
    const r = await fetchReleases(def, channel);
    let release;
    if (r.ok) { try { relCache.set(def.id, r.releases); } catch (e) { /* cache no esencial */ } release = r.latest; }
    else { const c = relCache.get(def.id); release = c ? pickLatest(c.releases, channel) : null; if (!release) throw new GameError(r.code || 'network'); }
    const asset = release.assets.find((x) => x.name === a.asset);
    if (!asset) throw new GameError('noasset');
    const stored = pjson('apk.' + def.id);
    let path = stored && stored.version === release.version && stored.path ? String(stored.path) : null;
    let fromCache = !!path;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!path) {
        report({ phase: 'download', received: 0, total: asset.size });
        path = await nativeDownload('dl-' + def.id, asset.url, asset.name, report, signal);
        if (!path) throw new GameError('network');
        pset('apk.' + def.id, JSON.stringify({ version: release.version, path }));
        fromCache = false;
      }
      if (signal.aborted) throw new GameError('cancelled');
      report({ phase: 'install' });
      const res = nat('installApk', path);
      if (res === 'ok') { watchInstalled(); return { version: release.version }; }
      if (res === 'needs-permission') { nat('openInstallPermission'); throw new GameError('perm'); }
      if (fromCache) { prem('apk.' + def.id); path = null; continue; }   // el archivo guardado ya no esta: se descarga de nuevo
      throw new GameError('install');
    }
    throw new GameError('install');
  }
  const queueBus = emitter();
  const queue = new DownloadQueue({ run: runInstall, onChange: (snap) => queueBus.emit(snap) });

  // ------------------------------------------------------------ autoactualizacion del launcher (lib/updater.js, modo "manual" de Android)
  const LAUNCHER_REPO = 'luckicla/Vesperal-Launcher';
  const LAUNCHER_ASSET = 'Vesperal-Launcher-Android.apk';
  const LAUNCHER_DL = 'https://github.com/' + LAUNCHER_REPO + '/releases/';
  function compareVersions(a, b) {
    const pa = normVersion(a).split('-'), pb = normVersion(b).split('-');
    const na = pa[0].split('.').map((n) => parseInt(n, 10) || 0), nb = pb[0].split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(na.length, nb.length); i++) { const x = na[i] || 0, y = nb[i] || 0; if (x !== y) return x > y ? 1 : -1; }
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
  // La release mas nueva (tag v<version>) con el APK de Android que sea mayor que la version instalada.
  function pickUpdate(list, current, channel) {
    if (!Array.isArray(list)) return null;
    let best = null, bestAsset = null;
    for (const j of list) {
      if (!j || typeof j.tag_name !== 'string' || j.draft || !/^v\d/.test(j.tag_name)) continue;
      if (j.prerelease && channel !== 'beta') continue;
      const asset = (Array.isArray(j.assets) ? j.assets : []).find((x) => x && x.name === LAUNCHER_ASSET && typeof x.browser_download_url === 'string' && x.browser_download_url.startsWith(LAUNCHER_DL));
      if (!asset) continue;
      if (!best || compareVersions(j.tag_name, best.tag_name) > 0) { best = j; bestAsset = asset; }
    }
    if (!best || compareVersions(best.tag_name, current) <= 0) return null;
    const page = typeof best.html_url === 'string' && best.html_url.startsWith(LAUNCHER_DL) ? best.html_url : 'https://github.com/' + LAUNCHER_REPO + '/releases/latest';
    return { version: normVersion(best.tag_name), url: bestAsset.browser_download_url, page, direct: true };
  }
  function createUpdater() {
    const st = { mode: 'manual', reason: 'android', phase: 'idle', version: null, percent: 0, speed: 0, url: null, page: null, direct: false, error: null, lastCheck: 0, manual: false };
    const bus = emitter();
    let checking = false, apk = null, permWait = false, timer = null;
    const set = (patch) => { Object.assign(st, patch); bus.emit(Object.assign({}, st)); };
    async function check(userInitiated) {
      if (checking || st.phase === 'downloading' || st.phase === 'ready') return st;
      checking = true;
      try {
        st.manual = !!userInitiated;
        set({ phase: 'checking', error: null });
        const to = timeoutSignal(15000);
        let res = null, code = null;
        try { res = await fetch('https://api.github.com/repos/' + LAUNCHER_REPO + '/releases?per_page=10', { headers: { Accept: 'application/vnd.github+json' }, signal: to.signal }); } catch (e) { code = 'network'; } finally { to.done(); }
        let json = null;
        if (res) { if (res.status === 403 || res.status === 429) code = 'rate'; else if (!res.ok) code = 'http'; else { try { json = await res.json(); } catch (e) { code = 'badresponse'; } } }
        if (code) { set({ phase: userInitiated ? 'error' : 'idle', error: code, lastCheck: Date.now() }); return st; }
        const up = pickUpdate(json, APP_VERSION, prefs.channel);
        if (up) set({ phase: 'manual', version: up.version, url: up.url, page: up.page, direct: true, error: null, lastCheck: Date.now() });
        else set({ phase: 'uptodate', version: null, error: null, lastCheck: Date.now() });
      } finally { checking = false; }
      return st;
    }
    function install() {
      if (st.phase !== 'ready' || !apk) return false;
      const r = nat('installApk', apk);
      if (r === 'ok') { permWait = false; return true; }
      if (r === 'needs-permission') { permWait = true; nat('openInstallPermission'); set({ error: 'perm' }); return true; }
      set({ phase: 'manual', error: 'install' });
      return false;
    }
    // "Descargar" en Android: baja el APK de la release y abre el instalador del sistema.
    async function openDownload() {
      if (st.phase === 'ready') return install();
      if (st.phase !== 'manual' || !st.url || !st.url.startsWith(LAUNCHER_DL)) return false;
      set({ phase: 'downloading', percent: 0, speed: 0, error: null });
      let last = { t: Date.now(), r: 0 };
      try {
        apk = await nativeDownload('upd', st.url, LAUNCHER_ASSET, (p) => {
          const now = Date.now();
          const pct = p.total > 0 ? Math.max(0, Math.min(100, Math.round(100 * p.received / p.total))) : 0;
          let speed = st.speed;
          if (now - last.t >= 1000) { speed = (p.received - last.r) / ((now - last.t) / 1000); last = { t: now, r: p.received }; }
          set({ phase: 'downloading', percent: pct, speed });
        }, null);
      } catch (e) { set({ phase: 'manual', error: e && e.code ? e.code : 'network' }); return false; }
      if (!apk) { set({ phase: 'manual', error: 'network' }); return false; }
      set({ phase: 'ready', percent: 100, error: null });
      return install();
    }
    function start() {
      setTimeout(() => { check(false); }, 8000);
      timer = setInterval(() => { check(false); }, 4 * 60 * 60 * 1000);
    }
    function onResume() { if (permWait && st.phase === 'ready' && nat('canInstall') === 'true') install(); }
    return { state: () => Object.assign({}, st), check, install, openDownload, start, onResume, onState: bus.on };
  }
  const updater = createUpdater();

  // ------------------------------------------------------------ Vesperal Online: cliente de Supabase (lib/supa.js)
  const onlineConfig = { URL: 'https://lrexctfwxiuebrnzwyha.supabase.co', ANON_KEY: 'sb_publishable_WsjYtfhs6kliZKObQztY1g_gPXZbiY7' }; // lib/online-config.js (clave publishable, publica por diseno)
  function errorCode(status, json) {
    const o = json && typeof json === 'object' ? json : {};
    const tag = String(o.error_code || o.code || '').toLowerCase();
    const msg = String(o.msg || o.message || o.error_description || o.error || '').toLowerCase();
    const has = (re) => re.test(tag) || re.test(msg);
    if (has(/invalid_credentials|invalid login credentials/)) return 'bad_credentials';
    if (has(/email_not_confirmed|not confirmed/)) return 'email_not_confirmed';
    if (has(/user_already_exists|email_exists|email_taken|already registered|already been registered/)) return 'email_taken';
    if (has(/weak_password|password should be|weak password/)) return 'weak_password';
    if (status === 429 || has(/over_email_send_rate_limit|over_request_rate_limit|rate limit|security purposes/)) return 'rate_limited';
    if (has(/signup_disabled|signups not allowed|signups are disabled/)) return 'signup_disabled';
    if (has(/email_address_invalid|unable to validate email|invalid email|invalid_email/)) return 'bad_email';
    if (has(/refresh_token_not_found|refresh_token_already_used|session_not_found|session_expired|invalid refresh token|refresh token not found|already used/)) return 'session_expired';
    if (has(/otp_expired|expired/)) return 'link_expired';
    if (has(/flow_state|code verifier|bad_code_verifier|invalid flow/)) return 'flow_failed';
    if (has(/23505|duplicate key|username.*(taken|exists|duplicate|in use)|taken/)) return 'username_taken';
    if (has(/username.*(invalid|format|length|short|long|reserved)|invalid_username|bad_username/)) return 'username_invalid';
    if (has(/already.*friend|already_friends/)) return 'already_friends';
    if (has(/already.*request|already_requested|pending/)) return 'already_requested';
    if (has(/block/)) return 'blocked';
    if (has(/room.*full|room_full/)) return 'room_full';
    if (has(/room.*(not found|closed|started)|no_room/)) return 'room_gone';
    if (has(/not found|not_found|no existe|no rows/)) return 'not_found';
    if (status === 401 || status === 403) return 'unauthorized';
    if (status >= 500) return 'server';
    return 'unknown';
  }
  function createSupa(config) {
    let skewMs = 0;
    const configured = () => {
      const u = String(config.URL || '');
      return !!(config.ANON_KEY && !/^sb_secret_/.test(String(config.ANON_KEY)) && /^https:\/\/[^/\s]+/.test(u));
    };
    const base = () => String(config.URL).replace(/\/+$/, '');
    async function send(pathq, o) {
      if (!configured()) return { ok: false, status: 0, code: 'not_configured' };
      const to = timeoutSignal(15000);
      try {
        const headers = Object.assign({ apikey: config.ANON_KEY }, o.headers || {});
        if (o.token && !String(o.token).startsWith('sb_')) headers.Authorization = 'Bearer ' + o.token;
        let body;
        if (o.body !== undefined) { body = JSON.stringify(o.body); headers['Content-Type'] = 'application/json'; }
        const res = await fetch(base() + pathq, { method: o.method || 'GET', headers, body, signal: to.signal, redirect: 'error' });
        const d = res.headers && res.headers.get ? Date.parse(res.headers.get('date') || '') : NaN;
        if (isFinite(d)) skewMs = d - Date.now();
        return { res, status: res.status, ok: res.ok };
      } catch (e) { return { ok: false, status: 0, code: 'network' }; } finally { to.done(); }
    }
    async function request(pathq, o) {
      o = o || {};
      const r = await send(pathq, Object.assign({}, o, { headers: Object.assign({ Accept: 'application/json' }, o.headers || {}) }));
      if (!r.res) return { ok: false, status: r.status, json: null, code: r.code };
      let json = null;
      try { const tx = await r.res.text(); json = tx ? JSON.parse(tx) : null; } catch (e) { json = null; }
      return { ok: r.ok, status: r.status, json, code: r.ok ? null : errorCode(r.status, json) };
    }
    async function raw(pathq, o) {
      o = o || {};
      const r = await send(pathq, o);
      if (!r.res) return { ok: false, status: r.status, code: r.code };
      if (!r.ok) return { ok: false, status: r.status, code: errorCode(r.status, null) };
      const len = Number(r.res.headers.get('content-length')) || 0;
      if (len > (o.max || 524288)) return { ok: false, status: r.status, code: 'too_big' };
      try {
        const buf = new Uint8Array(await r.res.arrayBuffer());
        if (buf.length > (o.max || 524288)) return { ok: false, status: r.status, code: 'too_big' };
        return { ok: true, status: r.status, buf, type: String(r.res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() };
      } catch (e) { return { ok: false, status: r.status, code: 'network' }; }
    }
    const rpc = (name, args, token) => request('/rest/v1/rpc/' + encodeURIComponent(name), { method: 'POST', body: args || {}, token });
    return { configured, base, request, raw, rpc, serverNow: () => Date.now() + skewMs };
  }

  // ------------------------------------------------------------ sesion (lib/auth.js). Sin servidor local: nada de enlace magico ni OAuth.
  const RENEW_MARGIN_S = 120;
  const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;
  const INTERNAL_DOMAIN = 'u.vesperal.invalid';
  const NAME_RE_AUTH = /^[a-z0-9_-]{3,16}$/;
  const validName = (n) => NAME_RE_AUTH.test(n) && /[a-z0-9]/.test(n);
  const internalEmail = (n) => String(n).trim().toLowerCase() + '@' + INTERNAL_DOMAIN;
  const isInternalEmail = (e) => typeof e === 'string' && e.trim().toLowerCase().endsWith('@' + INTERNAL_DOMAIN);
  const PW_MIN = 8, PW_MAX = 72;
  function normalizeSession(j) {
    if (!j || typeof j !== 'object' || typeof j.access_token !== 'string' || typeof j.refresh_token !== 'string') return null;
    if (!j.user || typeof j.user.id !== 'string') return null;
    let exp = Number(j.expires_at);
    if (!isFinite(exp) || exp <= 0) exp = Math.floor(Date.now() / 1000) + (Number(j.expires_in) || 3600);
    return { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Math.floor(exp), user: { id: j.user.id, email: typeof j.user.email === 'string' ? j.user.email : '' } };
  }
  function createAuth(supa) {
    const stateBus = emitter(), eventBus = emitter();
    const nowS = () => Math.floor(Date.now() / 1000);
    let session = null, profile = null, profileLoaded = false, timer = null, refreshing = null, needsPw = false;
    const emitState = () => stateBus.emit(state());
    const event = (ev) => eventBus.emit(ev);

    function state() {
      const u = session ? {
        id: session.user.id, email: isInternalEmail(session.user.email) ? '' : session.user.email, noEmail: isInternalEmail(session.user.email) || !session.user.email,
        username: profile ? profile.username : null, displayName: profile ? profile.displayName : null, avatarPath: profile ? profile.avatarPath : null,
      } : null;
      return { configured: supa.configured(), signedIn: !!session, user: u, needsUsername: !!session && profileLoaded && !(profile && profile.username), needsPassword: !!session && needsPw, flow: null, secure: true };
    }
    // la sesion se guarda en las preferencias privadas de la app (el modo de la app impide que otra la lea)
    function persist() { try { if (!session) prem('online.session'); else pset('online.session', JSON.stringify({ v: 1, session })); } catch (e) { /* nada */ } }
    function loadStored() { const j = pjson('online.session'); return j && j.v === 1 ? normalizeSession(j.session) : null; }
    function setSession(s) {
      const changedUser = !session || session.user.id !== s.user.id;
      session = s;
      if (changedUser) { profile = null; profileLoaded = false; }
      persist();
      schedule();
    }
    function clearSession() { session = null; profile = null; profileLoaded = false; needsPw = false; if (timer) { clearTimeout(timer); timer = null; } prem('online.session'); }

    const secondsLeft = () => (session ? session.expires_at - nowS() : -1);
    function schedule(retryS) {
      if (timer) { clearTimeout(timer); timer = null; }
      if (!session) return;
      const wait = retryS || Math.max(5, secondsLeft() - RENEW_MARGIN_S);
      timer = setTimeout(() => { timer = null; refresh(); }, Math.min(wait, 2000000) * 1000);
    }
    function refresh() {
      if (!session) return Promise.resolve({ ok: false, code: 'no_session' });
      if (refreshing) return refreshing;
      const sentWith = session.refresh_token;
      refreshing = (async () => {
        const r = await supa.request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: sentWith } });
        if (r.ok) {
          const s = normalizeSession(r.json);
          if (s) { if (session) setSession(s); emitState(); return { ok: true }; }
          schedule(60);
          return { ok: false, code: 'unknown' };
        }
        if (r.status === 400 || r.status === 401 || r.status === 403) {
          if (session && session.refresh_token === sentWith) { clearSession(); emitState(); event({ type: 'session-expired' }); }
          return { ok: false, code: 'session_expired' };
        }
        schedule(30);
        return { ok: false, code: r.code || 'network' };
      })().finally(() => { refreshing = null; });
      return refreshing;
    }
    async function accessToken() {
      if (!session) return null;
      if (secondsLeft() > 60) return session.access_token;
      const r = await refresh();
      return r.ok && session ? session.access_token : (session && secondsLeft() > 0 ? session.access_token : null);
    }
    async function loadProfile() {
      if (!session) return;
      const token = await accessToken();
      if (!token) return;
      const r = await supa.rpc('get_profile', { user_id: session.user.id }, token);
      if (!session) return;
      if (r.ok) {
        let o = Array.isArray(r.json) ? r.json[0] : r.json;
        if (o && typeof o === 'object' && o.profile && typeof o.profile === 'object') o = o.profile;
        const str = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null);
        profile = o && typeof o === 'object' ? { username: str(o.username, 16), displayName: str(o.display_name, 40), avatarPath: str(o.avatar_path, 120) } : { username: null, displayName: null, avatarPath: null };
        profileLoaded = true;
      } else if (r.code === 'not_found') { profile = { username: null, displayName: null, avatarPath: null }; profileLoaded = true; }
      emitState();
    }
    async function adopt(s) { setSession(s); await loadProfile(); emitState(); event({ type: 'signed-in' }); }

    async function passwordGrant(email, password) {
      const r = await supa.request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
      if (!r.ok) return { ok: false, code: r.code };
      const s = normalizeSession(r.json);
      return s ? { ok: true, s } : { ok: false, code: 'unknown' };
    }
    async function signIn(who, password) {
      who = String(who || '').trim();
      if (!who || typeof password !== 'string' || !password) return { ok: false, code: 'bad_credentials' };
      let res;
      if (who.includes('@')) {
        if (!EMAIL_RE.test(who)) return { ok: false, code: 'bad_email' };
        res = await passwordGrant(who, password);
      } else {
        const name = who.toLowerCase();
        if (!validName(name)) return { ok: false, code: 'bad_credentials' };
        res = await passwordGrant(internalEmail(name), password);
        if (!res.ok && res.code === 'bad_credentials') {
          const k = await supa.rpc('login_email', { name, password });
          const j = k.ok && k.json && typeof k.json === 'object' ? k.json : null;
          if (j && j.ok === true && typeof j.email === 'string' && j.email.toLowerCase() !== internalEmail(name)) res = await passwordGrant(j.email, password);
          else if (j && j.reason === 'locked') res = { ok: false, code: 'locked' };
        }
      }
      if (!res.ok) return { ok: false, code: res.code };
      await adopt(res.s);
      return { ok: true };
    }
    async function nameAvailable(name) {
      name = String(name || '').trim().toLowerCase();
      if (!validName(name)) return { ok: true, status: 'invalid' };
      const r = await supa.rpc('username_available', { name });
      if (!r.ok) return { ok: false, code: r.code };
      const j = r.json && typeof r.json === 'object' ? r.json : {};
      return { ok: true, status: j.available === true ? 'free' : j.reason === 'invalid' ? 'invalid' : 'taken' };
    }
    async function signUp(name, password, email) {
      name = String(name || '').trim();
      const lower = name.toLowerCase();
      if (!validName(lower)) return { ok: false, code: 'username_invalid' };
      if (typeof password !== 'string' || password.length < PW_MIN || password.length > PW_MAX) return { ok: false, code: 'weak_password' };
      email = String(email || '').trim();
      if (email && (!EMAIL_RE.test(email) || isInternalEmail(email))) return { ok: false, code: 'bad_email' };
      if (!supa.configured()) return { ok: false, code: 'not_configured' };
      const r = await supa.request('/auth/v1/signup', { method: 'POST', body: { email: internalEmail(lower), password, data: { username: name } } });
      const s = r.ok ? normalizeSession(r.json) : null;
      if (!s) {
        let code = r.ok ? 'unknown' : r.code;
        if (r.ok && r.json && Array.isArray(r.json.identities) && r.json.identities.length === 0) code = 'username_taken';
        if (code === 'email_taken') code = 'username_taken';
        else if (code === 'server' || code === 'unknown' || code === 'bad_email') {
          const a = await nameAvailable(lower);
          if (a.ok && a.status === 'taken') code = 'username_taken'; else if (a.ok && a.status === 'invalid') code = 'username_invalid';
        }
        return { ok: false, code };
      }
      setSession(s);
      const out = { ok: true, emailError: null };
      if (email) { const e = await setEmail(email, password); if (!e.ok) out.emailError = e.code; }
      await loadProfile();
      emitState();
      event({ type: 'signed-in' });
      return out;
    }
    async function setEmail(email, password) {
      email = String(email || '').trim();
      if (!EMAIL_RE.test(email) || isInternalEmail(email)) return { ok: false, code: 'bad_email' };
      if (typeof password !== 'string' || !password) return { ok: false, code: 'bad_credentials' };
      const token = await accessToken();
      if (!token) return { ok: false, code: 'unauthorized' };
      const r = await supa.rpc('set_account_email', { email, password }, token);
      if (!r.ok) return { ok: false, code: r.code };
      const j = r.json && typeof r.json === 'object' ? r.json : {};
      if (j.ok === true && typeof j.email === 'string') { if (session) { session.user.email = j.email; persist(); } emitState(); return { ok: true }; }
      return { ok: false, code: j.reason === 'locked' ? 'locked' : 'bad_credentials' };
    }
    async function setPassword(password) {
      if (typeof password !== 'string' || password.length < PW_MIN || password.length > PW_MAX) return { ok: false, code: 'weak_password' };
      const token = await accessToken();
      if (!token) return { ok: false, code: 'unauthorized' };
      const r = await supa.request('/auth/v1/user', { method: 'PUT', token, body: { password } });
      if (!r.ok) return { ok: false, code: r.code };
      needsPw = false;
      emitState();
      return { ok: true };
    }
    // enlace por correo / recuperar contrasena: necesitan un servidor local de retorno (http://localhost) que no existe en Android
    const magicLink = async () => ({ ok: false, code: 'unsupported' });
    const recover = async () => ({ ok: false, code: 'unsupported' });
    const cancelFlow = () => ({ ok: true });
    async function signOut() {
      const s = session;
      clearSession();
      emitState();
      if (s) supa.request('/auth/v1/logout?scope=local', { method: 'POST', token: s.access_token }).catch(() => {});
      return { ok: true };
    }
    async function init() {
      const s = loadStored();
      if (!s) { emitState(); return; }
      session = s;
      emitState();
      if (secondsLeft() < RENEW_MARGIN_S) await refresh(); else schedule();
      if (session) await loadProfile();
    }
    // al volver a la app los temporizadores pueden haberse parado: se renueva si toca
    function wake() { if (!session) return; if (secondsLeft() < RENEW_MARGIN_S) refresh(); else schedule(); }
    return { state, init, wake, signIn, signUp, nameAvailable, setEmail, setPassword, magicLink, recover, cancelFlow, signOut, refresh, accessToken, loadProfile, userId: () => (session ? session.user.id : null), onState: stateBus.on, onEvent: eventBus.on };
  }

  // ------------------------------------------------------------ cuenta, amigos y presencia (lib/online.js)
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const NAME_RE = /^[a-z0-9_-]{3,16}$/;
  const PREFIX_RE = /^[A-Za-z0-9_-]{2,16}$/;
  const WHERES = ['launcher', 'offline', 'online', 'lobby', 'match'];
  const BEAT_MS = 15000, FRESH_S = 50, AVATAR_TTL_MS = 10 * 60 * 1000, AVATAR_MISS_MS = 3 * 60 * 1000, AVATAR_MAX = 300;
  const str = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null);
  const COS_KINDS = ['frame', 'title', 'card_back', 'emblem', 'background', 'poker_back', 'foil_style', 'nameplate', 'entry_fx', 'win_fx', 'phrase'];
  const COS_ID_RE = /^[a-z_]{3,16}:[a-z0-9_]{1,40}$/;
  const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);
  const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };

  function createOnline(supa, auth) {
    async function call(name, args) {
      let token = await auth.accessToken();
      if (!token) return { ok: false, code: 'unauthorized' };
      let r = await supa.rpc(name, args, token);
      if (r.status === 401) {
        const rf = await auth.refresh();
        token = rf.ok ? await auth.accessToken() : null;
        if (!token) return { ok: false, code: 'unauthorized' };
        r = await supa.rpc(name, args, token);
      }
      return r;
    }
    async function get(pathq) {
      const token = await auth.accessToken();
      if (!token) return { ok: false, code: 'unauthorized' };
      return supa.request(pathq, { token });
    }
    function pickPresence(row) {
      if (!row || typeof row !== 'object') return null;
      let p = row.presence;
      if (Array.isArray(p)) p = p[0];
      const src = p && typeof p === 'object' ? p : row;
      const where = src.where !== undefined ? src.where : row.presence_where;
      if (typeof where !== 'string' || !WHERES.includes(where)) return null;
      if (row.online === false || src.online === false) return null;
      const at = Date.parse(src.updated_at || row.presence_updated_at || row.last_seen || '');
      if (isFinite(at) && (supa.serverNow() - at) / 1000 > FRESH_S) return null;
      return { where, detail: str(src.detail, 40), roomId: isUuid(src.room_id) ? src.room_id : null };
    }
    function relationOf(row, myId, dflt) {
      const f = row.friendship && typeof row.friendship === 'object' ? row.friendship : {};
      const st = String(row.status || row.friendship_status || f.status || '').toLowerCase();
      if (row.is_friend === true || row.friend === true || row.friends === true || st === 'accepted') return 'friend';
      if (st === 'blocked') return 'blocked';
      if (st === 'pending') {
        const by = row.requested_by || f.requested_by;
        if (by) return by === myId ? 'outgoing' : 'incoming';
        const d = String(row.direction || row.request || '').toLowerCase();
        return d === 'outgoing' || d === 'sent' ? 'outgoing' : 'incoming';
      }
      return dflt;
    }
    function pickCosmetics(row) {
      const c = row && typeof row.cosmetics === 'object' && row.cosmetics ? row.cosmetics : {};
      const out = {};
      for (const k of COS_KINDS) { const v = c[k] !== undefined ? c[k] : row[k + '_item']; if (typeof v === 'string' && COS_ID_RE.test(v) && v.startsWith(k + ':')) out[k] = v; }
      return out;
    }
    function pickItems(row, cos) {
      const it = row && typeof row.items === 'object' && row.items ? row.items : {};
      const out = {};
      for (const id of Object.values(cos)) {
        const x = it[id];
        if (!x || typeof x !== 'object') continue;
        const r = Number(x.rarity), su = Number(x.suit);
        out[id] = { name: str(x.name, 60), rarity: r >= 1 && r <= 4 ? Math.floor(r) : null, suit: su >= 1 && su <= 4 ? Math.floor(su) : null };
      }
      return out;
    }
    function pickStats(row) {
      const s = row && typeof row.stats === 'object' && row.stats ? row.stats : row || {};
      const n = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.max(0, Math.floor(Number(v))) : null);
      const st = { rating: n(s.rating), wins: n(s.wins), losses: n(s.losses), rank: n(s.rank), league: str(s.league, 20) };
      return st.rating === null && st.wins === null ? null : st;
    }
    function normUser(row, myId, dflt) {
      if (!row || typeof row !== 'object') return null;
      const id = isUuid(row.id) ? row.id : isUuid(row.user_id) ? row.user_id : isUuid(row.friend_id) ? row.friend_id : null;
      if (!id) return null;
      const cosmetics = pickCosmetics(row);
      return {
        id, username: str(row.username, 16), displayName: str(row.display_name, 40), avatarPath: str(row.avatar_path, 120), createdAt: str(row.created_at, 40),
        presence: pickPresence(row), rel: relationOf(row, myId, dflt), cosmetics, items: pickItems(row, cosmetics), stats: pickStats(row), isBot: row.is_bot === true,
      };
    }
    const asRows = (j) => (Array.isArray(j) ? j : j && typeof j === 'object' ? (Array.isArray(j.rows) ? j.rows : Array.isArray(j.data) ? j.data : [j]) : []);

    async function checkUsername(name) {
      name = String(name || '').trim().toLowerCase();
      if (!NAME_RE.test(name)) return { ok: true, status: 'invalid' };
      const r = await call('search_users', { prefix: name, limit: 6 });
      if (!r.ok) return { ok: false, code: r.code };
      const me = auth.userId();
      const hit = asRows(r.json).map((x) => normUser(x, me, 'none')).find((u) => u && u.username && u.username.toLowerCase() === name);
      return { ok: true, status: hit ? (hit.id === me ? 'mine' : 'taken') : 'free' };
    }
    async function claimUsername(name) {
      name = String(name || '').trim().toLowerCase();
      if (!NAME_RE.test(name)) return { ok: false, code: 'username_invalid' };
      const r = await call('claim_username', { name });
      if (!r.ok) return { ok: false, code: r.code };
      await auth.loadProfile();
      return { ok: true };
    }
    async function search(prefix) {
      prefix = String(prefix || '').trim().replace(/^@/, '');
      if (!PREFIX_RE.test(prefix)) return { ok: true, users: [] };
      const r = await call('search_users', { prefix, limit: 8 });
      if (!r.ok) return { ok: false, code: r.code };
      const me = auth.userId();
      return { ok: true, users: asRows(r.json).map((x) => normUser(x, me, 'none')).filter((u) => u && u.id !== me && u.rel !== 'blocked').slice(0, 8) };
    }
    const RANK = { match: 0, lobby: 1, online: 2, offline: 3, launcher: 4 };
    const byState = (a, b) => {
      const ra = a.presence ? RANK[a.presence.where] : 9, rb = b.presence ? RANK[b.presence.where] : 9;
      return ra - rb || String(a.displayName || a.username || '').localeCompare(String(b.displayName || b.username || ''));
    };
    async function myPresence() {
      const me = auth.userId();
      if (!me) return null;
      const r = await get('/rest/v1/presence?select=where,detail,room_id,updated_at&user_id=eq.' + me + '&limit=1');
      const row = r.ok ? asRows(r.json)[0] : null;
      const p = row ? pickPresence(row) : null;
      return p ? { where: p.where, roomId: p.roomId } : null;
    }
    async function friends() {
      const me = auth.userId();
      if (!me) return { ok: false, code: 'unauthorized' };
      const [fl, pend, mine] = await Promise.all([call('friends_list', {}), get('/rest/v1/friendships?select=a,b,requested_by&status=eq.pending'), myPresence()]);
      if (!fl.ok) return { ok: false, code: fl.code };
      const map = new Map();
      for (const row of asRows(fl.json)) { const u = normUser(row, me, 'friend'); if (u && u.id !== me && u.rel !== 'blocked') map.set(u.id, u); }
      if (pend.ok) {
        const missing = [];
        for (const row of asRows(pend.json).slice(0, 40)) {
          const other = row.a === me ? row.b : row.a;
          if (!isUuid(other) || other === me || map.has(other)) continue;
          missing.push({ id: other, rel: row.requested_by === me ? 'outgoing' : 'incoming' });
        }
        await Promise.all(missing.slice(0, 20).map(async (m) => {
          const r = await call('get_profile', { user_id: m.id });
          const o = r.ok ? normUser(Array.isArray(r.json) ? r.json[0] : (r.json && r.json.profile) || r.json, me, m.rel) : null;
          if (o) { o.rel = m.rel; map.set(o.id, o); }
        }));
      }
      const all = Array.from(map.values());
      const named = (a, b) => String(a.displayName || a.username || '').localeCompare(String(b.displayName || b.username || ''));
      return { ok: true, friends: all.filter((u) => u.rel === 'friend').sort(byState), incoming: all.filter((u) => u.rel === 'incoming').sort(named), outgoing: all.filter((u) => u.rel === 'outgoing').sort(named), me: mine };
    }
    const act = async (name, args) => { const r = await call(name, args); return r.ok ? { ok: true } : { ok: false, code: r.code }; };
    const request = (id) => (isUuid(id) ? act('friend_request', { user_id: id }) : { ok: false, code: 'unknown' });
    const respond = (id, accept) => (isUuid(id) ? act('friend_respond', { user_id: id, accept: !!accept }) : { ok: false, code: 'unknown' });
    const remove = (id) => (isUuid(id) ? act('friend_remove', { user_id: id }) : { ok: false, code: 'unknown' });
    async function invite(id) {
      if (!isUuid(id)) return { ok: false, code: 'unknown' };
      const mine = await myPresence();
      if (!mine || !mine.roomId) return { ok: false, code: 'no_room' };
      return act('invite_send', { user_id: id, room_id: mine.roomId });
    }
    // Unirse: se entra en la sala por la RPC y, si Vesperal Online esta instalado, se abre. Sin el, no hay a donde ir.
    async function join(roomId) {
      if (!isUuid(roomId)) return { ok: false, code: 'unknown' };
      const online = GAMES.find((g) => g.presence === 'online' && g.android);
      if (!online || !nat('packageVersion', online.android.package)) return { ok: false, code: 'unsupported' };
      const r = await act('room_join', { code_or_id: roomId });
      if (r.ok) nat('launch', online.android.package);
      return r;
    }
    async function publicProfile(args) {
      const token = await auth.accessToken().catch(() => null);
      let r = await supa.rpc('get_public_profile', args, token || null);
      if (r.status === 401 && token) { const rf = await auth.refresh(); r = await supa.rpc('get_public_profile', args, rf.ok ? await auth.accessToken() : null); }
      return r;
    }
    async function profile(id) {
      if (!isUuid(id)) return { ok: false, code: 'unknown' };
      let r = await publicProfile({ user_id: id });
      if (!r.ok && r.status === 404) r = await call('get_profile', { user_id: id });
      if (!r.ok) return { ok: false, code: r.code };
      let o = Array.isArray(r.json) ? r.json[0] : r.json;
      if (o && o.profile && typeof o.profile === 'object') o = o.profile;
      const u = normUser(o && typeof o === 'object' && !o.id && !o.user_id ? Object.assign({ id }, o) : o, auth.userId(), 'none');
      if (u && o && o.is_self) u.rel = 'self';
      return u ? { ok: true, user: u } : { ok: false, code: 'not_found' };
    }
    async function findProfile(name) {
      name = String(name || '').trim().replace(/^@/, '').toLowerCase();
      if (name && !NAME_RE.test(name)) return { ok: false, code: 'not_found' };
      if (!name && !auth.userId()) return { ok: false, code: 'unauthorized' };
      const r = name ? await publicProfile({ username: name }) : await publicProfile({ user_id: auth.userId() });
      if (!r.ok) return { ok: false, code: r.status === 404 ? 'server_old' : r.code };
      const o = Array.isArray(r.json) ? r.json[0] : r.json;
      const u = normUser(o, auth.userId(), 'none');
      if (u && o && o.is_self) u.rel = 'self';
      return u ? { ok: true, user: u } : { ok: false, code: 'not_found' };
    }

    // fotos de perfil (Storage avatars/<uid>.png) como data: URL
    const avatarCache = new Map(), avatarBusy = new Map();
    const magic = (b) => (b.length > 12 && ((b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) ? 'image/png'
      : (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ? 'image/jpeg'
      : (String.fromCharCode(b[0], b[1], b[2], b[3]) === 'RIFF' && String.fromCharCode(b[8], b[9], b[10], b[11]) === 'WEBP') ? 'image/webp' : null));
    async function fetchAvatar(name) {
      const token = await auth.accessToken();
      let r = token ? await supa.raw('/storage/v1/object/authenticated/avatars/' + name, { token }) : { ok: false };
      if (!r.ok) r = await supa.raw('/storage/v1/object/public/avatars/' + name, {});
      const type = r.ok ? magic(r.buf) : null;
      return type ? 'data:' + type + ';base64,' + b64(r.buf) : null;
    }
    async function avatar(uid, avatarPath) {
      if (!isUuid(uid) || !avatarPath) return { ok: true, url: null };
      const name = String(avatarPath).replace(/^\/?avatars\//, '');
      if (!/^[0-9a-f-]{36}\.(png|jpe?g|webp)$/i.test(name) || !name.toLowerCase().startsWith(uid.toLowerCase())) return { ok: true, url: null };
      const key = name.toLowerCase();
      const hit = avatarCache.get(key);
      if (hit && Date.now() - hit.at < (hit.url ? AVATAR_TTL_MS : AVATAR_MISS_MS)) return { ok: true, url: hit.url };
      if (!avatarBusy.has(key)) {
        avatarBusy.set(key, fetchAvatar(name).catch(() => null).then((url) => {
          avatarCache.set(key, { at: Date.now(), url });
          while (avatarCache.size > AVATAR_MAX) avatarCache.delete(avatarCache.keys().next().value);
          avatarBusy.delete(key);
          return url;
        }));
      }
      return { ok: true, url: await avatarBusy.get(key) };
    }

    // presencia: el launcher solo sabe decir "en el launcher" (no hay forma de saber si el otro juego esta abierto; el juego manda la suya)
    let beatTimer = null, beating = false;
    async function beat() {
      if (beating || !auth.userId() || !supa.configured()) return;
      beating = true;
      try {
        const token = await auth.accessToken();
        if (!token) return;
        await supa.rpc('heartbeat', { where: 'launcher', detail: 'launcher', room_id: null }, token);
      } finally { beating = false; }
    }
    function startPresence() { if (beatTimer) return; beat(); beatTimer = setInterval(beat, BEAT_MS); }
    function stopPresence() { if (beatTimer) { clearInterval(beatTimer); beatTimer = null; } }
    function onAuthChange(st) { if (st.signedIn && st.configured) startPresence(); else stopPresence(); }
    return { checkUsername, claimUsername, search, friends, request, respond, remove, invite, join, profile, findProfile, avatar, onAuthChange, wake: beat };
  }

  const supa = createSupa(onlineConfig);
  const auth = createAuth(supa);
  const online = createOnline(supa, auth);
  auth.onState((st) => online.onAuthChange(st));
  const S = (v, n) => String(v === undefined || v === null ? '' : v).slice(0, n);
  // igual que handleOnline de main.js: un fallo inesperado no rompe la interfaz
  const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { return ERR('unknown'); } };

  // ------------------------------------------------------------ editor (taller de mods) a pantalla completa
  let editorEl = null;
  function editorShow() {
    if (editorEl) return true;
    const T = (k) => (window.I18N ? window.I18N.t(k) : k);
    const mk = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
    const back = mk('button', 'aed-btn');
    back.type = 'button';
    back.setAttribute('aria-label', T('close'));
    const img = mk('img'); img.src = 'assets/icons/back.png'; img.alt = ''; img.width = 24; img.height = 24;
    back.appendChild(img);
    back.addEventListener('click', () => editorHide());
    const title = mk('b', 'aed-title outline'); title.style.setProperty('--o', '1px'); title.textContent = T('design_title');
    const bar = mk('div', 'aed-bar');
    bar.append(back, title);
    const frame = mk('iframe', 'aed-frame');
    frame.src = EDITOR_URL;
    frame.setAttribute('title', T('design_title'));
    editorEl = mk('div');
    editorEl.id = 'androidEditor';
    editorEl.append(bar, frame);
    document.body.appendChild(editorEl);
    return true;
  }
  function editorHide() {
    if (!editorEl) return true;
    editorEl.remove();
    editorEl = null;
    return true;
  }
  // para vesperalBack (app.js): cierra el taller si esta abierto y dice si lo hizo
  window.VesperalWeb = { editorOpen: () => !!editorEl, closeEditor: () => { if (!editorEl) return false; editorHide(); return true; } };

  // ------------------------------------------------------------ estado (misma forma que buildState() de main.js)
  function gameState(def) {
    const a = def.android;
    const out = { id: def.id, assetName: a ? a.asset : null, supported: !!a, queued: queue.busy(def.id), modsDir: null };
    if (def.status !== 'available') return Object.assign(out, { source: null, exe: null, version: null, customMissing: false, customPath: null, running: false, installDir: null, defaultDir: null, customDir: false });
    const v = a ? nat('packageVersion', a.package) : '';
    return Object.assign(out, { source: v ? 'managed' : null, exe: null, version: v ? normVersion(v) : null, customMissing: false, customPath: null, running: false, installDir: null, defaultDir: null, customDir: false });
  }
  function buildState() {
    return {
      launcherVersion: APP_VERSION, platform: 'android', arch: String(infoNative.abi || ''), lang: prefs.lang,
      prefs: { closeOnPlay: 'keep', channel: prefs.channel, libraryDir: null, defaultLibraryDir: '', lastGame: prefs.lastGame },
      games: GAMES.map((def) => Object.assign({}, def, { state: gameState(def) })),
      queue: queue.snapshot(), updater: updater.state(), editorAvailable: true, editorGameId: editorGame() ? editorGame().id : null,
    };
  }

  // ------------------------------------------------------------ eventos nativos: volver a la app
  nativeSubs.add((ev) => {
    if (ev.type !== 'resume') return;
    auth.wake();
    online.wake();
    updater.onResume();
    // un permiso de instalacion recien concedido: se reintenta el trabajo que se quedo esperandolo
    if (nat('canInstall') === 'true') for (const j of queue.jobs.slice()) if (j.status === 'error' && j.code === 'perm') queue.retry(j.id);
    window.dispatchEvent(new Event('vesperal-refresh'));
  });

  // ------------------------------------------------------------ window.launcher (misma forma que launcher/preload.js)
  const dead = () => () => {};
  window.launcher = {
    getState: async () => { await ready; return buildState(); },
    setLang: async (lang) => { prefs.lang = String(lang); return prefs.lang; },
    setPref: async (key, value) => {
      key = String(key); value = value === null ? null : String(value);
      if (key === 'channel') { prefs.channel = value; updater.check(false); }
      else if (key === 'lastGame') { await ready; if (value === null || BY_ID.has(value)) prefs.lastGame = value; }
      return true;
    },
    chooseLibraryDir: unsupported,
    resetLibraryDir: async () => true,
    openExternal: async (url) => { try { const u = new URL(String(url)); if (u.protocol === 'https:') nat('openUrl', u.toString()); } catch (e) { /* url no valida */ } return true; },
    releasesCached: (id) => withGame(String(id), (def) => {
      const c = relCache.get(def.id);
      if (!c) return ERR('nocache');
      return { ok: true, cached: true, at: c.at, releases: c.releases, latest: pickLatest(c.releases, prefs.channel) };
    }),
    releases: (id, force) => withGame(String(id), async (def) => {
      if (!def.repo) return ERR('norelease');
      const channel = prefs.channel;
      const c = relCache.get(def.id);
      if (!force && c && Date.now() - c.at < RELEASES_TTL_MS) return { ok: true, cached: true, at: c.at, releases: c.releases, latest: pickLatest(c.releases, channel) };
      const r = await fetchReleases(def, channel);
      if (r.ok) { try { relCache.set(def.id, r.releases); } catch (e) { /* nada */ } return { ok: true, at: Date.now(), releases: r.releases, latest: r.latest }; }
      return { ok: false, code: r.code, cached: c ? { at: c.at, releases: c.releases, latest: pickLatest(c.releases, channel) } : null };
    }),

    queue: {
      add: (id) => withGame(String(id), (def) => {
        if (def.status !== 'available' || !def.android) return ERR('unsupported');
        return { ok: true, id: queue.add(def.id).job.id };
      }),
      cancel: async (jobId) => queue.cancel(String(jobId)),
      retry: async (jobId) => queue.retry(String(jobId)),
      clear: async () => { queue.clearFinished(); return true; },
      onUpdate: (cb) => queueBus.on(cb),
    },

    game: {
      play: (id) => withGame(String(id), (def) => {
        if (def.status !== 'available' || !def.android) return ERR('unsupported');
        const r = nat('launch', def.android.package);
        return r === 'ok' ? { ok: true } : ERR('notinstalled');
      }),
      choosePath: unsupported,
      clearPath: unsupported,
      openFolder: unsupported,
      chooseInstallDir: unsupported,
      resetInstallDir: unsupported,
      verify: unsupported,
      uninstall: (id) => withGame(String(id), (def) => {
        if (def.status !== 'available' || !def.android) return ERR('unsupported');
        if (queue.busy(def.id)) return ERR('busy');
        if (!nat('packageVersion', def.android.package)) return ERR('notmanaged');
        nat('uninstall', def.android.package);   // abre el desinstalador del sistema; la interfaz se entera con vesperal-refresh
        watchInstalled();
        return { ok: true };
      }),
    },

    // el juego guarda en su carpeta privada: otra app no puede escribir ahi (los mods se instalan desde el propio juego)
    mods: {
      list: async () => [],
      install: unsupported,
      remove: unsupported,
      openFolder: unsupported,
      media: async () => ERR('not_found'),
      onChanged: dead,
    },

    updater: {
      state: async () => updater.state(),
      check: async () => { await updater.check(true); return updater.state(); },
      install: async () => updater.install(),
      openDownload: async () => updater.openDownload(),
      onState: (cb) => updater.onState(cb),
    },

    win: {
      minimize: async () => {},
      maximize: async () => {},
      close: async () => {},
      onState: dead,
    },

    online: {
      state: async () => auth.state(),
      onState: (cb) => auth.onState(cb),
      onEvent: (cb) => auth.onEvent(cb),
      signIn: guard((who, pw) => auth.signIn(S(who, 320), S(pw, 200))),
      signUp: guard((name, pw, email) => auth.signUp(S(name, 40), S(pw, 200), S(email, 320))),
      nameAvailable: guard((name) => auth.nameAvailable(S(name, 40))),
      setEmail: guard((email, pw) => auth.setEmail(S(email, 320), S(pw, 200))),
      setPassword: guard((pw) => auth.setPassword(S(pw, 200))),
      magicLink: guard((email) => auth.magicLink(S(email, 320))),
      recover: guard((email) => auth.recover(S(email, 320))),
      cancelFlow: guard(() => auth.cancelFlow()),
      signOut: guard(() => auth.signOut()),
      checkUsername: guard((name) => online.checkUsername(S(name, 40))),
      claimUsername: guard((name) => online.claimUsername(S(name, 40))),
      avatar: guard((uid, path) => online.avatar(S(uid, 40), S(path, 120))),
      friends: {
        list: guard(() => online.friends()),
        search: guard((prefix) => online.search(S(prefix, 40))),
        request: guard((id) => online.request(S(id, 40))),
        respond: guard((id, accept) => online.respond(S(id, 40), !!accept)),
        remove: guard((id) => online.remove(S(id, 40))),
        profile: guard((id) => online.profile(S(id, 40))),
        findProfile: guard((name) => online.findProfile(S(name, 40))),
        invite: guard((id) => online.invite(S(id, 40))),
        join: guard((roomId) => online.join(S(roomId, 40))),
      },
    },

    editor: {
      show: async () => editorShow(),
      hide: async () => editorHide(),
      reload: async () => { const f = editorEl && editorEl.querySelector('iframe'); if (f) f.src = EDITOR_URL; return true; },
    },
  };

  // arranque: sesion guardada y comprobacion periodica del propio launcher
  auth.init().catch(() => {});
  updater.start();
})();
