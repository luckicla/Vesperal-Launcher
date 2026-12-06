#!/usr/bin/env node
// Genera el catálogo base del editor a partir de los datos del juego (solo lectura de game/):
//   assets/base.json   ids, nombres, tipo, palo, rareza, coste y stats de las cartas base, rivales, reliquias...
//   assets/base.js     lo mismo como script (window.VES_BASE) para poder abrir index.html con file://
//   assets/embedded.js piezas de la carta, iconos y fuentes como data URI (el lienzo no se "mancha" con file://)
// Las miniaturas e imágenes pequeñas las prepara prep-assets.py (Pillow). Si no hay python3/PIL, el editor
// funciona igual y usa marcadores en lugar de miniaturas.
// Uso:  node tools/editor/build-base.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const GAME = path.join(ROOT, 'game');
const OUT = path.join(HERE, 'assets');
fs.mkdirSync(OUT, { recursive: true });

// ---------------------------------------------------------------- lector de tablas Lua
function skip(s, i) {
  for (;;) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (s.startsWith('--[[', i)) { const e = s.indexOf(']]', i); i = e < 0 ? s.length : e + 2; continue; }
    if (s.startsWith('--', i)) { while (i < s.length && s[i] !== '\n') i++; continue; }
    return i;
  }
}
function parseString(s, i) {
  const q = s[i]; i++;
  let out = '';
  while (i < s.length && s[i] !== q) {
    if (s[i] === '\\') {
      const n = s[i + 1];
      if (n === 'n') out += '\n'; else if (n === 't') out += '\t'; else out += n;
      i += 2;
    } else out += s[i++];
  }
  return [out, i + 1];
}
function parseValue(s, i) {
  i = skip(s, i);
  const c = s[i];
  if (c === '"' || c === "'") return parseString(s, i);
  if (c === '{') return parseTable(s, i);
  const m = /^-?(\d+\.?\d*|\.\d+)/.exec(s.slice(i, i + 24));
  if (m) return [parseFloat(m[0]), i + m[0].length];
  const w = /^[A-Za-z_][A-Za-z_0-9]*/.exec(s.slice(i, i + 40));
  if (w) {
    if (w[0] === 'true') return [true, i + 4];
    if (w[0] === 'false') return [false, i + 5];
    if (w[0] === 'nil') return [null, i + 3];
  }
  throw new Error('Valor Lua no soportado en: ' + s.slice(i, i + 60).replace(/\n/g, ' '));
}
function parseTable(s, i) {
  i = skip(s, i) + 1; // {
  const arr = [], obj = {};
  let hasKeys = false;
  for (;;) {
    i = skip(s, i);
    if (s[i] === '}') { i++; break; }
    if (s[i] === ',' || s[i] === ';') { i++; continue; }
    let key = null;
    if (s[i] === '[') {
      const [k, j] = parseValue(s, i + 1);
      i = skip(s, j); // ]
      i = skip(s, i + 1); // =
      key = k; i++;
    } else {
      const m = /^([A-Za-z_][A-Za-z_0-9]*)\s*=(?!=)/.exec(s.slice(i, i + 80));
      if (m) { key = m[1]; i += m[0].length; }
    }
    const [v, j] = parseValue(s, i);
    i = j;
    if (key === null) arr.push(v); else { obj[key] = v; hasKeys = true; }
  }
  if (hasKeys) { arr.forEach((v, n) => { obj[n + 1] = v; }); return [obj, i]; }
  return [arr, i];
}
function grab(src, re) {
  const m = re.exec(src);
  if (!m) throw new Error('No encuentro ' + re);
  return parseValue(src, m.index + m[0].length)[0];
}

// ---------------------------------------------------------------- lectura
const read = (f) => fs.readFileSync(path.join(GAME, f), 'utf8');
const cardsSrc = read('data/cards.lua');
const contentSrc = read('data/content.lua');
const pokerSrc = read('data/poker.lua');

