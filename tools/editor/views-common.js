/* Vesperal · Taller de mods — componentes compartidos de las vistas: listas, selectores de cartas/rivales,
 * encuadre de ilustraciones y huecos de arte. */
(function (root) {
  'use strict';
  var U = root.UI, h = U.h, t = U.t, icon = U.icon, VM = root.VM, VR = root.VR;
  var V = root.Views = root.Views || {};
  var App = function () { return root.App; };

  // ------------------------------------------------------------------ nombres y miniaturas
  function lang() { return U.getLang(); }
  function suitName(n) { var s = App().base.suits[n - 1]; return s ? (lang() === 'en' ? s.en : s.name) : '?'; }
  function rarName(n) { return VM.rarityName(n, App().base, lang()); }
  function cssColor(c, a) { return 'rgba(' + Math.round(c[0] * 255) + ',' + Math.round(c[1] * 255) + ',' + Math.round(c[2] * 255) + ',' + (a == null ? 1 : a) + ')'; }
  function suitColor(n, a) { return cssColor(App().base.suits[n - 1].color, a); }
  function rarColor(n, a) { return cssColor(App().base.rarities[n - 1].color, a); }
  var SUIT_KEYS = ['ascuas', 'marea', 'zarza', 'eclipse'];
  function suitImg(n, size) { return h('img', { class: 'suit-ico', src: 'assets/iconos/palo_' + SUIT_KEYS[n - 1] + '.png', width: size || 18, height: size || 18, alt: suitName(n) }); }
  function typeName(type) { var tn = App().base.typeNames[type]; return tn ? (lang() === 'en' ? tn.en : tn.name) : type; }
  function kwName(k) { return VM.keywordName(k, App().base, lang()); }
  function kwText(k) { var kw = App().base.keywords[k]; return kw ? (lang() === 'en' ? ((kw.en && kw.en.text) || kw.text) : kw.text) : ''; }
  function fxLabel(fx) { var m = VM.ENTER_FX[fx]; return m ? (lang() === 'en' ? m.en : m.es) : fx; }
  function spellLabel(fx) { var m = VM.SPELL_FX[fx]; return m ? (lang() === 'en' ? m.en : m.es) : fx; }
  var TARGET_LABEL = {
    none: { es: 'Sin objetivo', en: 'No target' }, enemy_any: { es: 'Criatura enemiga o rival', en: 'Enemy creature or rival' },
    enemy_unit: { es: 'Criatura enemiga', en: 'Enemy creature' }, ally_unit: { es: 'Criatura aliada', en: 'Allied creature' },
    any_unit: { es: 'Cualquier criatura', en: 'Any creature' }, hand: { es: 'Carta de la mano', en: 'Card in hand' }
  };
  function targetLabel(v) { return U.tt(TARGET_LABEL[v]) || v; }

  function artBg(art, aspect) {
    var im = art && App().getImg(art);
    if (!im) return '';
    var r = VR.cropRect(im.w, im.h, aspect, art);
    return 'background-image:url("' + im.url + '");background-size:' + (100 * im.w / r.sw) + '% ' + (100 * im.h / r.sh) + '%;background-position:' +
      (im.w > r.sw ? 100 * r.sx / (im.w - r.sw) : 0) + '% ' + (im.h > r.sh ? 100 * r.sy / (im.h - r.sh) : 0) + '%';
  }
  /** Info de una referencia a carta: {name, thumb:Node, kind, card, sub} */
  function refInfo(ref) {
    var A = App(), r = VM.resolveCard(A.S.proj, A.base, ref);
    if (r.kind === 'mod') {
      var c = r.card;
      var th = h('div', { class: 'thumb', style: (c.art ? artBg(c.art, 4 / 3) : 'background:' + suitColor(c.suit, .3)) });
      return { name: c.name || c.id, thumb: th, kind: 'mod', card: c, sub: c.id };
    }
    if (r.kind === 'base') {
      var b = r.card;
      var nm = lang() === 'en' && b.en && b.en.name ? b.en.name : b.name;
      return { name: nm, thumb: h('div', { class: 'thumb', style: 'background-image:url("assets/base-art/' + b.id + '.jpg"),linear-gradient(' + suitColor(b.suit, .3) + ',' + suitColor(b.suit, .3) + ');background-size:cover' }), kind: 'base', card: b, sub: b.id };
    }
    return { name: ref, thumb: h('div', { class: 'thumb missing' }, '?'), kind: r.kind, card: null, sub: r.kind === 'ext' ? t('de otro mod') : t('no existe') };
  }
  function bossInfo(ref) {
    var A = App(), r = VM.resolveBoss(A.S.proj, A.base, ref);
    if (r.kind === 'mod') {
      var b = r.boss, st;
      if (b.portrait) st = artBg(b.portrait, 1);
      else if (b.art) st = artBg(b.art, 1);
      else if (b.portraitCard) { var ci = refInfo(b.portraitCard); st = ci.thumb.getAttribute('style'); }
      return { name: b.name || b.id, thumb: h('div', { class: 'thumb round', style: st || 'background:' + suitColor(b.suit, .3) }), kind: 'mod', boss: b, sub: b.id };
    }
    if (r.kind === 'base') {
      var e = r.boss;
      return { name: lang() === 'en' && e.en && e.en.name ? e.en.name : e.name, thumb: h('div', { class: 'thumb round', style: 'background-image:url("assets/retratos/' + e.id + '.png");background-size:cover' }), kind: 'base', boss: e, sub: e.id };
    }
    return { name: ref, thumb: h('div', { class: 'thumb round missing' }, '?'), kind: r.kind, boss: null, sub: r.kind === 'ext' ? t('de otro mod') : t('no existe') };
  }

  // ------------------------------------------------------------------ lista lateral con búsqueda, duplicar, borrar y reordenar
  function listPanel(o) {
    var search = U.textInput(o.search || '', function (v) { o.search = v; o.onSearch && o.onSearch(v); paint(); }, { placeholder: t('Buscar…') });
    search.type = 'search';
    var listEl = h('div', { class: 'rows', role: 'listbox' });
    var count = h('span', { class: 'count' });
    var wrap = h('aside', { class: 'listpanel panel' },
      h('div', { class: 'lp-head' }, h('h3', null, o.title), count),
      h('div', { class: 'lp-tools' }, h('div', { class: 'searchbox' }, icon('search', 14), search), o.addControl),
      listEl);
    var dragFrom = -1;
    function paint() {
      var all = o.list(), q = (o.search || '').trim().toLowerCase();
      U.clear(listEl);
      var shown = all.filter(function (it) { return !q || (o.searchText(it) || '').toLowerCase().indexOf(q) >= 0; });
      count.textContent = all.length + (q ? ' · ' + shown.length : '');
      if (!all.length) listEl.appendChild(h('div', { class: 'empty' }, o.empty || t('Aún no hay nada.')));
      else if (!shown.length) listEl.appendChild(h('div', { class: 'empty' }, t('Sin resultados.')));
      shown.forEach(function (it) {
        var idx = all.indexOf(it);
        var on = it.uid === o.selUid();
        var iss = App().S.warnings.filter(function (w) { return w.uid === it.uid; });
        var worst = iss.some(function (w) { return w.level === 'error'; }) ? 'error' : iss.some(function (w) { return w.level === 'warn'; }) ? 'warn' : '';
        var row = h('div', { class: 'row' + (on ? ' on' : ''), role: 'option', 'aria-selected': on, tabindex: 0, draggable: !q, dataset: { uid: it.uid },
          onclick: function () { o.onSelect(it.uid); },
          onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); o.onSelect(it.uid); } },
          ondragstart: function (e) { dragFrom = idx; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(idx)); } catch (x) { /* nada */ } row.classList.add('dragging'); },
          ondragend: function () { row.classList.remove('dragging'); },
          ondragover: function (e) { if (dragFrom >= 0) { e.preventDefault(); row.classList.add('over'); } },
          ondragleave: function () { row.classList.remove('over'); },
          ondrop: function (e) { e.preventDefault(); row.classList.remove('over'); if (dragFrom >= 0 && dragFrom !== idx) o.onMove(dragFrom, idx); dragFrom = -1; } },
          h('span', { class: 'grip', title: t('Arrastra para reordenar') }, icon('drag', 12)),
          o.thumb(it),
          h('div', { class: 'ri' }, h('b', null, o.label(it) || t('(sin nombre)')), h('small', null, o.sub(it))),
          o.badge ? o.badge(it) : null,
          worst ? h('span', { class: 'dot ' + worst, title: iss.length + ' ' + t('avisos') }) : null,
          h('div', { class: 'ra' },
            U.btn('', function (e) { e.stopPropagation(); if (idx > 0) o.onMove(idx, idx - 1); }, { icon: 'up', sm: true, title: t('Subir'), disabled: idx === 0 }),
            U.btn('', function (e) { e.stopPropagation(); if (idx < all.length - 1) o.onMove(idx, idx + 1); }, { icon: 'down', sm: true, title: t('Bajar'), disabled: idx === all.length - 1 }),
            U.btn('', function (e) { e.stopPropagation(); o.onDup(it); }, { icon: 'copy', sm: true, title: t('Duplicar') }),
            U.btn('', function (e) { e.stopPropagation(); o.onDel(it); }, { icon: 'trash', sm: true, title: t('Borrar'), kind: 'danger-ghost' })));
        listEl.appendChild(row);
      });
      var onRow = listEl.querySelector('.row.on');
      if (onRow && o.scroll !== false) { o.scroll = false; onRow.scrollIntoView({ block: 'nearest' }); }
    }
    wrap.refresh = paint;
    wrap.search = search;
    paint();
    return wrap;
  }

  // ------------------------------------------------------------------ selector de cartas
  /** opts: {title, multi, counts, selected:[refs], mod:true, base:true, filter(card,origin)->bool, onDone(refs)} */
  V.pickCards = function (opts) {
    var A = App(), P = A.S.proj, base = A.base;
    var sel = (opts.selected || []).slice();
    var st = { q: '', origin: opts.mod === false ? 'base' : (opts.base === false ? 'mod' : 'all'), suit: 0, rar: 0, type: '' };
    var cands = [];
    if (opts.mod !== false) P.cards.forEach(function (c) { if (!opts.filter || opts.filter(c, 'mod')) cands.push({ ref: c.id, card: c, origin: 'mod' }); });
    if (opts.base !== false) base.cards.forEach(function (c) { if (!opts.filter || opts.filter(c, 'base')) cands.push({ ref: c.id, card: c, origin: 'base' }); });
    var grid = h('div', { class: 'pick-grid' });
    var summary = h('div', { class: 'pick-sum' });
    var info = h('span', { class: 'count' });
    function countOf(ref) { return sel.filter(function (x) { return x === ref; }).length; }
    function add(ref) {
      if (!opts.multi) { api.close(); opts.onDone([ref]); return; }
      if (opts.counts) sel.push(ref);
      else { var i = sel.indexOf(ref); if (i >= 0) sel.splice(i, 1); else sel.push(ref); }
      paintGrid(true); paintSum();
    }
    function remove(ref) { var i = sel.lastIndexOf(ref); if (i >= 0) sel.splice(i, 1); paintGrid(true); paintSum(); }
    function paintGrid(keepScroll) {
      var q = st.q.trim().toLowerCase();
      var list = cands.filter(function (c) {
        if (st.origin !== 'all' && c.origin !== st.origin) return false;
        if (st.suit && c.card.suit !== st.suit) return false;
        if (st.rar && c.card.rarity !== st.rar) return false;
        if (st.type && c.card.type !== st.type) return false;
        if (q) {
          var nm = ((lang() === 'en' && c.card.en && c.card.en.name) ? c.card.en.name + ' ' : '') + (c.card.name || '') + ' ' + c.card.id;
          if (nm.toLowerCase().indexOf(q) < 0) return false;
        }
        return true;
      });
      var top = grid.scrollTop;
      U.clear(grid);
      info.textContent = list.length + ' / ' + cands.length;
      if (!list.length) grid.appendChild(h('div', { class: 'empty' }, cands.length ? t('Sin resultados.') : t('No hay cartas disponibles.')));
      list.forEach(function (c) {
        var inf = refInfo(c.ref);
        var n = countOf(c.ref);
        var on = n > 0;
        var tile = h('button', { type: 'button', class: 'tile' + (on ? ' on' : '') + (c.origin === 'base' ? ' base' : ''), title: c.card.id, onclick: function (e) { if (e.shiftKey && opts.counts) remove(c.ref); else add(c.ref); }, oncontextmenu: function (e) { if (opts.counts) { e.preventDefault(); remove(c.ref); } } },
          h('div', { class: 'tile-art' }, inf.thumb, h('span', { class: 'tile-cost' }, String(c.card.cost)), on ? h('span', { class: 'tile-n' }, opts.counts ? '×' + n : '✓') : null),
          h('div', { class: 'tile-name' }, suitImg(c.card.suit, 14), h('span', null, inf.name)),
          h('small', { style: 'color:' + rarColor(c.card.rarity) }, rarName(c.card.rarity) + ' · ' + typeName(c.card.type) + (c.origin === 'mod' ? ' · ' + t('Mod') : '')));
        grid.appendChild(tile);
      });
      if (keepScroll) grid.scrollTop = top;
    }
    function paintSum() {
      U.clear(summary);
      if (!opts.multi) return;
      var seen = {}, order = [];
      sel.forEach(function (r) { if (!seen[r]) { seen[r] = 0; order.push(r); } seen[r]++; });
      summary.appendChild(h('b', null, t('Seleccionadas: {0}', sel.length)));
      order.forEach(function (r) {
        var inf = refInfo(r);
        summary.appendChild(h('span', { class: 'mini-chip' }, inf.name + (opts.counts ? ' ×' + seen[r] : ''),
          h('button', { type: 'button', class: 'x', 'aria-label': t('Quitar'), onclick: function () { remove(r); } }, icon('x', 10))));
      });
      if (sel.length) summary.appendChild(U.btn(t('Vaciar'), function () { sel = []; paintGrid(true); paintSum(); }, { sm: true, kind: 'ghost' }));
    }
    var search = U.textInput('', function (v) { st.q = v; paintGrid(); }, { placeholder: t('Buscar por nombre o id…') });
    search.type = 'search';
    var originOpts = [{ v: 'all', l: t('Todas') }];
    if (opts.mod !== false) originOpts.push({ v: 'mod', l: t('Este mod') });
    if (opts.base !== false) originOpts.push({ v: 'base', l: t('Juego base') });
    var suitChips = U.chips([{ v: 0, l: t('Todos') }].concat([1, 2, 3, 4].map(function (n) { return { v: n, l: suitName(n), icon: suitImg(n, 14), color: suitColor(n) }; })), 0, function (v) { st.suit = v; paintGrid(); }, { cls: 'small' });
    var rarChips = U.chips([{ v: 0, l: t('Todas') }].concat([1, 2, 3, 4].map(function (n) { return { v: n, l: rarName(n), color: rarColor(n) }; })), 0, function (v) { st.rar = v; paintGrid(); }, { cls: 'small' });
    var typeSel = U.select([{ v: '', l: t('Todos los tipos') }].concat(VM.TYPES.map(function (x) { return { v: x, l: typeName(x) }; })), '', function (v) { st.type = v; paintGrid(); });
    var body = h('div', { class: 'picker' },
      h('div', { class: 'pick-filters' },
        h('div', { class: 'searchbox' }, icon('search', 14), search),
        originOpts.length > 2 ? U.chips(originOpts, st.origin, function (v) { st.origin = v; paintGrid(); }, { cls: 'small' }) : null,
        suitChips, rarChips, typeSel, info),
      grid, summary,
      opts.counts ? h('p', { class: 'hint' }, t('Clic: añadir una copia. Clic derecho o Mayús+clic: quitar una.')) : null);
    var api = U.modal({ title: opts.title || t('Elegir cartas'), body: body, wide: true, cls: 'picker-modal',
      buttons: opts.multi ? [{ label: t('Cancelar'), kind: 'ghost' }, { label: t('Aceptar'), kind: 'primary', onClick: function () { opts.onDone(sel.slice()); } }] : [{ label: t('Cancelar'), kind: 'ghost' }] });
    paintGrid(); paintSum();
    setTimeout(function () { search.focus(); }, 40);
    return api;
  };

  /** Selector de rivales (jefes del mod y del juego base). opts: {title, multi, kinds:[...], selected, onDone} */
  V.pickBosses = function (opts) {
    var A = App(), P = A.S.proj, base = A.base;
    var sel = (opts.selected || []).slice();
    var st = { q: '', act: 0, kind: opts.kinds && opts.kinds.length === 1 ? opts.kinds[0] : '', origin: 'all' };
    var cands = [];
    P.bosses.forEach(function (b) { cands.push({ ref: b.id, b: b, origin: 'mod' }); });
    base.enemies.forEach(function (b) { cands.push({ ref: b.id, b: b, origin: 'base' }); });
    var grid = h('div', { class: 'pick-grid' }), info = h('span', { class: 'count' });
    var kindName = { duel: t('Duelo'), elite: t('Élite'), boss: t('Jefe') };
    function paint() {
      var q = st.q.trim().toLowerCase();
      var list = cands.filter(function (c) {
        if (opts.kinds && opts.kinds.indexOf(c.b.kind) < 0) return false;
        if (st.kind && c.b.kind !== st.kind) return false;
        if (st.act && c.b.act !== st.act) return false;
        if (st.origin !== 'all' && c.origin !== st.origin) return false;
        if (q && ((c.b.name || '') + ' ' + c.b.id).toLowerCase().indexOf(q) < 0) return false;
        return true;
      });
      U.clear(grid);
      info.textContent = String(list.length);
      if (!list.length) grid.appendChild(h('div', { class: 'empty' }, t('No hay rivales con esos filtros.')));
      list.forEach(function (c) {
        var inf = bossInfo(c.ref);
        var n = sel.filter(function (x) { return x === c.ref; }).length;
        grid.appendChild(h('button', { type: 'button', class: 'tile boss' + (n ? ' on' : ''), onclick: function () {
          if (!opts.multi) { api.close(); opts.onDone([c.ref]); return; }
          sel.push(c.ref); paint(); paintSum();
        }, oncontextmenu: function (e) { e.preventDefault(); var i = sel.lastIndexOf(c.ref); if (i >= 0) { sel.splice(i, 1); paint(); paintSum(); } } },
          h('div', { class: 'tile-art' }, inf.thumb, n ? h('span', { class: 'tile-n' }, '×' + n) : null),
          h('div', { class: 'tile-name' }, suitImg(c.b.suit, 14), h('span', null, inf.name)),
          h('small', null, kindName[c.b.kind] + ' · ' + t('Acto') + ' ' + c.b.act + ' · ' + c.b.hp + ' ' + t('vida') + (c.origin === 'mod' ? ' · ' + t('Mod') : ''))));
      });
    }
    var summary = h('div', { class: 'pick-sum' });
    function paintSum() {
      U.clear(summary);
      if (!opts.multi) return;
      summary.appendChild(h('b', null, t('Seleccionados: {0}', sel.length)));
      sel.forEach(function (r, i) {
        summary.appendChild(h('span', { class: 'mini-chip' }, bossInfo(r).name, h('button', { type: 'button', class: 'x', 'aria-label': t('Quitar'), onclick: function () { sel.splice(i, 1); paint(); paintSum(); } }, icon('x', 10))));
      });
    }
    var search = U.textInput('', function (v) { st.q = v; paint(); }, { placeholder: t('Buscar rival…') });
    search.type = 'search';
    var kindOpts = [{ v: '', l: t('Todos') }].concat(VM.KINDS.filter(function (k) { return !opts.kinds || opts.kinds.indexOf(k) >= 0; }).map(function (k) { return { v: k, l: kindName[k] }; }));
    var body = h('div', { class: 'picker' },
      h('div', { class: 'pick-filters' }, h('div', { class: 'searchbox' }, icon('search', 14), search),
        kindOpts.length > 2 ? U.chips(kindOpts, st.kind, function (v) { st.kind = v; paint(); }, { cls: 'small' }) : null,
        U.chips([{ v: 0, l: t('Todos los actos') }, { v: 1, l: t('Acto') + ' 1' }, { v: 2, l: t('Acto') + ' 2' }, { v: 3, l: t('Acto') + ' 3' }], 0, function (v) { st.act = v; paint(); }, { cls: 'small' }),
        U.chips([{ v: 'all', l: t('Todos') }, { v: 'mod', l: t('Este mod') }, { v: 'base', l: t('Juego base') }], 'all', function (v) { st.origin = v; paint(); }, { cls: 'small' }), info),
      grid, summary,
      opts.multi ? h('p', { class: 'hint' }, t('Clic: añadir. Clic derecho: quitar uno.')) : null);
    var api = U.modal({ title: opts.title || t('Elegir rivales'), body: body, wide: true, cls: 'picker-modal',
      buttons: opts.multi ? [{ label: t('Cancelar'), kind: 'ghost' }, { label: t('Aceptar'), kind: 'primary', onClick: function () { opts.onDone(sel.slice()); } }] : [{ label: t('Cancelar'), kind: 'ghost' }] });
    paint(); paintSum();
    return api;
  };

  /** Mazo editable: lista agrupada con contadores. owner[key] es un array de referencias. */
  V.deckEditor = function (owner, key, o) {
    o = o || {};
    var box = h('div', { class: 'deck' });
    function paint() {
      U.clear(box);
      var arr = owner[key], seen = {}, order = [];
      arr.forEach(function (r) { if (!seen[r]) { seen[r] = 0; order.push(r); } seen[r]++; });
      box.appendChild(h('div', { class: 'deck-head' }, h('b', null, t('{0} cartas', arr.length)), h('span', { class: 'spacer' }),
        U.btn(t('Añadir cartas…'), function () {
          V.pickCards({ title: o.title || t('Añadir al mazo'), multi: true, counts: true, selected: arr, onDone: function (refs) { owner[key] = refs; App().touch(); paint(); if (o.onChange) o.onChange(); } });
        }, { sm: true, icon: 'plus', kind: 'primary' }),
        o.presets && o.presets.length ? U.select([{ v: '', l: t('Cargar mazo base…') }].concat(o.presets.map(function (p) { return { v: p.id, l: p.name + ' (' + p.cards.length + ')' }; })), '', function (v) {
          var p = o.presets.filter(function (x) { return x.id === v; })[0];
          if (p) { owner[key] = p.cards.slice(); App().touch(); paint(); if (o.onChange) o.onChange(); }
        }, 'sm') : null,
        arr.length ? U.btn('', function () { owner[key] = []; App().touch(); paint(); if (o.onChange) o.onChange(); }, { sm: true, icon: 'trash', kind: 'danger-ghost', title: t('Vaciar mazo') }) : null));
      if (!arr.length) box.appendChild(h('div', { class: 'empty small' }, t('Mazo vacío.')));
      var list = h('div', { class: 'deck-list' });
      order.forEach(function (r) {
        var inf = refInfo(r);
        list.appendChild(h('div', { class: 'deck-row' + (inf.kind === 'missing' ? ' bad' : '') }, inf.thumb,
          h('div', { class: 'ri' }, h('b', null, inf.name), h('small', null, inf.sub + (inf.card ? ' · ' + t('coste') + ' ' + inf.card.cost : ''))),
          h('div', { class: 'cnt' },
            U.btn('', function () { var i = arr.lastIndexOf(r); arr.splice(i, 1); App().touch(); paint(); if (o.onChange) o.onChange(); }, { icon: 'minus', sm: true }),
            h('span', { class: 'n' }, '×' + seen[r]),
            U.btn('', function () { arr.push(r); App().touch(); paint(); if (o.onChange) o.onChange(); }, { icon: 'plus', sm: true }))));
      });
      box.appendChild(list);
    }
    paint();
    box.refresh = paint;
    return box;
  };

  /** Lista de referencias sin repetir (recompensas, contenido de sobres...). */
  V.refList = function (owner, key, o) {
    var box = h('div', { class: 'reflist' });
    function paint() {
      U.clear(box);
      var arr = owner[key] || [];
      box.appendChild(h('div', { class: 'deck-head' }, h('b', null, t('{0} cartas', arr.length)), h('span', { class: 'spacer' }),
        U.btn(t('Elegir cartas…'), function () {
          V.pickCards({ title: o.title || t('Elegir cartas'), multi: true, counts: false, selected: arr, filter: o.filter, onDone: function (refs) { owner[key] = refs; App().touch(); paint(); if (o.onChange) o.onChange(); } });
        }, { sm: true, icon: 'plus', kind: 'primary' })));
      var list = h('div', { class: 'chips-wrap' });
      arr.forEach(function (r, i) {
        var inf = refInfo(r);
        list.appendChild(h('span', { class: 'ref-chip' + (inf.kind === 'missing' ? ' bad' : '') }, inf.thumb, h('span', null, inf.name),
          h('button', { type: 'button', class: 'x', 'aria-label': t('Quitar'), onclick: function () { arr.splice(i, 1); App().touch(); paint(); if (o.onChange) o.onChange(); } }, icon('x', 10))));
      });
      if (!arr.length) list.appendChild(h('span', { class: 'hint' }, o.emptyText || t('Ninguna.')));
      box.appendChild(list);
    }
    paint();
    return box;
  };

  /** Botón + chip para una sola referencia a carta. */
  V.singleRef = function (owner, key, o) {
    o = o || {};
    var box = h('div', { class: 'single-ref' });
    function paint() {
      U.clear(box);
      var ref = owner[key];
      if (ref) {
        var inf = refInfo(ref);
        box.appendChild(h('span', { class: 'ref-chip' + (inf.kind === 'missing' ? ' bad' : '') }, inf.thumb, h('span', null, inf.name), h('small', null, inf.sub),
          h('button', { type: 'button', class: 'x', 'aria-label': t('Quitar'), onclick: function () { owner[key] = ''; App().touch(); paint(); if (o.onChange) o.onChange(); } }, icon('x', 10))));
      }
      box.appendChild(U.btn(ref ? t('Cambiar') : (o.label || t('Elegir carta…')), function () {
        V.pickCards({ title: o.title || t('Elegir carta'), multi: false, filter: o.filter, onDone: function (refs) { owner[key] = refs[0]; App().touch(); paint(); if (o.onChange) o.onChange(); } });
      }, { sm: true, icon: 'search' }));
    }
    paint();
    return box;
  };

  // ------------------------------------------------------------------ encuadre de ilustraciones
  function pickFile(accept, cb) {
    var inp = h('input', { type: 'file', accept: accept || 'image/*', style: 'display:none' });
    inp.addEventListener('change', function () { if (inp.files && inp.files[0]) cb(inp.files[0]); inp.remove(); });
    document.body.appendChild(inp); inp.click();
  }
  V.pickFile = pickFile;
  function loadFile(file) {
    if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)) { U.toast(t('Ese archivo no es una imagen.'), 'warn'); return Promise.reject(new Error('no-image')); }
    return U.Img.add(file, file.name).catch(function () { U.toast(t('No he podido leer esa imagen.'), 'error'); throw new Error('bad'); });
  }
  V.loadFile = loadFile;

  var CHECKER = { pack: 1, frame: 1, textbox: 1, gem: 1, portrait: 1, boss: 1, icon: 1 };
  var ROUND = { boss: 1, icon: 1, portrait: 1 };

  /** Ventana de encuadre. art: objeto Art (se modifica una copia); specName: card|full|pack|boss|icon. */
  V.openCropper = function (art, specName, onApply, label) {
    var spec = VM.ART_SPECS[specName];
    var draft = VM.clone(art);
    var im = App().getImg(draft);
    if (!im) return;
    var maxW = Math.min(window.innerWidth - 80, 540), maxH = Math.min(window.innerHeight - 330, 520);
    var asp = spec.w / spec.h;
    var sw = Math.min(maxW, maxH * asp), sh = sw / asp;
    var stage = h('canvas', { class: 'cropper-stage' + (CHECKER[specName] ? ' checker' : ''), width: Math.round(sw), height: Math.round(sh), style: 'width:' + Math.round(sw) + 'px;height:' + Math.round(sh) + 'px', tabindex: 0, 'aria-label': t('Zona de encuadre: arrastra para mover') });
    var info = h('div', { class: 'crop-info' });
    var zoom = U.slider(draft.z, 1, 6, 0.01, function (v) { draft.z = v; clampPos(); paint(); });
    var pixOn = U.toggle(t('Pixelar al exportar'), draft.pix > 0, function (v) { draft.pix = v ? (draft.pix || defaultPix()) : 0; pixRange.disabled = !v; paint(); });
    function defaultPix() { return specName === 'full' ? 96 : specName === 'boss' || specName === 'icon' || specName === 'portrait' || specName === 'gem' ? 64 : specName === 'pack' ? 128 : 128; }
    var pixRange = U.slider(draft.pix || defaultPix(), 24, 256, 1, function (v) { draft.pix = v; paint(); });
    pixRange.disabled = !(draft.pix > 0);
    var pixLbl = h('span', { class: 'hint' });
    var grid = true;
    function clampPos() {
      var r = VR.cropRect(im.w, im.h, asp, draft);
      draft.cx = (r.sx + r.sw / 2) / im.w; draft.cy = (r.sy + r.sh / 2) / im.h;
    }
    function paint() {
      var ctx = stage.getContext('2d');
      ctx.clearRect(0, 0, stage.width, stage.height);
      var r = VR.cropRect(im.w, im.h, asp, draft);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      if (draft.pix > 0) {
        var c = VR.bakeArt(im, draft, { w: stage.width, h: stage.height });
        ctx.drawImage(c, 0, 0);
      } else ctx.drawImage(im.el, r.sx, r.sy, r.sw, r.sh, 0, 0, stage.width, stage.height);
      if (specName === 'portrait' || specName === 'boss') {
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, stage.width, stage.height); ctx.arc(stage.width / 2, stage.height / 2, stage.width / 2 - 1, 0, Math.PI * 2, true); ctx.clip('evenodd');
        ctx.fillStyle = 'rgba(5,2,10,.7)'; ctx.fillRect(0, 0, stage.width, stage.height); ctx.restore();
        ctx.strokeStyle = 'rgba(255,199,107,.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(stage.width / 2, stage.height / 2, stage.width / 2 - 1, 0, Math.PI * 2); ctx.stroke();
      }
      if (grid) {
        ctx.strokeStyle = 'rgba(255,255,255,.28)'; ctx.lineWidth = 1; ctx.beginPath();
        for (var i = 1; i < 3; i++) { ctx.moveTo(stage.width * i / 3 + .5, 0); ctx.lineTo(stage.width * i / 3 + .5, stage.height); ctx.moveTo(0, stage.height * i / 3 + .5); ctx.lineTo(stage.width, stage.height * i / 3 + .5); }
        ctx.stroke();
      }
      var low = r.sw < spec.w * .8 || r.sh < spec.h * .8;
      U.clear(info);
      info.appendChild(h('span', null, t('Salida: {0}×{1} px ({2})', spec.w, spec.h, spec.label)));
      info.appendChild(h('span', null, t('Origen: {0}×{1} px · zona usada: {2}×{3}', im.w, im.h, Math.round(r.sw), Math.round(r.sh))));
      if (low) info.appendChild(h('span', { class: 'warn-text' }, t('La zona elegida es pequeña: se verá borrosa. Usa una imagen mayor o menos zoom.')));
      pixLbl.textContent = draft.pix > 0 ? t('{0} px de ancho antes de ampliar', draft.pix) : '';
      zoom.value = draft.z;
    }
    // arrastre y zoom
    var pts = {}, last = null, pinch = 0;
    function perPx() { var r = VR.cropRect(im.w, im.h, asp, draft); return r.sw / stage.clientWidth; }
    stage.addEventListener('pointerdown', function (e) { stage.setPointerCapture(e.pointerId); pts[e.pointerId] = { x: e.clientX, y: e.clientY }; last = { x: e.clientX, y: e.clientY }; stage.classList.add('grab'); });
    stage.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId]) return;
      var ids = Object.keys(pts);
      if (ids.length === 2) {
        pts[e.pointerId] = { x: e.clientX, y: e.clientY };
        var a = pts[ids[0]], b = pts[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) { draft.z = Math.max(1, Math.min(8, draft.z * d / pinch)); clampPos(); paint(); }
        pinch = d; return;
      }
      var k = perPx();
      draft.cx -= (e.clientX - last.x) * k / im.w; draft.cy -= (e.clientY - last.y) * k / im.h;
      last = { x: e.clientX, y: e.clientY };
      clampPos(); paint();
    });
    function up(e) { delete pts[e.pointerId]; pinch = 0; last = null; stage.classList.remove('grab'); }
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', function (e) { e.preventDefault(); draft.z = Math.max(1, Math.min(8, draft.z * Math.exp(-e.deltaY * 0.0015))); clampPos(); paint(); }, { passive: false });
    stage.addEventListener('keydown', function (e) {
      var k = perPx() * 10, m = { ArrowLeft: [k, 0], ArrowRight: [-k, 0], ArrowUp: [0, k], ArrowDown: [0, -k] }[e.key];
      if (m) { e.preventDefault(); draft.cx -= m[0] / im.w; draft.cy -= m[1] / im.h; clampPos(); paint(); }
      else if (e.key === '+' || e.key === '=') { draft.z = Math.min(8, draft.z * 1.1); clampPos(); paint(); }
      else if (e.key === '-') { draft.z = Math.max(1, draft.z / 1.1); clampPos(); paint(); }
    });
    var body = h('div', { class: 'cropper' },
      h('p', { class: 'hint' }, label ? label + ' · ' : '', t('Arrastra para mover, rueda o deslizador para el zoom.')),
      h('div', { class: 'stage-wrap' }, stage),
      h('div', { class: 'crop-ctl' },
        h('label', { class: 'field' }, h('span', { class: 'lbl' }, t('Zoom')), zoom),
        U.btn(t('Restablecer'), function () { draft.cx = .5; draft.cy = .5; draft.z = 1; paint(); }, { sm: true, icon: 'refresh', kind: 'ghost' }),
        U.toggle(t('Rejilla'), true, function (v) { grid = v; paint(); }),
        U.btn(t('Otra imagen…'), function () {
          pickFile('image/*', function (f) { loadFile(f).then(function (id) { draft.img = id; im = App().getImg(draft); draft.cx = .5; draft.cy = .5; draft.z = 1; paint(); }).catch(function () { /* aviso ya mostrado */ }); });
        }, { sm: true, icon: 'upload', kind: 'ghost' })),
      h('div', { class: 'crop-pix' }, pixOn, pixRange, pixLbl),
      info);
    var m = U.modal({ title: t('Encuadrar ilustración'), body: body, cls: 'cropper-modal',
      buttons: [{ label: t('Cancelar'), kind: 'ghost' }, { label: t('Aplicar'), kind: 'primary', onClick: function () { onApply(draft); } }] });
    paint();
    return m;
  };

  // ---- estudio de dibujo: guías por tipo de pieza
  function guidesFor(specName) {
    var spec = VM.ART_SPECS[specName], k = spec.w / VR.W;
    function box(ctx, r, col, label) { ctx.strokeStyle = col; ctx.strokeRect(r[0] * k, r[1] * k, r[2] * k, r[3] * k); ctx.fillStyle = col; ctx.fillText(label, r[0] * k + 4 / 1, r[1] * k + 14); }
    if (specName === 'frame') return function (ctx) {
      ctx.setLineDash([]);
      box(ctx, VR.GEO.art, 'rgba(102,199,255,.95)', t('Ilustración (transparente)'));
      box(ctx, VR.GEO.textBox, 'rgba(122,235,128,.95)', t('Texto (transparente)'));
      box(ctx, [16, 14, 268, 34], 'rgba(255,199,107,.9)', t('Nombre'));
      ctx.strokeStyle = 'rgba(255,199,107,.9)'; [[36, 32, 31], [38, VR.H - 36, 31], [VR.W - 38, VR.H - 36, 31]].forEach(function (c) { ctx.beginPath(); ctx.arc(c[0] * k, c[1] * k, c[2] * k, 0, Math.PI * 2); ctx.stroke(); });
      ctx.fillStyle = 'rgba(255,199,107,.95)'; ctx.fillText(t('Coste'), 8 * k, 66 * k); ctx.fillText(t('Ataque'), 8 * k, (VR.H - 2) * k); ctx.fillText(t('Vida'), (VR.W - 50) * k, (VR.H - 2) * k);
    };
    if (specName === 'textbox') return function (ctx) {
      ctx.strokeStyle = 'rgba(122,235,128,.9)'; ctx.strokeRect(spec.w * .06, spec.h * .1, spec.w * .88, spec.h * .8); ctx.fillStyle = 'rgba(122,235,128,.95)'; ctx.fillText(t('Zona del texto'), spec.w * .06 + 4, spec.h * .1 + 14);
    };
    if (specName === 'gem') return function (ctx) {
      ctx.strokeStyle = 'rgba(255,199,107,.85)'; ctx.beginPath(); ctx.arc(spec.w / 2, spec.h / 2, spec.w * .2, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(spec.w / 2, 0); ctx.lineTo(spec.w / 2, spec.h); ctx.moveTo(0, spec.h / 2); ctx.lineTo(spec.w, spec.h / 2); ctx.stroke(); ctx.fillStyle = 'rgba(255,199,107,.95)'; ctx.fillText(t('Aquí va el número'), spec.w * .3, spec.h * .5 + spec.w * .27);
    };
    if (specName === 'card') return function (ctx) {
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); [1, 2].forEach(function (i) { ctx.moveTo(spec.w * i / 3, 0); ctx.lineTo(spec.w * i / 3, spec.h); ctx.moveTo(0, spec.h * i / 3); ctx.lineTo(spec.w, spec.h * i / 3); }); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,199,107,.6)'; ctx.strokeRect(0, spec.h * .75, spec.w, spec.h * .25); ctx.fillStyle = 'rgba(255,199,107,.85)'; ctx.fillText(t('Se oscurece un poco abajo en la carta'), 6, spec.h * .75 + 14);
    };
    return null;
  }
  V.openStudio = function (owner, key, specName, o, done) {
    o = o || {};
    var A = App(), spec = VM.ART_SPECS[specName], art = owner[key];
    var guides = guidesFor(specName);
    var load = art && art.doc ? U.Docs.load(art.doc) : Promise.resolve(null);
    load.then(function (doc) {
      var baseCanvas = null;
      if (!doc && art && A.getImg(art)) baseCanvas = VR.bakeArt(A.getImg(art), art, spec);
      if (!doc && !baseCanvas && o.baseCanvas) baseCanvas = o.baseCanvas();
      root.Studio.open({
        title: (o.label || t('Dibujo')) + ' · ' + spec.label, w: spec.w, h: spec.h, doc: doc, baseCanvas: baseCanvas, base: A.base, guides: guides, guidesOn: specName !== 'card', mask: (specName === 'portrait' || specName === 'boss') ? 'circle' : '',
        fileName: o.fileName || 'dibujo', saveLabel: o.saveLabel,
        onSave: function (flat, docProvider) {
          return U.Img.addCanvas(flat, 'dibujo.png').then(function (id) {
            var docId = U.Docs.newId();
            return docProvider().then(function (d) { return U.Docs.save(docId, d); }).then(function () {
              owner[key] = { img: id, cx: .5, cy: .5, z: 1, pix: 0, doc: docId };
              A.touch(); if (done) done(); return true;
            });
          });
        }
      });
    });
  };

  /** Hueco de ilustración: miniatura + subir/encuadrar/quitar. owner[key] es un Art o null. */
  V.artSlot = function (owner, key, specName, o) {
    o = o || {};
    var spec = VM.ART_SPECS[specName];
    var box = h('div', { class: 'artslot' });
    var aspect = spec.w / spec.h;
    function setImage(file) {
      V.loadFile(file).then(function (id) {
        owner[key] = { img: id, cx: .5, cy: .5, z: 1, pix: 0 };
        App().touch(); paint(); if (o.onChange) o.onChange();
        V.openCropper(owner[key], specName, function (a) { owner[key] = a; App().touch(); paint(); if (o.onChange) o.onChange(); }, o.label);
      }).catch(function () { /* aviso ya mostrado */ });
    }
    function paint() {
      U.clear(box);
      var a = owner[key];
      var im = a && App().getImg(a);
      var thumb = h('div', { class: 'art-thumb' + (CHECKER[specName] ? ' checker' : '') + (ROUND[specName] ? ' round' : ''), style: 'aspect-ratio:' + spec.w + '/' + spec.h + ';max-width:' + (aspect < 1 ? 130 : aspect > 1.9 ? 260 : 200) + 'px;' + (im ? artBg(a, aspect) : ''), tabindex: 0, role: 'button', 'aria-label': im ? t('Encuadrar') : t('Subir imagen'),
        onclick: function () { if (im) V.openCropper(a, specName, function (n) { owner[key] = n; App().touch(); paint(); if (o.onChange) o.onChange(); }, o.label); else pickFile('image/*', setImage); },
        onkeydown: function (e) { if (e.key === 'Enter') thumb.click(); },
        ondragover: function (e) { e.preventDefault(); thumb.classList.add('drop'); }, ondragleave: function () { thumb.classList.remove('drop'); },
        ondrop: function (e) { e.preventDefault(); e.stopPropagation(); thumb.classList.remove('drop'); var f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) setImage(f); } },
        im ? null : h('div', { class: 'drop-hint' }, icon('upload', 22), h('span', null, t('Suelta una imagen o haz clic')), h('small', null, spec.label + ' · ' + spec.w + '×' + spec.h)));
      box.appendChild(thumb);
      box.appendChild(h('div', { class: 'art-actions' },
        h('b', null, o.label || ''),
        im ? h('small', null, im.w + '×' + im.h + (a.pix > 0 ? ' · ' + t('pixelado') : '')) : (a ? h('small', { class: 'warn-text' }, t('Imagen perdida: súbela de nuevo.')) : h('small', null, o.hint || '')),
        h('div', { class: 'btn-row' },
          U.btn(im || a ? t('Cambiar') : t('Subir imagen'), function () { pickFile('image/*', setImage); }, { sm: true, icon: 'upload' }),
          im ? U.btn(t('Encuadrar'), function () { V.openCropper(a, specName, function (n) { owner[key] = n; App().touch(); paint(); if (o.onChange) o.onChange(); }, o.label); }, { sm: true, icon: 'crop', kind: 'primary' }) : null,
          U.btn(t('Dibujar'), function () { V.openStudio(owner, key, specName, o, function () { paint(); if (o.onChange) o.onChange(); }); }, { sm: true, icon: 'pencil', kind: im ? '' : 'gold', title: t('Abrir el estudio de dibujo') }),
          a ? U.btn('', function () { owner[key] = null; App().touch(); paint(); if (o.onChange) o.onChange(); }, { sm: true, icon: 'trash', kind: 'danger-ghost', title: t('Quitar') }) : null,
          o.extra ? (typeof o.extra === 'function' ? o.extra(paint) : o.extra) : null)));
    }
    paint();
    return box;
  };

  V.guidesFor = guidesFor;
  V.h = { artBg: artBg, refInfo: refInfo, bossInfo: bossInfo, suitName: suitName, rarName: rarName, suitColor: suitColor, rarColor: rarColor, suitImg: suitImg, typeName: typeName, kwName: kwName, kwText: kwText,
    fxLabel: fxLabel, spellLabel: spellLabel, targetLabel: targetLabel, listPanel: listPanel, cssColor: cssColor, TARGET_LABEL: TARGET_LABEL };
  V.listPanel = listPanel;
})(typeof self !== 'undefined' ? self : this);
