'use strict';
// Huella de una instalacion gestionada por el launcher: al instalar se guarda <carpeta>/manifest.json con tamano y
// SHA-256 de cada archivo; "Verificar archivos" los vuelve a comprobar y dice cuales faltan o han cambiado.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_FILES = 40000;
const MANIFEST = 'manifest.json';

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(file);
    s.on('error', reject);
    s.on('data', (c) => h.update(c));
    s.on('end', () => resolve(h.digest('hex')));
  });
}

// Lista { rel, full, size, link } de un archivo o carpeta (sin seguir enlaces simbolicos).
function listFiles(root) {
  const out = [];
  let st;
  try { st = fs.lstatSync(root); } catch (e) { return out; }
  if (!st.isDirectory()) { out.push({ rel: path.basename(root), full: root, size: st.size, link: null }); return out; }
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    let names;
    try { names = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch (e) { continue; }
    for (const d of names) {
      const r = rel ? rel + '/' + d.name : d.name;
      const full = path.join(root, r);
      if (d.isSymbolicLink()) {
        let link = '';
        try { link = fs.readlinkSync(full); } catch (e) { /* nada */ }
        out.push({ rel: r, full, size: 0, link });
      } else if (d.isDirectory()) stack.push(r);
      else if (d.isFile()) {
        let size = 0;
        try { size = fs.statSync(full).size; } catch (e) { continue; }
        out.push({ rel: r, full, size, link: null });
      }
      if (out.length > MAX_FILES) return out;
    }
  }
  return out;
}

async function buildManifest(root, version) {
  const files = {};
  for (const f of listFiles(root)) {
    files[f.rel] = f.link !== null ? { link: f.link } : { size: f.size, sha256: await hashFile(f.full) };
  }
  return { v: 1, version: version || '', at: new Date().toISOString(), files };
}

// Compara el estado actual con el manifiesto.
async function checkManifest(root, manifest, onProgress) {
  const res = { ok: true, checked: 0, missing: [], changed: [], extra: 0 };
  const now = new Map(listFiles(root).map((f) => [f.rel, f]));
  const names = Object.keys(manifest.files || {});
  let i = 0;
  for (const rel of names) {
    const exp = manifest.files[rel];
    const cur = now.get(rel);
    i++;
    if (onProgress && i % 25 === 0) onProgress(i, names.length);
    if (!cur) { res.missing.push(rel); continue; }
    res.checked++;
    if (exp.link !== undefined) { if (cur.link !== exp.link) res.changed.push(rel); continue; }
    if (cur.link !== null || cur.size !== exp.size) { res.changed.push(rel); continue; }
    let h;
    try { h = await hashFile(cur.full); } catch (e) { res.changed.push(rel); continue; }
    if (h !== exp.sha256) res.changed.push(rel);
  }
  for (const rel of now.keys()) if (!(rel in manifest.files)) res.extra++;
  res.ok = res.missing.length === 0 && res.changed.length === 0;
  res.missing = res.missing.slice(0, 20);
  res.changed = res.changed.slice(0, 20);
  return res;
}

function manifestPath(baseDir) { return path.join(baseDir, MANIFEST); }

function readManifest(baseDir) {
  try {
    const m = JSON.parse(fs.readFileSync(manifestPath(baseDir), 'utf8'));
    return m && typeof m === 'object' && m.files && typeof m.files === 'object' ? m : null;
  } catch (e) { return null; }
}

function writeManifest(baseDir, manifest) {
  const f = manifestPath(baseDir);
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(manifest));
  fs.renameSync(tmp, f);
}

module.exports = { MANIFEST, hashFile, listFiles, buildManifest, checkManifest, readManifest, writeManifest, manifestPath };
