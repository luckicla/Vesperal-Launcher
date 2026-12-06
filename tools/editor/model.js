/* Vesperal · Taller de mods — modelo de datos, exportación/importación de mod.json y validación.
 * Sin DOM: funciona en el navegador (window.VM) y en Node (module.exports) para poder probarlo. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VM = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ------------------------------------------------------------------ constantes del contrato (MODS.md)
  var FORMAT = 1;
  var TYPES = ['unit', 'spell', 'artifact', 'equip', 'reinforce'];
  var KEYWORDS = ['haste', 'flying', 'stealth', 'aegis', 'thorns', 'deadly', 'drain', 'grow', 'fury', 'echo', 'vengeance', 'brutal'];
  var TARGETS = ['none', 'enemy_any', 'enemy_unit', 'ally_unit', 'any_unit', 'hand'];
  var KINDS = ['duel', 'elite', 'boss'];
  var RULE_KEYS = ['turnShield', 'turnHeal', 'unitBuff', 'unitHp', 'pokerDamage', 'pokerBonus', 'pokerMult'];
  var MUSIC = ['boss', 'final'];
  var PIXEL_MAX = 8, MAX_SHOTS = 8, MAX_TAGS = 12;
  var COLOR_RE = /^#[0-9a-fA-F]{6}$/;
  var STYLE_ARTS = { frame: 'frame', textBox: 'textbox', costGem: 'gem', atkBadge: 'gem', hpBadge: 'gem' };
  var STYLE_KEYS = ['frame', 'textBox', 'costGem', 'atkBadge', 'hpBadge', 'pixel', 'nameColor', 'textColor', 'numberColor', 'artFit'];
  var ID_RE = /^[a-z0-9_]+$/;
  var MOD_ID_RE = /^[a-z0-9_]{3,32}$/;

  // Efectos «al entrar / al morir». num: lleva número. tpl: plantillas de texto sugerido.
  var ENTER_FX = {
    hero_damage:        { num: true,  es: 'Daño al rival',                  en: 'Damage to the rival',
      tpl: { es: '{n} de daño al rival.', en: 'deal {n} damage to the rival.' } },
    damage_front:       { num: true,  es: 'Daño a la criatura de enfrente', en: 'Damage to the creature in front',
      tpl: { es: '{n} de daño a la criatura de enfrente.', en: 'deal {n} damage to the creature in front.' } },
    damage_enemy_units: { num: true,  es: 'Daño a cada criatura enemiga',   en: 'Damage to each enemy creature',
      tpl: { es: '{n} de daño a cada criatura enemiga.', en: 'deal {n} damage to each enemy creature.' } },
    damage_random_enemy:{ num: true,  es: 'Daño a una criatura enemiga al azar', en: 'Damage to a random enemy creature',
      tpl: { es: '{n} de daño a una criatura enemiga al azar.', en: 'deal {n} damage to a random enemy creature.' } },
    shield:             { num: true,  es: 'Ganas escudo',                   en: 'Gain shield',
      tpl: { es: 'ganas {n} de escudo.', en: 'gain {n} shield.' } },
    heal:               { num: true,  es: 'Recuperas vida',                 en: 'Heal',
      tpl: { es: 'recuperas {n} de vida.', en: 'recover {n} HP.' } },
    draw:               { num: true,  es: 'Robas cartas',                   en: 'Draw cards',
      tpl: { es: 'robas {n} {cartas}.', en: 'draw {n} {cards}.' } },
    mana:               { num: true,  es: 'Ganas maná',                     en: 'Gain mana',
      tpl: { es: 'ganas {n} de maná.', en: 'gain {n} mana.' } },
    stun_front:         { num: false, es: 'Aturde a la criatura de enfrente', en: 'Stun the creature in front',
      tpl: { es: 'aturde a la criatura de enfrente.', en: 'stun the creature in front.' } },
    stun_enemy_units:   { num: false, es: 'Aturde a todas las criaturas enemigas', en: 'Stun all enemy creatures',
      tpl: { es: 'aturde a todas las criaturas enemigas.', en: 'stun all enemy creatures.' } },
    buff_random_ally:   { num: true,  es: 'Otra criatura tuya gana +n/+n',  en: 'Another ally gains +n/+n',
      tpl: { es: 'otra criatura tuya gana +{n}/+{n}.', en: 'another creature of yours gets +{n}/+{n}.' } },
    buff_others:        { num: true,  es: 'Tus otras criaturas ganan +n/+n', en: 'Your other creatures gain +n/+n',
      tpl: { es: 'tus otras criaturas ganan +{n}/+{n}.', en: 'your other creatures get +{n}/+{n}.' } },
    bounce_front:       { num: false, es: 'Devuelve a la mano la criatura de enfrente', en: 'Return the creature in front to hand',
      tpl: { es: 'devuelve a la mano la criatura de enfrente.', en: 'return the creature in front to its owner\'s hand.' } },
    destroy_strongest:  { num: false, es: 'Destruye la criatura enemiga con más ataque', en: 'Destroy the enemy creature with the highest attack',
      tpl: { es: 'destruye la criatura enemiga con más ataque.', en: 'destroy the enemy creature with the highest attack.' } },
    summon:             { num: true,  card: true, es: 'Invoca criaturas',   en: 'Summon creatures',
      tpl: { es: 'crea {n} {name}.', en: 'create {n} {name}.' } }
  };
  var ENTER_ORDER = ['hero_damage', 'damage_front', 'damage_enemy_units', 'damage_random_enemy', 'shield', 'heal', 'draw', 'mana', 'stun_front', 'stun_enemy_units', 'buff_random_ally', 'buff_others', 'bounce_front', 'destroy_strongest', 'summon'];

  // Efectos de hechizo. v: lleva valor (y valor mejorado). tgt: objetivo habitual.
  var SPELL_FX = {
    damage:           { v: true,  tgt: 'enemy_any',  es: 'Daño a una criatura o al rival', en: 'Damage to a creature or the rival',
      tpl: { es: 'Haz $ de daño a una criatura enemiga o al rival.', en: 'Deal $ damage to an enemy creature or the rival.' } },
    damage_all_enemy: { v: true,  tgt: 'none',       es: 'Daño a todo el bando enemigo', en: 'Damage to the whole enemy side',
      tpl: { es: 'Haz $ de daño a cada criatura enemiga y al rival.', en: 'Deal $ damage to each enemy creature and the rival.' } },
    damage_split:     { v: true,  tgt: 'none',       es: 'Reparte daño al azar', en: 'Split damage randomly',
      tpl: { es: 'Reparte $ de daño al azar entre los enemigos.', en: 'Split $ damage randomly among the enemies.' } },
    destroy_all:      { v: false, tgt: 'none',       es: 'Destruye todas las criaturas', en: 'Destroy all creatures',
      tpl: { es: 'Destruye todas las criaturas.', en: 'Destroy all creatures.' } },
    destroy_small:    { v: true,  tgt: 'enemy_unit', es: 'Destruye una criatura con poca vida', en: 'Destroy a low-health creature',
      tpl: { es: 'Destruye una criatura enemiga con $ o menos de salud.', en: 'Destroy an enemy creature with $ or less health.' } },
    execute:          { v: false, tgt: 'enemy_unit', es: 'Destruye una criatura herida', en: 'Destroy a wounded creature',
      tpl: { es: 'Destruye una criatura enemiga herida.', en: 'Destroy a wounded enemy creature.' } },
    steal:            { v: false, tgt: 'enemy_unit', es: 'Roba una criatura enemiga', en: 'Steal an enemy creature',
      tpl: { es: 'Roba una criatura enemiga con todo: ataque, vida, habilidades y equipos. Necesitas un carril libre.', en: 'Steal an enemy creature with everything: attack, health, abilities and equipment. You need a free lane.' } },
    copy:             { v: false, tgt: 'enemy_unit', es: 'Copia una criatura enemiga', en: 'Copy an enemy creature',
      tpl: { es: 'Crea una copia de la carta de una criatura enemiga en tu lado de ese carril.', en: 'Create a copy of an enemy creature\'s card on your side of that lane.' } },
    bounce:           { v: false, tgt: 'any_unit',   es: 'Devuelve una criatura a la mano', en: 'Return a creature to hand',
      tpl: { es: 'Devuelve una criatura a la mano de su dueño.', en: 'Return a creature to its owner\'s hand.' } },
    bounce_all_enemy: { v: false, tgt: 'none',       es: 'Devuelve todas las criaturas enemigas', en: 'Return all enemy creatures',
      tpl: { es: 'Devuelve todas las criaturas enemigas a la mano del rival.', en: 'Return all enemy creatures to the rival\'s hand.' } },
    buff_all:         { v: true,  tgt: 'none',       es: 'Tus criaturas ganan +v/+v', en: 'Your creatures gain +v/+v',
      tpl: { es: 'Tus criaturas ganan +$/+$.', en: 'Your creatures get +$/+$.' } },
    buff_thorns:      { v: true,  tgt: 'ally_unit',  es: 'Una criatura gana +v/+v y Espinas', en: 'A creature gains +v/+v and Thorns',
      tpl: { es: 'Una criatura tuya gana +$/+$ y Espinas.', en: 'One of your creatures gets +$/+$ and Thorns.' } },
    aegis_all:        { v: false, tgt: 'none',       es: 'Tus criaturas ganan Égida', en: 'Your creatures gain Aegis',
      tpl: { es: 'Tus criaturas ganan Égida.', en: 'Your creatures gain Aegis.' } },
    heal_buff:        { v: true,  tgt: 'none',       es: 'Curas y tus criaturas ganan +1/+1', en: 'Heal and your creatures gain +1/+1',
      tpl: { es: 'Recuperas $ de vida. Tus criaturas ganan +1/+1.', en: 'Recover $ HP. Your creatures get +1/+1.' } },
    heal_shield:      { v: true,  tgt: 'none',       es: 'Curas y ganas escudo', en: 'Heal and gain shield',
      tpl: { es: 'Recuperas $ de vida y ganas $ de escudo.', en: 'Recover $ HP and gain $ shield.' } },
    draw:             { v: true,  tgt: 'none',       es: 'Robas cartas', en: 'Draw cards',
      tpl: { es: 'Roba $ cartas.', en: 'Draw $ cards.' } },
    draw_shield:      { v: true,  tgt: 'none',       es: 'Robas 2 cartas y ganas escudo', en: 'Draw 2 cards and gain shield',
      tpl: { es: 'Roba 2 cartas y gana $ de escudo.', en: 'Draw 2 cards and gain $ shield.' } },
    drain_hero:       { v: true,  tgt: 'none',       es: 'Daño al rival y curación', en: 'Damage the rival and heal',
      tpl: { es: 'Haz $ de daño al rival y recupera $ de vida.', en: 'Deal $ damage to the rival and recover $ HP.' } },
    mana:             { v: true,  tgt: 'none',       es: 'Maná este turno', en: 'Mana this turn',
      tpl: { es: 'Ganas $ de maná este turno.', en: 'Gain $ mana this turn.' } },
    poker_mult:       { v: true,  tgt: 'none',       es: 'Multiplica tu próxima baza', en: 'Multiply your next hand',
      tpl: { es: 'Tu próxima baza de este turno se multiplica x$.', en: 'Your next poker hand this turn is multiplied by x$.' } },
    reap:             { v: false, tgt: 'any_unit',   es: 'Destruye y recuperas vida', en: 'Destroy and recover health',
      tpl: { es: 'Destruye una criatura. Recuperas tanta vida como salud tenía.', en: 'Destroy a creature. Recover as much HP as it had.' } },
    summon:           { v: true,  tgt: 'none',       es: 'Invoca criaturas', en: 'Summon creatures',
      tpl: { es: 'Crea $ {name}.', en: 'Create $ {name}.' } },
    swap_top:         { v: false, tgt: 'hand',       es: 'Cambia una carta de tu mano por la de arriba del mazo', en: 'Swap a hand card with the top of the deck',
      tpl: { es: 'Elige otra carta de tu mano: se cambia por la primera de tu mazo, y la tuya ocupa su lugar.', en: 'Choose another card in your hand: it is swapped with the top card of your deck, and yours takes its place.' } },
    wheel:            { v: true,  tgt: 'none',       es: 'Nuevas cartas de póker y potencia', en: 'New poker cards and power',
      tpl: { es: 'Nuevas 5 cartas de póker y tu baza gana +$ de potencia este turno.', en: 'New 5 poker cards and your hand gains +$ power this turn.' } }
  };
  var SPELL_ORDER = ['damage', 'damage_all_enemy', 'damage_split', 'destroy_all', 'destroy_small', 'execute', 'steal', 'copy', 'bounce', 'bounce_all_enemy', 'buff_all', 'buff_thorns', 'aegis_all', 'heal_buff', 'heal_shield', 'draw', 'draw_shield', 'drain_hero', 'mana', 'poker_mult', 'reap', 'summon', 'swap_top', 'wheel'];

  // Dimensiones de exportación de cada tipo de ilustración
  var ART_SPECS = {
    card:  { w: 768,  h: 576,  label: '4:3' },
    full:  { w: 750,  h: 1050, label: '5:7' },
    pack:  { w: 1024, h: 1536, label: '2:3' },
    boss:  { w: 512,  h: 512,  label: '1:1' },
    portrait: { w: 512, h: 512, label: '1:1' },
    icon:  { w: 256,  h: 256,  label: '1:1' },
    banner: { w: 1280, h: 720, label: '16:9' },
    shot:  { w: 1280, h: 720,  label: '16:9' },
    frame: { w: 500,  h: 700,  label: '5:7' },
    textbox: { w: 536, h: 232, label: '2.3:1' },
    gem:   { w: 256,  h: 256,  label: '1:1' }
  };

  // ------------------------------------------------------------------ utilidades
  function uid() { return 'u' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3); }
  function clone(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }
  function num(v, d) { var n = typeof v === 'number' ? v : parseFloat(v); return isFinite(n) ? n : d; }
  function int(v, d) { var n = Math.round(num(v, d)); return isFinite(n) ? n : d; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function str(v) { return typeof v === 'string' ? v : (v == null ? '' : String(v)); }
  function slug(s) {
    return str(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  }
  function uniqueId(base, taken) {
    base = slug(base) || 'nuevo';
    var id = base, n = 2;
    while (taken.indexOf(id) >= 0) { id = base + '_' + n; n++; }
    return id;
  }

  // ------------------------------------------------------------------ valores por defecto
  function newArt() { return { img: '', cx: 0.5, cy: 0.5, z: 1, pix: 0 }; }
  function normArt(a) {
    if (!a || typeof a !== 'object' || !a.img) return null;
    var o = { img: str(a.img), cx: clamp(num(a.cx, .5), 0, 1), cy: clamp(num(a.cy, .5), 0, 1), z: clamp(num(a.z, 1), 1, 8), pix: clamp(int(a.pix, 0), 0, 512) };
    if (a.doc) o.doc = str(a.doc);          // documento del estudio de dibujo (capas) guardado en IndexedDB
    if (a.preset) o.preset = str(a.preset); // pieza del juego de la que parte (bronce, plata, oro, marco de palo...)
    return o;
  }
  /** Estilo visual de una carta (campo `style` de MODS.md). Todo vacío = aspecto normal del juego. */
  function newStyle() {
    return { frame: null, textBox: null, costGem: null, atkBadge: null, hpBadge: null, pixel: null, nameColor: '', textColor: '', numberColor: '', artFit: null, extra: {} };
  }
  function normColor(v) { v = str(v).trim(); return COLOR_RE.test(v) ? v.toLowerCase() : ''; }
  function normStyle(s) {
    var o = newStyle();
    if (!s || typeof s !== 'object') return o;
    ['frame', 'textBox', 'costGem', 'atkBadge', 'hpBadge'].forEach(function (k) { o[k] = normArt(s[k]); });
    o.pixel = s.pixel == null || s.pixel === '' ? null : clamp(int(s.pixel, 3), 0, PIXEL_MAX);
    ['nameColor', 'textColor', 'numberColor'].forEach(function (k) { o[k] = normColor(s[k]); });
    o.artFit = s.artFit && typeof s.artFit === 'object' ? { x: clamp(num(s.artFit.x, .5), 0, 1), y: clamp(num(s.artFit.y, .5), 0, 1), zoom: clamp(num(s.artFit.zoom, 1), 1, 8) } : null;
    o.extra = s.extra && typeof s.extra === 'object' ? s.extra : {};
    return o;
  }
  /** ¿Lleva la carta algún ajuste de estilo? (solo entonces se exporta `style`) */
  function styleUsed(s) {
    if (!s) return false;
    return !!(s.frame || s.textBox || s.costGem || s.atkBadge || s.hpBadge || s.pixel != null || s.nameColor || s.textColor || s.numberColor || s.artFit ||
      (s.extra && Object.keys(s.extra).length));
  }
  /** Referencias a imágenes (art) de un estilo: [[slot, art]] */
  function styleArts(s) {
    var out = [];
    if (s) ['frame', 'textBox', 'costGem', 'atkBadge', 'hpBadge'].forEach(function (k) { if (s[k]) out.push([k, s[k]]); });
    return out;
  }
  /** Recorte de la ilustración con el encuadre del juego (artFit) aplicado sobre el rectángulo base r. */
  function applyFit(r, fit) {
    if (!fit) return r;
    var z = Math.max(1, fit.zoom || 1);
    var sw = r.sw / z, sh = r.sh / z;
    var cx = r.sx + (fit.x == null ? .5 : fit.x) * r.sw, cy = r.sy + (fit.y == null ? .5 : fit.y) * r.sh;
    var sx = Math.max(r.sx, Math.min(r.sx + r.sw - sw, cx - sw / 2)), sy = Math.max(r.sy, Math.min(r.sy + r.sh - sh, cy - sh / 2));
    return { sx: sx, sy: sy, sw: sw, sh: sh };
  }
  function newCard(taken) {
    return {
      uid: uid(), id: uniqueId('carta', taken || []), name: 'Nueva carta', type: 'unit', suit: 1, rarity: 1, cost: 2,
      atk: 2, hp: 2, kw: [], enter: null, death: null, aura: null, equip: { atk: 0, hp: 0, kw: '' },
      target: 'none', effect: 'damage', v: 2, uv: 3, summon: '',
      instant: false, once: false, token: false, inRuns: true, foil: false,
      text: '', flavor: '', en: { name: '', text: '', flavor: '' }, art: null, fullart: null, style: newStyle(), extra: {}
    };
  }
  function newPack(taken) {
    return { uid: uid(), id: uniqueId('sobre', taken || []), name: 'Nuevo sobre', text: '', price: 90, count: 5,
      odds: [0.4, 0.38, 0.16, 0.06], guarantee: 2, foil: 0.1, full: 0.08, cards: null, art: null, back: null, extra: {} };
  }
  function newBoss(taken) {
    return { uid: uid(), id: uniqueId('jefe', taken || []), name: 'Nuevo rival', title: '', kind: 'duel', act: 1, hp: 20, suit: 1,
      art: null, portrait: null, music: '', portraitCard: '', deck: [], passive: '', rule: {}, poker: '', dialogue: { intro: '', win: '', lose: '' },
      inRuns: true, en: { name: '', title: '', passive: '', dialogue: { intro: '', win: '', lose: '' } }, extra: {} };
  }
  function newRun(taken) {
    return { uid: uid(), id: uniqueId('expedicion', taken || []), name: 'Nueva expedición', description: '', hp: 40, fichas: 40, poker: 'clasica',
      deck: [], relics: [], acts: [{ name: 'Acto 1', enemies: [], elites: [], boss: '' }], rewards: null, enemyHp: 1, extra: {} };
  }
  function newProject(name) {
    var id = slug(name || 'mi_mod');
    if (id.length < 3) id = 'mod_' + id;
    return { v: 1, pid: 'p' + uid(), created: Date.now(), updated: Date.now(),
      mod: { id: id.slice(0, 32), name: name || 'Mi mod', author: '', version: '1.0.0', description: '', icon: null, banner: null, screenshots: [], tags: [], website: '', extra: {} },
      cards: [], packs: [], bosses: [], runs: [] };
  }

  // Acepta datos de versiones anteriores o incompletos y devuelve un proyecto completo.
  function normalizeProject(p) {
    var o = newProject('Mi mod');
    if (!p || typeof p !== 'object') return o;
    o.pid = str(p.pid) || o.pid; o.created = num(p.created, o.created); o.updated = num(p.updated, o.updated);
    var m = p.mod || {};
    o.mod = { id: str(m.id), name: str(m.name), author: str(m.author), version: str(m.version) || '1.0.0', description: str(m.description), icon: normArt(m.icon),
      banner: normArt(m.banner), screenshots: (Array.isArray(m.screenshots) ? m.screenshots : []).map(normArt).filter(Boolean).slice(0, 24),
      tags: (Array.isArray(m.tags) ? m.tags : []).map(function (x) { return str(x).trim(); }).filter(Boolean), website: str(m.website), extra: m.extra || {} };
    o.cards = (p.cards || []).map(function (c) {
      var d = newCard([]);
      var k = clone(c) || {};
      var r = Object.assign(d, k);
      r.uid = str(k.uid) || uid();
      r.kw = (k.kw || []).filter(function (x) { return KEYWORDS.indexOf(x) >= 0; });
      r.equip = Object.assign({ atk: 0, hp: 0, kw: '' }, k.equip || {});
      r.en = Object.assign({ name: '', text: '', flavor: '' }, k.en || {});
      r.art = normArt(k.art); r.fullart = normArt(k.fullart); r.style = normStyle(k.style); r.extra = k.extra || {};
      return r;
    });
    o.packs = (p.packs || []).map(function (c) {
      var r = Object.assign(newPack([]), clone(c));
      r.uid = str(c.uid) || uid(); r.art = normArt(c.art); r.back = normArt(c.back); r.extra = c.extra || {};
      if (!Array.isArray(r.odds) || r.odds.length !== 4) r.odds = [0.4, 0.38, 0.16, 0.06];
      return r;
    });
    o.bosses = (p.bosses || []).map(function (c) {
      var k = clone(c) || {};
      var r = Object.assign(newBoss([]), k);
      r.uid = str(k.uid) || uid(); r.art = normArt(k.art); r.portrait = normArt(k.portrait); r.music = MUSIC.indexOf(k.music) >= 0 ? k.music : ''; r.extra = k.extra || {};
      r.deck = Array.isArray(k.deck) ? k.deck.slice() : [];
      r.rule = k.rule && typeof k.rule === 'object' ? k.rule : {};
      r.dialogue = Object.assign({ intro: '', win: '', lose: '' }, k.dialogue || {});
      var e = k.en || {};
      r.en = { name: str(e.name), title: str(e.title), passive: str(e.passive), dialogue: Object.assign({ intro: '', win: '', lose: '' }, e.dialogue || {}) };
      return r;
    });
    o.runs = (p.runs || []).map(function (c) {
      var k = clone(c) || {};
      var r = Object.assign(newRun([]), k);
      r.uid = str(k.uid) || uid(); r.extra = k.extra || {};
      r.acts = (Array.isArray(k.acts) && k.acts.length ? k.acts : [{ name: '', enemies: [], elites: [], boss: '' }]).slice(0, 3).map(function (a) {
        return { name: str(a.name), enemies: (a.enemies || []).slice(), elites: (a.elites || []).slice(), boss: str(a.boss) };
      });
      return r;
    });
    return o;
  }

  // ------------------------------------------------------------------ descripciones (como en cards.lua)
  function costOf(card, up) {
    if (up && ((card.type === 'spell' && !hasValue(card)) || card.type === 'artifact')) return Math.max(0, card.cost - 1);
    return card.cost;
  }
  function hasValue(card) { return card.type === 'spell' && SPELL_FX[card.effect] && SPELL_FX[card.effect].v; }
  function statsOf(card, up) {
    if (card.type !== 'unit' && card.type !== 'reinforce') return null;
    return [card.atk + (up ? 1 : 0), card.hp + (up ? 1 : 0)];
  }
  function describe(card, up, lang) {
    var t = lang === 'en' ? (card.en.text || '') : (card.text || '');
    if (lang === 'en' && !t) t = card.text || '';
    if (hasValue(card)) {
      var v = up ? (card.uv != null ? card.uv : card.v) : card.v;
      t = t.replace(/\$/g, String(v));
    }
    return t;
  }
  var KW_EN = {}; // se rellena desde base.json (nombres EN); mínimo propio por si falta
  function keywordName(k, base, lang) {
    var kw = base && base.keywords && base.keywords[k];
    if (!kw) return k;
    return lang === 'en' ? (kw.en && kw.en.name) || kw.name : kw.name;
  }
  function keywordLine(card, base, lang) {
    var names = [];
    var order = (base && base.keywordOrder) || KEYWORDS;
    if (card.instant) names.push(lang === 'en' ? 'Instant' : 'Instantáneo');
    order.forEach(function (k) { if (card.kw.indexOf(k) >= 0) names.push(keywordName(k, base, lang)); });
    if (card.once) names.push(lang === 'en' ? 'Single use' : 'Un solo uso');
    return names.join(' · ');
  }
  function typeLine(card, base, lang) {
    var tn = (base && base.typeNames) || {};
    var suit = (base && base.suits && base.suits[card.suit - 1]) || { name: '?', en: '?' };
    var tname = card.token ? (lang === 'en' ? 'Token' : 'Ficha') : ((tn[card.type] && (lang === 'en' ? tn[card.type].en : tn[card.type].name)) || card.type);
    var sname = lang === 'en' ? suit.en : suit.name;
    return lang === 'en' ? (sname + ' ' + tname) : (tname + ' de ' + sname);
  }
  function rarityName(r, base, lang) {
    var o = base && base.rarities && base.rarities[r - 1];
    return o ? (lang === 'en' ? o.en : o.name) : String(r);
  }

  // Texto sugerido (ES o EN) a partir de las habilidades de la carta.
  function suggestText(card, lang, cardName) {
    var L = lang === 'en' ? 'en' : 'es';
    var parts = [];
    function fxText(slot, prefix) {
      if (!slot || !ENTER_FX[slot.fx]) return '';
      var meta = ENTER_FX[slot.fx];
      var n = int(slot.n, 1);
      var s = meta.tpl[L];
      s = s.replace(/\{n\}/g, n);
      if (slot.fx === 'draw') s = s.replace('{cartas}', n === 1 ? 'carta' : 'cartas').replace('{cards}', n === 1 ? 'card' : 'cards');
      if (slot.fx === 'summon') s = s.replace('{name}', cardName ? cardName(slot.card) : (slot.card || '…'));
      return prefix + s;
    }
    if (card.type === 'unit' || card.type === 'reinforce') {
      if (card.type === 'reinforce') parts.push(L === 'en'
        ? 'Reinforcement. If the creature in front dies, it takes its lane and instantly attacks whoever killed it.'
        : 'Refuerzo. Si matan a la criatura de delante, ocupa su carril y ataca al instante a quien la mató.');
      if (card.enter) parts.push(fxText(card.enter, L === 'en' ? 'On enter: ' : 'Al entrar: '));
      if (card.death) parts.push(fxText(card.death, L === 'en' ? 'On death: ' : 'Al morir: '));
    }
    if (card.aura) {
      var an = int(card.aura.n, 1);
      if (card.aura.k === 'atk') parts.push(L === 'en' ? 'Your other creatures have +' + an + ' attack.' : 'Tus otras criaturas tienen +' + an + ' de ataque.');
      else if (card.aura.k === 'poker') parts.push(L === 'en' ? 'Your poker hands have +' + an + ' power.' : 'Tus bazas de póker tienen +' + an + ' de potencia.');
    }
    if (card.type === 'spell' && SPELL_FX[card.effect]) {
      var s = SPELL_FX[card.effect].tpl[L];
      if (card.effect === 'summon') s = s.replace('{name}', cardName && card.summon ? cardName(card.summon) : '…');
      parts.push(s);
    }
    if (card.type === 'equip' && card.equip) {
      var e = card.equip, bits = [];
      var a = int(e.atk, 0), h = int(e.hp, 0);
      var kwN = e.kw ? e.kw : '';
      if (a && h) bits.push('+' + a + '/+' + h);
      else if (a) bits.push(L === 'en' ? '+' + a + ' attack' : '+' + a + ' de ataque');
      else if (h) bits.push(L === 'en' ? '+' + h + ' health' : '+' + h + ' de salud');
      if (kwN) bits.push(null);
      var out = L === 'en' ? 'Equip: ' : 'Equipa: ';
      var texts = bits.filter(Boolean);
      if (kwN) texts.push(kwN);
      parts.push(out + texts.join(L === 'en' ? ' and ' : ' y ') + '.');
    }
    return parts.filter(Boolean).join(' ');
  }

  // ------------------------------------------------------------------ referencias a cartas
  function refParts(ref) {
    ref = str(ref);
    var i = ref.indexOf(':');
    return i < 0 ? { mod: '', id: ref } : { mod: ref.slice(0, i), id: ref.slice(i + 1) };
  }
  /** -> {kind:'mod'|'base'|'ext'|'missing', card} */
  function resolveCard(project, base, ref) {
    var p = refParts(ref);
    if (p.mod) {
      if (p.mod === project.mod.id) {
        var c = project.cards.filter(function (x) { return x.id === p.id; })[0];
        return c ? { kind: 'mod', card: c } : { kind: 'missing' };
      }
      return { kind: 'ext' };
    }
    var m = project.cards.filter(function (x) { return x.id === p.id; })[0];
    if (m) return { kind: 'mod', card: m };
    var b = base && base.cards ? base.cards.filter(function (x) { return x.id === p.id; })[0] : null;
    return b ? { kind: 'base', card: b } : { kind: 'missing' };
  }
  function resolveBoss(project, base, ref) {
    var p = refParts(ref);
    if (p.mod) {
      if (p.mod === project.mod.id) {
        var c = project.bosses.filter(function (x) { return x.id === p.id; })[0];
        return c ? { kind: 'mod', boss: c } : { kind: 'missing' };
      }
      return { kind: 'ext' };
    }
    var m = project.bosses.filter(function (x) { return x.id === p.id; })[0];
    if (m) return { kind: 'mod', boss: m };
    var b = base && base.enemies ? base.enemies.filter(function (x) { return x.id === p.id; })[0] : null;
    return b ? { kind: 'base', boss: b } : { kind: 'missing' };
  }

  // ------------------------------------------------------------------ exportación a mod.json
  function roundOdds(odds) {
    var r = odds.map(function (x) { return Math.max(0, Math.round(x * 10000) / 10000); });
    var sum = r.reduce(function (a, b) { return a + b; }, 0);
    var diff = Math.round((1 - sum) * 10000) / 10000;
    if (Math.abs(diff) > 0 && sum > 0) {
      var mi = r.indexOf(Math.max.apply(null, r));
      r[mi] = Math.round((r[mi] + diff) * 10000) / 10000;
    }
    return r;
  }
  function effectArray(slot) {
    if (!slot || !ENTER_FX[slot.fx]) return null;
    var meta = ENTER_FX[slot.fx];
    var arr = [slot.fx];
    if (meta.num) arr.push(int(slot.n, 1));
    if (meta.card && slot.card) arr.push(str(slot.card));
    return arr;
  }
  function merge(target, extra) {
    if (extra && typeof extra === 'object') Object.keys(extra).forEach(function (k) { if (!(k in target)) target[k] = extra[k]; });
    return target;
  }

  function exportStyle(c, artPath) {
    var s = c.style;
    if (!styleUsed(s)) return null;
    var o = {};
    ['frame', 'textBox', 'costGem', 'atkBadge', 'hpBadge'].forEach(function (k) {
      if (!s[k]) return;
      var p = artPath(STYLE_ARTS[k], s, k, { card: c });
      if (p) o[k] = p;
    });
    if (s.pixel != null) o.pixel = clamp(int(s.pixel, 3), 0, PIXEL_MAX);
    ['nameColor', 'textColor', 'numberColor'].forEach(function (k) { var v = normColor(s[k]); if (v) o[k] = v; });
    if (s.artFit) o.artFit = { x: Math.round(clamp(num(s.artFit.x, .5), 0, 1) * 1000) / 1000, y: Math.round(clamp(num(s.artFit.y, .5), 0, 1) * 1000) / 1000, zoom: Math.round(clamp(num(s.artFit.zoom, 1), 1, 8) * 1000) / 1000 };
    merge(o, s.extra);
    return Object.keys(o).length ? o : null;
  }
  /** Ruta por defecto (dentro de art/) de cada imagen exportada. Mismo criterio para .vesmod y mod.json. */
  function artFileName(kind, owner, slot, meta) {
    var id = (meta && meta.card && meta.card.id) || owner.id || 'x';
    if (kind === 'icon') return 'art/icono.png';
    if (kind === 'banner') return 'art/banner.png';
    if (kind === 'shot') return 'art/captura_' + owner.n + '.png';
    if (kind === 'card') return 'art/' + id + '.png';
    if (kind === 'full') return 'art/' + id + '_full.png';
    if (kind === 'pack') return 'art/sobre_' + id + (slot === 'back' ? '_dorso' : '') + '.png';
    if (kind === 'portrait') return 'art/retrato_' + id + '.png';
    if (kind === 'boss') return 'art/jefe_' + id + '.png';
    var pre = { frame: 'marco', textBox: 'pergamino', costGem: 'gema', atkBadge: 'ataque', hpBadge: 'vida' }[slot] || 'estilo';
    return 'art/' + pre + '_' + id + '.png';
  }

  /** Construye el objeto mod.json. artPath(kind, owner, slot) -> ruta o '' si esa ilustración no se exporta. */
  function buildModJson(project, artPath) {
    artPath = artPath || function () { return ''; };
    var m = project.mod;
    var out = { format: FORMAT, id: m.id, name: m.name };
    if (m.author) out.author = m.author;
    out.version = m.version || '1.0.0';
    if (m.description) out.description = m.description;
    var ip = m.icon ? artPath('icon', m, 'icon') : '';
    if (ip) out.icon = ip;
    // ampliación visual: solo si se usa
    var bp = m.banner ? artPath('banner', m, 'banner') : '';
    if (bp) out.banner = bp;
    var shots = [];
    (m.screenshots || []).slice(0, MAX_SHOTS).forEach(function (a, i) {
      var sp = a ? artPath('shot', { n: i + 1, art: a }, 'art') : '';
      if (sp) shots.push(sp);
    });
    if (shots.length) out.screenshots = shots;
    var tags = (m.tags || []).map(function (x) { return str(x).trim(); }).filter(Boolean);
    if (tags.length) out.tags = tags;
    if (str(m.website).trim()) out.website = str(m.website).trim();

    out.cards = project.cards.map(function (c) {
      var o = { id: c.id, name: c.name, type: c.type, suit: int(c.suit, 1), rarity: int(c.rarity, 1), cost: int(c.cost, 0) };
      var isUnit = c.type === 'unit' || c.type === 'reinforce';
      if (isUnit) { o.atk = int(c.atk, 0); o.hp = int(c.hp, 1); }
      if (c.kw.length && (isUnit)) o.kw = KEYWORDS.filter(function (k) { return c.kw.indexOf(k) >= 0; });
      if (c.type === 'unit') {
        var en = effectArray(c.enter); if (en) o.enter = en;
        var de = effectArray(c.death); if (de) o.death = de;
      }
      if ((c.type === 'unit' || c.type === 'artifact') && c.aura && (c.aura.k === 'atk' || c.aura.k === 'poker')) {
        o.aura = {}; o.aura[c.aura.k] = int(c.aura.n, 1);
      }
      if (c.type === 'equip') {
        var eq = {};
        if (int(c.equip.atk, 0)) eq.atk = int(c.equip.atk, 0);
        if (int(c.equip.hp, 0)) eq.hp = int(c.equip.hp, 0);
        if (c.equip.kw) eq.kw = c.equip.kw;
        o.equip = eq;
      }
      if (c.type === 'spell' || c.type === 'equip' || c.type === 'artifact') o.target = c.type === 'equip' ? (c.target && c.target !== 'none' ? c.target : 'ally_unit') : c.target;
      if (c.type === 'spell') {
        o.effect = c.effect;
        if (hasValue(c)) { o.v = num(c.v, 1); o.uv = num(c.uv != null ? c.uv : c.v, o.v); }
        
      }
      if (c.instant && c.type === 'spell') o.instant = true;
      if (c.once) o.once = true;
      if (c.type === 'spell' && c.effect === 'summon') { if (c.summon) o.token = c.summon; }
      else if (c.token) o.token = true;
      if (c.text) o.text = c.text;
      if (c.flavor) o.flavor = c.flavor;
      var ap = c.art ? artPath('card', c, 'art') : ''; if (ap) o.art = ap;
      var fp = c.fullart ? artPath('full', c, 'fullart') : ''; if (fp) o.fullart = fp;
      if (c.foil) o.foil = true;
      o.inRuns = c.inRuns !== false;
      var st = exportStyle(c, artPath); if (st) o.style = st;
      if (c.en && (c.en.name || c.en.text || c.en.flavor)) {
        var t = {};
        if (c.en.name) t.name = c.en.name;
        if (c.en.text) t.text = c.en.text;
        if (c.en.flavor) t.flavor = c.en.flavor;
        o.i18n = { en: t };
      }
      return merge(o, c.extra);
    });

    out.packs = project.packs.map(function (p) {
      var o = { id: p.id, name: p.name };
      if (p.text) o.text = p.text;
      o.price = Math.max(0, int(p.price, 0));
      o.count = Math.max(1, int(p.count, 1));
      o.odds = roundOdds(p.odds);
      if (int(p.guarantee, 0) > 0) o.guarantee = int(p.guarantee, 0);
      o.foil = clamp(num(p.foil, 0), 0, 1);
      o.full = clamp(num(p.full, 0), 0, 1);
      if (Array.isArray(p.cards) && p.cards.length) o.cards = p.cards.slice();
      var a = p.art ? artPath('pack', p, 'art') : ''; if (a) o.art = a;
      var b = p.back ? artPath('pack', p, 'back') : ''; if (b) o.back = b;
      return merge(o, p.extra);
    });

    out.bosses = project.bosses.map(function (b) {
      var o = { id: b.id, name: b.name };
      if (b.title) o.title = b.title;
      o.kind = b.kind; o.act = int(b.act, 1); o.hp = Math.max(1, int(b.hp, 1)); o.suit = int(b.suit, 1);
      var a = b.art ? artPath('boss', b, 'art') : ''; if (a) o.art = a;
      var pt = b.portrait ? artPath('portrait', b, 'portrait') : ''; if (pt) o.portrait = pt;
      if (MUSIC.indexOf(b.music) >= 0) o.music = b.music;
      if (b.portraitCard) o.portraitCard = b.portraitCard;
      o.deck = b.deck.slice();
      if (b.passive) o.passive = b.passive;
      var rule = {};
      RULE_KEYS.forEach(function (k) { if (b.rule && b.rule[k] != null && b.rule[k] !== '' && num(b.rule[k], null) !== null) rule[k] = num(b.rule[k], 0); });
      if (Object.keys(rule).length) o.rule = rule;
      if (b.poker) o.poker = b.poker;
      var d = b.dialogue || {};
      if (d.intro || d.win || d.lose) { o.dialogue = {}; ['intro', 'win', 'lose'].forEach(function (k) { if (d[k]) o.dialogue[k] = d[k]; }); }
      o.inRuns = b.inRuns !== false;
      var e = b.en || {};
      var ed = e.dialogue || {};
      var t = {};
      if (e.name) t.name = e.name; if (e.title) t.title = e.title; if (e.passive) t.passive = e.passive;
      if (ed.intro || ed.win || ed.lose) { t.dialogue = {}; ['intro', 'win', 'lose'].forEach(function (k) { if (ed[k]) t.dialogue[k] = ed[k]; }); }
      if (Object.keys(t).length) o.i18n = { en: t };
      return merge(o, b.extra);
    });

    out.runs = project.runs.map(function (r) {
      var o = { id: r.id, name: r.name };
      if (r.description) o.description = r.description;
      o.hp = Math.max(1, int(r.hp, 40)); o.fichas = Math.max(0, int(r.fichas, 0));
      if (r.poker) o.poker = r.poker;
      o.deck = r.deck.slice();
      if (r.relics.length) o.relics = r.relics.slice();
      o.acts = r.acts.map(function (a) { return { name: a.name, enemies: a.enemies.slice(), elites: a.elites.slice(), boss: a.boss }; });
      if (Array.isArray(r.rewards) && r.rewards.length) o.rewards = r.rewards.slice();
      o.rules = { enemyHp: num(r.enemyHp, 1) };
      return merge(o, r.extra);
    });
    return merge(out, m.extra);
  }

  // ------------------------------------------------------------------ importación desde mod.json
  var KNOWN = {
    mod: ['format', 'id', 'name', 'author', 'version', 'description', 'icon', 'banner', 'screenshots', 'tags', 'website', 'cards', 'packs', 'bosses', 'runs'],
    card: ['id', 'name', 'type', 'suit', 'rarity', 'cost', 'atk', 'hp', 'kw', 'enter', 'death', 'aura', 'equip', 'target', 'effect', 'v', 'uv', 'instant', 'once', 'token', 'text', 'flavor', 'art', 'fullart', 'foil', 'inRuns', 'style', 'i18n'],
    pack: ['id', 'name', 'text', 'price', 'count', 'odds', 'guarantee', 'foil', 'full', 'cards', 'art', 'back'],
    boss: ['id', 'name', 'title', 'kind', 'act', 'hp', 'suit', 'art', 'portrait', 'music', 'portraitCard', 'deck', 'passive', 'rule', 'poker', 'dialogue', 'inRuns', 'i18n'],
    run: ['id', 'name', 'description', 'hp', 'fichas', 'poker', 'deck', 'relics', 'acts', 'rewards', 'rules']
  };
  function extras(src, known) {
    var e = {};
    Object.keys(src).forEach(function (k) { if (known.indexOf(k) < 0) e[k] = src[k]; });
    return e;
  }
  function slotFrom(arr) {
    if (!Array.isArray(arr) || !ENTER_FX[arr[0]]) return null;
    var meta = ENTER_FX[arr[0]];
    var s = { fx: arr[0], n: meta.num ? int(arr[1], 1) : 1, card: '' };
    if (meta.card) s.card = str(arr[2]);
    return s;
  }
  var KNOWN_STYLE = STYLE_KEYS;
  function importStyle(js, resolveArt) {
    var o = newStyle();
    if (!js || typeof js !== 'object') return o;
    Object.keys(STYLE_ARTS).forEach(function (k) { o[k] = typeof js[k] === 'string' && js[k] ? resolveArt(js[k], STYLE_ARTS[k], k) : null; });
    o.pixel = js.pixel == null ? null : clamp(int(js.pixel, 3), 0, PIXEL_MAX);
    ['nameColor', 'textColor', 'numberColor'].forEach(function (k) { o[k] = normColor(js[k]); });
    if (js.artFit && typeof js.artFit === 'object') o.artFit = { x: clamp(num(js.artFit.x, .5), 0, 1), y: clamp(num(js.artFit.y, .5), 0, 1), zoom: clamp(num(js.artFit.zoom, 1), 1, 8) };
    o.extra = extras(js, KNOWN_STYLE);
    return o;
  }
  /** resolveArt(path, kind) -> Art|null. Devuelve {project, notes[]} */
  function importModJson(json, resolveArt) {
    resolveArt = resolveArt || function () { return null; };
    var notes = [];
    var p = newProject(json.name || 'Mod importado');
    var m = p.mod;
    m.id = str(json.id); m.name = str(json.name); m.author = str(json.author); m.version = str(json.version) || '1.0.0';
    m.description = str(json.description); m.icon = json.icon ? resolveArt(json.icon, 'icon') : null;
    m.banner = json.banner ? resolveArt(json.banner, 'banner') : null;
    m.screenshots = (Array.isArray(json.screenshots) ? json.screenshots : []).slice(0, MAX_SHOTS * 3).map(function (sp) { return typeof sp === 'string' ? resolveArt(sp, 'shot') : null; }).filter(Boolean);
    m.tags = (Array.isArray(json.tags) ? json.tags : []).map(function (x) { return str(x).trim(); }).filter(Boolean);
    m.website = str(json.website);
    m.extra = extras(json, KNOWN.mod);
    if (num(json.format, 1) > FORMAT) notes.push({ es: 'Este mod usa el formato ' + json.format + ' (el editor entiende el ' + FORMAT + ').', en: 'This mod uses format ' + json.format + ' (the editor understands ' + FORMAT + ').' });
    p.cards = (json.cards || []).map(function (c) {
      var o = newCard([]);
      o.id = str(c.id); o.name = str(c.name); o.type = TYPES.indexOf(c.type) >= 0 ? c.type : 'unit';
      o.suit = clamp(int(c.suit, 1), 1, 4); o.rarity = clamp(int(c.rarity, 1), 1, 4); o.cost = clamp(int(c.cost, 0), 0, 10);
      o.atk = int(c.atk, 0); o.hp = int(c.hp, 1);
      o.kw = (c.kw || []).filter(function (k) { return KEYWORDS.indexOf(k) >= 0; });
      o.enter = slotFrom(c.enter); o.death = slotFrom(c.death);
      o.aura = null;
      if (c.aura && typeof c.aura === 'object') {
        if (c.aura.atk != null) o.aura = { k: 'atk', n: int(c.aura.atk, 1) };
        else if (c.aura.poker != null) o.aura = { k: 'poker', n: int(c.aura.poker, 1) };
      }
      o.equip = { atk: int(c.equip && c.equip.atk, 0), hp: int(c.equip && c.equip.hp, 0), kw: str(c.equip && c.equip.kw) };
      o.target = TARGETS.indexOf(c.target) >= 0 ? c.target : (c.type === 'equip' ? 'ally_unit' : 'none');
      o.effect = SPELL_FX[c.effect] ? c.effect : (c.type === 'spell' ? str(c.effect) : 'damage');
      o.v = c.v != null ? num(c.v, 1) : null; o.uv = c.uv != null ? num(c.uv, o.v) : null;
      o.summon = c.type === 'spell' && typeof c.token === 'string' ? c.token : '';
      o.instant = !!c.instant; o.once = !!c.once; o.token = c.token === true; o.foil = !!c.foil; o.inRuns = c.inRuns !== false;
      o.text = str(c.text); o.flavor = str(c.flavor);
      var en = (c.i18n && c.i18n.en) || {};
      o.en = { name: str(en.name), text: str(en.text), flavor: str(en.flavor) };
      o.art = c.art ? resolveArt(c.art, 'card') : null;
      o.fullart = c.fullart ? resolveArt(c.fullart, 'full') : null;
      o.style = importStyle(c.style, resolveArt);
      o.extra = extras(c, KNOWN.card);
      return o;
    });
    p.packs = (json.packs || []).map(function (c) {
      var o = newPack([]);
      o.id = str(c.id); o.name = str(c.name); o.text = str(c.text); o.price = int(c.price, 0); o.count = Math.max(1, int(c.count, 1));
      o.odds = Array.isArray(c.odds) && c.odds.length === 4 ? c.odds.map(function (x) { return num(x, 0); }) : [0.4, 0.38, 0.16, 0.06];
      o.guarantee = clamp(int(c.guarantee, 0), 0, 4); o.foil = num(c.foil, 0); o.full = num(c.full, 0);
      o.cards = Array.isArray(c.cards) ? c.cards.slice() : null;
      o.art = c.art ? resolveArt(c.art, 'pack') : null; o.back = c.back ? resolveArt(c.back, 'pack') : null;
      o.extra = extras(c, KNOWN.pack);
      return o;
    });
    p.bosses = (json.bosses || []).map(function (c) {
      var o = newBoss([]);
      o.id = str(c.id); o.name = str(c.name); o.title = str(c.title); o.kind = KINDS.indexOf(c.kind) >= 0 ? c.kind : 'duel';
      o.act = clamp(int(c.act, 1), 1, 3); o.hp = Math.max(1, int(c.hp, 20)); o.suit = clamp(int(c.suit, 1), 1, 4);
      o.art = c.art ? resolveArt(c.art, 'boss') : null; o.portraitCard = str(c.portraitCard);
      o.portrait = c.portrait ? resolveArt(c.portrait, 'portrait') : null; o.music = MUSIC.indexOf(c.music) >= 0 ? c.music : '';
      o.deck = Array.isArray(c.deck) ? c.deck.slice() : [];
      o.passive = str(c.passive); o.rule = c.rule && typeof c.rule === 'object' ? Object.assign({}, c.rule) : {};
      o.poker = str(c.poker);
      o.dialogue = Object.assign({ intro: '', win: '', lose: '' }, c.dialogue || {});
      o.inRuns = c.inRuns !== false;
      var e = (c.i18n && c.i18n.en) || {};
      o.en = { name: str(e.name), title: str(e.title), passive: str(e.passive), dialogue: Object.assign({ intro: '', win: '', lose: '' }, e.dialogue || {}) };
      o.extra = extras(c, KNOWN.boss);
      return o;
    });
    p.runs = (json.runs || []).map(function (c) {
      var o = newRun([]);
      o.id = str(c.id); o.name = str(c.name); o.description = str(c.description); o.hp = int(c.hp, 40); o.fichas = int(c.fichas, 0);
      o.poker = str(c.poker); o.deck = Array.isArray(c.deck) ? c.deck.slice() : []; o.relics = Array.isArray(c.relics) ? c.relics.slice() : [];
      o.acts = (Array.isArray(c.acts) && c.acts.length ? c.acts : [{}]).slice(0, 3).map(function (a) {
        return { name: str(a.name), enemies: (a.enemies || []).slice(), elites: (a.elites || []).slice(), boss: str(a.boss) };
      });
      o.rewards = Array.isArray(c.rewards) ? c.rewards.slice() : null;
      o.enemyHp = num(c.rules && c.rules.enemyHp, 1);
      o.extra = extras(c, KNOWN.run);
      return o;
    });
    return { project: p, notes: notes };
  }

  // ------------------------------------------------------------------ validación
  function T(es, en) { return { es: es, en: en }; }
  /** imageExists(imgId) -> bool (opcional). Devuelve [{level, area, uid, field, msg:{es,en}}] */
  function validate(project, base, imageExists, imageInfo) {
    var out = [];
    imageExists = imageExists || function () { return true; };
    imageInfo = imageInfo || function () { return null; };
    function add(level, area, uidv, field, msg) { out.push({ level: level, area: area, uid: uidv || '', field: field || '', msg: msg }); }
    var m = project.mod;

    // --- paquete
    if (!MOD_ID_RE.test(m.id)) add('error', 'mod', '', 'id', T('El id del mod no es válido: solo a-z, 0-9 y _, entre 3 y 32 caracteres.', 'The mod id is not valid: only a-z, 0-9 and _, 3 to 32 characters.'));
    if (!m.name.trim()) add('error', 'mod', '', 'name', T('Falta el nombre del mod.', 'The mod name is missing.'));
    if (!m.author.trim()) add('info', 'mod', '', 'author', T('Sin autor: se mostrará anónimo.', 'No author: it will show as anonymous.'));
    if (!/^\d+(\.\d+){0,3}([-+][\w.]+)?$/.test(m.version)) add('warn', 'mod', '', 'version', T('La versión no parece del tipo 1.0.0.', 'The version does not look like 1.0.0.'));
    if (!m.description.trim()) add('info', 'mod', '', 'description', T('Sin descripción del mod.', 'The mod has no description.'));
    if (!m.icon) add('info', 'mod', '', 'icon', T('Sin icono del mod.', 'The mod has no icon.'));
    else if (!imageExists(m.icon.img)) add('error', 'mod', '', 'icon', T('La imagen del icono se ha perdido; vuelve a subirla.', 'The icon image is lost; upload it again.'));
    // --- presentación (banner, capturas, tags, web)
    if (m.banner) {
      if (!imageExists(m.banner.img)) add('error', 'mod', '', 'banner', T('La imagen del banner se ha perdido; vuelve a subirla.', 'The banner image is lost; upload it again.'));
      else { var bi = imageInfo(m.banner.img); if (bi && Math.min(bi.w, bi.h) < 360) add('info', 'mod', '', 'banner', T('El banner de origen es pequeño (' + bi.w + '×' + bi.h + '): se verá borroso en 1280×720.', 'The source banner is small (' + bi.w + '×' + bi.h + '): it will look blurry at 1280×720.')); }
    } else add('info', 'mod', '', 'banner', T('Sin banner (16:9): el menú de mods del juego y el launcher usarán el icono.', 'No banner (16:9): the game mods menu and the launcher will use the icon.'));
    var shots = m.screenshots || [];
    if (shots.length > MAX_SHOTS) add('error', 'mod', '', 'screenshots', T('Hay ' + shots.length + ' capturas y el máximo es ' + MAX_SHOTS + ': sobran ' + (shots.length - MAX_SHOTS) + ' (no se exportarán).', 'There are ' + shots.length + ' screenshots and the maximum is ' + MAX_SHOTS + ': ' + (shots.length - MAX_SHOTS) + ' extra (they will not be exported).'));
    shots.forEach(function (a, i) { if (!imageExists(a.img)) add('error', 'mod', '', 'screenshots', T('La captura ' + (i + 1) + ' se ha perdido; vuelve a subirla.', 'Screenshot ' + (i + 1) + ' is lost; upload it again.')); });
    var tagSeen = {};
    (m.tags || []).forEach(function (tg) {
      var k = tg.toLowerCase();
      if (tg.length > 24) add('warn', 'mod', '', 'tags', T('La etiqueta «' + tg + '» es larga (máximo recomendado: 24 caracteres).', 'The tag "' + tg + '" is long (recommended maximum: 24 characters).'));
      if (tagSeen[k]) add('warn', 'mod', '', 'tags', T('Etiqueta repetida: «' + tg + '».', 'Duplicate tag: "' + tg + '".'));
      tagSeen[k] = true;
    });
    if ((m.tags || []).length > MAX_TAGS) add('warn', 'mod', '', 'tags', T('Muchas etiquetas (' + m.tags.length + '): conviene dejar ' + MAX_TAGS + ' o menos.', 'Many tags (' + m.tags.length + '): better keep ' + MAX_TAGS + ' or fewer.'));
    if (str(m.website).trim() && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(str(m.website).trim())) add('warn', 'mod', '', 'website', T('La web debe ser un enlace http:// o https:// válido.', 'The website must be a valid http:// or https:// link.'));
    if (!project.cards.length && !project.packs.length && !project.bosses.length && !project.runs.length) add('warn', 'mod', '', '', T('El mod está vacío: no tiene cartas, sobres, jefes ni runs.', 'The mod is empty: no cards, packs, bosses or runs.'));

    function dupes(list, area, label) {
      var seen = {};
      list.forEach(function (x) {
        if (!x.id) { add('error', area, x.uid, 'id', T('Falta el id de ' + label + '.', 'Missing ' + label + ' id.')); return; }
        if (!ID_RE.test(x.id)) add('error', area, x.uid, 'id', T('El id «' + x.id + '» no es válido (solo a-z, 0-9 y _).', 'The id "' + x.id + '" is not valid (only a-z, 0-9 and _).'));
        if (seen[x.id]) add('error', area, x.uid, 'id', T('Id duplicado: «' + x.id + '».', 'Duplicate id: "' + x.id + '".'));
        seen[x.id] = true;
      });
    }
    dupes(project.cards, 'card', 'la carta');
    dupes(project.packs, 'pack', 'el sobre');
    dupes(project.bosses, 'boss', 'el jefe');
    dupes(project.runs, 'run', 'la run');

    var baseIds = {};
    ((base && base.cards) || []).forEach(function (c) { baseIds[c.id] = true; });
    var baseEnemyIds = {};
    ((base && base.enemies) || []).forEach(function (c) { baseEnemyIds[c.id] = true; });
    var baseRelics = {};
    ((base && base.relics) || []).forEach(function (c) { baseRelics[c.id] = true; });

    function checkCardRef(ref, area, uidv, field, what) {
      if (!ref) return;
      var r = resolveCard(project, base, ref);
      if (r.kind === 'missing') add('error', area, uidv, field, T('Referencia rota en ' + what + ': la carta «' + ref + '» no existe.', 'Broken reference in ' + what + ': card "' + ref + '" does not exist.'));
      else if (r.kind === 'ext') add('info', area, uidv, field, T('«' + ref + '» es de otro mod: si no está instalado se ignorará.', '"' + ref + '" is from another mod: it will be ignored if not installed.'));
    }
    function checkArt(a, area, uidv, field, label, spec) {
      if (!a) return;
      if (!imageExists(a.img)) { add('error', area, uidv, field, T('La imagen de ' + label + ' se ha perdido; vuelve a subirla.', 'The image for ' + label + ' is lost; upload it again.')); return; }
    }

    var STYLE_LABEL = { frame: ['el marco', 'the frame'], textBox: ['el fondo del texto', 'the text box background'], costGem: ['la gema de coste', 'the cost gem'], atkBadge: ['el fondo del ataque', 'the attack badge'], hpBadge: ['el fondo de la vida', 'the health badge'] };
    var STYLE_ASPECT = { frame: 5 / 7, textBox: null, costGem: 1, atkBadge: 1, hpBadge: 1 };
    function checkStyle(c, nm) {
      var st = c.style; if (!styleUsed(st)) return;
      Object.keys(STYLE_LABEL).forEach(function (k) {
        var a = st[k]; if (!a) return;
        var lb = STYLE_LABEL[k];
        if (!imageExists(a.img)) { add('error', 'card', c.uid, 'style', T('«' + nm + '»: la imagen de ' + lb[0] + ' se ha perdido; vuelve a subirla.', '"' + nm + '": the image for ' + lb[1] + ' is lost; upload it again.')); return; }
        var info = imageInfo(a.img), asp = STYLE_ASPECT[k];
        if (info && asp && !a.doc && !a.preset && Math.abs(info.w / info.h - asp) / asp > 0.12 && (!a.z || a.z === 1)) add('info', 'card', c.uid, 'style', T('«' + nm + '»: ' + lb[0] + ' no tiene la proporción esperada (' + STYLE_ASPECT_LABEL[k] + '); se recortará al exportar.', '"' + nm + '": ' + lb[1] + ' does not have the expected proportion (' + STYLE_ASPECT_LABEL[k] + '); it will be cropped on export.'));
      });
      if (st.pixel != null && !(Number.isInteger(st.pixel) && st.pixel >= 0 && st.pixel <= PIXEL_MAX)) add('error', 'card', c.uid, 'style', T('«' + nm + '»: el pixelado debe ser un entero de 0 a ' + PIXEL_MAX + '.', '"' + nm + '": pixelation must be an integer from 0 to ' + PIXEL_MAX + '.'));
      ['nameColor', 'textColor', 'numberColor'].forEach(function (k) {
        if (st[k] && !COLOR_RE.test(st[k])) add('error', 'card', c.uid, 'style', T('«' + nm + '»: el color ' + k + ' debe ser #rrggbb.', '"' + nm + '": colour ' + k + ' must be #rrggbb.'));
      });
      if (st.artFit) {
        var f = st.artFit;
        if (!(f.x >= 0 && f.x <= 1 && f.y >= 0 && f.y <= 1) || !(f.zoom >= 1 && f.zoom <= 8)) add('error', 'card', c.uid, 'style', T('«' + nm + '»: encuadre fuera de rango (x e y de 0 a 1, zoom de 1 a 8).', '"' + nm + '": framing out of range (x and y 0 to 1, zoom 1 to 8).'));
        if (!c.art) add('info', 'card', c.uid, 'style', T('«' + nm + '»: tiene encuadre (artFit) pero no ilustración.', '"' + nm + '": has framing (artFit) but no illustration.'));
      }
      if (st.frame && (st.nameColor || st.textColor) && st.nameColor && st.nameColor === st.textColor) add('info', 'card', c.uid, 'style', T('«' + nm + '»: el color del nombre y el del texto son iguales.', '"' + nm + '": name and text colours are the same.'));
      if (c.token && (st.textBox || st.atkBadge || st.hpBadge)) add('info', 'card', c.uid, 'style', T('«' + nm + '»: una ficha se dibuja a toda carta; algunas piezas de estilo (caja de texto) pueden no verse.', '"' + nm + '": a token is drawn full card; some style pieces (text box) may not show.'));
      var isU = c.type === 'unit' || c.type === 'reinforce';
      if (!isU && (st.atkBadge || st.hpBadge)) add('info', 'card', c.uid, 'style', T('«' + nm + '»: este tipo de carta no muestra ataque ni vida; esos fondos no se usarán.', '"' + nm + '": this card type shows no attack or health; those backgrounds will not be used.'));
    }
    var STYLE_ASPECT_LABEL = { frame: '5:7', textBox: '', costGem: '1:1', atkBadge: '1:1', hpBadge: '1:1' };

    // --- cartas
    project.cards.forEach(function (c) {
      var nm = c.name || c.id || '?';
      if (baseIds[c.id]) add('warn', 'card', c.uid, 'id', T('«' + nm + '»: su id coincide con una carta del juego base (' + c.id + '); las referencias podrían confundirse.', '"' + nm + '": its id matches a base game card (' + c.id + '); references could get mixed up.'));
      if (!c.name.trim()) add('error', 'card', c.uid, 'name', T('Una carta (' + (c.id || 'sin id') + ') no tiene nombre.', 'A card (' + (c.id || 'no id') + ') has no name.'));
      if (TYPES.indexOf(c.type) < 0) add('error', 'card', c.uid, 'type', T('«' + nm + '»: tipo no válido.', '"' + nm + '": invalid type.'));
      if (!(c.suit >= 1 && c.suit <= 4)) add('error', 'card', c.uid, 'suit', T('«' + nm + '»: palo no válido (1-4).', '"' + nm + '": invalid suit (1-4).'));
      if (!(c.rarity >= 1 && c.rarity <= 4)) add('error', 'card', c.uid, 'rarity', T('«' + nm + '»: rareza no válida (1-4).', '"' + nm + '": invalid rarity (1-4).'));
      if (!(Number.isInteger(c.cost) && c.cost >= 0 && c.cost <= 10)) add('error', 'card', c.uid, 'cost', T('«' + nm + '»: el coste debe ser un entero de 0 a 10.', '"' + nm + '": cost must be an integer from 0 to 10.'));
      var isUnit = c.type === 'unit' || c.type === 'reinforce';
      if (isUnit) {
        if (!Number.isInteger(c.atk) || c.atk < 0) add('error', 'card', c.uid, 'atk', T('«' + nm + '»: ataque no válido.', '"' + nm + '": invalid attack.'));
        if (!Number.isInteger(c.hp) || c.hp < 1) add('error', 'card', c.uid, 'hp', T('«' + nm + '»: la vida debe ser al menos 1.', '"' + nm + '": health must be at least 1.'));
      }
      if (c.type === 'unit') {
        ['enter', 'death'].forEach(function (slot) {
          var s = c[slot]; if (!s) return;
          if (!ENTER_FX[s.fx]) { add('error', 'card', c.uid, slot, T('«' + nm + '»: efecto «' + s.fx + '» desconocido.', '"' + nm + '": unknown effect "' + s.fx + '".')); return; }
          if (ENTER_FX[s.fx].num && !(num(s.n, NaN) >= 0)) add('error', 'card', c.uid, slot, T('«' + nm + '»: falta el número del efecto.', '"' + nm + '": the effect number is missing.'));
          if (s.fx === 'summon') {
            if (!s.card) add('error', 'card', c.uid, slot, T('«' + nm + '»: el efecto invocar necesita una carta.', '"' + nm + '": the summon effect needs a card.'));
            else checkCardRef(s.card, 'card', c.uid, slot, '«' + nm + '»');
          }
        });
      }
      if (c.type === 'spell') {
        var fx = SPELL_FX[c.effect];
        if (!fx) add('error', 'card', c.uid, 'effect', T('«' + nm + '»: elige el efecto del hechizo.', '"' + nm + '": choose the spell effect.'));
        else {
          if (fx.v) {
            if (c.v == null || !isFinite(c.v)) add('error', 'card', c.uid, 'v', T('«' + nm + '»: falta el valor (v) del efecto.', '"' + nm + '": the effect value (v) is missing.'));
            if (c.uv == null || !isFinite(c.uv)) add('warn', 'card', c.uid, 'uv', T('«' + nm + '»: falta el valor mejorado (uv).', '"' + nm + '": the improved value (uv) is missing.'));
            else if (c.instant && c.uv !== c.v) add('info', 'card', c.uid, 'uv', T('«' + nm + '»: un instantáneo nunca se puede mejorar; uv no se usará.', '"' + nm + '": an instant can never be upgraded; uv will not be used.'));
            if ((c.text || '').indexOf('$') < 0 && c.text) add('warn', 'card', c.uid, 'text', T('«' + nm + '»: el texto no usa «$» donde va el número del efecto.', '"' + nm + '": the text does not use "$" where the effect number goes.'));
          } else if ((c.text || '').indexOf('$') >= 0) add('warn', 'card', c.uid, 'text', T('«' + nm + '»: el texto lleva «$» pero este efecto no tiene valor.', '"' + nm + '": the text has "$" but this effect has no value.'));
          if (c.effect === 'summon') {
            if (c.summon) checkCardRef(c.summon, 'card', c.uid, 'summon', '«' + nm + '»');
            else add('warn', 'card', c.uid, 'summon', T('«' + nm + '»: hechizo de invocar sin carta (campo token).', '"' + nm + '": summon spell with no card (token field).'));
          }
        }
        if (TARGETS.indexOf(c.target) < 0) add('error', 'card', c.uid, 'target', T('«' + nm + '»: objetivo no válido.', '"' + nm + '": invalid target.'));
      }
      if (c.type === 'equip') {
        var e = c.equip || {};
        if (!int(e.atk, 0) && !int(e.hp, 0) && !e.kw) add('error', 'card', c.uid, 'equip', T('«' + nm + '»: el equipo no da ningún bonus (ataque, vida o palabra clave).', '"' + nm + '": the equipment gives no bonus (attack, health or keyword).'));
        if (e.kw && KEYWORDS.indexOf(e.kw) < 0) add('error', 'card', c.uid, 'equip', T('«' + nm + '»: palabra clave de equipo desconocida.', '"' + nm + '": unknown equipment keyword.'));
      }
      if (c.type === 'artifact' && !c.aura && !c.text) add('warn', 'card', c.uid, 'text', T('«' + nm + '»: un artefacto sin aura ni texto no hace nada.', '"' + nm + '": an artifact without aura or text does nothing.'));
      if (c.aura && (c.type === 'unit' || c.type === 'artifact') && !(num(c.aura.n, NaN) >= 1)) add('error', 'card', c.uid, 'aura', T('«' + nm + '»: el valor del aura debe ser al menos 1.', '"' + nm + '": aura value must be at least 1.'));
      if (c.instant && c.type !== 'spell') add('warn', 'card', c.uid, 'instant', T('«' + nm + '»: solo los hechizos pueden ser instantáneos.', '"' + nm + '": only spells can be instant.'));
      var hasAbility = c.enter || c.death || c.aura || c.type === 'spell' || c.type === 'equip' || c.type === 'reinforce';
      if (!c.text.trim() && hasAbility) add('warn', 'card', c.uid, 'text', T('«' + nm + '»: tiene habilidades pero no texto (usa «Sugerir texto»).', '"' + nm + '": it has abilities but no text (use "Suggest text").'));
      if (!c.art) add('info', 'card', c.uid, 'art', T('«' + nm + '»: sin ilustración; el juego usará un dorso genérico.', '"' + nm + '": no illustration; the game will use a generic back.'));
      checkArt(c.art, 'card', c.uid, 'art', 'la ilustración de «' + nm + '»');
      checkArt(c.fullart, 'card', c.uid, 'fullart', 'el full art de «' + nm + '»');
      checkStyle(c, nm);
      if (!c.en.name && !c.en.text) add('info', 'card', c.uid, 'en', T('«' + nm + '»: sin traducción al inglés.', '"' + nm + '": no English translation.'));
      if (c.en.text && c.en.text.indexOf('$') < 0 && (c.text || '').indexOf('$') >= 0) add('warn', 'card', c.uid, 'en', T('«' + nm + '»: la traducción no usa «$» pero el texto en español sí.', '"' + nm + '": the translation lacks "$" but the Spanish text has it.'));
      if (c.token && c.foil) add('info', 'card', c.uid, 'foil', T('«' + nm + '»: una ficha no sale en sobres, el foil no se usará.', '"' + nm + '": a token does not appear in packs, foil will not be used.'));
    });
    // fichas invocadas pero no marcadas como ficha
    project.cards.forEach(function (c) {
      ['enter', 'death'].forEach(function (slot) {
        var s = c[slot];
        if (s && s.fx === 'summon' && s.card) {
          var r = resolveCard(project, base, s.card);
          if (r.kind === 'mod' && !r.card.token) add('info', 'card', r.card.uid, 'token', T('«' + (r.card.name || r.card.id) + '» se invoca desde «' + (c.name || c.id) + '» pero no está marcada como ficha: saldrá también en sobres.', '"' + (r.card.name || r.card.id) + '" is summoned by "' + (c.name || c.id) + '" but is not marked as token: it will also appear in packs.'));
        }
      });
    });

    // --- sobres
    var packable = project.cards.filter(function (c) { return !c.token; });
    project.packs.forEach(function (p) {
      var nm = p.name || p.id || '?';
      if (!p.name.trim()) add('error', 'pack', p.uid, 'name', T('Un sobre (' + (p.id || 'sin id') + ') no tiene nombre.', 'A pack (' + (p.id || 'no id') + ') has no name.'));
      var sum = p.odds.reduce(function (a, b) { return a + b; }, 0);
      if (Math.abs(sum - 1) > 0.0005) add('error', 'pack', p.uid, 'odds', T('«' + nm + '»: las probabilidades suman ' + (Math.round(sum * 1000) / 1000) + ', deben sumar 1.', '"' + nm + '": the odds add up to ' + (Math.round(sum * 1000) / 1000) + ', they must add up to 1.'));
      if (p.odds.some(function (x) { return x < 0 || !isFinite(x); })) add('error', 'pack', p.uid, 'odds', T('«' + nm + '»: probabilidades no válidas.', '"' + nm + '": invalid odds.'));
      if (!(Number.isInteger(p.count) && p.count >= 1)) add('error', 'pack', p.uid, 'count', T('«' + nm + '»: el número de cartas debe ser al menos 1.', '"' + nm + '": card count must be at least 1.'));
      if (!(p.price >= 0)) add('error', 'pack', p.uid, 'price', T('«' + nm + '»: precio no válido.', '"' + nm + '": invalid price.'));
      if (!(p.guarantee >= 0 && p.guarantee <= 4)) add('error', 'pack', p.uid, 'guarantee', T('«' + nm + '»: la garantía debe ir de 0 a 4.', '"' + nm + '": guarantee must be 0 to 4.'));
      if (!(p.foil >= 0 && p.foil <= 1) || !(p.full >= 0 && p.full <= 1)) add('error', 'pack', p.uid, 'foil', T('«' + nm + '»: foil y full deben estar entre 0 y 1.', '"' + nm + '": foil and full must be between 0 and 1.'));
      var pool = [];
      if (Array.isArray(p.cards) && p.cards.length) {
        p.cards.forEach(function (ref) {
          checkCardRef(ref, 'pack', p.uid, 'cards', 'el sobre «' + nm + '»');
          var r = resolveCard(project, base, ref);
          if (r.card) pool.push(r.card);
        });
      } else {
        if (!packable.length) add('error', 'pack', p.uid, 'cards', T('«' + nm + '»: no tiene cartas (el mod no tiene cartas que no sean ficha).', '"' + nm + '": it has no cards (the mod has no non-token cards).'));
        pool = packable;
      }
      var byR = [0, 0, 0, 0];
      pool.forEach(function (c) { byR[(c.rarity || 1) - 1]++; });
      var names = ['Común', 'Rara', 'Mítica', 'Arcano'], namesEn = ['Common', 'Rare', 'Mythic', 'Arcane'];
      if (pool.length) p.odds.forEach(function (o, i) {
        if (o > 0 && byR[i] === 0) add('warn', 'pack', p.uid, 'odds', T('«' + nm + '»: hay probabilidad de ' + names[i] + ' pero ninguna carta de esa rareza.', '"' + nm + '": there is a chance of ' + namesEn[i] + ' but no card of that rarity.'));
      });
      if (pool.length && p.guarantee > 0) {
        var okG = pool.some(function (c) { return (c.rarity || 1) >= p.guarantee; });
        if (!okG) add('warn', 'pack', p.uid, 'guarantee', T('«' + nm + '»: la garantía pide rareza ' + names[p.guarantee - 1] + ' o más y no hay cartas así.', '"' + nm + '": the guarantee asks for ' + namesEn[p.guarantee - 1] + ' or better and there are no such cards.'));
      }
      if (p.foil > 0 && pool.length && !pool.some(function (c) { return c.foil; })) add('info', 'pack', p.uid, 'foil', T('«' + nm + '»: pide foil pero ninguna carta del sobre está marcada como foil.', '"' + nm + '": asks for foil but no card in the pack is marked as foil.'));
      if (!p.art) add('info', 'pack', p.uid, 'art', T('«' + nm + '»: sin arte de sobre.', '"' + nm + '": no pack art.'));
      checkArt(p.art, 'pack', p.uid, 'art', 'el sobre «' + nm + '»');
      checkArt(p.back, 'pack', p.uid, 'back', 'el dorso de «' + nm + '»');
    });

    // --- jefes
    var enemyPoker = ((base && base.enemyPokerDecks) || []).map(function (d) { return d.id; });
    project.bosses.forEach(function (b) {
      var nm = b.name || b.id || '?';
      if (!b.name.trim()) add('error', 'boss', b.uid, 'name', T('Un rival (' + (b.id || 'sin id') + ') no tiene nombre.', 'A rival (' + (b.id || 'no id') + ') has no name.'));
      if (KINDS.indexOf(b.kind) < 0) add('error', 'boss', b.uid, 'kind', T('«' + nm + '»: tipo de rival no válido.', '"' + nm + '": invalid rival kind.'));
      if (!(b.act >= 1 && b.act <= 3)) add('error', 'boss', b.uid, 'act', T('«' + nm + '»: el acto debe ser 1, 2 o 3.', '"' + nm + '": act must be 1, 2 or 3.'));
      if (!(b.hp >= 1)) add('error', 'boss', b.uid, 'hp', T('«' + nm + '»: la vida debe ser al menos 1.', '"' + nm + '": health must be at least 1.'));
      if (!b.deck.length) add('error', 'boss', b.uid, 'deck', T('«' + nm + '»: el mazo está vacío.', '"' + nm + '": the deck is empty.'));
      b.deck.forEach(function (ref, i) { if (b.deck.indexOf(ref) === i) checkCardRef(ref, 'boss', b.uid, 'deck', 'el mazo de «' + nm + '»'); });
      if (!b.art && !b.portrait && !b.portraitCard) add('warn', 'boss', b.uid, 'art', T('«' + nm + '»: sin retrato (ni imagen ni carta).', '"' + nm + '": no portrait (neither image nor card).'));
      checkArt(b.portrait, 'boss', b.uid, 'portrait', 'el retrato circular de «' + nm + '»');
      if (b.music && MUSIC.indexOf(b.music) < 0) add('warn', 'boss', b.uid, 'music', T('«' + nm + '»: música «' + b.music + '» desconocida (usa boss o final).', '"' + nm + '": unknown music "' + b.music + '" (use boss or final).'));
      if (b.kind === 'boss' && b.music === 'final' && b.act !== 3) add('info', 'boss', b.uid, 'music', T('«' + nm + '»: tiene la música del jefe final pero no es del acto 3.', '"' + nm + '": has the final boss music but is not from act 3.'));
      if (b.portraitCard) checkCardRef(b.portraitCard, 'boss', b.uid, 'portraitCard', '«' + nm + '»');
      checkArt(b.art, 'boss', b.uid, 'art', 'el retrato de «' + nm + '»');
      Object.keys(b.rule || {}).forEach(function (k) {
        if (RULE_KEYS.indexOf(k) < 0) add('warn', 'boss', b.uid, 'rule', T('«' + nm + '»: regla desconocida «' + k + '».', '"' + nm + '": unknown rule "' + k + '".'));
        else if (!isFinite(num(b.rule[k], NaN))) add('error', 'boss', b.uid, 'rule', T('«' + nm + '»: la regla ' + k + ' necesita un número.', '"' + nm + '": rule ' + k + ' needs a number.'));
      });
      if (b.poker && enemyPoker.length && enemyPoker.indexOf(b.poker) < 0) add('warn', 'boss', b.uid, 'poker', T('«' + nm + '»: baraja de póker «' + b.poker + '» desconocida.', '"' + nm + '": unknown poker deck "' + b.poker + '".'));
      if (!b.passive && Object.keys(b.rule || {}).length) add('info', 'boss', b.uid, 'passive', T('«' + nm + '»: tiene regla pero no texto de pasiva.', '"' + nm + '": has a rule but no passive text.'));
      var d = b.dialogue || {};
      if (!d.intro && !d.win && !d.lose) add('info', 'boss', b.uid, 'dialogue', T('«' + nm + '»: sin diálogos.', '"' + nm + '": no dialogue.'));
    });

    // --- runs
    var playerPoker = ((base && base.pokerDecks) || []).map(function (d) { return d.id; });
    project.runs.forEach(function (r) {
      var nm = r.name || r.id || '?';
      if (!r.name.trim()) add('error', 'run', r.uid, 'name', T('Una run (' + (r.id || 'sin id') + ') no tiene nombre.', 'A run (' + (r.id || 'no id') + ') has no name.'));
      if (!(r.hp >= 1)) add('error', 'run', r.uid, 'hp', T('«' + nm + '»: la vida inicial debe ser al menos 1.', '"' + nm + '": starting health must be at least 1.'));
      if (!(r.fichas >= 0)) add('error', 'run', r.uid, 'fichas', T('«' + nm + '»: fichas no válidas.', '"' + nm + '": invalid chips.'));
      if (r.poker && playerPoker.length && playerPoker.indexOf(r.poker) < 0) add('warn', 'run', r.uid, 'poker', T('«' + nm + '»: baraja de póker «' + r.poker + '» desconocida.', '"' + nm + '": unknown poker deck "' + r.poker + '".'));
      if (!r.deck.length) add('error', 'run', r.uid, 'deck', T('«' + nm + '»: el mazo inicial está vacío.', '"' + nm + '": the starting deck is empty.'));
      r.deck.forEach(function (ref, i) { if (r.deck.indexOf(ref) === i) checkCardRef(ref, 'run', r.uid, 'deck', 'el mazo de «' + nm + '»'); });
      r.relics.forEach(function (id) { if (!baseRelics[id]) add('error', 'run', r.uid, 'relics', T('«' + nm + '»: la reliquia «' + id + '» no existe en el juego base.', '"' + nm + '": relic "' + id + '" does not exist in the base game.')); });
      (r.rewards || []).forEach(function (ref) { checkCardRef(ref, 'run', r.uid, 'rewards', 'las recompensas de «' + nm + '»'); });
      if (!(r.enemyHp > 0)) add('error', 'run', r.uid, 'enemyHp', T('«' + nm + '»: el multiplicador de vida enemiga debe ser mayor que 0.', '"' + nm + '": enemy health multiplier must be above 0.'));
      if (!r.acts.length || r.acts.length > 3) add('error', 'run', r.uid, 'acts', T('«' + nm + '»: debe tener de 1 a 3 actos.', '"' + nm + '": it must have 1 to 3 acts.'));
      r.acts.forEach(function (a, i) {
        var an = ' (acto ' + (i + 1) + ')', ane = ' (act ' + (i + 1) + ')';
        function chk(ref, what, whatEn) {
          var x = resolveBoss(project, base, ref);
          if (x.kind === 'missing') add('error', 'run', r.uid, 'acts', T('«' + nm + '»' + an + ': el rival «' + ref + '» no existe (' + what + ').', '"' + nm + '"' + ane + ': rival "' + ref + '" does not exist (' + whatEn + ').'));
          return x;
        }
        a.enemies.forEach(function (ref) { chk(ref, 'rivales', 'rivals'); });
        a.elites.forEach(function (ref) { chk(ref, 'élites', 'elites'); });
        if (!a.boss) add('warn', 'run', r.uid, 'acts', T('«' + nm + '»' + an + ': sin jefe final.', '"' + nm + '"' + ane + ': no final boss.'));
        else { var bx = chk(a.boss, 'jefe', 'boss'); var k = bx.boss && bx.boss.kind; if (k && k !== 'boss') add('info', 'run', r.uid, 'acts', T('«' + nm + '»' + an + ': «' + a.boss + '» no es de tipo jefe.', '"' + nm + '"' + ane + ': "' + a.boss + '" is not of kind boss.')); }
        if (!a.enemies.length) add('warn', 'run', r.uid, 'acts', T('«' + nm + '»' + an + ': sin rivales normales.', '"' + nm + '"' + ane + ': no regular rivals.'));
        if (a.boss && (a.enemies.indexOf(a.boss) >= 0 || a.elites.indexOf(a.boss) >= 0)) add('info', 'run', r.uid, 'acts', T('«' + nm + '»' + an + ': el jefe «' + a.boss + '» también está entre los rivales o élites del mismo acto.', '"' + nm + '"' + ane + ': boss "' + a.boss + '" is also among the rivals or elites of the same act.'));
        var dupE = {}; a.enemies.concat(a.elites).forEach(function (ref) { dupE[ref] = (dupE[ref] || 0) + 1; });
        Object.keys(dupE).forEach(function (ref) { if (dupE[ref] > 1 && a.enemies.indexOf(ref) !== a.enemies.lastIndexOf(ref)) add('info', 'run', r.uid, 'acts', T('«' + nm + '»' + an + ': «' + ref + '» está repetido entre los rivales.', '"' + nm + '"' + ane + ': "' + ref + '" is repeated among the rivals.')); });
      });
    });
    // jefes del mod que no salen en ninguna expedición
    project.bosses.forEach(function (b) {
      if (b.inRuns !== false) return;
      var used = project.runs.some(function (r) { return r.acts.some(function (a) { return a.boss === b.id || a.enemies.indexOf(b.id) >= 0 || a.elites.indexOf(b.id) >= 0; }); });
      if (!used) add('info', 'boss', b.uid, 'inRuns', T('«' + (b.name || b.id) + '»: no sale en expediciones normales ni está en ninguna run del mod.', '"' + (b.name || b.id) + '": it does not appear in normal runs and is not in any run of the mod.'));
    });
    return out;
  }


  // ------------------------------------------------------------------ mod de ejemplo (para probar y para «Cargar ejemplo»)
  function exampleProject() {
    var p = newProject('Bestiario lunar');
    p.mod = { id: 'bestiario_lunar', name: 'Bestiario lunar', author: 'FerenJoy', version: '1.0.0', description: 'Criaturas de la luna negra.', icon: null, banner: null, screenshots: [], tags: ['cartas', 'jefes'], website: '', extra: {} };
    function card(o) { var c = newCard([]); Object.assign(c, o); if (o.style) c.style = Object.assign(newStyle(), o.style); c.en = Object.assign({ name: '', text: '', flavor: '' }, o.en || {}); return c; }
    p.cards = [
      card({ id: 'lobo', name: 'Lobo de la luna negra', type: 'unit', suit: 4, rarity: 2, cost: 3, atk: 3, hp: 2, kw: ['flying', 'stealth'],
        enter: { fx: 'damage_front', n: 2, card: '' }, death: { fx: 'hero_damage', n: 2, card: '' }, aura: { k: 'atk', n: 1 }, foil: true,
        text: 'Al entrar: 2 de daño a la criatura de enfrente. Al morir: 2 de daño al rival.', flavor: 'Aúlla a una luna que nadie más ve.',
        style: { pixel: 4, nameColor: '#ffe7a8', numberColor: '#ffffff', artFit: { x: 0.5, y: 0.4, zoom: 1.15 } },
        en: { name: 'Black Moon Wolf', text: 'On enter: deal 2 damage to the creature in front. On death: deal 2 damage to the rival.', flavor: 'It howls at a moon no one else can see.' } }),
      card({ id: 'cachorro', name: 'Cachorro de sombra', type: 'unit', suit: 4, rarity: 1, cost: 1, atk: 1, hp: 1, kw: ['haste'], token: true, text: '', flavor: 'Aún no sabe aullar.' }),
      card({ id: 'manada', name: 'Llamada de la manada', type: 'unit', suit: 4, rarity: 3, cost: 5, atk: 4, hp: 4, enter: { fx: 'summon', n: 2, card: 'cachorro' },
        text: 'Al entrar: crea 2 Cachorros de sombra.' }),
      card({ id: 'aullido', name: 'Aullido', type: 'spell', suit: 4, rarity: 1, cost: 2, effect: 'damage', target: 'enemy_any', v: 3, uv: 4, instant: true,
        text: 'Haz $ de daño a una criatura enemiga o al rival.', flavor: 'Se oye antes de que llegue.',
        en: { name: 'Howl', text: 'Deal $ damage to an enemy creature or the rival.', flavor: '' } }),
      card({ id: 'colmillo', name: 'Colmillo lunar', type: 'equip', suit: 4, rarity: 2, cost: 2, target: 'ally_unit', equip: { atk: 1, hp: 0, kw: 'deadly' }, text: 'Equipa: +1 de ataque y Letal.' }),
      card({ id: 'amuleto', name: 'Amuleto lunar', type: 'artifact', suit: 2, rarity: 3, cost: 3, aura: { k: 'poker', n: 1 }, text: 'Tus bazas de póker tienen +1 de potencia.' }),
      card({ id: 'cria', name: 'Cría guardiana', type: 'reinforce', suit: 3, rarity: 1, cost: 1, atk: 1, hp: 2, text: 'Refuerzo. Si matan a la criatura de delante, ocupa su carril y ataca al instante a quien la mató.' })
    ];
    var pk = newPack([]);
    Object.assign(pk, { id: 'luna_negra', name: 'Sobre de la luna negra', text: '5 cartas del bestiario lunar', price: 90, count: 5, odds: [0.4, 0.38, 0.16, 0.06], guarantee: 2, foil: 0.1, full: 0.08, cards: ['lobo', 'aullido', 'colmillo', 's4_2'] });
    p.packs = [pk];
    var bs = newBoss([]);
    Object.assign(bs, { id: 'madre_lobo', name: 'La Madre Loba', title: 'Reina de la luna negra', kind: 'boss', act: 2, hp: 34, suit: 4, portraitCard: 'lobo',
      deck: ['lobo', 'lobo', 's4_1', 's4_4'], passive: 'Sus criaturas entran con +1/+1.', rule: { unitBuff: 1 }, poker: 'maldita', music: 'boss',
      dialogue: { intro: 'La luna te ha traído hasta mí.', win: 'Otra presa para la manada.', lose: 'La luna... se apaga.' } });
    p.bosses = [bs];
    var rn = newRun([]);
    Object.assign(rn, { id: 'noche_eterna', name: 'La noche eterna', description: 'Tres actos bajo la luna negra.', hp: 40, fichas: 40, poker: 'clasica',
      deck: ['lobo', 'lobo', 's4_1'], relics: ['brasa'], acts: [{ name: 'El bosque sin sol', enemies: ['madre_lobo', 'polilla'], elites: [], boss: 'madre_lobo' }], rewards: ['lobo', 's4_5'], enemyHp: 1 });
    p.runs = [rn];
    return p;
  }

  return {
    exampleProject: exampleProject, FORMAT: FORMAT, TYPES: TYPES, KEYWORDS: KEYWORDS, TARGETS: TARGETS, KINDS: KINDS, RULE_KEYS: RULE_KEYS,
    ENTER_FX: ENTER_FX, ENTER_ORDER: ENTER_ORDER, SPELL_FX: SPELL_FX, SPELL_ORDER: SPELL_ORDER, ART_SPECS: ART_SPECS,
    ID_RE: ID_RE, MOD_ID_RE: MOD_ID_RE, MUSIC: MUSIC, PIXEL_MAX: PIXEL_MAX, MAX_SHOTS: MAX_SHOTS, MAX_TAGS: MAX_TAGS, COLOR_RE: COLOR_RE, STYLE_ARTS: STYLE_ARTS,
    newStyle: newStyle, normStyle: normStyle, styleUsed: styleUsed, styleArts: styleArts, applyFit: applyFit, artFileName: artFileName, normColor: normColor,
    uid: uid, clone: clone, slug: slug, uniqueId: uniqueId, num: num, int: int, clamp: clamp, str: str,
    newArt: newArt, newCard: newCard, newPack: newPack, newBoss: newBoss, newRun: newRun, newProject: newProject, normalizeProject: normalizeProject,
    costOf: costOf, statsOf: statsOf, describe: describe, hasValue: hasValue, keywordLine: keywordLine, keywordName: keywordName, typeLine: typeLine, rarityName: rarityName,
    suggestText: suggestText, resolveCard: resolveCard, resolveBoss: resolveBoss, refParts: refParts,
    roundOdds: roundOdds, buildModJson: buildModJson, importModJson: importModJson, validate: validate
  };
});