const suits = grab(cardsSrc, /C\.suits\s*=\s*/);
const rarities = grab(cardsSrc, /C\.rarities\s*=\s*/);
const keywords = grab(cardsSrc, /C\.keywords\s*=\s*/);
keywords.reinforce = grab(cardsSrc, /C\.keywords\.reinforce\s*=\s*/);
keywords.once = grab(cardsSrc, /C\.keywords\.once\s*=\s*/);
keywords.instant = grab(cardsSrc, /C\.keywords\.instant\s*=\s*/);
const keywordOrder = grab(cardsSrc, /C\.keywordOrder\s*=\s*/);
const typeNames = grab(cardsSrc, /C\.typeNames\s*=\s*/);
const list = grab(cardsSrc, /local list\s*=\s*/);
const tokens = grab(cardsSrc, /local tokens\s*=\s*/);
const enemies = grab(contentSrc, /K\.enemies\s*=\s*/);
const relics = grab(contentSrc, /K\.relics\s*=\s*/);
const decks = grab(contentSrc, /K\.decks\s*=\s*/);
const packs = grab(contentSrc, /K\.packs\s*=\s*/);
const actNames = grab(contentSrc, /K\.acts\s*=\s*/);

// Diccionario ES -> EN del juego (para nombres y textos de las cartas base)
let dict = {};
for (const f of fs.readdirSync(GAME).filter((n) => /^lang_en.*\.lua$/.test(n))) {
  try {
    const src = read(f);
    const i = src.indexOf('return');
    Object.assign(dict, parseValue(src, i + 6)[0]);
  } catch (e) { console.warn('Aviso: no he podido leer', f, e.message); }
}
const tr = (s) => (s && dict[s]) || '';

// ---------------------------------------------------------------- cartas
const kwList = (obj) => keywordOrder.filter((k) => obj && obj[k]);
const fx = (a) => (Array.isArray(a) ? a : null);
function mkCard(c, isToken) {
  let suit, index;
  if (isToken) { suit = c.suit; index = 0; }
  else { const m = /^s(\d)_(\d+)$/.exec(c.id); suit = +m[1]; index = +m[2]; }
  const rarity = isToken ? 1 : (c.rar || (index <= 3 ? 1 : index <= 5 ? 2 : index === 6 ? 3 : 4));
  const o = {
    id: c.id, name: c.name, type: c.type, suit, rarity, cost: c.cost,
  };
  if (c.type === 'unit' || c.type === 'reinforce') { o.atk = c.atk; o.hp = c.hp; }
  const kw = kwList(c.kw); if (kw.length) o.kw = kw;
  if (fx(c.enter)) o.enter = c.enter;
  if (fx(c.death)) o.death = c.death;
  if (fx(c.turn)) o.turn = c.turn;
  if (c.aura) o.aura = c.aura;
  if (c.equip) o.equip = c.equip;
  if (c.target) o.target = c.target;
  if (c.effect) o.effect = c.effect;
  if (c.v !== undefined) o.v = c.v;
  if (c.uv !== undefined) o.uv = c.uv;
  if (c.instant) o.instant = true;
  if (c.once) o.once = true;
  if (isToken) o.token = true;
  if (typeof c.token === 'string') o.summons = c.token;
  if (c.set) o.set = c.set;
  if (c.artOf) o.artOf = c.artOf;
  if (c.artY !== undefined) o.artY = c.artY;
  if (c.gray) o.gray = c.gray;
  if (c.invert) o.invert = true;
  o.text = c.text || '';
  if (c.flavor) o.flavor = c.flavor;
  const en = { name: tr(c.name), text: tr(c.text), flavor: tr(c.flavor) };
  if (en.name || en.text || en.flavor) o.en = en;
  return o;
}
const cards = [...list.map((c) => mkCard(c, false)), ...tokens.map((c) => mkCard(c, true))];

