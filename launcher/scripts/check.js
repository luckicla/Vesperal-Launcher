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
process.exit(bad ? 1 : 0);
