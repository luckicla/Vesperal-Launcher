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
    turnShield: { es: 'Escudo al empezar cada turno', en: 'Shield at the start of each turn', tpl: { es: 'Empieza cada turno con {n} de escudo.', en: 'Starts each turn with {n} shield.' }, def: 1, step: 1 },
    turnHeal: { es: 'Cura al empezar su turno', en: 'Heal at the start of its turn', tpl: { es: 'Recupera {n} de vida al empezar su turno.', en: 'Recovers {n} HP at the start of its turn.' }, def: 2, step: 1 },
    unitBuff: { es: 'Sus criaturas entran con +n/+n', en: 'Its creatures enter with +n/+n', tpl: { es: 'Sus criaturas entran con +{n}/+{n}.', en: 'Its creatures enter with +{n}/+{n}.' }, def: 1, step: 1 },
    unitHp: { es: 'Sus criaturas entran con +n de vida', en: 'Its creatures enter with +n health', tpl: { es: 'Sus criaturas entran con +{n} de salud.', en: 'Its creatures enter with +{n} health.' }, def: 1, step: 1 },
    pokerDamage: { es: 'Sus bazas hacen +n de daño', en: 'Its poker hands deal +n damage', tpl: { es: 'Sus bazas de póker hacen +{n} de daño.', en: 'Its poker hands deal +{n} damage.' }, def: 1, step: 1 },
    pokerBonus: { es: 'Sus bazas tienen +n de potencia', en: 'Its poker hands have +n power', tpl: { es: 'Sus bazas de póker tienen +{n} de potencia.', en: 'Its poker hands have +{n} power.' }, def: 1, step: 1 },
    pokerMult: { es: 'Sus bazas se multiplican', en: 'Its poker hands are multiplied', tpl: { es: 'Sus bazas se multiplican x{n}.', en: 'Its hands are multiplied by x{n}.' }, def: 1.5, step: 0.05 }
  };
  var KIND_LABEL = { duel: { es: 'Duelo', en: 'Duel' }, elite: { es: 'Élite', en: 'Elite' }, boss: { es: 'Jefe', en: 'Boss' } };

  V.bosses = function () {
    var A = App(), S = A.S, P = S.proj, base = A.base;
    var canvas = h('canvas', { class: 'rival-canvas', width: 480, height: 660, 'aria-label': t('Vista previa del rival') });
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
    function paint() {
      var b = cur0; if (!b) return;
      VR.drawRival(canvas, b, { lang: S.prev.lang, getImg: A.getImg, getCardImg: getCardImg }, VM, 2);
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
            row.appendChild(U.toggle(U.tt(info), on, function (v) { if (v) b.rule[k] = info.def; else delete b.rule[k]; A.touch(); paintRules(); }, k));
            if (on) row.appendChild(U.stepper(b.rule[k], function (v) { b.rule[k] = v; A.touch(); }, { min: 0, max: 20, step: info.step }));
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
        form.appendChild(sec('b-id', t('Identidad'), [
          U.field(t('Nombre (ES)'), nameWithAutoId(b, P.bosses)), idField(b, P.bosses),
          U.field(t('Título (ES)'), U.textInput(b.title, function (v) { b.title = v; A.touch(); }, { max: 60, placeholder: t('Reina de la luna negra') })),
          U.field(t('Nombre (EN)'), U.textInput(b.en.name, function (v) { b.en.name = v; A.touch(); }, { max: 60 })),
          U.field(t('Título (EN)'), U.textInput(b.en.title, function (v) { b.en.title = v; A.touch(); }, { max: 60 })),
          U.fieldDiv(t('Tipo'), U.chips(VM.KINDS.map(function (k) { return { v: k, l: U.tt(KIND_LABEL[k]) }; }), b.kind, function (v) { b.kind = v; A.touch(); })),
          U.fieldDiv(t('Acto'), U.chips([1, 2, 3].map(function (n) { return { v: n, l: t('Acto') + ' ' + n }; }), b.act, function (v) { b.act = v; A.touch(); })),
          U.fieldDiv(t('Palo'), U.chips([1, 2, 3, 4].map(function (n) { return { v: n, l: V.h.suitName(n), icon: V.h.suitImg(n, 20), color: V.h.suitColor(n) }; }), b.suit, function (v) { b.suit = v; A.touch(); })),
          h('div', { class: 'row2' }, U.fieldDiv(t('Vida'), U.stepper(b.hp, function (v) { b.hp = v; A.touch(); }, { min: 1, max: 300 }))),
          U.toggle(t('Puede aparecer en expediciones normales'), b.inRuns, function (v) { b.inRuns = v; A.touch(); }, 'inRuns')]));
        form.appendChild(sec('b-art', t('Retrato'), [
          V.artSlot(b, 'art', 'boss', { label: t('Imagen propia (1:1)'), hint: t('Se muestra dentro de un marco redondo.') }),
          h('div', { class: 'sp' }),
          U.fieldDiv(t('O usa la ilustración de una carta'), V.singleRef(b, 'portraitCard', { title: t('Carta del retrato'), onChange: function () { A.touch(); } }), t('Se usa si no hay imagen propia.'))]));
        form.appendChild(sec('b-deck', t('Mazo'), V.deckEditor(b, 'deck', { title: t('Cartas del mazo del rival'), onChange: function () { A.touch(); } })));
        form.appendChild(sec('b-rule', t('Regla y pasiva'), [
          ruleBox,
          U.field(t('Texto de la pasiva (ES)'), U.textInput(b.passive, function (v) { b.passive = v; A.touch(); }, { multiline: true, rows: 2, max: 140 })),
          U.field(t('Texto de la pasiva (EN)'), U.textInput(b.en.passive, function (v) { b.en.passive = v; A.touch(); }, { multiline: true, rows: 2, max: 140 })),
          U.field(t('Baraja de póker del rival'), U.select([{ v: '', l: t('Por defecto') }].concat(base.enemyPokerDecks.map(function (d) { return { v: d.id, l: d.name }; })), b.poker || '', function (v) { b.poker = v; A.touch(); rebuild(); }),
            (base.enemyPokerDecks.filter(function (d) { return d.id === b.poker; })[0] || {}).text)]));
        form.appendChild(sec('b-dlg', t('Diálogos'), [dlg('intro', t('Al empezar')), dlg('win', t('Si gana el rival')), dlg('lose', t('Si pierde el rival'))]));
        return form;
      },
      preview: function (b) {
        cur0 = b;
        setTimeout(paint, 0);
        return h('div', { class: 'panel prev-panel' }, h('div', { class: 'prev-stage' }, canvas),
          h('div', { class: 'prev-ctl' }, U.chips([{ v: 'es', l: 'ES' }, { v: 'en', l: 'EN' }], S.prev.lang, function (v) { S.prev.lang = v; paint(); }, { cls: 'small' })));
      },
      onTouch: function (b) { cur0 = b; paint(); }
    });
  };

  // ------------------------------------------------------------------ runs
  V.runs = function () {
    var A = App(), S = A.S, P = S.proj, base = A.base;
    return simpleView({
      kind: 'runs', title: t('Runs'), cls: 'runs-view', make: function () { return VM.newRun(P.runs.map(function (x) { return x.id; })); },
      empty: t('Aún no hay runs.'), emptyTitle: t('Crea una expedición'), emptyText: t('Actos con rivales, mazo inicial, reliquias y recompensas propias.'), addLabel: t('Nueva expedición'),
      sub: function (r) { return r.id + ' · ' + r.acts.length + ' ' + t('actos'); },
      thumb: function () { return h('div', { class: 'thumb runthumb' }, h('img', { src: 'assets/iconos/swords.png', alt: '' })); },
      form: function (r, rebuild) {
        var form = h('div', { class: 'form' });
        var relicGrid = h('div', { class: 'relics' }, base.relics.map(function (rel) {
          var on = r.relics.indexOf(rel.id) >= 0;
          var b = h('button', { type: 'button', class: 'relic' + (on ? ' on' : ''), title: (lang() === 'en' && rel.en && rel.en.text ? rel.en.text : rel.text), onclick: function () {
            var i = r.relics.indexOf(rel.id); if (i >= 0) r.relics.splice(i, 1); else r.relics.push(rel.id);
            b.classList.toggle('on', i < 0); A.touch();
          } }, h('img', { src: 'assets/reliquias/' + rel.id + '.png', alt: '', width: 40, height: 40 }), h('span', null, lang() === 'en' && rel.en && rel.en.name ? rel.en.name : rel.name));
          return b;
        }));
        var actsBox = h('div', { class: 'acts' });
        var paintActs = function () {
          U.clear(actsBox);
          r.acts.forEach(function (a, i) {
            var card = h('div', { class: 'act panel2' },
              h('div', { class: 'act-head' }, h('b', null, t('Acto') + ' ' + (i + 1)), h('span', { class: 'spacer' }),
                r.acts.length > 1 ? U.btn('', function () { r.acts.splice(i, 1); A.touch(); paintActs(); }, { sm: true, icon: 'trash', kind: 'danger-ghost', title: t('Quitar acto') }) : null),
              U.field(t('Nombre del acto'), U.textInput(a.name, function (v) { a.name = v; A.touch(); }, { max: 60, placeholder: base.actNames[i] ? '' : '' })),
              rivalList(a, 'enemies', t('Rivales'), ['duel', 'elite', 'boss']),
              rivalList(a, 'elites', t('Élites'), ['elite', 'duel', 'boss']),
              h('div', { class: 'field' }, h('span', { class: 'lbl' }, t('Jefe final')), singleBoss(a)));
            actsBox.appendChild(card);
          });
          if (r.acts.length < 3) actsBox.appendChild(U.btn(t('Añadir acto'), function () { r.acts.push({ name: '', enemies: [], elites: [], boss: '' }); A.touch(); paintActs(); }, { icon: 'plus', sm: true }));
        };
        function rivalList(a, key, label, kinds) {
          var box = h('div', { class: 'field' });
          var paint = function () {
            U.clear(box);
            box.appendChild(h('span', { class: 'lbl' }, label));
            var chips = h('div', { class: 'chips-wrap' });
            a[key].forEach(function (ref, i) {
              var inf = V.h.bossInfo(ref);
              chips.appendChild(h('span', { class: 'ref-chip' + (inf.kind === 'missing' ? ' bad' : '') }, inf.thumb, h('span', null, inf.name),
                h('button', { type: 'button', class: 'x', 'aria-label': t('Quitar'), onclick: function () { a[key].splice(i, 1); A.touch(); paint(); } }, icon('x', 10))));
            });
            if (!a[key].length) chips.appendChild(h('span', { class: 'hint' }, t('Ninguno.')));
            box.appendChild(chips);
            box.appendChild(U.btn(t('Añadir…'), function () {
              V.pickBosses({ title: label, multi: true, kinds: kinds, selected: a[key], onDone: function (refs) { a[key] = refs; A.touch(); paint(); } });
            }, { sm: true, icon: 'plus' }));
          };
          paint(); return box;
        }
        function singleBoss(a) {
          var box = h('div', { class: 'single-ref' });
          var paint = function () {
            U.clear(box);
            if (a.boss) { var inf = V.h.bossInfo(a.boss); box.appendChild(h('span', { class: 'ref-chip' + (inf.kind === 'missing' ? ' bad' : '') }, inf.thumb, h('span', null, inf.name), h('button', { type: 'button', class: 'x', 'aria-label': t('Quitar'), onclick: function () { a.boss = ''; A.touch(); paint(); } }, icon('x', 10)))); }
            box.appendChild(U.btn(a.boss ? t('Cambiar') : t('Elegir jefe…'), function () { V.pickBosses({ title: t('Jefe final'), multi: false, kinds: ['boss', 'elite', 'duel'], onDone: function (refs) { a.boss = refs[0]; A.touch(); paint(); } }); }, { sm: true, icon: 'search' }));
          };
          paint(); return box;
        }
        paintActs();
        var rewardsMode = Array.isArray(r.rewards);
        var rewBox = h('div');
        var paintRew = function () {
          U.clear(rewBox);
          rewBox.appendChild(U.chips([{ v: 'def', l: t('Por defecto (normales + las del mod)') }, { v: 'sel', l: t('Selección propia') }], rewardsMode ? 'sel' : 'def', function (v) { rewardsMode = v === 'sel'; r.rewards = rewardsMode ? (r.rewards || []) : null; A.touch(); paintRew(); }, { cls: 'wrap' }));
          if (rewardsMode) rewBox.appendChild(V.refList(r, 'rewards', { title: t('Recompensas posibles'), onChange: function () { A.touch(); } }));
        };
        paintRew();
        var hpOut = h('output', null, '×' + r.enemyHp);
        form.appendChild(sec('r-id', t('Datos de la run'), [
          U.field(t('Nombre'), nameWithAutoId(r, P.runs)), idField(r, P.runs),
          U.field(t('Descripción'), U.textInput(r.description, function (v) { r.description = v; A.touch(); }, { multiline: true, rows: 2, max: 140 })),
          h('div', { class: 'row3' }, U.fieldDiv(t('Vida inicial'), U.stepper(r.hp, function (v) { r.hp = v; A.touch(); }, { min: 1, max: 300 })),
            U.fieldDiv(t('Fichas'), U.stepper(r.fichas, function (v) { r.fichas = v; A.touch(); }, { min: 0, max: 2000, step: 5 })),
            U.field(t('Baraja de póker'), U.select(base.pokerDecks.map(function (d) { return { v: d.id, l: d.name }; }), r.poker || 'clasica', function (v) { r.poker = v; A.touch(); }))),
          U.field(t('Multiplicador de vida enemiga'), h('div', { class: 'sl' }, U.slider(r.enemyHp, 0.25, 3, 0.05, function (v) { r.enemyHp = Math.round(v * 100) / 100; hpOut.textContent = '×' + r.enemyHp; A.touch(); }), hpOut))]));
        form.appendChild(sec('r-deck', t('Mazo inicial'), V.deckEditor(r, 'deck', { title: t('Mazo inicial'), presets: base.decks, onChange: function () { A.touch(); } })));
        form.appendChild(sec('r-relics', t('Reliquias iniciales'), [relicGrid, h('p', { class: 'hint' }, t('Las reliquias son las del juego base.'))]));
        form.appendChild(sec('r-acts', t('Actos (1 a 3)'), actsBox));
        form.appendChild(sec('r-rew', t('Recompensas'), rewBox));
        return form;
      }
    });
  };
})(typeof self !== 'undefined' ? self : this);
