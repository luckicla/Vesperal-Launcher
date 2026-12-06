'use strict';
// Copia la web de diseno de mods (tools/editor) a launcher/editor para empaquetarla como recurso.
// Uso: node scripts/copy-editor.js [--optional]
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', '..', 'tools', 'editor');
const dst = path.join(__dirname, '..', 'editor');

if (!fs.existsSync(path.join(src, 'index.html'))) {
  const msg = 'No existe tools/editor/index.html: el launcher saldra sin el editor de mods.';
  if (process.argv.includes('--optional')) {
    console.log('::warning::' + msg);
    fs.mkdirSync(dst, { recursive: true }); // carpeta vacia para que el empaquetado no falle
    process.exit(0);
  }
  console.error(msg);
  process.exit(1);
}
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, {
  recursive: true,
  filter: (p) => !/(^|[\\/])(node_modules|\.git)([\\/]|$)/.test(path.relative(src, p)),
});
console.log('Editor copiado a ' + dst);
