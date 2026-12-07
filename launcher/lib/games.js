'use strict';
// Biblioteca de juegos: se lee de launcher/games.json y se valida entrada por entrada.
// Una entrada mal formada se descarta (nunca rompe el launcher). Anadir un juego = anadir una entrada al JSON.
const fs = require('fs');
const path = require('path');

const ID_RE = /^[a-z0-9][a-z0-9_-]{1,30}$/;
const REPO_RE = /^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9 ._()+-]{0,98}$/;
const IDENT_RE = /^[A-Za-z0-9_.-]{1,64}$/;
// prefijo de los tags de las releases de un juego ("v" -> v1.0.30, "online-v" -> online-v1.0.0)
const TAG_PREFIX_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,19}$/;
const ART_RE = /^assets\/[A-Za-z0-9_\/.-]{1,150}\.(png|webp|jpg|jpeg|svg)$/;
const PLATFORMS = ['win32', 'darwin', 'linux'];
const SCENES = ['hub', 'collection', 'shop'];
const SCENE_KEYS = ['play', 'news', 'mods', 'design', 'settings'];
const PAL_NUM = ['goldAmt', 'spin', 'flow', 'swirl', 'zoom', 'contrast', 'intensity', 'sigil', 'stars', 'center'];

function text(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }
function i18n(v, max) {
  const out = { es: '', en: '' };
  if (typeof v === 'string') { out.es = out.en = v.slice(0, max); return out; }
  if (v && typeof v === 'object') {
    out.es = text(v.es, max);
    out.en = text(v.en, max);
    if (!out.es) out.es = out.en;
    if (!out.en) out.en = out.es;
  }
  return out;
}
function art(p) { return typeof p === 'string' && ART_RE.test(p) && !p.includes('..') ? p : null; }
function hex(c, dflt) { return typeof c === 'string' && HEX_RE.test(c) ? c.toLowerCase() : dflt; }

// Devuelve la entrada normalizada o null si no es valida.
function validateGame(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string' || !ID_RE.test(raw.id)) return null;
  const name = text(raw.name, 40).trim();
  if (!name) return null;
  const status = raw.status === 'available' ? 'available' : 'soon';
  const repo = typeof raw.repo === 'string' && REPO_RE.test(raw.repo) ? raw.repo : null;

  const assets = {}, exe = {}, archs = {};
  for (const p of PLATFORMS) {
    if (raw.assets && typeof raw.assets[p] === 'string' && FILE_RE.test(raw.assets[p])) assets[p] = raw.assets[p];
    if (raw.exe && typeof raw.exe[p] === 'string' && FILE_RE.test(raw.exe[p])) exe[p] = raw.exe[p];
    if (raw.archs && Array.isArray(raw.archs[p])) archs[p] = raw.archs[p].filter((a) => a === 'x64' || a === 'arm64' || a === 'ia32').slice(0, 3);
  }
  // un juego disponible necesita repo y, al menos, un sistema con archivo y ejecutable
  if (status === 'available' && !(!!repo && PLATFORMS.some((p) => assets[p] && exe[p]))) return null;
  // Vesperal y Vesperal Online comparten repositorio y se publican por separado: cada juego solo ve las releases cuyo tag
  // empieza por su prefijo seguido de una version (v1.0.30 / online-v1.0.0). Por defecto "v".
  const tagPrefix = typeof raw.tagPrefix === 'string' && TAG_PREFIX_RE.test(raw.tagPrefix) ? raw.tagPrefix : 'v';

  const folder = typeof raw.folder === 'string' && FILE_RE.test(raw.folder) ? raw.folder : name.replace(/[^A-Za-z0-9._-]+/g, '-');
  const colors = raw.colors && typeof raw.colors === 'object' ? raw.colors : {};
  const btn = Array.isArray(colors.button) && colors.button.length === 3 && colors.button.every((c) => typeof c === 'string' && HEX_RE.test(c))
    ? colors.button.map((c) => c.toLowerCase()) : ['#e65c29', '#ff8540', '#85290f'];
  const scenes = {};
  if (colors.scenes && typeof colors.scenes === 'object') {
    for (const k of SCENE_KEYS) if (SCENES.includes(colors.scenes[k])) scenes[k] = colors.scenes[k];
  }
  let palette = null;
  if (colors.palette && typeof colors.palette === 'object') {
    const p = colors.palette;
    if (['c0', 'c1', 'c2', 'gold'].every((k) => typeof p[k] === 'string' && HEX_RE.test(p[k]))) {
      palette = { c0: p.c0.toLowerCase(), c1: p.c1.toLowerCase(), c2: p.c2.toLowerCase(), gold: p.gold.toLowerCase() };
      for (const k of PAL_NUM) if (typeof p[k] === 'number' && isFinite(p[k]) && Math.abs(p[k]) < 20) palette[k] = p[k];
    }
  }
  const a = raw.art && typeof raw.art === 'object' ? raw.art : {};
  return {
    id: raw.id,
    name,
    subtitle: i18n(raw.subtitle, 80),
    description: i18n(raw.description, 400),
    status,
    repo,
    tagPrefix,
    folder,
    legacyDirName: typeof raw.legacyDirName === 'string' && /^[A-Za-z0-9._-]{1,40}$/.test(raw.legacyDirName) ? raw.legacyDirName : null,
    assets, exe, archs,
    saveIdentity: typeof raw.saveIdentity === 'string' && IDENT_RE.test(raw.saveIdentity) ? raw.saveIdentity : null,
    legacySelfUpdateFile: typeof raw.legacySelfUpdateFile === 'string' && FILE_RE.test(raw.legacySelfUpdateFile) ? raw.legacySelfUpdateFile : null,
    mods: !!raw.mods && typeof raw.saveIdentity === 'string' && IDENT_RE.test(raw.saveIdentity),
    editor: !!raw.editor,
    // que presencia manda el launcher mientras el juego esta abierto (ONLINE.md): 'offline' = juego normal, 'online' = Vesperal Online
    presence: raw.presence === 'online' ? 'online' : 'offline',
    art: { logo: art(a.logo), hero: art(a.hero), icon: art(a.icon), badge: text(a.badge, 16) || null,
      screenshots: Array.isArray(a.screenshots) ? a.screenshots.map(art).filter(Boolean).slice(0, 16) : [] },
    colors: { accent: hex(colors.accent, '#ffc76b'), button: btn, scenes, palette },
  };
}

function parseGames(json) {
  const list = json && Array.isArray(json.games) ? json.games : [];
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    const g = validateGame(raw);
    if (!g || seen.has(g.id)) continue;
    seen.add(g.id);
    out.push(g);
  }
  return out;
}

function loadGames(file) {
  try {
    return parseGames(JSON.parse(fs.readFileSync(file || path.join(__dirname, '..', 'games.json'), 'utf8')));
  } catch (e) { return []; }
}

module.exports = { loadGames, parseGames, validateGame, PLATFORMS };
