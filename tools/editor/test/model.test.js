/* Pruebas en Node de las partes puras: modelo, exportación/importación, validación y ZIP.
 * Uso: node tools/editor/test/model.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const VM = require('../model.js');
const VZip = require('../zip.js');
const base = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/base.json'), 'utf8'));
let n = 0;
function ok(name, fn) { try { fn(); n++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n' + (e.stack || e)); process.exitCode = 1; } }
const art = (id) => ({ img: id, cx: .5, cy: .5, z: 1, pix: 0 });
// exportador como el de la web: ruta por tipo, sin duplicar imágenes iguales
function exporter(used) {
  const seen = {};
  return function (kind, owner, slot, meta) {
    const a = owner[slot] || owner.art;
    const key = kind + '|' + a.img + '|' + a.cx + '|' + a.cy + '|' + a.z + '|' + a.pix;
    if (seen[key]) return seen[key];
    let p = VM.artFileName(kind, owner, slot, meta), q = p, k = 2;
    while (used[q]) { q = p.replace(/\.png$/, '') + '_' + k++ + '.png'; }
    used[q] = kind; seen[key] = q; return q;
  };
}
function build(P) { const used = {}; return { json: VM.buildModJson(P, exporter(used)), used }; }
function imp(json) { return VM.importModJson(json, (p) => art('img:' + p)); }

console.log('modelo');
ok('el proyecto de ejemplo exporta un mod.json mínimo (sin campos nuevos vacíos)', () => {
  const P = VM.exampleProject();
  P.cards.forEach((c) => { c.style = VM.newStyle(); });
  P.mod.tags = []; P.bosses[0].music = '';
  const { json } = build(P);
  assert.ok(!('banner' in json) && !('screenshots' in json) && !('tags' in json) && !('website' in json));
  json.cards.forEach((c) => assert.ok(!('style' in c)));
  json.bosses.forEach((b) => assert.ok(!('portrait' in b) && !('music' in b)));
});
ok('style solo exporta lo que se usa y respeta MODS.md', () => {
  const P = VM.exampleProject();
  const c = P.cards[0];
  const { json } = build(P);
  assert.deepStrictEqual(json.cards[0].style, { pixel: 4, nameColor: '#ffe7a8', numberColor: '#ffffff', artFit: { x: 0.5, y: 0.4, zoom: 1.15 } });
  assert.ok(!('style' in json.cards[1]));
  c.style.frame = art('f1'); c.style.costGem = art('g1'); c.style.atkBadge = art('g1'); c.style.hpBadge = art('g2'); c.style.textBox = art('t1');
  const r = build(P);
  const s = r.json.cards[0].style;
  assert.strictEqual(s.frame, 'art/marco_lobo.png'); assert.strictEqual(s.textBox, 'art/pergamino_lobo.png');
  assert.strictEqual(s.costGem, 'art/gema_lobo.png'); assert.strictEqual(s.atkBadge, 'art/gema_lobo.png'); // misma imagen: se reutiliza
  assert.strictEqual(s.hpBadge, 'art/vida_lobo.png');
  assert.ok(Object.values(r.used).length === 4);
});
ok('ida y vuelta: exportar, importar y volver a exportar da lo mismo', () => {
  const P = VM.exampleProject();
  P.mod.banner = art('b'); P.mod.screenshots = [art('s1'), art('s2')]; P.mod.tags = ['cartas', 'jefes']; P.mod.website = 'https://example.com/mod';
  P.bosses[0].portrait = art('p'); P.bosses[0].art = art('ba');
  P.cards[0].style.frame = art('f'); P.cards[0].style.pixel = 0; P.cards[0].style.textColor = '#2a1a10';
  const a = build(P).json;
  const r = imp(JSON.parse(JSON.stringify(a)));
  // las imágenes importadas se llaman img:<ruta>, así que las exportamos con una ruta fija
  const used = {}; const b = VM.buildModJson(r.project, (kind, owner, slot, meta) => { const x = owner[slot] || owner.art; return x.img.slice(4); });
  assert.deepStrictEqual(b, a);
  assert.strictEqual(r.project.cards[0].style.pixel, 0);
  assert.strictEqual(r.project.bosses[0].music, 'boss');
});
ok('un mod antiguo (sin campos nuevos) se importa sin romperse y se exporta igual', () => {
  const old = { format: 1, id: 'viejo_mod', name: 'Viejo', version: '1.0.0', cards: [{ id: 'a', name: 'A', type: 'unit', suit: 1, rarity: 1, cost: 1, atk: 1, hp: 1, inRuns: true }], packs: [], bosses: [{ id: 'j', name: 'J', kind: 'duel', act: 1, hp: 10, suit: 1, deck: ['a'], inRuns: true }], runs: [] };
  const r = imp(old);
  const out = VM.buildModJson(r.project, () => '');
  assert.deepStrictEqual(out.cards[0], { id: 'a', name: 'A', type: 'unit', suit: 1, rarity: 1, cost: 1, atk: 1, hp: 1, inRuns: true });
  assert.ok(!('style' in out.cards[0]) && !('banner' in out));
  assert.deepStrictEqual(VM.normalizeProject(JSON.parse(JSON.stringify(r.project))).cards[0].style, VM.newStyle());
});
ok('campos desconocidos de style se conservan', () => {
  const j = { format: 1, id: 'abc', name: 'x', cards: [{ id: 'a', name: 'A', type: 'unit', suit: 1, rarity: 1, cost: 1, atk: 1, hp: 1, style: { pixel: 2, futuro: 5 } }] };
  const r = imp(j); const out = VM.buildModJson(r.project, () => '');
  assert.deepStrictEqual(out.cards[0].style, { pixel: 2, futuro: 5 });
});
ok('normStyle sanea valores fuera de rango', () => {
  const s = VM.normStyle({ pixel: 99, nameColor: 'rojo', textColor: '#ABCDEF', artFit: { x: 3, y: -1, zoom: 0.2 } });
  assert.strictEqual(s.pixel, 8); assert.strictEqual(s.nameColor, ''); assert.strictEqual(s.textColor, '#abcdef');
  assert.deepStrictEqual(s.artFit, { x: 1, y: 0, zoom: 1 });
});
ok('applyFit recorta dentro del rectángulo base', () => {
  const r = VM.applyFit({ sx: 100, sy: 50, sw: 400, sh: 300 }, { x: 0, y: 0, zoom: 2 });
  assert.deepStrictEqual(r, { sx: 100, sy: 50, sw: 200, sh: 150 });
  const r2 = VM.applyFit({ sx: 0, sy: 0, sw: 400, sh: 300 }, { x: 1, y: 1, zoom: 2 });
  assert.deepStrictEqual(r2, { sx: 200, sy: 150, sw: 200, sh: 150 });
  assert.deepStrictEqual(VM.applyFit({ sx: 1, sy: 2, sw: 3, sh: 4 }, null), { sx: 1, sy: 2, sw: 3, sh: 4 });
});
ok('máximo de 8 capturas al exportar', () => {
  const P = VM.exampleProject(); P.mod.screenshots = []; for (let i = 0; i < 11; i++) P.mod.screenshots.push(art('s' + i));
  assert.strictEqual(build(P).json.screenshots.length, 8);
  assert.deepStrictEqual(build(P).json.screenshots.slice(0, 2), ['art/captura_1.png', 'art/captura_2.png']);
});

console.log('validación');
const has = (w, field, level) => w.some((x) => x.field === field && (!level || x.level === level));
ok('el ejemplo no tiene errores', () => {
  const w = VM.validate(VM.exampleProject(), base);
  assert.deepStrictEqual(w.filter((x) => x.level === 'error').map((x) => x.msg.es), []);
});
ok('detecta estilo no válido', () => {
  const P = VM.exampleProject(); const c = P.cards[0];
  c.style.pixel = 12; c.style.nameColor = 'rojo'; c.style.artFit = { x: 2, y: .5, zoom: .5 };
  const w = VM.validate(P, base).filter((x) => x.uid === c.uid && x.field === 'style' && x.level === 'error');
  assert.strictEqual(w.length, 3);
});
ok('imágenes perdidas de estilo, banner, capturas y retrato son errores', () => {
  const P = VM.exampleProject(); P.cards[0].style.frame = art('x'); P.mod.banner = art('y'); P.mod.screenshots = [art('z')]; P.bosses[0].portrait = art('w');
  const w = VM.validate(P, base, () => false);
  assert.ok(has(w, 'style', 'error') && has(w, 'banner', 'error') && has(w, 'screenshots', 'error') && has(w, 'portrait', 'error'));
});
ok('capturas de más, tags y web', () => {
  const P = VM.exampleProject(); P.mod.screenshots = []; for (let i = 0; i < 9; i++) P.mod.screenshots.push(art('s' + i));
  P.mod.tags = ['uno', 'uno', 'x'.repeat(30)]; P.mod.website = 'no es un enlace';
  const w = VM.validate(P, base);
  assert.ok(has(w, 'screenshots', 'error')); assert.strictEqual(w.filter((x) => x.field === 'tags').length, 2); assert.ok(has(w, 'website', 'warn'));
  P.mod.website = 'https://luckicla.github.io/x'; assert.ok(!has(VM.validate(P, base), 'website'));
});
ok('música de jefe desconocida', () => {
  const P = VM.exampleProject(); P.bosses[0].music = 'rock';
  assert.ok(has(VM.validate(P, base), 'music', 'warn'));
});
ok('proporción del marco', () => {
  const P = VM.exampleProject(); P.cards[0].style.frame = art('f');
  const prop = (w) => w.filter((x) => x.field === 'style' && /proporci/.test(x.msg.es)).length;
  assert.strictEqual(prop(VM.validate(P, base, () => true, () => ({ w: 800, h: 600 }))), 1);
  assert.strictEqual(prop(VM.validate(P, base, () => true, () => ({ w: 500, h: 700 }))), 0);
});
ok('jefes sin inRuns y sin run avisan', () => {
  const P = VM.exampleProject(); P.bosses[0].inRuns = false; P.runs = [];
  assert.ok(has(VM.validate(P, base), 'inRuns', 'info'));
});

console.log('zip');
ok('ZIP: escribir y leer', () => {
  const bytes = VZip.write([{ name: 'mod.json', data: '{"a":1}' }, { name: 'art/x.png', data: new Uint8Array([1, 2, 3, 4]) }]);
  return VZip.read(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)).then((files) => {
    assert.strictEqual(files.length, 2); assert.strictEqual(VZip.text(files[0].data), '{"a":1}'); assert.deepStrictEqual(Array.from(files[1].data), [1, 2, 3, 4]);
  });
});
console.log(n + ' pruebas');
