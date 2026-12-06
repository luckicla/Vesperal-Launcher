'use strict';
// Gestion de mods .vesmod (ZIP con mod.json). Formato: ver MODS.md en la raiz del repositorio.
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const MAX_MOD_BYTES = 100 * 1024 * 1024; // un mod de mas de 100 MB no es razonable
const MAX_JSON_BYTES = 1024 * 1024;
const MAX_ICON_BYTES = 512 * 1024;
const MAX_BANNER_BYTES = 3 * 1024 * 1024;
const MAX_SHOT_BYTES = 4 * 1024 * 1024;
const MAX_SHOTS = 8;
const MAX_MEDIA_TOTAL = 24 * 1024 * 1024;
const ID_RE = /^[a-z0-9_]{3,32}$/;
const BAD_CHARS = /[\x00-\x1f<>:"\/\\|?*]/;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
const EXT = '.vesmod';

const MESSAGES = {
  bad_name: 'Nombre de archivo no valido (solo un nombre simple que termine en .vesmod).',
  too_big: 'El archivo es demasiado grande.',
  empty: 'El archivo esta vacio.',
  not_zip: 'El archivo no es un mod valido (no es un ZIP).',
  no_modjson: 'Falta mod.json en la raiz del mod.',
  bad_json: 'mod.json no es un JSON valido.',
  bad_id: 'El id del mod no es valido (solo a-z, 0-9 y _, de 3 a 32 caracteres).',
  not_found: 'No se encuentra el mod.',
  io: 'No se pudo escribir en la carpeta de mods.',
};
function fail(code, extra) {
  return Object.assign({ ok: false, code, error: MESSAGES[code] || code }, extra || {});
}

// Devuelve el codigo de error o null si el nombre es un nombre de archivo simple y seguro.
function checkBaseName(name) {
  if (typeof name !== 'string') return 'bad_name';
  if (name.length < 1 || name.length > 150) return 'bad_name';
  if (BAD_CHARS.test(name)) return 'bad_name';
  if (name !== name.trim() || name.startsWith('.') || name.endsWith('.')) return 'bad_name';
  if (name.includes('..')) return 'bad_name';
  if (RESERVED.test(name)) return 'bad_name';
  if (path.basename(name) !== name || path.win32.basename(name) !== name || path.posix.basename(name) !== name) return 'bad_name';
  return null;
}
function checkModFileName(name) {
  const e = checkBaseName(name);
  if (e) return e;
  if (name.length <= EXT.length || name.slice(-EXT.length).toLowerCase() !== EXT) return 'bad_name';
  return null;
}

// Ruta final dentro de dir, comprobando que no se sale de el.
function insideDir(dir, name) {
  const base = path.resolve(dir);
  const full = path.resolve(base, name);
  if (path.dirname(full) !== base) return null;
  return full;
}

function stripBom(s) { return s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s; }

function parseModJson(buf) {
  if (!buf || buf.length > MAX_JSON_BYTES) return null;
  try {
    const j = JSON.parse(stripBom(buf.toString('utf8')));
    return j && typeof j === 'object' && !Array.isArray(j) ? j : null;
  } catch (e) { return null; }
}

function str(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }

function iconMime(p) {
  const e = path.posix.extname(p).toLowerCase();
  return e === '.png' ? 'image/png' : e === '.jpg' || e === '.jpeg' ? 'image/jpeg' : e === '.webp' ? 'image/webp' : null;
}
// Normaliza una ruta relativa de mod.json; null si es sospechosa.
function cleanRel(p) {
  if (typeof p !== 'string' || !p || p.length > 200) return null;
  let r = p.replace(/\\/g, '/');
  while (r.startsWith('./')) r = r.slice(2);
  if (!r || r.startsWith('/') || /^[a-zA-Z]:/.test(r) || r.includes('\0')) return null;
  if (r.split('/').some((s) => s === '..' || s === '')) return null;
  return r;
}

// Lectores de archivos del mod (dentro del ZIP o de la carpeta): read(rel, maxBytes) -> Buffer | null.
// Nunca salen del mod: rutas relativas limpias y, en carpetas, tambien sin enlaces simbolicos que escapen.
function zipReader(zip) {
  return (rel, max) => {
    const e = zip.getEntry(rel);
    if (!e || e.isDirectory || !e.header || e.header.size > max) return null;
    try { return e.getData(); } catch (err) { return null; }
  };
}
function folderReader(dir) {
  let rootReal;
  try { rootReal = fs.realpathSync(dir); } catch (e) { return () => null; }
  return (rel, max) => {
    try {
      const real = fs.realpathSync(path.resolve(dir, rel));
      if (!real.startsWith(rootReal + path.sep)) return null;
      const st = fs.statSync(real);
      if (!st.isFile() || st.size > max) return null;
      return fs.readFileSync(real);
    } catch (e) { return null; }
  };
}

// Data URL de una imagen si los primeros bytes coinciden con el formato por la extension.
function imageDataUrl(buf, rel) {
  const mime = iconMime(rel);
  if (!mime || !buf || buf.length < 12) return null;
  const ok = mime === 'image/png' ? buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
    : mime === 'image/jpeg' ? buf[0] === 0xff && buf[1] === 0xd8
    : buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP';
  return ok ? 'data:' + mime + ';base64,' + buf.toString('base64') : null;
}

function readImage(read, p, max) {
  const rel = cleanRel(p);
  if (!rel || !iconMime(rel)) return null;
  return imageDataUrl(read(rel, max), rel);
}

function arrLen(v) { return Array.isArray(v) ? v.length : 0; }
function httpsUrl(v) {
  if (typeof v !== 'string' || v.length > 200) return '';
  try { const u = new URL(v); return u.protocol === 'https:' ? u.toString() : ''; } catch (e) { return ''; }
}
function shotList(json) {
  return (Array.isArray(json.screenshots) ? json.screenshots : []).filter((x) => typeof x === 'string').slice(0, MAX_SHOTS);
}

// Resumen de un mod.json (+ lector de archivos para el icono y el banner).
function summarize(json, read) {
  return {
    id: str(json.id, 64),
    name: str(json.name, 80) || str(json.id, 64),
    version: str(json.version, 24),
    author: str(json.author, 60),
    description: str(json.description, 400),
    format: typeof json.format === 'number' ? json.format : 1,
    icon: readImage(read, json.icon, MAX_ICON_BYTES),
    banner: readImage(read, json.banner, MAX_BANNER_BYTES),
    screenshotCount: shotList(json).length,
    tags: (Array.isArray(json.tags) ? json.tags : []).filter((x) => typeof x === 'string' && x.trim()).slice(0, 8).map((x) => x.trim().slice(0, 24)),
    website: httpsUrl(json.website),
    counts: { cards: arrLen(json.cards), packs: arrLen(json.packs), bosses: arrLen(json.bosses), runs: arrLen(json.runs) },
  };
}

function infoFromZip(zip) {
  const entry = zip.getEntry('mod.json');
  if (!entry || entry.isDirectory) return { error: 'no_modjson' };
  if (entry.header && entry.header.size > MAX_JSON_BYTES) return { error: 'bad_json' };
  const json = parseModJson(entry.getData());
  if (!json) return { error: 'bad_json' };
  return { json, info: summarize(json, zipReader(zip)) };
}

function infoFromFolder(dir) {
  let buf;
  try {
    const f = path.join(dir, 'mod.json');
    if (fs.statSync(f).size > MAX_JSON_BYTES) return { error: 'bad_json' };
    buf = fs.readFileSync(f);
  } catch (e) { return { error: 'no_modjson' }; }
  const json = parseModJson(buf);
  if (!json) return { error: 'bad_json' };
  return { json, info: summarize(json, folderReader(dir)) };
}

const cache = new Map(); // ruta -> { mtimeMs, size, result }

function readEntry(full, st, isDir) {
  const key = full;
  const hit = cache.get(key);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.result;
  let r;
  if (isDir) r = infoFromFolder(full);
  else {
    try { r = infoFromZip(new AdmZip(full)); } catch (e) { r = { error: 'not_zip' }; }
  }
  const result = r.info ? { ok: true, info: r.info } : { ok: false, code: r.error };
  cache.set(key, { mtimeMs: st.mtimeMs, size: st.size, result });
  return result;
}

// Lista detallada de las carpetas dadas (la de guardado fusionada y la de LOVE/).
function listMods(dirs) {
  const out = [];
  const seen = new Set();
  for (const dir of dirs) {
    const abs = path.resolve(dir);
    if (seen.has(abs)) continue;
    seen.add(abs);
    let names;
    try { names = fs.readdirSync(abs, { withFileTypes: true }); } catch (e) { continue; }
    for (const d of names) {
      const name = d.name;
      if (checkBaseName(name)) continue;
      const full = path.join(abs, name);
      let st;
      try { st = fs.statSync(full); } catch (e) { continue; }
      const isDir = st.isDirectory();
      if (!isDir && !(st.isFile() && !checkModFileName(name))) continue;
      if (isDir && !fs.existsSync(path.join(full, 'mod.json'))) continue;
      const r = readEntry(full, st, isDir);
      const base = { file: name, kind: isDir ? 'folder' : 'file', dir: abs, size: isDir ? 0 : st.size, mtime: st.mtimeMs };
      if (r.ok) out.push(Object.assign(base, r.info, { valid: true }));
      else out.push(Object.assign(base, { id: '', name: name.replace(/\.vesmod$/i, ''), version: '', author: '', description: '', format: 1, icon: null, banner: null, screenshotCount: 0, tags: [], website: '', counts: { cards: 0, packs: 0, bosses: 0, runs: 0 }, valid: false, code: r.code, error: MESSAGES[r.code] || r.code }));
    }
  }
  out.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.file.localeCompare(b.file));
  return out;
}

