/* Vesperal · Taller de mods — runs: actos con arrastrar y soltar (rivales, élites, jefe) y vista previa del mapa. */
(function (root) {
  'use strict';
  var U = root.UI, h = U.h, t = U.t, icon = U.icon, VM = root.VM;
  var V = root.Views;
  var App = function () { return root.App; };
  function lang() { return U.getLang(); }

  // ------------------------------------------------------------------ arrastrar y soltar con punteros (ratón, táctil y lápiz)
  var DND = { ghost: null, over: null, state: null };
  /** Hace `el` arrastrable. En táctil solo se arrastra desde el asa (.grip), para no bloquear el desplazamiento. */
  function dragSource(el, getPayload, makeGhost) {
    el.addEventListener('pointerdown', function (e) {
      if (e.button) return;
      if (e.target.closest('button:not(.grip), input, select, a')) return;
      if (e.pointerType === 'touch' && !e.target.closest('.grip')) return;
      var sx = e.clientX, sy = e.clientY, started = false, id = e.pointerId;
      function move(ev) {
        if (ev.pointerId !== id) return;
        if (!started) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return; started = true; begin(ev); }
        ev.preventDefault(); track(ev);
      }
      function up(ev) {
        if (ev.pointerId !== id) return;
        cleanup();
        if (started) finish(ev);
      }
      function cleanup() { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); }
      function begin(ev) {
        var g = makeGhost ? makeGhost() : el.cloneNode(true);
        g.classList.add('dnd-ghost'); document.body.appendChild(g);
        DND.ghost = g; DND.state = { payload: getPayload(), src: el };
        el.classList.add('dragging'); document.body.classList.add('dnd-active');
      }
      var lastEv = null, raf = 0;
      function autoscroll() {
        raf = 0; if (!DND.ghost || !lastEv) return;
        var y = lastEv.clientY, vh = window.innerHeight, edge = 70, dy = 0;
        if (y < edge) dy = -Math.max(6, Math.ceil((edge - y) / 2.5)); else if (y > vh - edge) dy = Math.max(6, Math.ceil((y - (vh - edge)) / 2.5));
        if (dy) { window.scrollBy(0, dy); track(lastEv, true); raf = requestAnimationFrame(autoscroll); }
      }
      function track(ev, fromLoop) {
        var g = DND.ghost; if (!g) return;
        lastEv = ev; if (!fromLoop && !raf) raf = requestAnimationFrame(autoscroll);
        g.style.left = ev.clientX + 'px'; g.style.top = ev.clientY + 'px';
        var under = document.elementFromPoint(ev.clientX, ev.clientY);
        var z = under && under.closest ? under.closest('.dzone') : null;
        if (z && z._dz && !z._dz.accept(DND.state.payload)) z = null;
        if (DND.over && DND.over !== z) clearMarks(DND.over);
        DND.over = z;
        if (z) { z.classList.add('over'); markIndex(z, ev); }
      }
      function finish(ev) {
        var z = DND.over, st = DND.state; lastEv = null; if (raf) { cancelAnimationFrame(raf); raf = 0; }
        if (DND.ghost) DND.ghost.remove();
        if (st) st.src.classList.remove('dragging');
        document.body.classList.remove('dnd-active');
        if (z) { var idx = indexAt(z, ev); clearMarks(z); DND.over = null; z._dz.drop(st.payload, idx); }
        DND.ghost = null; DND.state = null;
      }
      window.addEventListener('pointermove', move, { passive: false }); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
    });
  }
  function dropZone(el, o) { el.classList.add('dzone'); el._dz = o; }
  function chipsOf(z) { return Array.prototype.slice.call(z.children).filter(function (c) { return c.classList.contains('dchip'); }); }
  function indexAt(z, ev) {
    var kids = chipsOf(z);
    for (var i = 0; i < kids.length; i++) {
      var r = kids[i].getBoundingClientRect();
      if (ev.clientY < r.top) return i;
      if (ev.clientY <= r.bottom && ev.clientX < r.left + r.width / 2) return i;
    }
    return kids.length;
  }
  function clearMarks(z) { z.classList.remove('over'); chipsOf(z).forEach(function (c) { c.classList.remove('ins'); }); z.classList.remove('ins-end'); }
  function markIndex(z, ev) {
    var kids = chipsOf(z), i = indexAt(z, ev);
    kids.forEach(function (c, k) { c.classList.toggle('ins', k === i); });
    z.classList.toggle('ins-end', i >= kids.length && kids.length > 0);
  }

  // ------------------------------------------------------------------ piezas de interfaz de rivales
  function bossData(ref) {
    var inf = V.h.bossInfo(ref);
    var b = inf.boss;
    return { inf: inf, kind: b ? b.kind : 'duel', act: b ? b.act : 0, hp: b ? b.hp : 0, name: inf.name, mod: inf.kind === 'mod', b: b, missing: inf.kind === 'missing' || inf.kind === 'ext' };
  }
  function ringClass(kind) { return 'ring-' + (kind || 'duel'); }
  function ghostFor(ref) {
    var d = bossData(ref);
    return h('div', { class: 'dchip ghost-chip' }, h('div', { class: 'rpic ' + ringClass(d.kind) }, d.inf.thumb), h('span', null, d.name));
  }

  V.runs = function () {
    var A = App(), S = A.S, P = S.proj, base = A.base;
    var map = h('div', { class: 'rmap' });
    var curRun = null;

    // ---------------- vista previa del mapa
    function paintMap() {
      var r = curRun; U.clear(map); if (!r) return;
      var relicIcons = r.relics.slice(0, 8).map(function (id) { return h('img', { src: 'assets/reliquias/' + id + '.png', width: 22, height: 22, alt: '', title: id }); });
      map.appendChild(h('div', { class: 'rstart' }, h('b', null, t('Inicio')), h('small', null, t('Vida {0} · Fichas {1} · Mazo {2}', r.hp, r.fichas, r.deck.length)), relicIcons.length ? h('div', { class: 'rrel' }, relicIcons) : null));
      var mult = VM.num(r.enemyHp, 1);
      r.acts.forEach(function (a, i) {
        function node(ref, kind, big) {
          var d = bossData(ref), hp = d.hp ? Math.max(1, Math.round(d.hp * mult)) : 0;
          return h('div', { class: 'rnode ' + (big ? 'big ' : '') + (d.missing ? 'bad' : ''), title: d.name + (hp ? ' · ' + hp + ' ' + t('vida') : '') },
            h('div', { class: 'rpic ' + ringClass(kind || d.kind) }, d.inf.thumb, big ? h('span', { class: 'crown' }, icon('star', 14)) : null),
            h('span', { class: 'rn' }, d.name), hp ? h('small', null, hp + ' ♥') : null);
        }
        var rows = [];
        if (a.enemies.length) rows.push(h('div', { class: 'rrow' }, a.enemies.map(function (ref) { return node(ref, 'duel', false); })));
        if (a.elites.length) rows.push(h('div', { class: 'rrow' }, a.elites.map(function (ref) { return node(ref, 'elite', false); })));
        if (a.boss) rows.push(h('div', { class: 'rrow' }, node(a.boss, 'boss', true)));
        if (!rows.length) rows.push(h('div', { class: 'rrow' }, h('small', { class: 'hint' }, t('Acto vacío: arrastra rivales aquí.'))));
        map.appendChild(h('div', { class: 'rconn' }));
        map.appendChild(h('div', { class: 'ract' }, h('div', { class: 'ract-h' }, h('b', null, t('Acto') + ' ' + (i + 1)), h('span', null, a.name || (base.actNames && base.actNames[i]) || '')), rows));
      });
      map.appendChild(h('div', { class: 'rconn' }));
      map.appendChild(h('div', { class: 'rstart end' }, h('b', null, t('Victoria'))));
    }

    return V.util.simpleView({
      kind: 'runs', title: t('Runs'), cls: 'runs-view', make: function () { return VM.newRun(P.runs.map(function (x) { return x.id; })); },
      empty: t('Aún no hay runs.'), emptyTitle: t('Crea una expedición'), emptyText: t('Actos con rivales, mazo inicial, reliquias y recompensas propias.'), addLabel: t('Nueva expedición'),
      sub: function (r) { return r.id + ' · ' + r.acts.length + ' ' + t('actos'); },
      thumb: function () { return h('div', { class: 'thumb runthumb' }, h('img', { src: 'assets/iconos/swords.png', alt: '' })); },
      preview: function (r) {
        curRun = r; setTimeout(paintMap, 0);
        return h('div', { class: 'panel prev-panel' }, h('h4', { class: 'sub center' }, t('Mapa de la expedición')), map,
          h('small', { class: 'hint center' }, t('Así quedan los actos con los rivales elegidos. Los números son la vida con el multiplicador de la run.')));
      },
      onTouch: function (r) { curRun = r; paintMap(); },
      form: function (r, rebuild) {
        curRun = r;
        var form = h('div', { class: 'form' });
        var sec = V.util.sec;
        var relicGrid = h('div', { class: 'relics' }, base.relics.map(function (rel) {
          var on = r.relics.indexOf(rel.id) >= 0;
          var b = h('button', { type: 'button', class: 'relic' + (on ? ' on' : ''), title: (lang() === 'en' && rel.en && rel.en.text ? rel.en.text : rel.text), onclick: function () {
            var i = r.relics.indexOf(rel.id); if (i >= 0) r.relics.splice(i, 1); else r.relics.push(rel.id);
            b.classList.toggle('on', i < 0); A.touch();
          } }, h('img', { src: 'assets/reliquias/' + rel.id + '.png', alt: '', width: 40, height: 40 }), h('span', null, lang() === 'en' && rel.en && rel.en.name ? rel.en.name : rel.name));
          return b;
        }));

        // ---------------- tablero de actos con arrastrar y soltar
        var board = h('div', { class: 'runboard' });
        var pal = { q: '', kind: '', origin: 'all', armed: '' };
        var palGrid = h('div', { class: 'pal-grid' });
        var actsBox = h('div', { class: 'acts' });
        var armedMsg = h('div', { class: 'armed-msg', hidden: true });

        function refs(a, key) { return key === 'boss' ? (a.boss ? [a.boss] : []) : a[key]; }
        function removeAt(payload) {
          var a = r.acts[payload.act]; if (!a) return;
          if (payload.key === 'boss') a.boss = ''; else a[payload.key].splice(payload.idx, 1);
        }
        function dropTo(actIdx, key, payload, index) {
          var a = r.acts[actIdx], moved = payload.ref;
          if (payload.from === 'zone') {
            if (payload.act === actIdx && payload.key === key && key !== 'boss' && payload.idx < index) index--;
            if (key === 'boss' && a.boss && payload.from === 'zone') { // intercambio: el jefe que había va al sitio del origen
              var prev = a.boss;
              removeAt(payload);
              if (payload.key === 'boss') r.acts[payload.act].boss = prev; else r.acts[payload.act][payload.key].splice(payload.idx, 0, prev);
            } else removeAt(payload);
          }
          if (key === 'boss') a.boss = moved; else a[key].splice(Math.max(0, Math.min(index == null ? a[key].length : index, a[key].length)), 0, moved);
          A.touch(); paintActs();
        }
        function bossTile(ref, entry) {
          var d = bossData(ref), b = d.b;
          var tile = h('div', { class: 'ptile' + (pal.armed === ref ? ' armed' : ''), tabindex: 0, role: 'button', 'aria-pressed': pal.armed === ref, title: d.name,
            onclick: function () { pal.armed = pal.armed === ref ? '' : ref; paintPal(); paintActs(); },
            onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tile.click(); } } },
            h('span', { class: 'grip', title: t('Arrastra para soltar en un acto') }, icon('drag', 12)),
            h('div', { class: 'rpic ' + ringClass(d.kind) }, d.inf.thumb),
            h('div', { class: 'pt-txt' }, h('b', null, d.name), h('small', null, U.tt(V.util.KIND_LABEL[d.kind]) + ' · ' + t('Acto') + ' ' + d.act + ' · ' + d.hp + ' ' + t('vida'))));
          if (entry.origin === 'mod' && b) {
            tile.appendChild(h('button', { type: 'button', class: 'pt-runs' + (b.inRuns !== false ? ' on' : ''), title: t('inRuns: puede salir en las expediciones normales'), 'aria-pressed': b.inRuns !== false,
              onclick: function (e) { e.stopPropagation(); b.inRuns = b.inRuns === false; A.touch(); paintPal(); } }, icon('refresh', 12), h('span', null, 'inRuns')));
          }
          dragSource(tile, function () { return { from: 'pal', ref: ref }; }, function () { return ghostFor(ref); });
          return tile;
        }
        function paintPal() {
          U.clear(palGrid);
          var q = pal.q.trim().toLowerCase(), list = [];
          P.bosses.forEach(function (b) { list.push({ ref: b.id, origin: 'mod', kind: b.kind, name: b.name || b.id }); });
          (base.enemies || []).forEach(function (b) { list.push({ ref: b.id, origin: 'base', kind: b.kind, name: (lang() === 'en' && b.en && b.en.name) ? b.en.name : b.name }); });
          list = list.filter(function (x) { return (!pal.kind || x.kind === pal.kind) && (pal.origin === 'all' || x.origin === pal.origin) && (!q || (x.name + ' ' + x.ref).toLowerCase().indexOf(q) >= 0); });
          if (!list.length) palGrid.appendChild(h('div', { class: 'empty' }, t('No hay rivales con esos filtros.')));
          list.forEach(function (x) { palGrid.appendChild(bossTile(x.ref, x)); });
          if (armedMsg) { armedMsg.hidden = !pal.armed; U.clear(armedMsg); if (pal.armed) armedMsg.appendChild(h('span', null, t('«{0}» elegido: toca «Poner aquí» en un acto, o arrástralo.', bossData(pal.armed).name))); }
        }
        var search = U.textInput('', function (v) { pal.q = v; paintPal(); }, { placeholder: t('Buscar rival…') }); search.type = 'search';
        var palette = h('div', { class: 'palette' },
          h('div', { class: 'pal-head' }, h('b', null, t('Rivales disponibles')), h('small', null, t('Arrastra al acto. Suelta aquí para quitar de un acto.'))),
          h('div', { class: 'pick-filters' }, h('div', { class: 'searchbox' }, icon('search', 14), search),
            U.chips([{ v: '', l: t('Todos') }, { v: 'duel', l: t('Duelo') }, { v: 'elite', l: t('Élite') }, { v: 'boss', l: t('Jefe') }], '', function (v) { pal.kind = v; paintPal(); }, { cls: 'small' }),
            U.chips([{ v: 'all', l: t('Todos') }, { v: 'mod', l: t('Este mod') }, { v: 'base', l: t('Juego base') }], 'all', function (v) { pal.origin = v; paintPal(); }, { cls: 'small' })),
          armedMsg, palGrid);
        dropZone(palette, { accept: function (p) { return p.from === 'zone'; }, drop: function (p) { removeAt(p); A.touch(); paintActs(); } });

        function zoneChip(a, actIdx, key, ref, idx) {
          var d = bossData(ref);
          var chip = h('div', { class: 'dchip' + (d.missing ? ' bad' : ''), tabindex: 0 },
            h('span', { class: 'grip', title: t('Arrastra para mover o reordenar') }, icon('drag', 12)),
            h('div', { class: 'rpic sm ' + ringClass(key === 'boss' ? 'boss' : key === 'elites' ? 'elite' : d.kind) }, d.inf.thumb),
            h('div', { class: 'dc-txt' }, h('b', null, d.name), h('small', null, d.missing ? d.inf.sub : (d.hp ? d.hp + ' ' + t('vida') : '') + (d.act && d.act !== actIdx + 1 ? ' · ' + t('Acto') + ' ' + d.act : ''))),
            h('button', { type: 'button', class: 'x', 'aria-label': t('Quitar'), title: t('Quitar'), onclick: function (e) { e.stopPropagation(); removeAt({ act: actIdx, key: key, idx: idx }); A.touch(); paintActs(); } }, icon('x', 12)));
          if (d.act && d.act !== actIdx + 1 && !d.missing) chip.classList.add('off-act');
          dragSource(chip, function () { return { from: 'zone', ref: ref, act: actIdx, key: key, idx: idx }; }, function () { return ghostFor(ref); });
          return chip;
        }
        function zone(a, actIdx, key, label, hint) {
          var list = refs(a, key);
          var z = h('div', { class: 'zone' + (key === 'boss' ? ' single' : '') });
          var body = h('div', { class: 'zbody' });
          list.forEach(function (ref, i) { body.appendChild(zoneChip(a, actIdx, key, ref, i)); });
          if (!list.length) body.appendChild(h('span', { class: 'zempty' }, t('Arrastra aquí')));
          dropZone(body, { accept: function (p) { return true; }, drop: function (p, idx) { dropTo(actIdx, key, p, idx); } });
          z.appendChild(h('div', { class: 'zhead' }, h('b', null, label + (key !== 'boss' ? ' (' + list.length + ')' : '')), h('small', null, hint),
            pal.armed ? U.btn(t('Poner aquí'), function () { dropTo(actIdx, key, { from: 'pal', ref: pal.armed }, list.length); }, { sm: true, kind: 'gold', icon: 'plus' }) : null,
            U.btn(t('Añadir…'), function () {
              var kinds = key === 'boss' ? ['boss', 'elite', 'duel'] : key === 'elites' ? ['elite', 'duel', 'boss'] : ['duel', 'elite', 'boss'];
              V.pickBosses({ title: label, multi: key !== 'boss', kinds: kinds, selected: key === 'boss' ? [] : a[key], onDone: function (rs) { if (key === 'boss') a.boss = rs[0] || a.boss; else a[key] = rs; A.touch(); paintActs(); } });
            }, { sm: true, icon: 'search', kind: 'ghost', title: t('Elegir con la lista') })));
          z.appendChild(body);
          return z;
        }
        function paintActs() {
          U.clear(actsBox);
          r.acts.forEach(function (a, i) {
            actsBox.appendChild(h('div', { class: 'act panel2' },
              h('div', { class: 'act-head' }, h('b', null, t('Acto') + ' ' + (i + 1)), h('span', { class: 'spacer' }),
                U.btn('', function () { var x = r.acts.splice(i, 1)[0]; r.acts.splice(i - 1, 0, x); A.touch(); paintActs(); }, { sm: true, icon: 'up', kind: 'ghost', disabled: i === 0, title: t('Subir acto') }),
                U.btn('', function () { var x = r.acts.splice(i, 1)[0]; r.acts.splice(i + 1, 0, x); A.touch(); paintActs(); }, { sm: true, icon: 'down', kind: 'ghost', disabled: i === r.acts.length - 1, title: t('Bajar acto') }),
                r.acts.length > 1 ? U.btn('', function () { r.acts.splice(i, 1); A.touch(); paintActs(); }, { sm: true, icon: 'trash', kind: 'danger-ghost', title: t('Quitar acto') }) : null),
              U.field(t('Nombre del acto'), U.textInput(a.name, function (v) { a.name = v; A.touch(); }, { max: 60, placeholder: (base.actNames && base.actNames[i]) || '' })),
              zone(a, i, 'enemies', t('Rivales'), t('Duelos normales del acto')),
              zone(a, i, 'elites', t('Élites'), t('Rivales más duros')),
              zone(a, i, 'boss', t('Jefe final'), t('Cierra el acto'))));
          });
          if (r.acts.length < 3) actsBox.appendChild(U.btn(t('Añadir acto'), function () { r.acts.push({ name: '', enemies: [], elites: [], boss: '' }); A.touch(); paintActs(); }, { icon: 'plus', sm: true }));
          paintPal();
        }
        board.appendChild(palette); board.appendChild(actsBox);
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
          U.field(t('Nombre'), V.util.nameWithAutoId(r, P.runs)), V.util.idField(r, P.runs),
          U.field(t('Descripción'), U.textInput(r.description, function (v) { r.description = v; A.touch(); }, { multiline: true, rows: 2, max: 140 })),
          h('div', { class: 'row3' }, U.fieldDiv(t('Vida inicial'), U.stepper(r.hp, function (v) { r.hp = v; A.touch(); }, { min: 1, max: 300 })),
            U.fieldDiv(t('Fichas'), U.stepper(r.fichas, function (v) { r.fichas = v; A.touch(); }, { min: 0, max: 2000, step: 5 })),
            U.field(t('Baraja de póker'), U.select(base.pokerDecks.map(function (d) { return { v: d.id, l: d.name }; }), r.poker || 'clasica', function (v) { r.poker = v; A.touch(); }))),
          U.field(t('Multiplicador de vida enemiga'), h('div', { class: 'sl' }, U.slider(r.enemyHp, 0.25, 3, 0.05, function (v) { r.enemyHp = Math.round(v * 100) / 100; hpOut.textContent = '×' + r.enemyHp; A.touch(); }), hpOut))]));
        form.appendChild(sec('r-acts', t('Actos y rivales (arrastra y suelta)'), board));
        form.appendChild(sec('r-deck', t('Mazo inicial'), V.deckEditor(r, 'deck', { title: t('Mazo inicial'), presets: base.decks, onChange: function () { A.touch(); } })));
        form.appendChild(sec('r-relics', t('Reliquias iniciales'), [relicGrid, h('p', { class: 'hint' }, t('Las reliquias son las del juego base.'))]));
        form.appendChild(sec('r-rew', t('Recompensas'), rewBox));
        return form;
      }
    });
  };
})(typeof self !== 'undefined' ? self : this);
