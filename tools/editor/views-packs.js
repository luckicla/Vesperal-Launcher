/* Vesperal · Taller de mods — sobres, jefes y runs personalizadas. */
(function (root) {
  'use strict';
  var U = root.UI, h = U.h, t = U.t, icon = U.icon, VM = root.VM, VR = root.VR;
  var V = root.Views;
  var H = function () { return V.h; };
  var App = function () { return root.App; };
  function lang() { return U.getLang(); }
  function sec(id, title, content) {
    var S = App().S;
    var d = U.section(title, content, S.secOpen[id] !== false, id);
    d.addEventListener('toggle', function () { S.secOpen[id] = d.open; });
    return d;
  }
  function percent(v) { return Math.round(v * 1000) / 10 + ' %'; }

  // ------------------------------------------------------------------ genérico: vista con lista + formulario (+ vista previa)
  function simpleView(o) {
    var A = App(), S = A.S, P = S.proj;
    var arr = P[o.kind];
    function cur() { return arr.filter(function (x) { return x.uid === S.sel[o.kind]; })[0] || null; }
    if (!cur() && arr.length) S.sel[o.kind] = arr[0].uid;
    var formBox = h('div', { class: 'form-col' }), prevBox = h('div', { class: 'prev-col' });
    var list;
    function create(n, at) {
      if (at == null) arr.push(n); else arr.splice(at, 0, n);
      S.sel[o.kind] = n.uid; A.touch('struct'); A.rerender();
    }
    list = V.listPanel({
      title: o.title, search: S.search[o.kind] || '', onSearch: function (v) { S.search[o.kind] = v; },
      list: function () { return arr; }, selUid: function () { return S.sel[o.kind]; },
      onSelect: function (uid) { S.sel[o.kind] = uid; list.refresh(); build(); },
      label: function (x) { return x.name; }, sub: o.sub, searchText: function (x) { return x.name + ' ' + x.id; }, thumb: o.thumb, badge: o.badge,
      onDup: function (x) {
        var n = VM.clone(x); n.uid = VM.uid(); n.id = VM.uniqueId(x.id, arr.map(function (y) { return y.id; })); n.name = x.name + ' ' + t('(copia)');
        create(n, arr.indexOf(x) + 1);
      },
      onDel: function (x) {
        U.confirm(t('¿Borrar «{0}»?', x.name || x.id), { danger: true, yes: t('Borrar') }).then(function (ok) {
          if (!ok) return;
          var i = arr.indexOf(x); arr.splice(i, 1); S.sel[o.kind] = (arr[i] || arr[i - 1] || {}).uid || '';
          A.touch('struct'); A.rerender();
        });
      },
      onMove: function (from, to) { var x = arr.splice(from, 1)[0]; arr.splice(to, 0, x); A.touch('struct'); list.refresh(); },
      addControl: U.btn(t('Nuevo'), function () { create(o.make()); }, { icon: 'plus', kind: 'primary', sm: true }),
      empty: o.empty
    });
    function build() {
      U.clear(formBox); U.clear(prevBox);
      var x = cur();
      if (!x) {
        formBox.appendChild(h('div', { class: 'panel empty-state' }, h('h3', null, o.emptyTitle), h('p', null, o.emptyText),
          h('div', { class: 'btn-row center' }, U.btn(o.addLabel, function () { create(o.make()); }, { kind: 'primary', icon: 'plus' }))));
        return;
      }
      formBox.appendChild(o.form(x, build));
      if (o.preview) prevBox.appendChild(o.preview(x));
    }
    A.hooks.touch = function () { list.refresh(); if (o.onTouch) o.onTouch(cur()); };
    A.hooks.warnings = function () { list.refresh(); };
    build();
    return h('div', { class: 'view ' + o.cls + (o.preview ? '' : ' no-prev') }, list, o.preview ? prevBox : null, formBox);
  }
  function idField(x, arr, label) {
    var inp = U.textInput(x.id, function (v, el) {
      var clean = v.toLowerCase().replace(/[^a-z0-9_]/g, '');
      x.id = clean; el.classList.toggle('bad', !VM.ID_RE.test(clean) || arr.some(function (y) { return y !== x && y.id === clean; }));
      App().touch();
    }, { max: 40, spell: false, cls: 'mono' });
    inp.addEventListener('change', function () { inp.value = x.id; });
    return U.field(label || t('Id'), inp, t('a-z, 0-9 y _. Referencia completa: «{0}:{1}»', App().S.proj.mod.id || 'mod', x.id || 'id'));
  }
  function nameWithAutoId(x, arr, prefill) {
    var prev = x.name;
    var idEl = null;
    var nameEl = U.textInput(x.name, function (v) {
      var others = arr.filter(function (y) { return y !== x; }).map(function (y) { return y.id; });
      var wasAuto = x.id === VM.uniqueId(prev, others) || x.id === VM.slug(prev) || !x.id;
      x.name = v; prev = v;
      if (wasAuto) { x.id = VM.uniqueId(v, others); var ie = nameEl.closest('.form').querySelector('input.mono'); if (ie) { ie.value = x.id; ie.classList.remove('bad'); } }
      App().touch();
    }, { max: 60 });
    return nameEl;
  }

  // ------------------------------------------------------------------ sobres
  function setOdd(p, i, v) {
    v = VM.clamp(v, 0, 1);
    var others = [0, 1, 2, 3].filter(function (j) { return j !== i; });
    var sumO = others.reduce(function (a, j) { return a + p.odds[j]; }, 0);
    var rest = 1 - v, n = p.odds.slice();
    n[i] = Math.round(v * 1000) / 1000;
    others.forEach(function (j) { n[j] = Math.round((sumO > 0 ? p.odds[j] / sumO * rest : rest / 3) * 1000) / 1000; });
    var sum = n.reduce(function (a, b) { return a + b; }, 0), diff = Math.round((1 - sum) * 1000) / 1000;
    if (diff) { var big = others.slice().sort(function (a, b) { return n[b] - n[a]; })[0]; n[big] = Math.max(0, Math.round((n[big] + diff) * 1000) / 1000); }
    p.odds = n;
  }
  function packPool(p) {
    var A = App(), P = A.S.proj, out = [];
    if (Array.isArray(p.cards) && p.cards.length) p.cards.forEach(function (r) { var x = VM.resolveCard(P, A.base, r); if (x.card) out.push(x.card); });
    else P.cards.forEach(function (c) { if (!c.token) out.push(c); });
    return out;
  }
  function simulatePack(p) {
    var pool = packPool(p);
    if (!pool.length) { U.toast(t('El sobre no tiene cartas de las que sacar.'), 'warn'); return; }
    var res = [];
    function rollRarity(min) {
      for (var tries = 0; tries < 50; tries++) {
        var r = Math.random(), acc = 0, idx = 3;
        for (var i = 0; i < 4; i++) { acc += p.odds[i]; if (r < acc) { idx = i; break; } }
        if (idx + 1 >= min) return idx + 1;
      }
      return Math.max(min, 1);
    }
    for (var i = 0; i < Math.max(1, p.count); i++) {
      var last = i === p.count - 1;
      var rar = rollRarity(last ? Math.max(1, p.guarantee) : 1);
      var cands = pool.filter(function (c) { return c.rarity === rar; });
      if (!cands.length) cands = pool.filter(function (c) { return c.rarity >= rar; });
      if (!cands.length) cands = pool;
      var c = cands[Math.floor(Math.random() * cands.length)];
      res.push({ c: c, foil: !!c.foil && Math.random() < p.foil, full: Math.random() < p.full });
    }
    var grid = h('div', { class: 'sim' }, res.map(function (r) {
      var inf = V.h.refInfo(r.c.id);
      return h('div', { class: 'sim-card', style: 'border-color:' + V.h.rarColor(r.c.rarity) }, h('div', { class: 'tile-art' }, inf.thumb), h('b', null, inf.name),
        h('small', { style: 'color:' + V.h.rarColor(r.c.rarity) }, V.h.rarName(r.c.rarity)), r.foil ? h('span', { class: 'tag foil' }, 'foil') : null, r.full ? h('span', { class: 'tag' }, 'full art') : null);
    }));
    var m = U.modal({ title: t('Sobre de prueba'), body: [h('p', { class: 'hint' }, t('Simulación con las probabilidades del sobre. La última carta cumple la garantía.')), grid], wide: true,
      buttons: [{ label: t('Otro sobre'), kind: '', close: false, onClick: function () { m.close(); simulatePack(p); return false; } }, { label: t('Cerrar'), kind: 'primary' }] });
  }
  var RAR_ODDS_LABEL = [{ es: 'Común', en: 'Common' }, { es: 'Rara', en: 'Rare' }, { es: 'Mítica', en: 'Mythic' }, { es: 'Arcano', en: 'Arcane' }];

  V.packs = function () {
    var A = App(), S = A.S, P = S.proj;
    return simpleView({
      kind: 'packs', title: t('Sobres'), cls: 'packs-view', make: function () { var p = VM.newPack(P.packs.map(function (x) { return x.id; })); return p; },
      empty: t('Aún no hay sobres.'), emptyTitle: t('Crea un sobre'), emptyText: t('Un sobre agrupa cartas del mod con sus probabilidades de rareza.'), addLabel: t('Nuevo sobre'),
      sub: function (p) { return p.id + ' · ' + p.count + ' ' + t('cartas') + ' · ' + p.price; },
      thumb: function (p) { return h('div', { class: 'thumb packthumb', style: p.art ? V.h.artBg(p.art, 2 / 3) : '' }); },
      form: function (p, rebuild) {
        var form = h('div', { class: 'form' });
        var oddsBox = h('div', { class: 'odds' });
        var paintOdds = function () {
          U.clear(oddsBox);
          var sum = p.odds.reduce(function (a, b) { return a + b; }, 0);
          [0, 1, 2, 3].forEach(function (i) {
            var out = h('output', null, percent(p.odds[i]));
            var sl = U.slider(p.odds[i], 0, 1, 0.01, function (v) { setOdd(p, i, v); A.touch(); syncOdds(); }, { color: V.h.rarColor(i + 1) });
            sl.dataset.i = i;
            oddsBox.appendChild(h('div', { class: 'odd', style: '--c:' + V.h.rarColor(i + 1) }, h('span', { class: 'ol' }, U.tt(RAR_ODDS_LABEL[i])), sl, out));
          });
          oddsBox.appendChild(h('div', { class: 'odds-bar' }, [0, 1, 2, 3].map(function (i) { return h('span', { style: 'width:' + (p.odds[i] * 100) + '%;background:' + V.h.rarColor(i + 1) }); })));
          oddsBox.appendChild(h('div', { class: 'odds-sum' + (Math.abs(sum - 1) > 0.0005 ? ' bad' : '') }, t('Suma: {0}', percent(sum))));
        };
        function syncOdds() {
          var sl = oddsBox.querySelectorAll('input[type=range]'), outs = oddsBox.querySelectorAll('output');
          for (var i = 0; i < sl.length; i++) { sl[i].value = p.odds[i]; outs[i].textContent = percent(p.odds[i]); }
          var spans = oddsBox.querySelectorAll('.odds-bar span');
          for (var j = 0; j < spans.length; j++) spans[j].style.width = (p.odds[j] * 100) + '%';
          var s = p.odds.reduce(function (a, b) { return a + b; }, 0);
          var os = oddsBox.querySelector('.odds-sum'); os.textContent = t('Suma: {0}', percent(s)); os.classList.toggle('bad', Math.abs(s - 1) > 0.0005);
        }
        paintOdds();
        var presets = [
          { l: t('Equilibrado'), o: [0.4, 0.38, 0.16, 0.06] }, { l: t('Raras o mejores'), o: [0, 0.72, 0.21, 0.07] }, { l: t('Todo comunes'), o: [1, 0, 0, 0] }, { l: t('Solo arcanos'), o: [0, 0, 0, 1] }];
        var cardsMode = Array.isArray(p.cards);
        var cardsBox = h('div');
        var paintCards = function () {
          U.clear(cardsBox);
          cardsBox.appendChild(U.chips([{ v: 'all', l: t('Todas las cartas del mod (no ficha)') }, { v: 'sel', l: t('Selección') }], cardsMode ? 'sel' : 'all', function (v) {
            cardsMode = v === 'sel'; p.cards = cardsMode ? (p.cards || []) : null; A.touch(); paintCards();
          }, { cls: 'wrap' }));
          if (cardsMode) cardsBox.appendChild(V.refList(p, 'cards', { title: t('Cartas del sobre'), emptyText: t('Vacío: se usarán todas las del mod.'), onChange: function () { A.touch(); } }));
          else cardsBox.appendChild(h('p', { class: 'hint' }, t('Entran las {0} cartas no-ficha del mod.', P.cards.filter(function (c) { return !c.token; }).length)));
        };
        paintCards();
        var guar = U.select([{ v: 0, l: t('Sin garantía') }, { v: 2, l: t('Rara o mejor') }, { v: 3, l: t('Mítica o mejor') }, { v: 4, l: t('Arcano') }, { v: 1, l: t('Común (sin efecto)') }], p.guarantee, function (v) { p.guarantee = parseInt(v, 10); A.touch(); });
        var foilOut = h('output', null, percent(p.foil)), fullOut = h('output', null, percent(p.full));
        form.appendChild(sec('p-id', t('Datos del sobre'), [
          U.field(t('Nombre'), nameWithAutoId(p, P.packs)),
          idField(p, P.packs),
          U.field(t('Texto descriptivo'), U.textInput(p.text, function (v) { p.text = v; A.touch(); }, { max: 90, placeholder: t('5 cartas del bestiario lunar') })),
          h('div', { class: 'row3' }, U.fieldDiv(t('Precio'), U.stepper(p.price, function (v) { p.price = v; A.touch(); }, { min: 0, max: 5000, step: 5 })),
            U.fieldDiv(t('Cartas'), U.stepper(p.count, function (v) { p.count = v; A.touch(); }, { min: 1, max: 12 })),
            U.field(t('Garantía (última carta)'), guar))]));
        form.appendChild(sec('p-odds', t('Probabilidades de rareza'), [oddsBox,
          h('div', { class: 'btn-row' }, presets.map(function (pr) { return U.btn(pr.l, function () { p.odds = pr.o.slice(); A.touch(); paintOdds(); }, { sm: true, kind: 'ghost' }); })),
          h('div', { class: 'row2' },
            U.field(t('Probabilidad de foil'), h('div', { class: 'sl' }, U.slider(p.foil, 0, 1, 0.01, function (v) { p.foil = v; foilOut.textContent = percent(v); A.touch(); }), foilOut), t('Solo cartas marcadas como foil.')),
            U.field(t('Probabilidad de full art'), h('div', { class: 'sl' }, U.slider(p.full, 0, 1, 0.01, function (v) { p.full = v; fullOut.textContent = percent(v); A.touch(); }), fullOut)))]));
        form.appendChild(sec('p-cards', t('Contenido'), cardsBox));
        form.appendChild(sec('p-art', t('Arte del sobre'), [
          V.artSlot(p, 'art', 'pack', { label: t('Cara (PNG 2:3, transparente)'), hint: t('1024×1536, fondo transparente.') }),
          h('div', { class: 'sp' }),
          V.artSlot(p, 'back', 'pack', { label: t('Dorso (opcional)'), hint: t('Mismo formato 2:3.') })]));
        return form;
      },
      preview: function (p) {
        var stage = h('div', { class: 'pack-stage' });
        var paint = function () {
          U.clear(stage);
          var im = p.art && A.getImg(p.art);
          var r = im ? VR.cropRect(im.w, im.h, 2 / 3, p.art) : null;
          stage.appendChild(h('div', { class: 'pack-art checker', style: im ? V.h.artBg(p.art, 2 / 3) : '' }, im ? null : h('div', { class: 'drop-hint' }, h('span', null, t('Sin arte de sobre')))));
          stage.appendChild(h('div', { class: 'pack-name' }, p.name || t('(sin nombre)')));
          stage.appendChild(h('small', null, p.text));
        };
        paint();
        A.hooks.paintPack = paint;
        var pool = packPool(p);
        var byR = [0, 0, 0, 0]; pool.forEach(function (c) { byR[c.rarity - 1]++; });
        return h('div', { class: 'panel prev-panel' }, stage,
          h('div', { class: 'btn-row center' }, U.btn(t('Probar sobre'), function () { simulatePack(p); }, { icon: 'dice', kind: 'primary' })),
          h('p', { class: 'hint center' }, t('Pool: {0} cartas (C {1} · R {2} · M {3} · A {4})', pool.length, byR[0], byR[1], byR[2], byR[3])));
      },
      onTouch: function () { if (A.hooks.paintPack) A.hooks.paintPack(); }
    });
  };

  // ------------------------------------------------------------------ jefes y rivales
  var RULE_INFO = {
    turnShield: { es: 'Escudo al empezar cada turno', en: 'Shield at the start of each turn', tpl: { es: 'Empieza cada turno con {n} de escudo.', en: 'Starts each turn with {n} shield.' }, def: 1, step: 1,
      ex: { es: 'Al empezar cada uno de sus turnos gana n de escudo, que absorbe el daño antes que la vida.', en: 'At the start of each of its turns it gains n shield, which absorbs damage before health.' } },
    turnHeal: { es: 'Cura al empezar su turno', en: 'Heal at the start of its turn', tpl: { es: 'Recupera {n} de vida al empezar su turno.', en: 'Recovers {n} HP at the start of its turn.' }, def: 2, step: 1,
      ex: { es: 'Al empezar su turno recupera n de vida, sin pasar de su vida máxima.', en: 'At the start of its turn it recovers n health, up to its maximum.' } },
    unitBuff: { es: 'Sus criaturas entran con +n/+n', en: 'Its creatures enter with +n/+n', tpl: { es: 'Sus criaturas entran con +{n}/+{n}.', en: 'Its creatures enter with +{n}/+{n}.' }, def: 1, step: 1,
      ex: { es: 'Cada criatura que juega entra con +n de ataque y +n de vida.', en: 'Each creature it plays enters with +n attack and +n health.' } },
    unitHp: { es: 'Sus criaturas entran con +n de vida', en: 'Its creatures enter with +n health', tpl: { es: 'Sus criaturas entran con +{n} de salud.', en: 'Its creatures enter with +{n} health.' }, def: 1, step: 1,
      ex: { es: 'Cada criatura que juega entra con n de vida extra; el ataque no cambia.', en: 'Each creature it plays enters with n extra health; attack does not change.' } },
    pokerDamage: { es: 'Sus bazas hacen +n de daño', en: 'Its poker hands deal +n damage', tpl: { es: 'Sus bazas de póker hacen +{n} de daño.', en: 'Its poker hands deal +{n} damage.' }, def: 1, step: 1,
      ex: { es: 'Cuando puntúa una baza de póker, hace n de daño más.', en: 'When it scores a poker hand, it deals n more damage.' } },
    pokerBonus: { es: 'Sus bazas tienen +n de potencia', en: 'Its poker hands have +n power', tpl: { es: 'Sus bazas de póker tienen +{n} de potencia.', en: 'Its poker hands have +{n} power.' }, def: 1, step: 1,
      ex: { es: 'Sus bazas de póker suman n de potencia a la puntuación base.', en: 'Its poker hands add n power to the base score.' } },
    pokerMult: { es: 'Sus bazas se multiplican', en: 'Its poker hands are multiplied', tpl: { es: 'Sus bazas se multiplican x{n}.', en: 'Its hands are multiplied by x{n}.' }, def: 1.5, step: 0.05,
      ex: { es: 'La potencia de sus bazas se multiplica por n (admite decimales, por ejemplo 1,5).', en: 'The power of its hands is multiplied by n (decimals allowed, for example 1.5).' } }
  };
  var KIND_LABEL = { duel: { es: 'Duelo', en: 'Duel' }, elite: { es: 'Élite', en: 'Elite' }, boss: { es: 'Jefe', en: 'Boss' } };
  var MUSIC_LABEL = { '': { es: 'Por defecto', en: 'Default' }, boss: { es: 'Jefe', en: 'Boss' }, final: { es: 'Jefe final', en: 'Final boss' } };
  var MUSIC_TEXT = { '': { es: 'El juego elige la música según el tipo de rival.', en: 'The game picks the music from the rival kind.' }, boss: { es: 'Tema de combate contra jefe.', en: 'Boss battle theme.' }, final: { es: 'Tema del jefe final de la expedición.', en: 'Final boss theme of the run.' } };
  V.util = { simpleView: simpleView, sec: sec, idField: idField, nameWithAutoId: nameWithAutoId, RULE_INFO: RULE_INFO, KIND_LABEL: KIND_LABEL, percent: percent };

  V.bosses = function () {
    var A = App(), S = A.S, P = S.proj, base = A.base;
    var canvas = h('canvas', { class: 'rival-canvas', width: 480, height: 724, 'aria-label': t('Vista previa del rival') });
    var baseCardImgs = {};
    function getCardImg(ref) {
      var r = VM.resolveCard(P, base, ref);
      if (r.kind === 'mod') return r.card.art ? A.getImg(r.card.art) : null;
      if (r.kind === 'base') {
        var e = baseCardImgs[r.card.id];
        if (!e) { var im = new Image(); e = baseCardImgs[r.card.id] = { el: im, w: 128, h: 96, ok: false }; im.onload = function () { e.ok = true; e.w = im.naturalWidth; e.h = im.naturalHeight; paint(); }; im.src = 'assets/base-art/' + r.card.id + '.jpg'; }
        return e.ok ? e : null;
      }
      return null;
    }
    var cur0 = null;
    var mapCv = h('canvas', { class: 'pv-map', 'aria-label': t('Nodo en el mapa') }), fightCv = h('canvas', { class: 'pv-fight', 'aria-label': t('Retrato en combate') });
    var fightName = h('b', null), fightHp = h('div', { class: 'pv-hpbar' }, h('i'));
    var fightWrap = h('div', { class: 'pv-fightwrap' }, fightCv, h('div', { class: 'pv-fightinfo' }, fightName, fightHp, h('small', null)));
    function paint() {
      var b = cur0; if (!b) return;
      var lang0 = S.prev.lang, o = { lang: lang0, getImg: A.getImg, getCardImg: getCardImg };
      VR.drawRival(canvas, b, o, VM, 2);
      VR.drawPortrait(mapCv, b, o, 52, 2);
      VR.drawPortrait(fightCv, b, Object.assign({ decor: true }, o), 132, 3);
      var nm = (lang0 === 'en' && b.en.name ? b.en.name : b.name) || t('Sin título');
      fightName.textContent = nm; fightWrap.querySelector('small').textContent = b.hp + ' / ' + b.hp;
      fightHp.firstChild.style.width = '100%';
    }
    return simpleView({
      kind: 'bosses', title: t('Jefes y rivales'), cls: 'bosses-view', make: function () { return VM.newBoss(P.bosses.map(function (x) { return x.id; })); },
      empty: t('Aún no hay rivales.'), emptyTitle: t('Crea un rival'), emptyText: t('Duelos, élites y jefes con su propio mazo, regla y diálogos.'), addLabel: t('Nuevo rival'),
      sub: function (b) { return b.id + ' · ' + U.tt(KIND_LABEL[b.kind]) + ' · ' + t('Acto') + ' ' + b.act; },
      thumb: function (b) { var inf = V.h.bossInfo(b.id); return h('div', { class: 'thumb round', style: inf.thumb.getAttribute('style') }); },
      form: function (b, rebuild) {
        cur0 = b;
        var form = h('div', { class: 'form' });
        var ruleBox = h('div', { class: 'rules' });
        var paintRules = function () {
          U.clear(ruleBox);
          VM.RULE_KEYS.forEach(function (k) {
            var info = RULE_INFO[k], on = b.rule[k] != null;
            var row = h('div', { class: 'rule' + (on ? ' on' : '') });
            row.appendChild(h('div', { class: 'rule-top' }, U.toggle(U.tt(info), on, function (v) { if (v) b.rule[k] = info.def; else delete b.rule[k]; A.touch(); paintRules(); }, k),
              on ? U.stepper(b.rule[k], function (v) { b.rule[k] = v; A.touch(); }, { min: 0, max: 20, step: info.step }) : null));
            row.appendChild(h('small', { class: 'rule-ex' }, h('code', null, k), ' ', U.tt(info.ex)));
            ruleBox.appendChild(row);
          });
          ruleBox.appendChild(h('div', { class: 'btn-row' }, U.btn(t('Sugerir texto de pasiva'), function () {
            var ks = VM.RULE_KEYS.filter(function (k) { return b.rule[k] != null; });
            if (!ks.length) { U.toast(t('Activa alguna regla primero.'), 'info'); return; }
            b.passive = ks.map(function (k) { return RULE_INFO[k].tpl.es.replace(/\{n\}/g, String(b.rule[k]).replace('.', ',')); }).join(' ');
            b.en.passive = ks.map(function (k) { return RULE_INFO[k].tpl.en.replace(/\{n\}/g, b.rule[k]); }).join(' ');
            A.touch(); rebuild();
          }, { sm: true, icon: 'wand' })));
        };
        paintRules();
        var dlg = function (key, label) {
          return [U.field(label + ' (ES)', U.textInput(b.dialogue[key], function (v) { b.dialogue[key] = v; A.touch(); }, { multiline: true, rows: 2, max: 220 })),
            U.field(label + ' (EN)', U.textInput(b.en.dialogue[key], function (v) { b.en.dialogue[key] = v; A.touch(); }, { multiline: true, rows: 2, max: 220 }))];
        };
        var usedIn = P.runs.filter(function (r) { return r.acts.some(function (a) { return a.boss === b.id || a.enemies.indexOf(b.id) >= 0 || a.elites.indexOf(b.id) >= 0; }); });
        form.appendChild(sec('b-id', t('Identidad'), [
          U.field(t('Nombre (ES)'), nameWithAutoId(b, P.bosses)), idField(b, P.bosses),
          U.field(t('Título (ES)'), U.textInput(b.title, function (v) { b.title = v; A.touch(); }, { max: 60, placeholder: t('Reina de la luna negra') })),
          U.field(t('Nombre (EN)'), U.textInput(b.en.name, function (v) { b.en.name = v; A.touch(); }, { max: 60 })),
          U.field(t('Título (EN)'), U.textInput(b.en.title, function (v) { b.en.title = v; A.touch(); }, { max: 60 })),
          U.fieldDiv(t('Tipo'), U.chips(VM.KINDS.map(function (k) { return { v: k, l: U.tt(KIND_LABEL[k]) }; }), b.kind, function (v) { b.kind = v; A.touch(); }), t('Duelo: rival normal. Élite: más fuerte, con recompensa. Jefe: final del acto.')),
          U.fieldDiv(t('Acto'), U.chips([1, 2, 3].map(function (n) { return { v: n, l: t('Acto') + ' ' + n }; }), b.act, function (v) { b.act = v; A.touch(); }), t('El acto en el que sale en las expediciones normales.')),
          U.fieldDiv(t('Palo'), U.chips([1, 2, 3, 4].map(function (n) { return { v: n, l: V.h.suitName(n), icon: V.h.suitImg(n, 20), color: V.h.suitColor(n) }; }), b.suit, function (v) { b.suit = v; A.touch(); })),
          h('div', { class: 'row2' }, U.fieldDiv(t('Vida'), U.stepper(b.hp, function (v) { b.hp = v; A.touch(); }, { min: 1, max: 300 }))),
          U.toggle(t('Puede aparecer en expediciones normales'), b.inRuns, function (v) { b.inRuns = v; A.touch(); }, 'inRuns'),
          h('small', { class: 'hint' }, usedIn.length ? t('Está en {0} run(s) de este mod: {1}.', usedIn.length, usedIn.map(function (r) { return r.name || r.id; }).join(', ')) : t('No está en ninguna run de este mod (pestaña Runs).'))]));
        form.appendChild(sec('b-art', t('Retrato'), [
          V.artSlot(b, 'portrait', 'portrait', { label: t('Retrato circular (portrait)'), hint: t('PNG cuadrado 512×512. Se recorta en círculo en el mapa y en el combate.'), fileName: 'retrato_' + b.id, onChange: function () { paint(); } }),
          h('div', { class: 'sp' }),
          V.artSlot(b, 'art', 'boss', { label: t('Imagen de la tarjeta (art)'), hint: t('Opcional. Si no hay retrato circular se usa esta.'), fileName: 'jefe_' + b.id, onChange: function () { paint(); } }),
          h('div', { class: 'sp' }),
          U.fieldDiv(t('O usa la ilustración de una carta'), V.singleRef(b, 'portraitCard', { title: t('Carta del retrato'), onChange: function () { A.touch(); } }), t('Se usa si no hay imagen propia.')),
          h('small', { class: 'hint' }, t('Orden: retrato circular, imagen de la tarjeta, ilustración de la carta.'))]));
        form.appendChild(sec('b-deck', t('Mazo'), V.deckEditor(b, 'deck', { title: t('Cartas del mazo del rival'), onChange: function () { A.touch(); } })));
        form.appendChild(sec('b-rule', t('Regla y pasiva'), [
          h('p', { class: 'hint' }, t('Cada regla modifica el combate; puedes activar varias. La pasiva es solo el texto que se enseña al jugador.')),
          ruleBox,
          U.field(t('Texto de la pasiva (ES)'), U.textInput(b.passive, function (v) { b.passive = v; A.touch(); }, { multiline: true, rows: 2, max: 140 })),
          U.field(t('Texto de la pasiva (EN)'), U.textInput(b.en.passive, function (v) { b.en.passive = v; A.touch(); }, { multiline: true, rows: 2, max: 140 })),
          U.field(t('Baraja de póker del rival'), U.select([{ v: '', l: t('Por defecto') }].concat(base.enemyPokerDecks.map(function (d) { return { v: d.id, l: d.name }; })), b.poker || '', function (v) { b.poker = v; A.touch(); rebuild(); }),
            (base.enemyPokerDecks.filter(function (d) { return d.id === b.poker; })[0] || {}).text)]));
        form.appendChild(sec('b-music', t('Música'), [
          U.fieldDiv(t('Tema del combate'), U.chips(['', 'boss', 'final'].map(function (k) { return { v: k, l: U.tt(MUSIC_LABEL[k]) }; }), b.music || '', function (v) { b.music = v; A.touch(); rebuild(); }), U.tt(MUSIC_TEXT[b.music || '']))]));
        form.appendChild(sec('b-dlg', t('Diálogos'), [dlg('intro', t('Al empezar')), dlg('win', t('Si gana el rival')), dlg('lose', t('Si pierde el rival'))]));
        return form;
      },
      preview: function (b) {
        cur0 = b;
        setTimeout(paint, 0);
        return h('div', { class: 'panel prev-panel' }, h('div', { class: 'prev-stage' }, canvas),
          h('div', { class: 'prev-ctl' }, U.chips([{ v: 'es', l: 'ES' }, { v: 'en', l: 'EN' }], S.prev.lang, function (v) { S.prev.lang = v; paint(); }, { cls: 'small' })),
          h('h4', { class: 'sub center' }, t('El retrato en el juego')),
          h('div', { class: 'pv-row' }, h('div', { class: 'pv-cell' }, mapCv, h('small', null, t('Mapa'))), h('div', { class: 'pv-cell' }, fightWrap, h('small', null, t('Combate')))));
      },
      onTouch: function (b) { cur0 = b; paint(); }
    });
  };
})(typeof self !== 'undefined' ? self : this);