// Banner y capturas de un mod (se piden al abrir su ficha, no al listar). file: nombre simple de un .vesmod o carpeta.
function readMedia(dirs, file) {
  const ne = checkBaseName(file);
  if (ne) return fail(ne);
  const isVes = file.toLowerCase().endsWith(EXT);
  const seen = new Set();
  for (const dir of dirs) {
    const abs = path.resolve(dir);
    if (seen.has(abs)) continue;
    seen.add(abs);
    const full = insideDir(abs, file);
    if (!full) return fail('bad_name');
    let st;
    try { st = fs.statSync(full); } catch (e) { continue; }
    let json = null, read = null;
    if (isVes && st.isFile()) {
      try { const zip = new AdmZip(full); const r = infoFromZip(zip); if (r.json) { json = r.json; read = zipReader(zip); } } catch (e) { /* no es un zip */ }
    } else if (!isVes && st.isDirectory()) {
      const r = infoFromFolder(full);
      if (r.json) { json = r.json; read = folderReader(full); }
    }
    if (!json) continue;
    const shots = [];
    let total = 0;
    for (const p of shotList(json)) {
      const url = readImage(read, p, MAX_SHOT_BYTES);
      if (!url) continue;
      total += url.length;
      if (total > MAX_MEDIA_TOTAL) break;
      shots.push(url);
    }
    return { ok: true, banner: readImage(read, json.banner, MAX_BANNER_BYTES), screenshots: shots };
  }
  return fail('not_found');
}

