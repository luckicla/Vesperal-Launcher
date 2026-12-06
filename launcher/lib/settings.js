'use strict';
// Ajustes del launcher en <userData>/settings.json (escritura atomica) y cache de novedades en cache.json.
const fs = require('fs');
const path = require('path');

const CLOSE_MODES = ['keep', 'minimize', 'close'];
const CHANNELS = ['stable', 'beta'];

// Escritura atomica de JSON (fichero temporal + rename).
function writeJsonAtomic(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, file);
    return true;
  } catch (e) { return false; /* no es critico */ }
}
function readJson(file) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  } catch (e) { return null; /* primera ejecucion o archivo danado */ }
}

const isAbs = (p) => typeof p === 'string' && p.length > 0 && p.length < 1024 && path.isAbsolute(p);

// Ajustes por juego: { customPath, installed: {version, asset, at}, installDir }
function cleanGame(raw) {
  const g = { customPath: null, installed: null, installDir: null };
  if (!raw || typeof raw !== 'object') return g;
  if (isAbs(raw.customPath)) g.customPath = raw.customPath;
  if (raw.installed && typeof raw.installed === 'object' && typeof raw.installed.version === 'string') {
    g.installed = {
      version: raw.installed.version.slice(0, 40),
      asset: typeof raw.installed.asset === 'string' ? raw.installed.asset.slice(0, 120) : '',
      at: typeof raw.installed.at === 'string' ? raw.installed.at.slice(0, 40) : '',
    };
  }
  if (isAbs(raw.installDir)) g.installDir = raw.installDir;
  return g;
}

class Settings {
  // opts.legacyGameId: juego al que pertenecen los ajustes planos de versiones anteriores (customGamePath, installed)
  constructor(file, opts) {
    opts = opts || {};
    this.file = file;
    this.data = { lang: 'es', closeOnPlay: 'keep', libraryDir: null, channel: 'stable', lastGame: null, games: {} };
    const raw = readJson(file);
    if (!raw) return;
    if (raw.lang === 'es' || raw.lang === 'en') this.data.lang = raw.lang;
    if (CLOSE_MODES.includes(raw.closeOnPlay)) this.data.closeOnPlay = raw.closeOnPlay;
    if (CHANNELS.includes(raw.channel)) this.data.channel = raw.channel;
    if (isAbs(raw.libraryDir)) this.data.libraryDir = raw.libraryDir;
    if (typeof raw.lastGame === 'string' && /^[a-z0-9_-]{1,40}$/.test(raw.lastGame)) this.data.lastGame = raw.lastGame;
    if (raw.games && typeof raw.games === 'object') {
      for (const id of Object.keys(raw.games)) {
        if (/^[a-z0-9][a-z0-9_-]{0,40}$/.test(id)) this.data.games[id] = cleanGame(raw.games[id]);
      }
    }
    // migracion: antes solo habia un juego y sus ajustes estaban en la raiz
    const lg = opts.legacyGameId;
    if (lg && !this.data.games[lg] && (raw.customGamePath || raw.installed)) {
      this.data.games[lg] = cleanGame({ customPath: raw.customGamePath, installed: raw.installed });
    }
  }
  get(k) { return this.data[k]; }
  set(k, v) {
    if (k === 'games') return;
    if (k === 'closeOnPlay' && !CLOSE_MODES.includes(v)) return;
    if (k === 'channel' && !CHANNELS.includes(v)) return;
    if (k === 'lang' && v !== 'es' && v !== 'en') return;
    if (k === 'libraryDir' && v !== null && !isAbs(v)) return;
    this.data[k] = v;
    this.save();
  }
  getGame(id) { return Object.assign({}, this.data.games[id] || cleanGame(null)); }
  setGame(id, patch) {
    const cur = this.data.games[id] || cleanGame(null);
    this.data.games[id] = cleanGame(Object.assign({}, cur, patch));
    this.save();
  }
  save() { writeJsonAtomic(this.file, this.data); }
}

// Cache de novedades (releases) por juego: { [gameId]: { at, releases: [...] } }
class Cache {
  constructor(file) {
    this.file = file;
    this.data = {};
    const raw = readJson(file);
    if (raw) {
      for (const id of Object.keys(raw)) {
        const e = raw[id];
        if (/^[a-z0-9][a-z0-9_-]{0,40}$/.test(id) && e && typeof e === 'object' && Array.isArray(e.releases)) {
          this.data[id] = { at: Number(e.at) || 0, releases: e.releases.filter((r) => r && typeof r.tag === 'string' && typeof r.version === 'string').slice(0, 10) };
        }
      }
    }
  }
  get(id) { return this.data[id] || null; }
  set(id, releases) {
    this.data[id] = { at: Date.now(), releases: releases.slice(0, 10) };
    writeJsonAtomic(this.file, this.data);
  }
}

module.exports = { Settings, Cache, CLOSE_MODES, CHANNELS, writeJsonAtomic };