// ---------------------------------------------------------------- póker (sin intérprete Lua: expresiones regulares)
const pokerDecks = [];
for (const m of pokerSrc.matchAll(/\{id="(\w+)", short="([^"]*)", name="([^"]*)", price=(\d+)/g)) {
  pokerDecks.push({ id: m[1], short: m[2], name: m[3], price: +m[4] });
}
const enemyPokerDecks = [];
{
  const i = pokerSrc.indexOf('P.enemyDecks');
  const seg = pokerSrc.slice(i);
  for (const m of seg.matchAll(/^\s{4}(\w+)\s*=\s*\{name="([^"]*)", text="([^"]*)"/gm)) {
    enemyPokerDecks.push({ id: m[1], name: m[2], text: m[3] });
  }
}

// ---------------------------------------------------------------- resto
const effectsOfCards = {
  enter: ['hero_damage', 'damage_front', 'damage_enemy_units', 'damage_random_enemy', 'shield', 'heal', 'draw', 'mana', 'stun_front', 'stun_enemy_units', 'buff_random_ally', 'buff_others', 'bounce_front', 'destroy_strongest', 'summon'],
};
const base = {
  generated: new Date().toISOString().slice(0, 10),
  note: 'Generado por tools/editor/build-base.mjs desde game/data/cards.lua y game/data/content.lua',
  suits: suits.map((s, i) => ({ id: i + 1, key: s.key, name: s.name, color: s.color, dark: s.dark, en: tr(s.name) || s.name })),
  rarities: rarities.map((r, i) => ({ id: i + 1, name: r.name, color: r.color, en: tr(r.name) || r.name })),
  keywordOrder,
  keywords: Object.fromEntries(Object.entries(keywords).map(([k, v]) => [k, { name: v.name, text: v.text, en: { name: tr(v.name), text: tr(v.text) } }])),
  typeNames: Object.fromEntries(Object.entries(typeNames).map(([k, v]) => [k, { name: v, en: tr(v) || v }])),
  cards,
  enemies: enemies.map((e) => ({
    id: e.id, name: e.name, title: e.title, kind: e.kind, act: e.act, hp: e.hp, suit: e.suit, art: e.art,
    deck: e.deck, passive: e.passive || '', rule: e.rule || null, poker: e.poker || null,
    en: { name: tr(e.name), title: tr(e.title), passive: tr(e.passive) },
  })),
  relics: relics.map((r) => ({ id: r.id, name: r.name, icon: r.icon, text: r.text, en: { name: tr(r.name), text: tr(r.text) } })),
  decks: decks.map((d) => ({ id: d.id, name: d.name, hp: d.hp, suit: d.suit || null, cards: d.cards, en: { name: tr(d.name) } })),
  packs: packs.map((p) => ({ id: p.id, name: p.name, price: p.price, count: p.count, odds: p.odds, guarantee: p.guarantee || 0, foil: p.foil, full: p.full })),
  actNames,
  pokerDecks,
  enemyPokerDecks,
  effects: { enter: effectsOfCards.enter },
};
fs.writeFileSync(path.join(OUT, 'base.json'), JSON.stringify(base));
fs.writeFileSync(path.join(OUT, 'base.js'), '// Generado por build-base.mjs. No editar.\nwindow.VES_BASE = ' + JSON.stringify(base) + ';\n');
console.log(`base.json: ${cards.length} cartas (${tokens.length} fichas), ${enemies.length} rivales, ${relics.length} reliquias, ${pokerDecks.length}+${enemyPokerDecks.length} barajas de póker`);

// ---------------------------------------------------------------- imágenes (Pillow) y datos incrustados
const py = spawnSync('python3', [path.join(HERE, 'prep-assets.py'), ROOT, OUT], { stdio: 'inherit' });
if (py.status !== 0) console.warn('Aviso: prep-assets.py no se ha podido ejecutar (sin Pillow?). Se omiten miniaturas.');

const b64 = (f, mime) => (fs.existsSync(f) ? `data:${mime};base64,` + fs.readFileSync(f).toString('base64') : null);
const emb = { fonts: {}, img: {} };
emb.fonts.pixel = b64(path.join(OUT, 'fonts', 'pixelify.ttf'), 'font/ttf');
const pieces = fs.existsSync(path.join(OUT, 'cartas')) ? fs.readdirSync(path.join(OUT, 'cartas')) : [];
for (const f of pieces) if (f.endsWith('.png')) emb.img[f.replace(/\.png$/, '')] = b64(path.join(OUT, 'cartas', f), 'image/png');
const icons = fs.existsSync(path.join(OUT, 'iconos')) ? fs.readdirSync(path.join(OUT, 'iconos')) : [];
for (const f of icons) if (f.endsWith('.png')) emb.img['ico_' + f.replace(/\.png$/, '')] = b64(path.join(OUT, 'iconos', f), 'image/png');
emb.img.reverso = b64(path.join(OUT, 'reverso.png'), 'image/png');
emb.img.logo = b64(path.join(OUT, 'logo.png'), 'image/png');
fs.writeFileSync(path.join(OUT, 'embedded.js'), '// Generado por build-base.mjs. No editar.\nwindow.VES_ASSETS = ' + JSON.stringify(emb) + ';\n');
console.log(`embedded.js: ${Object.keys(emb.img).length} imágenes, ${(fs.statSync(path.join(OUT, 'embedded.js')).size / 1024 | 0)} KB`);