// Contrato con la web de diseno: [{file,id,name,version}] solo de archivos .vesmod validos.
function listForWeb(dirs) {
  return listMods(dirs).filter((m) => m.kind === 'file' && m.valid).map((m) => ({ file: m.file, id: m.id, name: m.name, version: m.version }));
}

function toBuffer(data) {
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof Uint8Array) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  return null;
}

// Instala (o reemplaza) un .vesmod en targetDir. No ejecuta ni extrae nada del ZIP.
function installMod(targetDir, fileName, data, otherDirs) {
  const ne = checkModFileName(fileName);
  if (ne) return fail(ne);
  const buf = toBuffer(data);
  if (!buf) return fail('not_zip');
  if (buf.length === 0) return fail('empty');
  if (buf.length > MAX_MOD_BYTES) return fail('too_big');
  if (buf.length < 22 || buf[0] !== 0x50 || buf[1] !== 0x4B) return fail('not_zip');
  let zip;
  try { zip = new AdmZip(buf); } catch (e) { return fail('not_zip'); }
  let r;
  try { r = infoFromZip(zip); } catch (e) { return fail('not_zip'); }
  if (!r.info) return fail(r.error);
  if (!ID_RE.test(r.info.id)) return fail('bad_id');
  const dest = insideDir(targetDir, fileName);
  if (!dest) return fail('bad_name');
  try {
    fs.mkdirSync(targetDir, { recursive: true });
    const tmp = insideDir(targetDir, '.' + fileName + '.part');
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, dest);
  } catch (e) {
    return fail('io', { detail: String(e && e.code || e) });
  }
  cache.delete(dest);
  // avisa si hay otro archivo con el mismo id (el id debe ser unico)
  let duplicates = [];
  try {
    duplicates = listMods([targetDir].concat(otherDirs || [])).filter((m) => m.valid && m.id === r.info.id && !(m.file === fileName && path.resolve(m.dir) === path.resolve(targetDir))).map((m) => m.file);
  } catch (e) { duplicates = []; }
  const res = { ok: true, file: fileName, id: r.info.id, name: r.info.name, version: r.info.version };
  if (r.info.format > 1) res.warning = 'format';
  if (duplicates.length) res.duplicates = duplicates;
  return res;
}

// Elimina un mod por nombre en todas las carpetas dadas. allowFolder: permite carpetas con mod.json.
function removeMod(dirs, name, allowFolder) {
  const isVes = typeof name === 'string' && name.toLowerCase().endsWith(EXT);
  const ne = isVes || !allowFolder ? checkModFileName(name) : checkBaseName(name);
  if (ne) return fail(ne);
  let removed = 0;
  const seen = new Set();
  for (const dir of dirs) {
    const abs = path.resolve(dir);
    if (seen.has(abs)) continue;
    seen.add(abs);
    const full = insideDir(abs, name);
    if (!full) return fail('bad_name');
    let st;
    try { st = fs.lstatSync(full); } catch (e) { continue; }
    try {
      if (st.isSymbolicLink() || st.isFile()) {
        if (!isVes) continue; // un archivo que no es .vesmod no se toca
        fs.unlinkSync(full);
      } else if (st.isDirectory()) {
        if (!allowFolder || isVes) continue;
        if (!fs.existsSync(path.join(full, 'mod.json'))) continue;
        fs.rmSync(full, { recursive: true, force: true });
      } else continue;
      cache.delete(full);
      removed++;
    } catch (e) {
      return fail('io', { detail: String(e && e.code || e) });
    }
  }
  return removed ? { ok: true, removed } : fail('not_found');
}

module.exports = { checkModFileName, checkBaseName, listMods, listForWeb, installMod, removeMod, readMedia, infoFromZip, MESSAGES };
