/* Vesperal · Taller de mods — aspecto de la carta (style), piezas personalizables, presentación del mod
 * y vistas de contexto (en mano / en tablero). */
(function (root) {
  'use strict';
  var U = root.UI, h = U.h, t = U.t, icon = U.icon, VM = root.VM, VR = root.VR;
  var V = root.Views;
  var App = function () { return root.App; };
  var SUIT_KEYS = ['ascuas', 'marea', 'zarza', 'eclipse'];
  var presetCache = {};

  // ------------------------------------------------------------------ piezas del juego como imágenes del proyecto
  /** Crea (o reutiliza) una imagen del proyecto a partir de un lienzo generado. */
  function cachedImage(key, makeCanvas) {
    var id = presetCache[key + '@' + U.Img.pid];
    if (id && U.Img.has(id)) return Promise.resolve(id);
    var cv = makeCanvas();
    if (!cv) return Promise.reject(new Error('sin pieza'));
    return U.Img.addCanvas(cv, key + '.png').then(function (nid) { presetCache[key + '@' + U.Img.pid] = nid; return nid; });
  }
  function artFrom(id, preset) { var a = { img: id, cx: .5, cy: .5, z: 1, pix: 0 }; if (preset) a.preset = preset; return a; }

  var PRESET_LABEL = { bronce: { es: 'Bronce', en: 'Bronze' }, plata: { es: 'Plata', en: 'Silver' }, oro: { es: 'Oro', en: 'Gold' } };
  var PIECE_SPEC = { frame: 'frame', textBox: 'textbox', costGem: 'gem', atkBadge: 'gem', hpBadge: 'gem' };

  /** Selector de una pieza del estilo: del juego, bronce/plata/oro, imagen propia o dibujada. */
  V.pieceSlot = function (style, key, o) {
    var box = h('div', { class: 'piece' });
    var spec = PIECE_SPEC[key];
    var custom = false;
    function mode() { var a = style[key]; return a ? (a.preset || 'custom') : (custom ? 'custom' : 'default'); }
    function set(a) { style[key] = a; App().touch(); paint(); }
    function paint() {
      U.clear(box);
      var m = mode();
      var opts = [{ v: 'default', l: t('Del juego') }];
      if (key !== 'frame') ['bronce', 'plata', 'oro'].forEach(function (p) { opts.push({ v: p, l: U.tt(PRESET_LABEL[p]) }); });
      opts.push({ v: 'custom', l: key === 'frame' ? t('Marco propio') : t('Imagen propia') });
      box.appendChild(h('div', { class: 'piece-head' }, h('b', null, o.label), o.hint ? h('small', null, o.hint) : null));
      box.appendChild(U.chips(opts, m === 'default' || m === 'custom' || ['bronce', 'plata', 'oro'].indexOf(m) >= 0 ? m : 'custom', function (v) {
        if (v === 'default') { custom = false; set(null); }
        else if (v === 'custom') { custom = true; if (style[key] && style[key].preset) { /* se queda la pieza como punto de partida */ delete style[key].preset; App().touch(); } paint(); }
        else {
          custom = false;
          cachedImage('preset_' + key + '_' + v, function () { return VR.presetCanvas(key, v); }).then(function (id) { set(artFrom(id, v)); }).catch(function () { U.toast(t('No he podido crear esa pieza.'), 'error'); });
        }
      }, { cls: 'small' }));
      if (key === 'frame') box.appendChild(frameTemplates());
      if (style[key] || custom) box.appendChild(V.artSlot(style, key, spec, { label: '', hint: o.slotHint || '', onChange: function () { if (!style[key]) custom = true; paint(); } }));
    }
    function frameTemplates() {
      var c = o.card;
      var suit = c.suit, rar = c.rarity;
      var suitSel = U.select([1, 2, 3, 4].map(function (n) { return { v: n, l: V.h.suitName(n) }; }), suit, function (v) { suit = +v; });
      var rarSel = U.select([1, 2, 3, 4].map(function (n) { return { v: n, l: V.h.rarName(n) }; }), rar, function (v) { rar = +v; });
      function make(openStudio) {
        cachedImage('preset_frame_' + suit + '_' + rar, function () { return VR.frameTemplate(suit, rar); }).then(function (id) {
          style.frame = artFrom(id, 'marco_' + SUIT_KEYS[suit - 1]); custom = false; App().touch(); paint();
          if (openStudio) V.openStudio(style, 'frame', 'frame', { label: t('Marco'), fileName: 'marco_' + c.id }, function () { paint(); });
        });
      }
      return h('div', { class: 'piece-tpl panel2' }, h('span', { class: 'lbl' }, t('Partir de la plantilla del juego')),
        h('div', { class: 'row2' }, U.field(t('Palo'), suitSel), U.field(t('Rareza'), rarSel)),
        h('div', { class: 'btn-row' }, U.btn(t('Usar plantilla'), function () { make(false); }, { sm: true, icon: 'wand' }), U.btn(t('Plantilla y editar en el estudio'), function () { make(true); }, { sm: true, icon: 'pencil', kind: 'gold' })),
        h('small', { class: 'hint' }, t('El marco cubre toda la carta: lleva el borde, la placa del nombre y la línea de tipo. La ilustración y la caja de texto quedan transparentes.')));
    }
    paint();
    return box;
  };

  // ------------------------------------------------------------------ colores
  var DEFAULT_COLORS = { nameColor: '#f5ebd6', textColor: '#2b1a12', numberColor: '#fff8e6' };
  function colorRow(style, key, label, hint, onChange) {
    var val = style[key] || '';
    var picker = h('input', { type: 'color', value: val || DEFAULT_COLORS[key], class: 'st-colorin inl', 'aria-label': label });
    var hex = U.textInput(val, function (v, el) {
      var ok = !v || VM.COLOR_RE.test(v);
      el.classList.toggle('bad', !ok);
      if (ok) { style[key] = v.toLowerCase(); if (v) picker.value = v.toLowerCase(); App().touch(); paintState(); }
    }, { max: 7, spell: false, cls: 'mono', placeholder: DEFAULT_COLORS[key] });
    picker.addEventListener('input', function () { style[key] = picker.value; hex.value = picker.value; hex.classList.remove('bad'); App().touch(); paintState(); });
    var reset = U.btn('', function () { style[key] = ''; hex.value = ''; hex.classList.remove('bad'); picker.value = DEFAULT_COLORS[key]; App().touch(); paintState(); }, { sm: true, icon: 'x', kind: 'ghost', title: t('Volver al color del juego') });
    function paintState() { reset.disabled = !style[key]; picker.classList.toggle('dim', !style[key]); }
    paintState();
    return h('div', { class: 'color-row' }, h('div', { class: 'color-lbl' }, h('b', null, label), hint ? h('small', null, hint) : null), picker, hex, reset);
  }

  // ------------------------------------------------------------------ sección «Aspecto» de la carta
  /** c: carta. refresh(): repinta el formulario completo. */
  V.styleSection = function (c, o) {
    var st = c.style;
    var A = App();
    var isUnit = c.type === 'unit' || c.type === 'reinforce';
    var kids = [];
    kids.push(h('p', { class: 'hint' }, t('Todo lo que cambies aquí se ve al instante en la vista previa y se guarda en «style» del mod. Lo que dejes «Del juego» no se exporta.')));

    // --- pixelado
    var pixOut = h('output', null, '');
    var pixSlider = U.slider(st.pixel != null ? st.pixel : 3, 0, VM.PIXEL_MAX, 1, function (v) { st.pixel = v; paintPix(); A.touch(); });
    function paintPix() {
      pixOut.textContent = st.pixel == null ? t('{0} (como el juego)', 3) : st.pixel === 0 ? t('sin pixelar') : st.pixel + ' px';
      pixSlider.value = st.pixel != null ? st.pixel : 3; pixReset.disabled = st.pixel == null;
    }
    var pixReset = U.btn(t('Usar el del juego'), function () { st.pixel = null; paintPix(); A.touch(); }, { sm: true, kind: 'ghost', icon: 'refresh' });
    kids.push(U.field(t('Pixelado de la ilustración'), h('div', { class: 'sl' }, pixSlider, pixOut), t('0 sin pixelar, 1 a 8 tamaño del píxel. El juego usa 3 por defecto.')));
    kids.push(h('div', { class: 'btn-row' }, pixReset));
    paintPix();

    // --- encuadre (artFit)
    var fitBox = h('div', { class: 'fit-box' });
    function paintFit() {
      U.clear(fitBox);
      var f = st.artFit || { x: .5, y: .5, zoom: 1 };
      function set(k, v) {
        f = st.artFit || { x: .5, y: .5, zoom: 1 }; f = { x: f.x, y: f.y, zoom: f.zoom }; f[k] = v;
        var lim = .5 / f.zoom; f.x = VM.clamp(f.x, lim, 1 - lim); f.y = VM.clamp(f.y, lim, 1 - lim);
        st.artFit = (Math.abs(f.x - .5) < .0005 && Math.abs(f.y - .5) < .0005 && Math.abs(f.zoom - 1) < .0005) ? null : f;
        A.touch(); paintFit();
      }
      function row(label, key, min, max, step) {
        var v = f[key];
        var out = h('output', null, key === 'zoom' ? '×' + v.toFixed(2) : Math.round(v * 100) + ' %');
        return h('div', { class: 'st-row' }, h('span', { class: 'lbl' }, label), h('div', { class: 'sl' }, U.slider(v, min, max, step, function (nv) { set(key, nv); }), out));
      }
      fitBox.appendChild(row(t('Zoom'), 'zoom', 1, 4, 0.01));
      fitBox.appendChild(row(t('Centro horizontal'), 'x', 0, 1, 0.005));
      fitBox.appendChild(row(t('Centro vertical'), 'y', 0, 1, 0.005));
      fitBox.appendChild(h('div', { class: 'btn-row' },
        U.btn(t('Encuadrar sobre la carta'), function () { A.S.prev.fitMode = !A.S.prev.fitMode; if (o && o.onFitMode) o.onFitMode(); }, { sm: true, icon: 'move', kind: 'gold', title: t('Activa el arrastre sobre la vista previa') }),
        U.btn(t('Restablecer'), function () { st.artFit = null; A.touch(); paintFit(); }, { sm: true, kind: 'ghost', icon: 'refresh', disabled: !st.artFit })));
      fitBox.appendChild(h('small', { class: 'hint' }, t('También puedes arrastrar la ilustración en la vista previa grande (botón «Encuadrar sobre la carta») y usar la rueda para el zoom.')));
    }
    paintFit();
    V.refreshFit = paintFit;
    kids.push(h('h4', { class: 'sub' }, t('Encuadre (artFit)')), fitBox);

    // --- colores
    kids.push(h('h4', { class: 'sub' }, t('Colores')));
    kids.push(colorRow(st, 'nameColor', t('Nombre'), t('Texto del nombre de la carta')));
    kids.push(colorRow(st, 'textColor', t('Texto'), t('Descripción en la caja')));
    kids.push(colorRow(st, 'numberColor', t('Números'), t('Coste, ataque y vida')));

    // --- piezas
    kids.push(h('h4', { class: 'sub' }, t('Marco y fondos')));
    var pieces = [
      V.pieceSlot(st, 'frame', { label: t('Marco de la carta'), hint: t('PNG 5:7 (500×700) con la ilustración y el texto transparentes.'), card: c }),
      V.pieceSlot(st, 'textBox', { label: t('Fondo de la caja de texto'), hint: t('Sustituye al pergamino; se estira a la caja.'), card: c }),
      V.pieceSlot(st, 'costGem', { label: t('Fondo del coste de maná'), hint: t('PNG cuadrado y transparente.'), card: c })
    ];
    if (isUnit) {
      pieces.push(V.pieceSlot(st, 'atkBadge', { label: t('Fondo del ataque'), hint: t('PNG cuadrado y transparente.'), card: c }));
      pieces.push(V.pieceSlot(st, 'hpBadge', { label: t('Fondo de la vida'), hint: t('PNG cuadrado y transparente.'), card: c }));
    } else kids.push(h('p', { class: 'hint' }, t('Este tipo de carta no lleva ataque ni vida, así que no tiene esos fondos.')));
    kids.push(pieces);

    // --- copiar / restablecer
    kids.push(h('div', { class: 'btn-row' },
      U.btn(t('Copiar estilo de otra carta…'), function () { copyStyleDialog(c, o); }, { sm: true, icon: 'copy', kind: 'ghost', disabled: A.S.proj.cards.length < 2 }),
      U.btn(t('Quitar todo el estilo'), function () {
        U.confirm(t('¿Volver al aspecto normal del juego para esta carta?'), { yes: t('Quitar estilo') }).then(function (ok) { if (ok) { c.style = VM.newStyle(); A.touch(); if (o && o.refresh) o.refresh(); } });
      }, { sm: true, icon: 'trash', kind: 'danger-ghost', disabled: !VM.styleUsed(st) })));
    return kids;
  };

  function copyStyleDialog(c, o) {
    var A = App(), P = A.S.proj;
    var others = P.cards.filter(function (x) { return x !== c; });
    var from = others[0].uid;
    var sel = U.select(others.map(function (x) { return { v: x.uid, l: x.name || x.id }; }), from, function (v) { from = v; });
    var withPieces = true;
    U.modal({ title: t('Copiar estilo'), body: [U.field(t('Copiar el estilo de'), sel), U.toggle(t('Incluir imágenes (marco, fondos)'), true, function (v) { withPieces = v; }), h('p', { class: 'hint' }, t('Se sustituye el estilo actual de «{0}».', c.name || c.id))],
      buttons: [{ label: t('Cancelar'), kind: 'ghost' }, { label: t('Copiar'), kind: 'primary', onClick: function () {
        var src = P.cards.filter(function (x) { return x.uid === from; })[0];
        var n = VM.normStyle(VM.clone(src.style));
        if (!withPieces) ['frame', 'textBox', 'costGem', 'atkBadge', 'hpBadge'].forEach(function (k) { n[k] = null; });
        c.style = n; A.touch(); if (o && o.refresh) o.refresh();
      } }] });
  }

  // ------------------------------------------------------------------ vistas de contexto: en mano / en tablero
  var SAMPLE_NAMES = ['Aprendiz', 'Centinela', 'Brasa viva', 'Marea alta', 'Espina', 'Sombra'];
  function samples(card, n) {
    var P = App().S.proj, out = [];
    P.cards.forEach(function (x) { if (x !== card && !x.token && out.length < n) out.push(x); });
    var i = 0;
    while (out.length < n) {
      var d = VM.newCard([]); d.name = SAMPLE_NAMES[i % SAMPLE_NAMES.length]; d.suit = (i % 4) + 1; d.rarity = 1 + (i % 3); d.cost = 1 + (i % 5); d.atk = 1 + (i % 3); d.hp = 2 + (i % 3); d.text = '';
      out.push(d); i++;
    }
    return out;
  }
  function renderOpts(extra) {
    var S = App().S;
    return Object.assign({ up: S.prev.up, lang: S.prev.lang, full: false, pixel: S.prev.pixel, getImg: App().getImg }, extra || {});
  }
  /** Dibuja la carta en contexto sobre `canvas` (CSS 100% de ancho). mode: hand | board */
  V.drawContext = function (canvas, mode, card) {
    var S = App().S;
    var cw = 900, ch = mode === 'hand' ? 430 : 520;
    canvas.width = cw; canvas.height = ch;
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, cw, ch);
    // mesa
    var g = ctx.createLinearGradient(0, 0, 0, ch); g.addColorStop(0, '#1a1228'); g.addColorStop(1, '#0c0814');
    ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = 'rgba(255,199,107,.06)'; for (var i = 0; i < 18; i++) ctx.fillRect((i * 97) % cw, (i * 53) % ch, 3, 3);
    var tmp = document.createElement('canvas');
    function cardImg(c, k, full) { VR.drawCard(tmp, c, renderOpts({ full: full }), VM, k); var o = document.createElement('canvas'); o.width = tmp.width; o.height = tmp.height; o.getContext('2d').drawImage(tmp, 0, 0); return o; }
    if (mode === 'hand') {
      var neighbours = samples(card, 4);
      var cards = [neighbours[0], neighbours[1], card, neighbours[2], neighbours[3]];
      var k = 1.0, cwd = VR.W * k, chd = VR.H * k;
      var angs = [-.2, -.1, 0, .1, .2];
      cards.forEach(function (c, idx) {
        var sel = idx === 2, im = cardImg(c, sel ? 1.15 : k);
        ctx.save();
        var cx = cw / 2 + (idx - 2) * 150, cy = ch - 20 + Math.abs(idx - 2) * 22 + (sel ? -34 : 0);
        ctx.translate(cx, cy); ctx.rotate(angs[idx]);
        ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 8;
        var sc = sel ? 1.0 : .88;
        ctx.drawImage(im, -im.width / 2 * sc, -im.height * sc * (sel ? .88 : .88), im.width * sc, im.height * sc);
        ctx.restore();
      });
    } else {
      // tablero: dos filas de tres carriles; la carta como criatura reducida
      var lanes = 3, lw = 190, lh = 200, gap = 36, x0 = (cw - (lanes * lw + (lanes - 1) * gap)) / 2;
      var enemies = samples(card, 3);
      ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.font = '14px sans-serif'; ctx.textAlign = 'center';
      for (var r = 0; r < 2; r++) for (var l = 0; l < lanes; l++) {
        var x = x0 + l * (lw + gap), y = 22 + r * (lh + 40);
        ctx.fillStyle = r === 0 ? 'rgba(122,60,60,.18)' : 'rgba(60,90,130,.2)'; ctx.fillRect(x, y, lw, lh);
        ctx.strokeStyle = 'rgba(255,199,107,.25)'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, lw - 2, lh - 2);
      }
      var sc2 = .62;
      enemies.forEach(function (c, i) { var im = cardImg(c, sc2); ctx.globalAlpha = .9; ctx.drawImage(im, x0 + i * (lw + gap) + (lw - im.width) / 2, 22 + (lh - im.height) / 2 + 6); ctx.globalAlpha = 1; });
      var mine = cardImg(card, sc2);
      ctx.save(); ctx.shadowColor = 'rgba(255,199,107,.6)'; ctx.shadowBlur = 18;
      ctx.drawImage(mine, x0 + 1 * (lw + gap) + (lw - mine.width) / 2, 22 + lh + 40 + (lh - mine.height) / 2 + 6); ctx.restore();
      var sm = cardImg(card, .34);
      ctx.drawImage(sm, x0 + 2 * (lw + gap) + (lw - sm.width) / 2, 22 + lh + 40 + (lh - sm.height) / 2);
      ctx.fillStyle = 'rgba(245,235,214,.75)'; ctx.font = '15px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(t('Tamaño pequeño (legibilidad)'), x0 + 2 * (lw + gap) + lw / 2, 22 + 2 * lh + 40 + 26);
    }
  };

  // ------------------------------------------------------------------ presentación del mod (banner, capturas, tags, web)
  var TAG_SUGGEST = { es: ['cartas', 'jefes', 'runs', 'sobres', 'arte', 'pixel art', 'reliquias', 'equilibrio', 'historia', 'difícil', 'desafío', 'temático'], en: ['cards', 'bosses', 'runs', 'packs', 'art', 'pixel art', 'relics', 'balance', 'story', 'hard', 'challenge', 'themed'] };
  V.presentation = function (m) {
    var A = App();
    var box = h('div', { class: 'panel padded form pres' });
    box.appendChild(h('h3', null, t('Presentación del mod')));
    box.appendChild(h('p', { class: 'hint' }, t('Es lo que se ve en el menú de mods del juego y en el launcher. Todo es opcional.')));
    // banner + vista previa
    var bannerWrap = h('div', null);
    var mock = h('div', { class: 'mock-mod' });
    function paintMock() {
      U.clear(mock);
      var im = m.banner && A.getImg(m.banner);
      mock.appendChild(h('div', { class: 'mock-banner' + (im ? '' : ' empty'), style: im ? V.h.artBg(m.banner, 16 / 9) : '' },
        h('div', { class: 'mock-shade' }, h('b', null, m.name || t('Sin título')), h('small', null, (m.author ? m.author + ' · ' : '') + 'v' + (m.version || '1.0.0'))),
        im ? null : h('span', { class: 'mock-empty' }, t('Sin banner'))));
      mock.appendChild(h('div', { class: 'mock-tags' }, (m.tags || []).map(function (tg) { return h('span', { class: 'tag' }, tg); })));
      if (m.description) mock.appendChild(h('p', { class: 'hint' }, m.description));
    }
    bannerWrap.appendChild(V.artSlot(m, 'banner', 'banner', { label: t('Banner (16:9)'), hint: t('1280×720. Sale en el menú de mods y en el launcher.'), fileName: 'banner', onChange: paintMock }));
    box.appendChild(bannerWrap);
    box.appendChild(h('span', { class: 'lbl' }, t('Vista previa en el menú de mods')));
    box.appendChild(mock);
    paintMock();
    A.hooks.mockPaint = paintMock;

    // capturas
    var shotsBox = h('div', { class: 'shots' });
    function addFiles(files) {
      var list = Array.prototype.slice.call(files).filter(function (f) { return /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif)$/i.test(f.name); });
      var room = VM.MAX_SHOTS - m.screenshots.length;
      if (!list.length) { U.toast(t('Ese archivo no es una imagen.'), 'warn'); return; }
      if (list.length > room) U.toast(t('Solo caben {0} capturas más (máximo {1}).', Math.max(0, room), VM.MAX_SHOTS), 'warn');
      list.slice(0, Math.max(0, room)).reduce(function (chain, f) {
        return chain.then(function () { return V.loadFile(f).then(function (id) { m.screenshots.push({ img: id, cx: .5, cy: .5, z: 1, pix: 0 }); }); });
      }, Promise.resolve()).then(function () { A.touch(); paintShots(); });
    }
    function paintShots() {
      U.clear(shotsBox);
      var dragFrom = -1;
      m.screenshots.forEach(function (a, i) {
        var im = A.getImg(a);
        var cell = h('div', { class: 'shot', draggable: true,
          ondragstart: function (e) { dragFrom = i; try { e.dataTransfer.setData('text/plain', 'shot' + i); } catch (x) { /* nada */ } }, ondragend: function () { cell.classList.remove('dragging'); },
          ondragover: function (e) { if (dragFrom >= 0) { e.preventDefault(); cell.classList.add('over'); } }, ondragleave: function () { cell.classList.remove('over'); },
          ondrop: function (e) { e.preventDefault(); e.stopPropagation(); cell.classList.remove('over'); if (dragFrom >= 0 && dragFrom !== i) move(dragFrom, i); dragFrom = -1; } },
          h('div', { class: 'shot-img' + (im ? '' : ' lost') + (i >= VM.MAX_SHOTS ? ' extra' : ''), style: im ? V.h.artBg(a, 16 / 9) : '' }, im ? null : t('Imagen perdida'), h('span', { class: 'shot-n' }, String(i + 1))),
          h('div', { class: 'shot-act' },
            U.btn('', function () { move(i, i - 1); }, { icon: 'left', sm: true, kind: 'ghost', disabled: i === 0, title: t('Mover antes') }),
            U.btn('', function () { move(i, i + 1); }, { icon: 'right', sm: true, kind: 'ghost', disabled: i === m.screenshots.length - 1, title: t('Mover después') }),
            im ? U.btn('', function () { V.openCropper(a, 'shot', function (n) { m.screenshots[i] = n; A.touch(); paintShots(); }, t('Captura {0}', i + 1)); }, { icon: 'crop', sm: true, title: t('Recortar 16:9') }) : null,
            U.btn('', function () { V.openStudio(m.screenshots, i, 'shot', { label: t('Captura {0}', i + 1), fileName: 'captura_' + (i + 1) }, paintShots); }, { icon: 'pencil', sm: true, kind: 'ghost', title: t('Dibujar o retocar') }),
            U.btn('', function () { m.screenshots.splice(i, 1); A.touch(); paintShots(); }, { icon: 'trash', sm: true, kind: 'danger-ghost', title: t('Quitar') })));
        shotsBox.appendChild(cell);
      });
      if (m.screenshots.length < VM.MAX_SHOTS) shotsBox.appendChild(h('button', { type: 'button', class: 'shot add', onclick: function () { pick(); }, 'aria-label': t('Añadir capturas') }, icon('plus', 22), h('span', null, t('Añadir capturas'))));
      shotsCount.textContent = m.screenshots.length + ' / ' + VM.MAX_SHOTS;
    }
    function move(from, to) { if (to < 0 || to >= m.screenshots.length) return; var x = m.screenshots.splice(from, 1)[0]; m.screenshots.splice(to, 0, x); A.touch(); paintShots(); }
    function pick() {
      var inp = h('input', { type: 'file', accept: 'image/*', multiple: true, style: 'display:none' });
      inp.addEventListener('change', function () { if (inp.files && inp.files.length) addFiles(inp.files); inp.remove(); });
      document.body.appendChild(inp); inp.click();
    }
    var shotsCount = h('span', { class: 'count' });
    shotsBox.addEventListener('dragover', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) { e.preventDefault(); e.stopPropagation(); } });
    shotsBox.addEventListener('drop', function (e) { var fs = e.dataTransfer && e.dataTransfer.files; if (fs && fs.length) { e.preventDefault(); e.stopPropagation(); addFiles(fs); } });
    box.appendChild(h('div', { class: 'deck-head' }, h('h4', { class: 'sub' }, t('Capturas (16:9, hasta {0})', VM.MAX_SHOTS)), h('span', { class: 'spacer' }), shotsCount));
    box.appendChild(shotsBox);
    box.appendChild(h('small', { class: 'hint' }, t('Arrastra imágenes aquí o usa «Añadir». Cada una se recorta a 1280×720 al exportar; puedes reordenarlas arrastrando.')));
    paintShots();

    // tags
    var tagBox = h('div', { class: 'tagbox' });
    function addTag(v) {
      v = (v || '').trim().replace(/\s+/g, ' ');
      if (!v) return;
      if (m.tags.some(function (x) { return x.toLowerCase() === v.toLowerCase(); })) { U.toast(t('Esa etiqueta ya está.'), 'info', 1600); return; }
      m.tags.push(v.slice(0, 24)); A.touch(); paintTags(); if (A.hooks.mockPaint) A.hooks.mockPaint();
    }
    function paintTags() {
      U.clear(tagBox);
      var chips = h('div', { class: 'chips-wrap' }, m.tags.map(function (tg, i) {
        return h('span', { class: 'mini-chip tagc' }, tg, h('button', { type: 'button', class: 'x', 'aria-label': t('Quitar'), onclick: function () { m.tags.splice(i, 1); A.touch(); paintTags(); if (A.hooks.mockPaint) A.hooks.mockPaint(); } }, icon('x', 10)));
      }));
      if (!m.tags.length) chips.appendChild(h('span', { class: 'hint' }, t('Sin etiquetas.')));
      var inp = U.textInput('', function () { /* se añade con Intro o coma */ }, { max: 24, placeholder: t('Escribe una etiqueta y pulsa Intro') });
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(inp.value.replace(/,/g, '')); inp.value = ''; inp.focus(); } });
      var sug = h('div', { class: 'chips-wrap' }, (TAG_SUGGEST[U.getLang() === 'en' ? 'en' : 'es']).filter(function (x) { return m.tags.indexOf(x) < 0; }).slice(0, 8).map(function (x) { return h('button', { type: 'button', class: 'chip', onclick: function () { addTag(x); } }, '+ ' + x); }));
      tagBox.appendChild(chips); tagBox.appendChild(h('div', { class: 'row2' }, inp, U.btn(t('Añadir'), function () { addTag(inp.value); inp.value = ''; }, { sm: true, icon: 'plus' }))); tagBox.appendChild(sug);
    }
    box.appendChild(h('h4', { class: 'sub' }, t('Etiquetas')));
    box.appendChild(tagBox);
    paintTags();
    box.appendChild(U.field(t('Web (opcional)'), U.textInput(m.website, function (v, el) { m.website = v; el.classList.toggle('bad', !!v.trim() && !/^https?:\/\/\S+\.\S+$/i.test(v.trim())); A.touch(); }, { max: 200, spell: false, placeholder: 'https://…' }), t('Un enlace http:// o https:// al sitio del mod.')));
    return box;
  };
})(typeof self !== 'undefined' ? self : this);
