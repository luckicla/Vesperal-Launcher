/* Vesperal · Taller de mods — editor de cartas: lista, vista previa en vivo y formulario completo. */
(function (root) {
  'use strict';
  var U = root.UI, h = U.h, t = U.t, icon = U.icon, VM = root.VM, VR = root.VR;
  var V = root.Views;
  var H = function () { return V.h; };
  var App = function () { return root.App; };

  function sec(id, title, content) {
    var S = App().S;
    var d = U.section(title, content, S.secOpen[id] !== false, id);
    d.addEventListener('toggle', function () { S.secOpen[id] = d.open; });
    return d;
  }
  function makeCard(type) {
    var P = App().S.proj;
    var c = VM.newCard(P.cards.map(function (x) { return x.id; }));
    var names = { unit: 'Nueva criatura', spell: 'Nuevo hechizo', artifact: 'Nuevo artefacto', equip: 'Nuevo equipo', reinforce: 'Nuevo refuerzo' };
    c.name = names[type] || 'Nueva carta';
    c.id = VM.uniqueId(c.name, P.cards.map(function (x) { return x.id; }));
    applyType(c, type);
    if (type === 'unit') { c.cost = 2; c.atk = 2; c.hp = 2; }
    if (type === 'spell') { c.cost = 2; c.effect = 'damage'; c.target = 'enemy_any'; c.v = 3; c.uv = 4; }
    if (type === 'artifact') { c.cost = 2; c.aura = { k: 'atk', n: 1 }; }
    if (type === 'equip') { c.cost = 2; c.equip = { atk: 2, hp: 0, kw: '' }; }
    if (type === 'reinforce') { c.cost = 1; c.atk = 1; c.hp = 2; }
    return c;
  }
  function applyType(c, type) {
    c.type = type;
    if (type === 'spell') {
      if (!VM.SPELL_FX[c.effect]) c.effect = 'damage';
      var fx = VM.SPELL_FX[c.effect];
      c.target = fx.tgt;
      if (fx.v && (c.v == null)) { c.v = 2; c.uv = 3; }
    } else { c.instant = false; c.once = false; }
    if (type === 'equip') { c.target = 'ally_unit'; if (!c.equip || (!c.equip.atk && !c.equip.hp && !c.equip.kw)) c.equip = { atk: 2, hp: 0, kw: '' }; }
    else if (type !== 'spell') c.target = 'none';
    if (type === 'unit' || type === 'reinforce') { if (c.atk == null) c.atk = 1; if (c.hp == null) c.hp = 1; }
  }
  V.makeCard = makeCard;

  V.cards = function () {
    var A = App(), S = A.S, P = S.proj, base = A.base;
    function cur() { return P.cards.filter(function (c) { return c.uid === S.sel.cards; })[0] || null; }
    if (!cur() && P.cards.length) S.sel.cards = P.cards[0].uid;
    var formBox = h('div', { class: 'form-col' });
    var prevBox = h('div', { class: 'prev-col' });
    var list;

    // ---------------------------------------------------------------- lista
    function addMenu() {
      var wrap = h('div', { class: 'addmenu' });
      var b = U.btn(t('Nueva'), function (e) { e.stopPropagation(); wrap.classList.toggle('open'); }, { icon: 'plus', kind: 'primary', sm: true });
      var menu = h('div', { class: 'addmenu-pop panel' }, VM.TYPES.map(function (ty) {
        return h('button', { type: 'button', class: 'menu-item', onclick: function () { wrap.classList.remove('open'); create(makeCard(ty)); } }, V.h.typeName(ty));
      }));
      wrap.appendChild(b); wrap.appendChild(menu);
      document.addEventListener('click', function () { wrap.classList.remove('open'); });
      return wrap;
    }
    function create(c, at) {
      if (at == null) P.cards.push(c); else P.cards.splice(at, 0, c);
      S.sel.cards = c.uid; list.search.value = ''; list.search.dispatchEvent(new Event('input'));
      A.touch('struct'); A.rerender();
    }
    list = V.listPanel({
      title: t('Cartas'), search: S.search.cards, onSearch: function (v) { S.search.cards = v; },
      list: function () { return P.cards; },
      selUid: function () { return S.sel.cards; },
      onSelect: function (uid) { S.sel.cards = uid; list.refresh(); buildForm(); paintPreview(); },
      label: function (c) { return c.name; },
      sub: function (c) { return c.id + ' · ' + V.h.typeName(c.type); },
      searchText: function (c) { return c.name + ' ' + c.id + ' ' + (c.en && c.en.name || ''); },
      thumb: function (c) { return h('div', { class: 'thumb', style: c.art ? V.h.artBg(c.art, 4 / 3) : 'background:' + V.h.suitColor(c.suit, .3) }, h('span', { class: 'thumb-cost' }, String(c.cost))); },
      badge: function (c) { return c.token ? h('span', { class: 'tag' }, t('ficha')) : (c.foil ? h('span', { class: 'tag foil' }, 'foil') : null); },
      onDup: function (c) {
        var n = VM.clone(c); n.uid = VM.uid();
        var ids = P.cards.map(function (x) { return x.id; });
        n.id = VM.uniqueId(c.id, ids); n.name = c.name + ' ' + t('(copia)');
        create(n, P.cards.indexOf(c) + 1);
      },
      onDel: function (c) {
        U.confirm(t('¿Borrar la carta «{0}»? Las referencias a ella quedarán rotas.', c.name || c.id), { danger: true, yes: t('Borrar') }).then(function (ok) {
          if (!ok) return;
          var i = P.cards.indexOf(c); P.cards.splice(i, 1);
          S.sel.cards = (P.cards[i] || P.cards[i - 1] || {}).uid || '';
          A.touch('struct'); A.rerender();
        });
      },
      onMove: function (from, to) { var c = P.cards.splice(from, 1)[0]; P.cards.splice(to, 0, c); A.touch('struct'); list.refresh(); },
      addControl: addMenu(),
      empty: t('Aún no hay cartas. Crea la primera con «Nueva».')
    });
    var extraTools = h('div', { class: 'lp-foot' },
      U.btn(t('Exportar todas (PNG)'), function () { A.exportAllPngs(); }, { sm: true, icon: 'download', kind: 'ghost', disabled: !P.cards.length }));
    list.appendChild(extraTools);

    // ---------------------------------------------------------------- vista previa
    var canvas = h('canvas', { class: 'card-canvas', width: 600, height: 840, 'aria-label': t('Vista previa de la carta') });
    var baseC = document.createElement('canvas');
    var glare = h('div', { class: 'glare' });
    var fitOv = h('div', { class: 'fit-ov', hidden: true, title: t('Arrastra para encuadrar; rueda para el zoom') });
    var tilt = h('div', { class: 'tilt' }, canvas, glare, fitOv);
    var ctxCanvas = h('canvas', { class: 'ctx-canvas', width: 900, height: 430, hidden: true, 'aria-label': t('La carta en contexto') });
    var fitMsg = h('div', { class: 'fit-msg' });
    var token = 0;
    function paintPreview() {
      var c = cur();
      var myTok = ++token;
      var ctx = canvas.getContext('2d');
      if (!c) { ctx.clearRect(0, 0, canvas.width, canvas.height); fitMsg.textContent = ''; return; }
      var view = S.prev.view || 'card';
      tilt.hidden = view !== 'card'; ctxCanvas.hidden = view === 'card';
      if (view !== 'card') { V.drawContext(ctxCanvas, view, c); U.clear(fitMsg); fitMsg.appendChild(h('small', { class: 'hint' }, view === 'hand' ? t('Así se ve entre las cartas de tu mano.') : t('Aproximación: la carta reducida sobre el tablero.'))); if (S.prev.fitMode) fitMsg.appendChild(h('small', { class: 'hint' }, ' ' + t('Para encuadrar, vuelve a la vista Carta.'))); return; }
      var fitOn = !!S.prev.fitMode && !S.prev.full && !!c.art;
      fitOv.hidden = !fitOn; tilt.classList.toggle('fitting', fitOn);
      if (fitOn) { var g = VR.GEO.art; fitOv.style.cssText = 'left:' + (g[0] / VR.W * 100) + '%;top:' + (g[1] / VR.H * 100) + '%;width:' + (g[2] / VR.W * 100) + '%;height:' + (g[3] / VR.H * 100) + '%'; }
      var opts = { up: S.prev.up, lang: S.prev.lang, full: S.prev.full, pixel: S.prev.pixel, getImg: A.getImg };
      VR.drawCard(baseC, c, opts, VM, 2);
      glare.style.display = S.prev.foil ? '' : 'none';
      U.clear(fitMsg);
      if (baseC._overflow) fitMsg.appendChild(h('span', { class: 'warn-text' }, icon('warn', 14), ' ', t('El texto no cabe en la carta: acórtalo.')));
      else if (c.text) fitMsg.appendChild(h('span', { class: 'ok-text' }, icon('check', 14), ' ', t('El texto cabe.')));
      function frame(ts) {
        if (myTok !== token || !document.body.contains(canvas)) return;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(baseC, 0, 0);
        if (S.prev.foil) {
          ctx.setTransform(2, 0, 0, 2, 0, 0);
          VR.foilOverlay(ctx, ts / 1000);
          requestAnimationFrame(frame);
        }
      }
      requestAnimationFrame(frame);
    }
    // encuadre arrastrando sobre la ilustración (artFit)
    (function () {
      var drag = null;
      function eff() { var c = cur(); var f = c && c.style.artFit; return f ? { x: f.x, y: f.y, zoom: f.zoom } : { x: .5, y: .5, zoom: 1 }; }
      function store(f) {
        var c = cur(); var lim = .5 / f.zoom; f.x = VM.clamp(f.x, lim, 1 - lim); f.y = VM.clamp(f.y, lim, 1 - lim);
        c.style.artFit = (Math.abs(f.x - .5) < .0005 && Math.abs(f.y - .5) < .0005 && Math.abs(f.zoom - 1) < .0005) ? null : { x: Math.round(f.x * 1000) / 1000, y: Math.round(f.y * 1000) / 1000, zoom: Math.round(f.zoom * 1000) / 1000 };
        A.touch(); if (V.refreshFit) V.refreshFit();
      }
      fitOv.addEventListener('pointerdown', function (e) { e.stopPropagation(); fitOv.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, f: eff() }; fitOv.classList.add('grab'); });
      fitOv.addEventListener('pointermove', function (e) {
        e.stopPropagation(); if (!drag) return;
        var sc = canvas.getBoundingClientRect().width / VR.W, g = VR.GEO.art, f = drag.f;
        store({ x: f.x - ((e.clientX - drag.x) / sc / g[2]) / f.zoom, y: f.y - ((e.clientY - drag.y) / sc / g[3]) / f.zoom, zoom: f.zoom });
      });
      function end() { drag = null; fitOv.classList.remove('grab'); }
      fitOv.addEventListener('pointerup', end); fitOv.addEventListener('pointercancel', end);
      fitOv.addEventListener('wheel', function (e) { e.preventDefault(); var f = eff(); f.zoom = VM.clamp(f.zoom * Math.exp(-e.deltaY * .002), 1, 4); store(f); }, { passive: false });
    })();
    tilt.addEventListener('pointermove', function (e) {
      if (S.prev.fitMode) return;
      var r = tilt.getBoundingClientRect();
      var x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      tilt.style.transform = 'perspective(900px) rotateY(' + (x * 16) + 'deg) rotateX(' + (-y * 16) + 'deg) scale(1.02)';
      glare.style.background = 'radial-gradient(circle at ' + ((x + .5) * 100) + '% ' + ((y + .5) * 100) + '%, rgba(255,255,255,.28), rgba(255,255,255,0) 55%)';
    });
    tilt.addEventListener('pointerleave', function () { tilt.style.transform = ''; glare.style.background = 'none'; });

    function previewControls() {
      var c = cur();
      var box = h('div', { class: 'prev-ctl' });
      box.appendChild(U.chips([{ v: 'card', l: t('Carta') }, { v: 'hand', l: t('En mano') }, { v: 'board', l: t('En tablero') }], S.prev.view || 'card', function (v) { S.prev.view = v; paintPreview(); }, { cls: 'small' }));
      box.appendChild(U.chips([{ v: 'normal', l: t('Normal') }, { v: 'full', l: t('Full art') }], S.prev.full ? 'full' : 'normal', function (v) { S.prev.full = v === 'full'; paintPreview(); }, { cls: 'small' }));
      box.appendChild(U.toggle(t('Encuadrar arrastrando'), !!S.prev.fitMode, function (v) { S.prev.fitMode = v; paintPreview(); }, t('Arrastra la ilustración sobre la carta para encuadrarla (artFit)')));
      box.appendChild(U.toggle(t('Foil'), S.prev.foil, function (v) { S.prev.foil = v; paintPreview(); }, t('Brillo holográfico animado')));
      box.appendChild(U.toggle(t('Mejorada (+)'), S.prev.up, function (v) { S.prev.up = v; paintPreview(); }, t('Cómo se ve la carta mejorada en la hoguera')));
      box.appendChild(U.toggle(t('Pixelada'), S.prev.pixel, function (v) { S.prev.pixel = v; paintPreview(); }, t('El juego pixela las ilustraciones al dibujarlas')));
      box.appendChild(U.chips([{ v: 'es', l: 'ES' }, { v: 'en', l: 'EN' }], S.prev.lang, function (v) { S.prev.lang = v; paintPreview(); }, { cls: 'small' }));
      return box;
    }
    function exportPng() {
      var c = cur(); if (!c) return;
      var sizeSel = U.select([{ v: 2, l: '600 × 840 (2×)' }, { v: 1, l: '300 × 420 (1×)' }, { v: 3, l: '900 × 1260 (3×)' }, { v: 4, l: '1200 × 1680 (4×)' }], 2, function (v) { k = parseInt(v, 10); });
      var k = 2, incFoil = S.prev.foil;
      var foilT = U.toggle(t('Incluir brillo foil'), incFoil, function (v) { incFoil = v; });
      var fullT = U.toggle(t('Versión full art'), S.prev.full, function (v) { S.prev.full = v; });
      U.modal({ title: t('Exportar carta como PNG'), body: [U.field(t('Tamaño'), sizeSel), foilT, fullT, h('p', { class: 'hint' }, t('Se exporta con el idioma y las opciones de la vista previa.'))],
        buttons: [{ label: t('Cancelar'), kind: 'ghost' }, { label: t('Exportar'), kind: 'primary', onClick: function () {
          var cv = document.createElement('canvas');
          VR.drawCard(cv, c, { up: S.prev.up, lang: S.prev.lang, full: S.prev.full, pixel: S.prev.pixel, foil: incFoil, t: 1.7, getImg: A.getImg }, VM, k);
          U.canvasBlob(cv).then(function (b) { U.download((c.id || 'carta') + (S.prev.full || c.token ? '_full' : '') + '.png', b); U.toast(t('PNG exportado.'), 'ok'); })
            .catch(function () { U.toast(t('No he podido crear el PNG.'), 'error'); });
          paintPreview();
        } }] });
    }
    function buildPreview() {
      U.clear(prevBox);
      prevBox.appendChild(h('div', { class: 'panel prev-panel' },
        h('div', { class: 'prev-stage' }, tilt, ctxCanvas),
        fitMsg,
        previewControls(),
        h('div', { class: 'btn-row center' }, U.btn(t('Exportar PNG'), exportPng, { icon: 'download', kind: 'primary', disabled: !cur() }))));
    }

    // ---------------------------------------------------------------- formulario
    function refName(ref) { return V.h.refInfo(ref).name; }
    function bindText(c, key, o) { return U.textInput(c[key], function (v) { c[key] = v; A.touch(); }, o); }
    function enText(c, key, o) { return U.textInput(c.en[key], function (v) { c.en[key] = v; A.touch(); }, o); }

    function buildForm() {
      U.clear(formBox);
      var c = cur();
      if (!c) {
        formBox.appendChild(h('div', { class: 'panel empty-state' }, h('h3', null, t('Diseña tu primera carta')),
          h('p', null, t('Elige un tipo y rellena los campos: la vista previa se parece a la del juego.')),
          h('div', { class: 'btn-row center' }, VM.TYPES.map(function (ty) { return U.btn(V.h.typeName(ty), function () { create(makeCard(ty)); }, { kind: ty === 'unit' ? 'primary' : '' }); }))));
        buildPreview(); paintPreview(); return;
      }
      var isUnit = c.type === 'unit' || c.type === 'reinforce';
      var form = h('div', { class: 'form' });

      // --- identidad
      var idInput = U.textInput(c.id, function (v, el) {
        var clean = v.toLowerCase().replace(/[^a-z0-9_]/g, '');
        c.id = clean; el.classList.toggle('bad', !VM.ID_RE.test(clean) || P.cards.some(function (x) { return x !== c && x.id === clean; }));
        A.touch();
      }, { max: 40, spell: false, cls: 'mono' });
      idInput.addEventListener('change', function () { idInput.value = c.id; });
      var prevNameForId = c.name;
      var nameInput = U.textInput(c.name, function (v) {
        var others = P.cards.filter(function (x) { return x !== c; }).map(function (x) { return x.id; });
        var wasAuto = c.id === VM.uniqueId(prevNameForId, others) || c.id === VM.slug(prevNameForId) || !c.id;
        c.name = v; prevNameForId = v;
        if (wasAuto) { c.id = VM.uniqueId(v, others); idInput.value = c.id; idInput.classList.remove('bad'); }
        A.touch();
      }, { max: 60, placeholder: t('Nombre de la carta') });
      var typeChips = U.chips(VM.TYPES.map(function (ty) { return { v: ty, l: V.h.typeName(ty) }; }), c.type, function (v) { applyType(c, v); A.touch('struct'); buildForm(); }, { cls: 'wrap' });
      var suitChips = U.chips([1, 2, 3, 4].map(function (n) { return { v: n, l: V.h.suitName(n), icon: V.h.suitImg(n, 20), color: V.h.suitColor(n) }; }), c.suit, function (v) { c.suit = v; A.touch(); });
      var rarChips = U.chips([1, 2, 3, 4].map(function (n) { return { v: n, l: V.h.rarName(n), color: V.h.rarColor(n) }; }), c.rarity, function (v) { c.rarity = v; A.touch(); });
      var costSt = U.stepper(c.cost, function (v) { c.cost = v; A.touch(); }, { min: 0, max: 10 });
      var ident = [
        U.field(t('Nombre (ES)'), nameInput),
        h('div', { class: 'row2' }, U.field(t('Id'), idInput, t('a-z, 0-9 y _. Referencia completa: «{0}:{1}»', P.mod.id || 'mod', c.id || 'id')),
          U.btn(t('Desde el nombre'), function () { c.id = VM.uniqueId(c.name, P.cards.filter(function (x) { return x !== c; }).map(function (x) { return x.id; })); idInput.value = c.id; idInput.classList.remove('bad'); A.touch(); }, { sm: true, icon: 'refresh', kind: 'ghost' })),
        U.fieldDiv(t('Tipo'), typeChips),
        U.fieldDiv(t('Palo'), suitChips),
        U.fieldDiv(t('Rareza'), rarChips),
        h('div', { class: 'row2' }, U.fieldDiv(t('Coste de maná'), costSt)),
        h('div', { class: 'toggles' },
          c.type === 'spell' ? U.toggle(t('Instantáneo'), c.instant, function (v) { c.instant = v; A.touch(); buildForm(); }, t('Se puede lanzar en el turno del rival. Nunca se puede mejorar.')) : null,
          c.type === 'spell' ? U.toggle(t('Un solo uso'), c.once, function (v) { c.once = v; A.touch(); }, t('Un solo uso por duelo')) : null,
          U.toggle(t('Ficha'), c.token, function (v) { c.token = v; A.touch(); }, t('No sale en sobres ni recompensas, solo se invoca. Se dibuja a toda carta.')),
          U.toggle(t('Puede ser foil'), c.foil, function (v) { c.foil = v; A.touch(); }, t('Puede salir en versión foil en los sobres')),
          U.toggle(t('Sale en expediciones'), c.inRuns, function (v) { c.inRuns = v; A.touch(); }, t('inRuns: puede salir como recompensa en las expediciones')))
      ];
      form.appendChild(sec('ident', t('Identidad'), ident));

      // --- estadísticas
      if (isUnit) {
        form.appendChild(sec('stats', t('Ataque y vida'), h('div', { class: 'row2' },
          U.fieldDiv(t('Ataque'), U.stepper(c.atk, function (v) { c.atk = v; A.touch(); }, { min: 0, max: 30 })),
          U.fieldDiv(t('Vida'), U.stepper(c.hp, function (v) { c.hp = v; A.touch(); }, { min: 1, max: 40 })))));
        // palabras clave con su explicación
        var expl = h('div', { class: 'kw-expl' });
        var kwChips = U.chips(VM.KEYWORDS.map(function (k) { return { v: k, l: V.h.kwName(k), title: V.h.kwText(k) }; }), c.kw, function () { A.touch(); paintExpl(); }, { multi: true, cls: 'wrap' });
        var paintExpl = function () {
          U.clear(expl);
          if (!c.kw.length) expl.appendChild(h('p', { class: 'hint' }, t('Sin palabras clave. Pasa el ratón por una para ver qué hace.')));
          VM.KEYWORDS.filter(function (k) { return c.kw.indexOf(k) >= 0; }).forEach(function (k) {
            expl.appendChild(h('div', { class: 'kw-row' }, h('b', null, V.h.kwName(k)), h('span', null, V.h.kwText(k))));
          });
          if (c.type === 'reinforce') expl.appendChild(h('div', { class: 'kw-row' }, h('b', null, lang() === 'en' ? 'Reinforcement' : 'Refuerzo'), h('span', null, lang() === 'en' ? 'Goes behind one of your creatures. Costs its mana plus that creature\'s. When it dies, the Reinforcement takes its lane and attacks whoever killed it.' : base.keywords.reinforce.text)));
        };
        paintExpl();
        form.appendChild(sec('kw', t('Palabras clave'), [kwChips, expl]));
      }

      // --- habilidades de criatura
      if (c.type === 'unit') {
        form.appendChild(sec('abil', t('Habilidades'), [slotEditor(c, 'enter', t('Al entrar')), slotEditor(c, 'death', t('Al morir')), auraEditor(c)]));
      }
      if (c.type === 'artifact') form.appendChild(sec('abil', t('Aura del artefacto'), [auraEditor(c), h('p', { class: 'hint' }, t('Un artefacto con aura no necesita más campos. Describe su efecto en el texto.'))]));

      // --- hechizo
      if (c.type === 'spell') form.appendChild(sec('spell', t('Efecto del hechizo'), spellEditor(c)));
      // --- equipo
      if (c.type === 'equip') form.appendChild(sec('equip', t('Bonus del equipo'), [
        h('div', { class: 'row2' }, U.fieldDiv(t('Ataque'), U.stepper(c.equip.atk, function (v) { c.equip.atk = v; A.touch(); }, { min: 0, max: 20 })),
          U.fieldDiv(t('Vida'), U.stepper(c.equip.hp, function (v) { c.equip.hp = v; A.touch(); }, { min: 0, max: 20 }))),
        U.field(t('Palabra clave que concede'), U.select([{ v: '', l: t('Ninguna') }].concat(VM.KEYWORDS.map(function (k) { return { v: k, l: V.h.kwName(k) }; })), c.equip.kw || '', function (v) { c.equip.kw = v; A.touch(); buildForm(); })),
        c.equip.kw ? h('div', { class: 'kw-row' }, h('b', null, V.h.kwName(c.equip.kw)), h('span', null, V.h.kwText(c.equip.kw))) : null,
        U.field(t('Objetivo'), U.select(['ally_unit', 'any_unit', 'none'].map(function (v) { return { v: v, l: V.h.targetLabel(v) }; }), c.target, function (v) { c.target = v; A.touch(); }))]));

      // --- textos
      var suggest = function (L) {
        var s = VM.suggestText(c, L, refName);
        if (!s) { U.toast(t('Añade habilidades o un efecto para poder sugerir un texto.'), 'info'); return; }
        var key = L === 'en' ? 'en' : 'es';
        var cur0 = key === 'en' ? c.en.text : c.text;
        var apply = function () { if (key === 'en') c.en.text = s; else c.text = s; A.touch(); buildForm(); };
        if (cur0 && cur0.trim() && cur0 !== s) U.confirm(t('¿Reemplazar el texto actual por la sugerencia?') + '\n\n' + s, { yes: t('Reemplazar') }).then(function (ok) { if (ok) apply(); });
        else apply();
      };
      var textArea = U.textInput(c.text, function (v) { c.text = v; A.touch(); }, { multiline: true, rows: 3, max: 260, placeholder: t('Al entrar: 2 de daño a la criatura de enfrente.') });
      var enArea = U.textInput(c.en.text, function (v) { c.en.text = v; A.touch(); }, { multiline: true, rows: 3, max: 260, placeholder: t('On enter: deal 2 damage to the creature in front.') });
      var dollarHint = (c.type === 'spell' && VM.hasValue(c)) ? t('Usa «$» donde va el número del efecto (valor {0}, mejorado {1}).', c.v, c.uv) : t('«$» se sustituye por el valor del efecto en los hechizos con valor.');
      var kwSel = U.select([{ v: '', l: t('Insertar palabra clave…') }].concat(VM.KEYWORDS.map(function (k) { return { v: k, l: V.h.kwName(k) }; })), '', function (v) {
        if (!v) return; var name = V.h.kwName(v), p = textArea.selectionStart != null ? textArea.selectionStart : textArea.value.length;
        textArea.value = textArea.value.slice(0, p) + name + textArea.value.slice(p); c.text = textArea.value; A.touch(); textArea.focus(); kwSel.value = '';
      }, 'sm kwsel');
      form.appendChild(sec('text', t('Textos'), [
        h('h4', { class: 'sub' }, t('Español')),
        U.field(t('Texto de la carta'), textArea, dollarHint),
        h('div', { class: 'btn-row' }, U.btn(t('Sugerir texto'), function () { suggest('es'); }, { sm: true, icon: 'wand' }),
          kwSel,
          c.type === 'spell' && VM.hasValue(c) ? U.btn(t('Insertar «$»'), function () { var p = textArea.selectionStart || textArea.value.length; textArea.value = textArea.value.slice(0, p) + '$' + textArea.value.slice(p); c.text = textArea.value; A.touch(); textArea.focus(); }, { sm: true, kind: 'ghost' }) : null),
        U.field(t('Texto de ambientación'), bindText(c, 'flavor', { multiline: true, rows: 2, max: 140, placeholder: t('Una frase evocadora.') })),
        h('h4', { class: 'sub' }, t('Traducción al inglés')),
        U.field(t('Nombre (EN)'), enText(c, 'name', { max: 60 })),
        U.field(t('Texto (EN)'), enArea),
        h('div', { class: 'btn-row' }, U.btn(t('Sugerir texto (EN)'), function () { suggest('en'); }, { sm: true, icon: 'wand' })),
        U.field(t('Ambientación (EN)'), enText(c, 'flavor', { multiline: true, rows: 2, max: 140 }))
      ]));

      // --- aspecto
      form.appendChild(sec('style', t('Aspecto y estilo'), V.styleSection(c, { refresh: buildForm, onFitMode: function () { paintPreview(); buildPreview(); } })));
      // --- ilustraciones
      form.appendChild(sec('art', t('Ilustraciones'), [
        V.artSlot(c, 'art', 'card', { label: t('Ilustración (4:3)'), hint: t('Sin ilustración el juego usa un dorso genérico.') }),
        h('div', { class: 'sp' }),
        V.artSlot(c, 'fullart', 'full', { label: t('Full art (5:7, opcional)'), hint: t('Vertical, para la versión full art.') })
      ]));
      formBox.appendChild(form);
      buildPreview();
      paintPreview();
    }
    function lang() { return U.getLang(); }

    function slotEditor(c, key, label) {
      var slot = c[key];
      var box = h('div', { class: 'slot' });
      var opts = [{ v: '', l: t('— Ninguno —') }].concat(VM.ENTER_ORDER.map(function (fx) { return { v: fx, l: V.h.fxLabel(fx) }; }));
      var sel = U.select(opts, slot ? slot.fx : '', function (v) {
        if (!v) c[key] = null; else c[key] = { fx: v, n: (slot && slot.n) || 1, card: (slot && slot.card) || '' };
        A.touch(); buildForm();
      });
      box.appendChild(U.field(label, sel));
      if (slot && VM.ENTER_FX[slot.fx]) {
        var meta = VM.ENTER_FX[slot.fx];
        var row = h('div', { class: 'row2' });
        if (meta.num) row.appendChild(U.fieldDiv(meta.card ? t('Cantidad') : t('Valor'), U.stepper(slot.n, function (v) { slot.n = v; A.touch(); }, { min: 0, max: 20 })));
        box.appendChild(row);
        if (meta.card) box.appendChild(U.fieldDiv(t('Carta invocada'), V.singleRef(slot, 'card', { title: t('Carta que se invoca'), onChange: function () { A.touch(); } }),
          t('Suele ser una ficha (marca la carta como «Ficha» para que no salga en sobres).')));
      }
      return box;
    }
    function auraEditor(c) {
      var k = c.aura ? c.aura.k : '';
      var box = h('div', { class: 'slot' });
      box.appendChild(U.fieldDiv(t('Aura'), U.chips([{ v: '', l: t('Ninguna') }, { v: 'atk', l: t('+ataque a tus otras criaturas') }, { v: 'poker', l: t('+potencia a tus bazas de póker') }], k, function (v) {
        c.aura = v ? { k: v, n: (c.aura && c.aura.n) || 1 } : null; A.touch(); buildForm();
      }, { cls: 'wrap' })));
      if (c.aura) box.appendChild(U.fieldDiv(t('Cantidad'), U.stepper(c.aura.n, function (v) { c.aura.n = v; A.touch(); }, { min: 1, max: 10 })));
      return box;
    }
    function spellEditor(c) {
      var fx = VM.SPELL_FX[c.effect];
      var box = h('div');
      box.appendChild(U.field(t('Efecto'), U.select(VM.SPELL_ORDER.map(function (k) { return { v: k, l: V.h.spellLabel(k) + ' · ' + k }; }), c.effect, function (v) {
        c.effect = v; var f = VM.SPELL_FX[v]; c.target = f.tgt; if (f.v && c.v == null) { c.v = 2; c.uv = 3; }
        A.touch('struct'); buildForm();
      }), fx ? t('Texto de ejemplo: «{0}»', lang() === 'en' ? fx.tpl.en : fx.tpl.es) : null));
      box.appendChild(U.field(t('Objetivo'), U.select(VM.TARGETS.map(function (v) { return { v: v, l: V.h.targetLabel(v) + ' · ' + v }; }), c.target, function (v) { c.target = v; A.touch(); })));
      if (fx && fx.v) {
        box.appendChild(h('div', { class: 'row2' },
          U.fieldDiv(t('Valor (v)'), U.stepper(c.v == null ? 1 : c.v, function (v) { c.v = v; A.touch(); }, { min: 0, max: 30 })),
          c.instant ? null : U.fieldDiv(t('Valor mejorado (uv)'), U.stepper(c.uv == null ? c.v || 1 : c.uv, function (v) { c.uv = v; A.touch(); }, { min: 0, max: 30 }))));
        if (c.instant) box.appendChild(h('p', { class: 'hint' }, t('Los instantáneos nunca se mejoran: uv no se usa.')));
      } else box.appendChild(h('p', { class: 'hint' }, t('Este efecto no tiene valor. Al mejorarse, el hechizo cuesta 1 menos.')));
      if (c.effect === 'summon') box.appendChild(U.fieldDiv(t('Carta invocada'), V.singleRef(c, 'summon', { title: t('Carta que se invoca'), onChange: function () { A.touch(); } }),
        t('Se guarda en el campo «token» del hechizo (como en el juego base).')));
      return box;
    }

    // ---------------------------------------------------------------- hooks
    A.hooks.touch = function (kind) {
      list.refresh();
      paintPreview();
    };
    A.hooks.warnings = function () { list.refresh(); };
    var root0 = h('div', { class: 'view cards-view' }, list, prevBox, formBox);
    buildForm();
    return root0;
  };
})(typeof self !== 'undefined' ? self : this);
