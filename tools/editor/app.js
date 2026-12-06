/* Vesperal · Taller de mods — aplicación: estado, guardado automático, proyectos, importar/exportar, launcher. */
(function (root) {
  'use strict';
  var U = root.UI, h = U.h, t = U.t, icon = U.icon, VM = root.VM, VR = root.VR, VZip = root.VZip, V = root.Views;
  var IDX = 'vesperal-editor/index', PKEY = function (pid) { return 'vesperal-editor/p/' + pid; };

  var App = root.App = {
    S: { lang: 'es', projects: [], proj: null, tab: 'mod', sel: { cards: '', packs: '', bosses: '', runs: '' }, search: { cards: '', packs: '', bosses: '', runs: '' },
      prev: { up: false, foil: false, full: false, pixel: true, lang: 'es' }, secOpen: {}, warnings: [], save: 'saved', installed: null },
    base: root.VES_BASE, hooks: {}
  };
  var S = App.S;
  var $app;

  App.getImg = function (art) { var r = art && U.Img.get(art.img); return r ? { el: r.el, w: r.w, h: r.h, url: r.url } : null; };
  function launcher() { var v = root.vesperal; return v && typeof v.installMod === 'function' ? v : null; }

  // ------------------------------------------------------------------ guardado
  var saveWarned = false;
  function saveIndex() {
    var ok = U.LS.set(IDX, JSON.stringify({ v: 1, current: S.proj && S.proj.pid, lang: S.lang, projects: S.projects }));
    return ok;
  }
  function saveNow() {
    var P = S.proj; if (!P) return;
    clearTimeout(saveNow.tm);
    var ok = U.LS.set(PKEY(P.pid), JSON.stringify(P));
    var e = S.projects.filter(function (x) { return x.pid === P.pid; })[0];
    if (!e) { e = { pid: P.pid }; S.projects.push(e); }
    e.name = P.mod.name || P.mod.id || t('Sin título'); e.updated = P.updated;
    saveIndex();
    S.save = ok ? 'saved' : 'error';
    if (!ok && !saveWarned) { saveWarned = true; U.toast(t('No puedo guardar en el navegador (¿almacenamiento lleno o bloqueado?). Exporta tu mod para no perder el trabajo.'), 'error', 9000); }
    paintStatus();
  }
  App.save = saveNow;
  function imgExists(id) { return U.Img.has(id); }
  function imgInfo(id) { var r = U.Img.get(id); return r ? { w: r.w, h: r.h } : null; }
  var warnSoon = U.debounce(function () { computeWarnings(); }, 250);
  App.touch = function (kind) {
    var P = S.proj; if (!P) return;
    P.updated = Date.now(); S.save = 'dirty'; paintStatus();
    clearTimeout(saveNow.tm); saveNow.tm = setTimeout(saveNow, 500);
    if (App.hooks.touch) App.hooks.touch(kind);
    warnSoon();
  };
  function computeWarnings() {
    S.warnings = VM.validate(S.proj, App.base, imgExists, imgInfo);
    paintNav();
    if (S.tab === 'check') renderView(); else if (App.hooks.warnings) App.hooks.warnings();
  }
  App.computeWarnings = computeWarnings;
  window.addEventListener('beforeunload', function () { if (S.save === 'dirty') saveNow(); });
  document.addEventListener('visibilitychange', function () { if (document.hidden && S.save === 'dirty') saveNow(); });
  document.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); saveNow(); U.toast(t('Guardado.'), 'ok', 1500); } });

  // ------------------------------------------------------------------ proyectos
  /** Todas las referencias a imágenes (y a documentos del estudio) del proyecto. */
  function eachArt(P, fn) {
    function a(x) { if (x && x.img) fn(x); }
    a(P.mod.icon); a(P.mod.banner); (P.mod.screenshots || []).forEach(a);
    P.cards.forEach(function (c) { a(c.art); a(c.fullart); VM.styleArts(c.style).forEach(function (e) { a(e[1]); }); });
    P.packs.forEach(function (c) { a(c.art); a(c.back); });
    P.bosses.forEach(function (c) { a(c.art); a(c.portrait); });
  }
  function imageIds(P) { var ids = []; eachArt(P, function (x) { if (ids.indexOf(x.img) < 0) ids.push(x.img); }); return ids; }
  function docIds(P) { var ids = []; eachArt(P, function (x) { if (x.doc && ids.indexOf(x.doc) < 0) ids.push(x.doc); }); return ids; }
  App.imageIds = imageIds;
  function openProject(P) {
    var ids = imageIds(P), keep = ids.concat(docIds(P));
    return U.Img.load(P.pid, ids).then(function () {
      S.proj = P;
      S.sel = { cards: (P.cards[0] || {}).uid || '', packs: (P.packs[0] || {}).uid || '', bosses: (P.bosses[0] || {}).uid || '', runs: (P.runs[0] || {}).uid || '' };
      S.search = { cards: '', packs: '', bosses: '', runs: '' };
      U.Img.prune(P.pid, keep);
      saveNow();
      computeWarnings0();
      renderAll();
    });
  }
  function computeWarnings0() { S.warnings = VM.validate(S.proj, App.base, imgExists, imgInfo); }
  function loadProject(pid) {
    var raw = U.LS.get(PKEY(pid));
    if (!raw) return null;
    try { return VM.normalizeProject(JSON.parse(raw)); } catch (e) { return null; }
  }
  function newProjectNamed(name) {
    var P = VM.newProject(name);
    S.projects.push({ pid: P.pid, name: P.mod.name, updated: P.updated });
    return P;
  }
  App.newProject = function () {
    U.prompt(t('Nombre del nuevo mod'), t('Mi mod')).then(function (n) {
      if (n == null) return;
      saveNow();
      var P = newProjectNamed(n.trim() || t('Mi mod')); S.tab = 'mod';
      openProject(P);
    });
  };
  function duplicateProject(pid) {
    var src = pid === S.proj.pid ? S.proj : loadProject(pid);
    if (!src) return;
    var P = VM.normalizeProject(VM.clone(src));
    P.pid = 'p' + VM.uid(); P.mod.name += ' ' + t('(copia)');
    P.mod.id = (P.mod.id + '_copia').slice(0, 32);
    U.Img.copyProject(src.pid, P.pid, imageIds(P).concat(docIds(P))).then(function () {
      U.LS.set(PKEY(P.pid), JSON.stringify(P));
      S.projects.push({ pid: P.pid, name: P.mod.name, updated: Date.now() }); saveIndex();
      U.toast(t('Proyecto duplicado.'), 'ok'); projectsDialog();
    });
  }
  function deleteProject(pid) {
    U.confirm(t('¿Borrar este proyecto del navegador? No se puede deshacer.'), { danger: true, yes: t('Borrar') }).then(function (ok) {
      if (!ok) return;
      U.LS.del(PKEY(pid)); U.Img.dropProject(pid);
      S.projects = S.projects.filter(function (x) { return x.pid !== pid; });
      if (pid === S.proj.pid) {
        var next = S.projects[0] && loadProject(S.projects[0].pid);
        if (!next) next = newProjectNamed(t('Mi mod'));
        openProject(next);
      } else saveIndex();
      projectsDialog();
    });
  }
  function projectsDialog() {
    var open = document.querySelector('.modal-back.projects-dlg'); if (open) open.remove();
    saveNow();
    var rows = S.projects.slice().sort(function (a, b) { return b.updated - a.updated; }).map(function (p) {
      var cur = p.pid === S.proj.pid;
      return h('div', { class: 'prow' + (cur ? ' on' : '') }, h('div', { class: 'ri' }, h('b', null, p.name), h('small', null, new Date(p.updated).toLocaleString() + (cur ? ' · ' + t('abierto') : ''))),
        cur ? null : U.btn(t('Abrir'), function () { m.close(); saveNow(); var P = loadProject(p.pid); if (P) openProject(P); }, { sm: true, kind: 'primary' }),
        U.btn('', function () { duplicateProject(p.pid); m.close(); }, { sm: true, icon: 'copy', title: t('Duplicar') }),
        U.btn('', function () { U.prompt(t('Nuevo nombre'), p.name).then(function (n) { if (!n) return; if (cur) { S.proj.mod.name = n; App.touch(); } else { var P = loadProject(p.pid); P.mod.name = n; U.LS.set(PKEY(p.pid), JSON.stringify(P)); } p.name = n; saveIndex(); m.close(); projectsDialog(); renderHeader(); }); }, { sm: true, icon: 'edit', title: t('Renombrar') }),
        U.btn('', function () { m.close(); deleteProject(p.pid); }, { sm: true, icon: 'trash', kind: 'danger-ghost', title: t('Borrar') }));
    });
    var m = U.modal({ title: t('Mis proyectos'), body: [h('div', { class: 'prows' }, rows), h('p', { class: 'hint' }, t('Los proyectos se guardan solos en este navegador. Exporta un .vesmod para tener copia de seguridad.'))],
      buttons: [{ label: t('Importar…'), kind: '', onClick: function () { App.importDialog(); } }, { label: t('Nuevo mod'), kind: 'primary', onClick: function () { App.newProject(); } }, { label: t('Cerrar'), kind: 'ghost' }] });
  }

  // ------------------------------------------------------------------ exportar
  function safeName(P) { return (P.mod.id || 'mod') + '-' + (P.mod.version || '1.0.0').replace(/[^0-9A-Za-z._-]/g, '_'); }
  /** Reparte rutas dentro de art/: misma imagen y mismo recorte = mismo archivo (no se duplican piezas repetidas). */
  function makeExporter() {
    var used = {}, seen = {}, needs = [];
    function artPath(kind, owner, slot, meta) {
      var art = owner[slot] || owner.art;
      if (!art || !U.Img.has(art.img)) return '';
      var key = kind + '|' + art.img + '|' + art.cx + '|' + art.cy + '|' + art.z + '|' + art.pix;
      if (seen[key]) return seen[key];
      var p = VM.artFileName(kind, owner, slot, meta), q = p, n = 2;
      while (used[q]) { q = p.replace(/\.png$/, '') + '_' + n + '.png'; n++; }
      used[q] = true; seen[key] = q;
      needs.push({ path: q, art: art, kind: kind });
      return q;
    }
    return { artPath: artPath, needs: needs };
  }
  /** Recorta las ilustraciones y empaqueta el mod en un ZIP. Devuelve {json, bytes}. */
  App.buildPackage = function () {
    var P = S.proj, ex = makeExporter(), needs = ex.needs;
    var json = VM.buildModJson(P, ex.artPath);
    var files = [{ name: 'mod.json', data: JSON.stringify(json, null, 2) + '\n' }];
    return needs.reduce(function (chain, n) {
      return chain.then(function () {
        var cv = VR.bakeArt(App.getImg(n.art), n.art, VM.ART_SPECS[n.kind]);
        return U.canvasBlob(cv).then(function (b) { return b.arrayBuffer(); }).then(function (buf) { files.push({ name: n.path, data: new Uint8Array(buf) }); });
      });
    }, Promise.resolve()).then(function () { return { json: json, bytes: VZip.write(files), count: files.length }; });
  };
  function errorCount() { computeWarnings0(); return S.warnings.filter(function (w) { return w.level === 'error'; }).length; }
  function guardErrors(action) {
    var n = errorCount();
    if (!n) return Promise.resolve(true);
    return U.confirm(t('El mod tiene {0} errores que el juego podría rechazar. ¿Continuar de todas formas?', n), { yes: t('Continuar'), title: t('Hay errores') });
  }
  App.exportVesmod = function () {
    guardErrors().then(function (ok) {
      if (!ok) return;
      App.buildPackage().then(function (r) { U.download(safeName(S.proj) + '.vesmod', r.bytes, 'application/zip'); U.toast(t('Exportado {0}.vesmod ({1} archivos).', safeName(S.proj), r.count), 'ok'); })
        .catch(function (e) { U.toast(t('Error al exportar: {0}', e.message), 'error'); });
    });
  };
  App.exportJson = function () {
    var json = VM.buildModJson(S.proj, makeExporter().artPath);
    U.download('mod.json', new Blob([JSON.stringify(json, null, 2) + '\n'], { type: 'application/json' }));
    U.toast(t('mod.json exportado (sin imágenes).'), 'ok');
  };
  App.exportAllPngs = function () {
    var P = S.proj; if (!P.cards.length) return;
    var files = [], chain = Promise.resolve();
    P.cards.forEach(function (c) {
      var variants = [{ full: false, suffix: '' }];
      if (c.fullart || c.token) variants.push({ full: true, suffix: '_full' });
      variants.forEach(function (v) {
        if (c.token && !v.full) return;
        chain = chain.then(function () {
          var cv = document.createElement('canvas');
          VR.drawCard(cv, c, { up: false, lang: S.prev.lang, full: v.full, pixel: S.prev.pixel, foil: false, getImg: App.getImg }, VM, 2);
          return U.canvasBlob(cv).then(function (b) { return b.arrayBuffer(); }).then(function (buf) { files.push({ name: c.id + v.suffix + '.png', data: new Uint8Array(buf) }); });
        });
      });
    });
    chain.then(function () { U.download(P.mod.id + '-cartas.zip', VZip.write(files), 'application/zip'); U.toast(t('{0} PNG exportados en un ZIP.', files.length), 'ok'); })
      .catch(function () { U.toast(t('No he podido crear los PNG.'), 'error'); });
  };

  // ------------------------------------------------------------------ launcher
  function showLauncherError(res, what) {
    var msg = (res && res.error) ? res.error : t('Error desconocido.');
    U.modal({ title: what, body: [h('p', { class: 'dlg-msg' }, msg), res && res.code ? h('p', { class: 'hint mono' }, t('Código') + ': ' + res.code) : null], buttons: [{ label: t('Cerrar'), kind: 'primary' }] });
  }
  App.install = function () {
    var L = launcher(); if (!L) return;
    guardErrors().then(function (ok) {
      if (!ok) return;
      App.buildPackage().then(function (r) {
        return Promise.resolve(L.installMod(safeName(S.proj) + '.vesmod', r.bytes)).then(function (res) {
          if (res && res.ok === false) { showLauncherError(res, t('No se pudo instalar')); return; }
          U.toast(t('Instalado en el juego: {0}.', (res && res.name) || S.proj.mod.name), 'ok');
          S.installed = null; if (S.tab === 'installed') renderView();
        });
      }).catch(function (e) { showLauncherError({ error: e && e.message }, t('No se pudo instalar')); });
    });
  };
  function installedView() {
    var L = launcher();
    var box = h('div', { class: 'panel padded' });
    var list = h('div', { class: 'prows' });
    function load() {
      U.clear(list); list.appendChild(h('p', { class: 'hint' }, t('Cargando…')));
      Promise.resolve(L.listMods()).then(function (arr) {
        if (arr && arr.ok === false) { U.clear(list); list.appendChild(h('p', { class: 'warn-text' }, arr.error || t('Error desconocido.'))); return; }
        arr = Array.isArray(arr) ? arr : (arr && arr.mods) || [];
        S.installed = arr; U.clear(list);
        if (!arr.length) list.appendChild(h('p', { class: 'empty' }, t('No hay mods instalados.')));
        arr.forEach(function (m) {
          list.appendChild(h('div', { class: 'prow' + (m.id === S.proj.mod.id ? ' on' : '') }, h('div', { class: 'ri' }, h('b', null, m.name || m.id), h('small', null, (m.id || '') + ' · v' + (m.version || '?') + ' · ' + m.file + (m.id === S.proj.mod.id ? ' · ' + t('es el mod abierto') : ''))),
            U.btn(t('Quitar'), function () {
              U.confirm(t('¿Quitar «{0}» del juego?', m.name || m.file), { danger: true, yes: t('Quitar') }).then(function (ok) {
                if (!ok) return;
                Promise.resolve(L.removeMod(m.file)).then(function (res) { if (res && res.ok === false) showLauncherError(res, t('No se pudo quitar')); else { U.toast(t('Mod quitado.'), 'ok'); } load(); });
              });
            }, { sm: true, icon: 'trash', kind: 'danger-ghost' })));
        });
      }).catch(function (e) { U.clear(list); list.appendChild(h('p', { class: 'warn-text' }, e && e.message)); });
    }
    box.appendChild(h('div', { class: 'deck-head' }, h('h3', null, t('Mods instalados en el juego')), h('span', { class: 'spacer' }),
      U.btn(t('Actualizar lista'), load, { sm: true, icon: 'refresh' }), U.btn(t('Instalar este mod'), App.install, { sm: true, icon: 'download', kind: 'primary' })));
    box.appendChild(list);
    load();
    return h('div', { class: 'view single' }, box);
  }

  // ------------------------------------------------------------------ importar
  function findEntry(files, name) {
    var m = files.filter(function (f) { return f.name === name || f.name.slice(-name.length - 1) === '/' + name; });
    m.sort(function (a, b) { return a.name.length - b.name.length; });
    return m[0] || null;
  }
  function importPackage(json, getBytes, label) {
    var P = VM.newProject(json.name || label);
    var paths = {}, pending = [];
    function scan(p) { if (p && typeof p === 'string' && !paths[p]) { paths[p] = null; pending.push(p); } }
    scan(json.icon); scan(json.banner);
    (Array.isArray(json.screenshots) ? json.screenshots : []).forEach(scan);
    (json.cards || []).forEach(function (c) {
      scan(c.art); scan(c.fullart);
      if (c.style && typeof c.style === 'object') ['frame', 'textBox', 'costGem', 'atkBadge', 'hpBadge'].forEach(function (k) { scan(c.style[k]); });
    });
    (json.packs || []).forEach(function (c) { scan(c.art); scan(c.back); });
    (json.bosses || []).forEach(function (c) { scan(c.art); scan(c.portrait); });
    U.Img.release(); U.Img.pid = P.pid;
    var missing = [];
    return pending.reduce(function (chain, p) {
      return chain.then(function () {
        var bytes = getBytes(p);
        if (!bytes) { missing.push(p); return; }
        return U.Img.add(new Blob([bytes], { type: 'image/png' }), p.split('/').pop()).then(function (id) { paths[p] = id; }).catch(function () { missing.push(p); });
      });
    }, Promise.resolve()).then(function () {
      var r = VM.importModJson(json, function (p) { return paths[p] ? { img: paths[p], cx: .5, cy: .5, z: 1, pix: 0 } : null; });
      r.project.pid = P.pid; r.project.created = P.created;
      S.projects.push({ pid: P.pid, name: r.project.mod.name, updated: Date.now() });
      return { project: r.project, notes: r.notes, missing: missing };
    });
  }
  App.importFile = function (file) {
    var done = function (res) {
      saveNow();
      S.tab = 'mod';
      openProject(res.project).then(function () {
        var P = res.project;
        U.toast(t('Importado «{0}»: {1} cartas, {2} sobres, {3} jefes, {4} runs.', P.mod.name || P.mod.id, P.cards.length, P.packs.length, P.bosses.length, P.runs.length), 'ok', 5000);
        if (res.missing.length) U.toast(t('Faltan {0} imágenes referenciadas.', res.missing.length), 'warn', 6000);
        res.notes.forEach(function (n) { U.toast(U.tt(n), 'warn', 6000); });
      });
    };
    var fail = function (e) { U.toast(t('No se pudo importar: {0}', e.message || e), 'error', 7000); };
    if (/\.json$/i.test(file.name)) {
      file.text().then(function (txt) { var json = JSON.parse(txt); return importPackage(json, function () { return null; }, file.name); }).then(done).catch(fail);
    } else {
      file.arrayBuffer().then(function (buf) { return VZip.read(buf); }).then(function (files) {
        var mj = findEntry(files, 'mod.json');
        if (!mj) throw new Error(t('El archivo no contiene mod.json.'));
        var prefix = mj.name.slice(0, mj.name.length - 'mod.json'.length);
        var json = JSON.parse(VZip.text(mj.data).replace(/^﻿/, ''));
        return importPackage(json, function (p) { var e = files.filter(function (f) { return f.name === prefix + p; })[0]; return e ? e.data : null; }, file.name);
      }).then(done).catch(fail);
    }
  };
  App.importDialog = function () { V.pickFile('.vesmod,.zip,.json,application/json,application/zip', App.importFile); };
  App.loadExample = function () {
    saveNow();
    var P = VM.exampleProject(); P.pid = 'p' + VM.uid();
    S.projects.push({ pid: P.pid, name: P.mod.name, updated: Date.now() });
    S.tab = 'cards'; openProject(P);
  };

  // ------------------------------------------------------------------ vista Paquete
  function modView() {
    var P = S.proj, m = P.mod;
    var prevName = m.name;
    var idEl = U.textInput(m.id, function (v, el) {
      m.id = v.toLowerCase().replace(/[^a-z0-9_]/g, ''); el.classList.toggle('bad', !VM.MOD_ID_RE.test(m.id)); App.touch();
    }, { max: 32, spell: false, cls: 'mono' });
    idEl.addEventListener('change', function () { idEl.value = m.id; });
    idEl.classList.toggle('bad', !VM.MOD_ID_RE.test(m.id));
    var nameEl = U.textInput(m.name, function (v) {
      var wasAuto = m.id === VM.slug(prevName).slice(0, 32) || !m.id; m.name = v; prevName = v;
      if (wasAuto) { m.id = VM.slug(v).slice(0, 32); idEl.value = m.id; idEl.classList.toggle('bad', !VM.MOD_ID_RE.test(m.id)); }
      App.touch(); paintStatus();
    }, { max: 60 });
    var form = h('div', { class: 'panel padded form' }, h('h3', null, t('Datos del paquete')),
      U.field(t('Nombre'), nameEl),
      U.field(t('Id del mod'), idEl, t('Solo a-z, 0-9 y _, de 3 a 32 caracteres. Debe ser único.')),
      h('div', { class: 'row2' }, U.field(t('Autor'), U.textInput(m.author, function (v) { m.author = v; App.touch(); }, { max: 60 })),
        U.field(t('Versión'), U.textInput(m.version, function (v) { m.version = v; App.touch(); }, { max: 20, placeholder: '1.0.0', spell: false }))),
      U.field(t('Descripción'), U.textInput(m.description, function (v) { m.description = v; App.touch(); }, { multiline: true, rows: 3, max: 240 })),
      V.artSlot(m, 'icon', 'icon', { label: t('Icono del mod (1:1)'), hint: t('256×256.') }));
    var counts = [['cards', t('Cartas'), P.cards.length], ['packs', t('Sobres'), P.packs.length], ['bosses', t('Jefes y rivales'), P.bosses.length], ['runs', t('Runs'), P.runs.length]];
    var errs = S.warnings.filter(function (w) { return w.level === 'error'; }).length, warns = S.warnings.filter(function (w) { return w.level === 'warn'; }).length;
    var side = h('div', { class: 'panel padded side' }, h('h3', null, t('Resumen')),
      h('div', { class: 'stats' }, counts.map(function (c) { return h('button', { class: 'stat', onclick: function () { App.go(c[0]); } }, h('b', null, String(c[2])), h('span', null, c[1])); })),
      h('button', { class: 'health ' + (errs ? 'bad' : warns ? 'warn' : 'ok'), onclick: function () { App.go('check'); } }, icon(errs ? 'error' : warns ? 'warn' : 'check', 18),
        h('span', null, errs ? t('{0} errores y {1} avisos', errs, warns) : warns ? t('{0} avisos', warns) : t('Todo en orden'))),
      h('div', { class: 'btn-col' },
        U.btn(t('Exportar .vesmod'), App.exportVesmod, { icon: 'download', kind: 'primary' }),
        launcher() ? U.btn(t('Instalar en el juego'), App.install, { icon: 'plug', kind: 'gold' }) : null,
        U.btn(t('Exportar solo mod.json'), App.exportJson, { icon: 'file', kind: 'ghost' }),
        U.btn(t('Exportar cartas (PNG)'), App.exportAllPngs, { icon: 'download', kind: 'ghost', disabled: !P.cards.length })));
    var help = h('div', { class: 'panel padded' }, h('h3', null, t('Cómo empezar')),
      h('ol', { class: 'steps' }, h('li', null, t('Rellena los datos del paquete (nombre e id).')), h('li', null, t('Crea cartas en «Cartas»; la vista previa es la del juego.')),
        h('li', null, t('Opcional: sobres, jefes y expediciones propias.')), h('li', null, t('Revisa «Avisos» y exporta el .vesmod (o instálalo si usas el launcher).'))),
      h('div', { class: 'btn-row' }, U.btn(t('Cargar mod de ejemplo'), App.loadExample, { sm: true, icon: 'wand' }), U.btn(t('Importar mod…'), App.importDialog, { sm: true, icon: 'upload' })));
    return h('div', { class: 'view mod-view' }, h('div', { class: 'col' }, form, V.presentation(m)), h('div', { class: 'col' }, side, help));
  }

  // ------------------------------------------------------------------ vista Avisos
  function checkView() {
    var P = S.proj;
    var areaName = { mod: t('Paquete'), card: t('Cartas'), pack: t('Sobres'), boss: t('Jefes'), run: t('Runs') };
    var tabOf = { mod: 'mod', card: 'cards', pack: 'packs', boss: 'bosses', run: 'runs' };
    var selKey = { card: 'cards', pack: 'packs', boss: 'bosses', run: 'runs' };
    var w = S.warnings;
    var filt = S.checkFilter || 'all';
    function group(level, title) {
      var items = w.filter(function (x) { return x.level === level; });
      if (!items.length || (filt !== 'all' && filt !== level)) return null;
      return h('div', { class: 'wgroup ' + level }, h('h4', null, icon(level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'info', 16), ' ', title + ' (' + items.length + ')'),
        items.map(function (x) {
          return h('button', { class: 'witem ' + level, onclick: function () { if (x.uid && selKey[x.area]) S.sel[selKey[x.area]] = x.uid; App.go(tabOf[x.area]); } },
            h('span', { class: 'area' }, areaName[x.area]), h('span', { class: 'msg' }, U.tt(x.msg)));
        }));
    }
    var e = w.filter(function (x) { return x.level === 'error'; }).length, wn = w.filter(function (x) { return x.level === 'warn'; }).length, i = w.filter(function (x) { return x.level === 'info'; }).length;
    return h('div', { class: 'view single' }, h('div', { class: 'panel padded' },
      h('div', { class: 'deck-head' }, h('h3', null, t('Avisos del mod')), h('span', { class: 'spacer' }),
        U.chips([{ v: 'all', l: t('Todos') + ' ' + w.length }, { v: 'error', l: t('Errores') + ' ' + e }, { v: 'warn', l: t('Avisos') + ' ' + wn }, { v: 'info', l: t('Notas') + ' ' + i }], filt, function (v) { S.checkFilter = v; renderView(); }, { cls: 'small' })),
      w.length ? [group('error', t('Errores: el juego podría rechazar el mod')), group('warn', t('Avisos: conviene revisarlos')), group('info', t('Notas'))]
        : h('div', { class: 'empty-state ok' }, icon('check', 28), h('p', null, t('Sin avisos. El mod cumple el formato.')))));
  }

  // ------------------------------------------------------------------ estructura de la página
  var TABS = [
    { id: 'mod', l: 'Paquete', img: 'book' }, { id: 'cards', l: 'Cartas', img: 'card' }, { id: 'packs', l: 'Sobres', img: 'bag' },
    { id: 'bosses', l: 'Jefes', img: 'skull' }, { id: 'runs', l: 'Runs', img: 'swords' }, { id: 'check', l: 'Avisos', svg: 'warn' }
  ];
  var navEl, mainEl, headEl, statusEl;
  App.go = function (tab) { S.tab = tab; renderView(); paintNav(); window.scrollTo(0, 0); };
  function paintNav() {
    if (!navEl) return;
    U.clear(navEl);
    var tabs = TABS.slice();
    if (launcher()) tabs.push({ id: 'installed', l: 'Instalados', svg: 'plug' });
    var errs = S.warnings.filter(function (w) { return w.level === 'error'; }).length, warns = S.warnings.filter(function (w) { return w.level === 'warn'; }).length;
    tabs.forEach(function (tb) {
      var badge = tb.id === 'check' && (errs || warns) ? h('span', { class: 'badge ' + (errs ? 'bad' : 'warn') }, String(errs || warns)) : null;
      navEl.appendChild(h('button', { class: 'tab' + (S.tab === tb.id ? ' on' : ''), role: 'tab', 'aria-selected': S.tab === tb.id, onclick: function () { App.go(tb.id); } },
        tb.img ? h('img', { src: 'assets/iconos/' + tb.img + '.png', alt: '', width: 22, height: 22 }) : icon(tb.svg, 20), h('span', null, t(tb.l)), badge));
    });
  }
  function paintStatus() {
    if (!statusEl) return;
    var m = { saved: t('Guardado'), dirty: t('Guardando…'), error: t('Sin guardar') };
    statusEl.className = 'status ' + S.save; statusEl.textContent = m[S.save];
  }
  function renderHeader() {
    U.clear(headEl);
    statusEl = h('span', { class: 'status saved' });
    headEl.appendChild(h('div', { class: 'brand' }, h('img', { src: 'assets/logo.png', alt: '', width: 40, height: 40 }), h('div', null, h('h1', null, 'Vesperal'), h('small', null, t('Taller de mods')))));
    headEl.appendChild(h('button', { class: 'projbtn', title: t('Mis proyectos'), onclick: projectsDialog }, icon('folder', 16), h('span', null, S.proj ? (S.proj.mod.name || S.proj.mod.id || t('Sin título')) : ''), icon('down', 12)));
    headEl.appendChild(statusEl);
    headEl.appendChild(h('span', { class: 'spacer' }));
    headEl.appendChild(h('div', { class: 'head-actions' },
      U.btn(t('Importar'), App.importDialog, { sm: true, icon: 'upload', kind: 'ghost' }),
      U.btn(t('Exportar'), App.exportVesmod, { sm: true, icon: 'download', kind: 'primary' }),
      launcher() ? U.btn(t('Instalar en el juego'), App.install, { sm: true, icon: 'plug', kind: 'gold' }) : null,
      U.btn('', function () { helpDialog(); }, { sm: true, icon: 'info', kind: 'ghost', title: t('Ayuda') }),
      U.chips([{ v: 'es', l: 'ES' }, { v: 'en', l: 'EN' }], S.lang, function (v) { S.lang = v; S.prev.lang = v; U.setLang(v); saveIndex(); renderAll(); }, { cls: 'small lang' })));
    paintStatus();
  }
  function helpDialog() {
    U.modal({ title: t('Ayuda rápida'), body: h('div', { class: 'help' },
      h('p', null, t('Este editor genera mods para Vesperal en el formato de MODS.md. Todo funciona sin conexión y se guarda solo en tu navegador.')),
      h('ul', null, h('li', null, t('En el texto de un hechizo con valor, «$» se sustituye por el número (v, o uv al mejorar).')),
        h('li', null, t('Las referencias a cartas: «lobo» es de este mod, «s1_5» del juego base y «otromod:dragon» de otro mod.')),
        h('li', null, t('Las ilustraciones se recortan al exportar: 4:3 (768×576), 5:7 para full art y 2:3 para sobres.')),
        h('li', null, t('El juego pixela las ilustraciones; la vista previa lo imita. «Pixelar al exportar» lo hornea en el PNG.')),
        h('li', null, t('«Dibujar» abre el estudio: dibuja con capas, importa imágenes y guarda el PNG en la carta. Pulsa el botón de ayuda del estudio para ver sus atajos.')),
        h('li', null, t('En «Aspecto y estilo» cambias el marco, los fondos de coste, ataque y vida, los colores y el pixelado de cada carta; solo se exporta lo que cambies.')),
        h('li', null, t('En Runs arrastra los rivales a cada acto; en pantallas táctiles usa el asa o «Poner aquí».')),
        h('li', null, t('Un .vesmod es un ZIP con mod.json y la carpeta art/. Cópialo a la carpeta mods/ del juego o instálalo desde el launcher.'))),
      h('p', { class: 'hint' }, t('Atajos: Ctrl+S guarda. En el encuadre, flechas para mover y +/- para el zoom.'))),
      buttons: [{ label: t('Entendido'), kind: 'primary' }] });
  }
  function renderView() {
    App.hooks = {};
    U.clear(mainEl);
    var view;
    try {
      view = S.tab === 'mod' ? modView() : S.tab === 'check' ? checkView() : S.tab === 'installed' && launcher() ? installedView() : (V[S.tab] || modView)();
    } catch (e) { console.error(e); view = h('div', { class: 'panel padded' }, h('h3', null, t('Algo ha fallado al mostrar esta pantalla.')), h('pre', { class: 'mono' }, String(e && e.stack || e))); }
    mainEl.appendChild(view);
  }
  App.rerender = function () { renderView(); };
  function renderAll() { renderHeader(); paintNav(); renderView(); }

  // ------------------------------------------------------------------ arrastrar y soltar archivos de mod
  function setupDrop() {
    var over = h('div', { class: 'dropall', hidden: true }, h('div', null, icon('upload', 40), h('p', null, t('Suelta un .vesmod, .zip o mod.json para importarlo'))));
    document.body.appendChild(over);
    var n = 0;
    window.addEventListener('dragenter', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) { n++; over.hidden = false; } });
    window.addEventListener('dragleave', function () { n = Math.max(0, n - 1); if (!n) over.hidden = true; });
    window.addEventListener('dragover', function (e) { e.preventDefault(); });
    window.addEventListener('drop', function (e) {
      e.preventDefault(); n = 0; over.hidden = true;
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f && /\.(vesmod|zip|json)$/i.test(f.name)) App.importFile(f);
    });
  }

  // ------------------------------------------------------------------ arranque
  function boot() {
    $app = document.getElementById('app');
    if (!App.base) {
      U.clear($app).appendChild(h('div', { class: 'panel padded fatal' }, h('h2', null, 'Falta el catálogo base'), h('p', null, 'Ejecuta «node tools/editor/build-base.mjs» y recarga la página.')));
      return;
    }
    var idx = null;
    try { idx = JSON.parse(U.LS.get(IDX) || 'null'); } catch (e) { idx = null; }
    var lang = (idx && idx.lang) || ((navigator.language || 'es').slice(0, 2) === 'en' ? 'en' : 'es');
    S.lang = lang; S.prev.lang = lang; U.setLang(lang);
    S.projects = idx && Array.isArray(idx.projects) ? idx.projects.filter(function (p) { return U.LS.get(PKEY(p.pid)); }) : [];
    U.clear($app);
    headEl = h('header', { class: 'topbar' }); navEl = h('nav', { class: 'tabs', role: 'tablist' }); mainEl = h('main', { class: 'main' });
    $app.appendChild(headEl); $app.appendChild(navEl); $app.appendChild(mainEl);
    setupDrop();
    VR.init(App.base).then(function () {
      var P = idx && idx.current ? loadProject(idx.current) : null;
      if (!P && S.projects[0]) P = loadProject(S.projects[0].pid);
      if (!P) { P = newProjectNamed(t('Mi mod')); }
      return openProject(P);
    }).catch(function (e) { console.error(e); U.toast(String(e && e.message || e), 'error'); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})(typeof self !== 'undefined' ? self : this);
