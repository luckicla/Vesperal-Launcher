'use strict';
// Comprueba la sintaxis de todos los .js del launcher y que package.json sea JSON valido.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const skip = new Set(['node_modules', 'dist', 'editor']);
let bad = 0;
function walk(dir) {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(d.name)) continue;
    const full = path.join(dir, d.name);
    if (d.isDirectory()) walk(full);
    else if (d.name.endsWith('.js')) {
      const r = spawnSync(process.execPath, ['--check', full], { encoding: 'utf8' });
      if (r.status !== 0) { bad++; console.error(r.stderr); } else console.log('ok  ' + path.relative(root, full));
    }
  }
}
walk(root);
try { JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); console.log('ok  package.json'); } catch (e) { bad++; console.error('package.json no es valido: ' + e.message); }

// games.json: todas las entradas validas y con su arte presente
try {
  const raw = JSON.parse(fs.readFileSync(path.join(root, 'games.json'), 'utf8'));
  const list = require('../lib/games').loadGames();
  if (list.length !== raw.games.length) { bad++; console.error('games.json: alguna entrada no es valida (' + list.length + ' de ' + raw.games.length + ')'); }
  for (const g of list) {
    for (const k of ['logo', 'hero', 'icon']) {
      if (g.art[k] && !fs.existsSync(path.join(root, 'renderer', g.art[k]))) { bad++; console.error('games.json: falta renderer/' + g.art[k] + ' (' + g.id + ')'); }
    }
  }
  // los juegos que comparten repositorio se publican con tags distintos (v1.0.30 / online-v1.0.0): cada uno filtra por su prefijo
  const byRepo = new Map();
  for (const g of list) if (g.status === 'available') byRepo.set(g.repo, (byRepo.get(g.repo) || []).concat(g));
  for (const [repo, gs] of byRepo) {
    for (const a of gs) for (const b of gs) {
      if (a !== b && (a.tagPrefix + '1.0.0').startsWith(b.tagPrefix) && /^\d/.test((a.tagPrefix + '1.0.0').slice(b.tagPrefix.length))) {
        bad++; console.error('games.json: ' + a.id + ' y ' + b.id + ' comparten repo ' + repo + ' y sus tagPrefix se confunden');
      }
    }
  }
  console.log('ok  games.json (' + list.length + ' juegos)');
} catch (e) { bad++; console.error('games.json: ' + e.message); }

// textos: mismas claves en espanol e ingles
try {
  const sandbox = { window: {}, document: { documentElement: {} } };
  require('vm').runInNewContext(fs.readFileSync(path.join(root, 'renderer', 'i18n.js'), 'utf8'), sandbox);
  const k = sandbox.window.I18N.keys;
  const diff = k.es.filter((x) => !k.en.includes(x)).concat(k.en.filter((x) => !k.es.includes(x)));
  if (diff.length) { bad++; console.error('i18n: claves que faltan en un idioma: ' + diff.join(', ')); }
  else console.log('ok  i18n (' + k.es.length + ' textos)');
} catch (e) { bad++; console.error('i18n: ' + e.message); }

process.exit(bad ? 1 : 0);
