/* Vesperal · Taller de mods — utilidades de interfaz: DOM, traducción, iconos, diálogos y almacenamiento. */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ traducción de la interfaz (ES base, EN diccionario)
  var LANG = 'es';
  var EN = {};
  function t(s) {
    var out = (LANG === 'en' && EN[s] !== undefined) ? EN[s] : s;
    if (arguments.length > 1) for (var i = 1; i < arguments.length; i++) out = out.split('{' + (i - 1) + '}').join(arguments[i]);
    return out;
  }
  function setLang(l) { LANG = l === 'en' ? 'en' : 'es'; document.documentElement.lang = LANG; }
  function getLang() { return LANG; }
  /** Texto bilingüe sacado de {es,en}. */
  function tt(o) { return o ? (LANG === 'en' ? o.en : o.es) : ''; }

  // ------------------------------------------------------------------ DOM
  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'style') { if (typeof v === 'string') el.style.cssText = v; else Object.assign(el.style, v); }
      else if (k.slice(0, 2) === 'on' && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else if (k === 'disabled' || k === 'selected' || k === 'hidden' || k === 'readOnly') el[k] = !!v;
      else if (k === 'dataset') Object.keys(v).forEach(function (d) { el.dataset[d] = v[d]; });
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, kid) {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) kid.forEach(function (k) { append(el, k); });
    else if (kid instanceof Node) el.appendChild(kid);
    else el.appendChild(document.createTextNode(String(kid)));
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }

  // ------------------------------------------------------------------ iconos SVG (rejilla 16, trazo pixelado)
  var ICONS = {
    plus: '<path d="M8 2v12M2 8h12"/>', minus: '<path d="M2 8h12"/>',
    x: '<path d="M3 3l10 10M13 3L3 13"/>', check: '<path d="M2 8l4 4 8-9"/>',
    up: '<path d="M3 10l5-5 5 5"/>', down: '<path d="M3 6l5 5 5-5"/>', left: '<path d="M10 3L5 8l5 5"/>', right: '<path d="M6 3l5 5-5 5"/>',
    trash: '<path d="M2 4h12M6 4V2h4v2M4 4l1 10h6l1-10M7 7v5M9 7v5"/>',
    copy: '<rect x="6" y="2" width="8" height="8"/><path d="M4 6H2v8h8v-2"/>',
    search: '<circle cx="7" cy="7" r="4"/><path d="M10 10l4 4"/>',
    upload: '<path d="M8 11V3M4 7l4-4 4 4M3 14h10"/>', download: '<path d="M8 3v8M4 7l4 4 4-4M3 14h10"/>',
    crop: '<path d="M4 1v11h11M1 4h11v11"/>',
    warn: '<path d="M8 2L15 14H1z"/><path d="M8 7v3M8 12v1"/>',
    info: '<circle cx="8" cy="8" r="6"/><path d="M8 7v4M8 5v1"/>',
    error: '<circle cx="8" cy="8" r="6"/><path d="M5.5 5.5l5 5M10.5 5.5l-5 5"/>',
    edit: '<path d="M3 13l1-4 8-8 3 3-8 8zM10 3l3 3"/>',
    drag: '<path d="M5 3v0M5 8v0M5 13v0M11 3v0M11 8v0M11 13v0" stroke-width="3"/>',
    plug: '<path d="M5 2v4M11 2v4M3 6h10v2a5 5 0 0 1-10 0zM8 13v2"/>',
    file: '<path d="M3 1h7l3 3v11H3zM10 1v3h3"/>',
    folder: '<path d="M1 3h5l2 2h7v9H1z"/>',
    dice: '<rect x="2" y="2" width="12" height="12"/><path d="M5 5v0M11 5v0M8 8v0M5 11v0M11 11v0" stroke-width="2.4"/>',
    wand: '<path d="M3 13L11 5M10 2v3M13 4h-3M14 8h-2M7 2v0" /><path d="M9 3l4 4"/>',
    eye: '<path d="M1 8s3-5 7-5 7 5 7 5-3 5-7 5-7-5-7-5z"/><circle cx="8" cy="8" r="2"/>',
    refresh: '<path d="M13 8a5 5 0 1 1-2-4M13 2v3h-3"/>',
    globe: '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c-3 3-3 9 0 12M8 2c3 3 3 9 0 12"/>',
    menu: '<path d="M2 4h12M2 8h12M2 12h12"/>',
    pencil: '<path d="M2 14l1-4 8-8 3 3-8 8zM9 4l3 3"/>',
    brush: '<path d="M14 2L8 8"/><path d="M8 8c-3 0-3 2-4 3s-2 2-2 3c3 0 6-1 6-4z"/>',
    eraser: '<path d="M3 11l7-8 4 4-5 6H5zM6 14h8"/>',
    bucket: '<path d="M2 9l5-6 6 6-5 5zM7 3L5 1M13 11v2" /><path d="M14 11c1 1 1 3 0 3s-1-2 0-3"/>',
    picker: '<path d="M13 2l1 1-3 3 1 1-1 1-5-5 1-1 1 1zM7 8l-4 4v2h2l4-4"/>',
    line: '<path d="M2 14L14 2"/>', rect: '<rect x="2" y="3" width="12" height="10"/>', ellipse: '<ellipse cx="8" cy="8" rx="6" ry="4"/>',
    gradient: '<rect x="2" y="2" width="12" height="12"/><path d="M5 2v12M8 2v12M11 2v12" stroke-width="1"/>',
    hand: '<path d="M5 9V3M8 8V2M11 8V3M14 10V6M5 9L3 7M5 9v2c0 3 2 4 4 4s5-1 5-4"/>',
    undo: '<path d="M3 7h7a3 3 0 0 1 0 6H6M3 7l3-3M3 7l3 3"/>', redo: '<path d="M13 7H6a3 3 0 0 0 0 6h4M13 7l-3-3M13 7l-3 3"/>',
    layers: '<path d="M8 2L1 6l7 4 7-4zM1 9l7 4 7-4"/>', eyeoff: '<path d="M1 8s3-5 7-5 7 5 7 5-3 5-7 5-7-5-7-5z"/><circle cx="8" cy="8" r="2"/><path d="M2 14L14 2"/>',
    grid: '<path d="M2 2h12v12H2zM6 2v12M10 2v12M2 6h12M2 10h12"/>', mirror: '<path d="M8 1v14M5 4L2 8l3 4zM11 4l3 4-3 4z"/>',
    move: '<path d="M8 1v14M1 8h14M8 1L6 3M8 1l2 2M8 15l-2-2M8 15l2-2M1 8l2-2M1 8l2 2M15 8l-2-2M15 8l-2 2"/>',
    lock: '<rect x="3" y="7" width="10" height="7"/><path d="M5 7V4a3 3 0 0 1 6 0v3"/>', merge: '<path d="M3 3l5 5 5-5M3 13l5-5 5 5"/>',
    flipH: '<path d="M8 1v14M5 4L2 8l3 4zM11 4l3 4-3 4z"/>', flipV: '<path d="M1 8h14M4 5L8 2l4 3zM4 11l4 3 4-3z"/>',
    fit: '<path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/>', star: '<path d="M8 1l2 5h5l-4 3 2 5-5-3-5 3 2-5-4-3h5z"/>',
    save: '<path d="M2 2h10l2 2v10H2zM5 2v4h6V2M5 14v-5h6v5"/>', circle: '<circle cx="8" cy="8" r="6"/>',
    smile: '<circle cx="8" cy="8" r="6"/><path d="M5 10c2 2 4 2 6 0M5.5 6v1M10.5 6v1"/>', home: '<path d="M2 8l6-6 6 6M4 7v7h8V7"/>',
    sparkle: '<path d="M8 1v4M8 11v4M1 8h4M11 8h4M4 4l1 1M11 11l1 1M12 4l-1 1M5 11l-1 1"/>', pin: '<path d="M8 15V9M5 2h6l-1 4 2 3H4l2-3z"/>',
    swap: '<path d="M2 5h11M10 2l3 3-3 3M14 11H3M6 8l-3 3 3 3"/>', play: '<path d="M4 2l10 6-10 6z"/>', link: '<path d="M7 9a3 3 0 0 0 4 0l3-3a3 3 0 0 0-4-4L9 3M9 7a3 3 0 0 0-4 0L2 10a3 3 0 0 0 4 4l1-1"/>'
  };
  // Iconos del taller: siempre PNG en pixel art del juego (assets/ui), nada dibujado por código.
  var ICON_PNG = {plus:'mas',minus:'minimizar',x:'cerrar',check:'hecho',up:'subir',down:'descargar',left:'flecha_izq',right:'flecha_der',trash:'borrar',copy:'copiar',search:'buscar',upload:'subir',download:'descargar',crop:'recortar',warn:'aviso',info:'info',error:'error',edit:'editar',drag:'arrastrar',plug:'enchufe',file:'archivo',folder:'carpeta',dice:'dado',wand:'varita',eye:'ojo',refresh:'refrescar',globe:'idioma',menu:'arrastrar',pencil:'lapiz',brush:'pincel',eraser:'goma',bucket:'cubo',picker:'cuentagotas',line:'linea',rect:'rectangulo',ellipse:'elipse',gradient:'degradado',hand:'mano',undo:'deshacer',redo:'rehacer',layers:'capas',eyeoff:'ojo',grid:'cuadricula',mirror:'voltear',move:'mover',lock:'candado',merge:'capas',flipH:'voltear',flipV:'voltear',fit:'encajar',star:'estrella',save:'guardar',circle:'elipse',smile:'cara',home:'carpeta',sparkle:'chispa',pin:'candado',swap:'intercambiar',play:'flecha_der',link:'enchufe'};
  function icon(name, size) {
    var s = size || 16;
    var span = document.createElement('span');
    span.className = 'ico';
    var img = document.createElement('img');
    img.src = 'assets/ui/' + (ICON_PNG[name] || 'info') + '.png';
    img.alt = '';
    img.width = s; img.height = s;
    img.style.imageRendering = 'pixelated';
    if (name === 'flipV') img.style.transform = 'rotate(90deg)';
    if (name === 'eyeoff') img.style.opacity = '.45';
    span.appendChild(img);
    return span;
  }


  // ------------------------------------------------------------------ toasts
  var toastBox = null;
  function toast(msg, kind, ms) {
    if (!toastBox) { toastBox = h('div', { class: 'toasts', 'aria-live': 'polite' }); document.body.appendChild(toastBox); }
    var el = h('div', { class: 'toast ' + (kind || 'info') }, icon(kind === 'error' ? 'error' : kind === 'warn' ? 'warn' : kind === 'ok' ? 'check' : 'info', 16), h('span', null, msg));
    toastBox.appendChild(el);
    setTimeout(function () { el.classList.add('out'); setTimeout(function () { el.remove(); }, 300); }, ms || (kind === 'error' ? 6000 : 3200));
  }

  // ------------------------------------------------------------------ diálogos
  var modalStack = [];
  function modal(opts) {
    var back = h('div', { class: 'modal-back' });
    var box = h('div', { class: 'modal panel' + (opts.wide ? ' wide' : '') + (opts.cls ? ' ' + opts.cls : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title || '' });
    var head = h('div', { class: 'modal-head' }, h('h2', null, opts.title || ''),
      h('button', { class: 'btn ghost sm icon-only', title: t('Cerrar'), 'aria-label': t('Cerrar'), onclick: function () { api.close(); } }, icon('x')));
    var body = h('div', { class: 'modal-body' }, opts.body);
    var foot = null;
    if (opts.buttons && opts.buttons.length) {
      foot = h('div', { class: 'modal-foot' }, opts.buttons.map(function (b) {
        return h('button', { class: 'btn ' + (b.kind || ''), onclick: function () { var r = b.onClick ? b.onClick(api) : null; if (b.close !== false && r !== false) api.close(b.value); } }, b.label);
      }));
    }
    box.appendChild(head); box.appendChild(body); if (foot) box.appendChild(foot);
    back.appendChild(box);
    var prevFocus = document.activeElement;
    var api = {
      el: box, body: body, closed: false,
      close: function (v) {
        if (api.closed) return; api.closed = true;
        modalStack.splice(modalStack.indexOf(api), 1);
        back.classList.add('out');
        setTimeout(function () { back.remove(); }, 160);
        document.body.classList.toggle('modal-open', modalStack.length > 0);
        if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (e) { /* nada */ }
        if (opts.onClose) opts.onClose(v);
      }
    };
    back.addEventListener('mousedown', function (e) { if (e.target === back && !opts.sticky) api.close(); });
    modalStack.push(api);
    document.body.appendChild(back);
    document.body.classList.add('modal-open');
    var first = box.querySelector('[autofocus], input, textarea, select, button.primary');
    if (first && !opts.noFocus) try { first.focus(); } catch (e) { /* nada */ }
    return api;
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && modalStack.length) { modalStack[modalStack.length - 1].close(); e.stopPropagation(); }
  }, true);
  function confirmDialog(msg, opts) {
    opts = opts || {};
    return new Promise(function (res) {
      var done = false;
      function fin(v) { if (!done) { done = true; res(v); } }
      modal({ title: opts.title || t('Confirmar'), body: h('p', { class: 'dlg-msg' }, msg), onClose: function () { fin(false); },
        buttons: [{ label: opts.no || t('Cancelar'), kind: 'ghost', onClick: function () { fin(false); } },
          { label: opts.yes || t('Aceptar'), kind: opts.danger ? 'danger' : 'primary', onClick: function () { fin(true); } }] });
    });
  }
  function promptDialog(label, value, opts) {
    opts = opts || {};
    return new Promise(function (res) {
      var done = false;
      function fin(v) { if (!done) { done = true; res(v); } }
      var input = h('input', { type: 'text', value: value || '', class: 'inp', autofocus: true, maxlength: opts.max || 80 });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { fin(input.value); m.close(); } });
      var m = modal({ title: opts.title || label, body: [h('label', { class: 'dlg-msg' }, label), input], onClose: function () { fin(null); },
        buttons: [{ label: t('Cancelar'), kind: 'ghost', onClick: function () { fin(null); } }, { label: t('Aceptar'), kind: 'primary', onClick: function () { fin(input.value); } }] });
      setTimeout(function () { input.select(); }, 30);
    });
  }

  // ------------------------------------------------------------------ controles de formulario
  function field(label, control, hint, cls) {
    return h('label', { class: 'field ' + (cls || '') }, h('span', { class: 'lbl' }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
  }
  function fieldDiv(label, control, hint, cls) {
    return h('div', { class: 'field ' + (cls || '') }, h('span', { class: 'lbl' }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
  }
  function option(v, l, sel) { return h('option', { value: v, selected: sel }, l); }
  /** select: opts [{v,l}] */
  function select(opts, value, onChange, cls) {
    var s = h('select', { class: 'inp ' + (cls || '') }, opts.map(function (o) { return option(o.v, o.l, String(o.v) === String(value)); }));
    s.addEventListener('change', function () { onChange(s.value); });
    return s;
  }
  function textInput(value, onInput, o) {
    o = o || {};
    var el = h(o.multiline ? 'textarea' : 'input', { class: 'inp' + (o.cls ? ' ' + o.cls : ''), value: value == null ? '' : value, placeholder: o.placeholder || '', maxlength: o.max, rows: o.rows, spellcheck: o.spell === false ? 'false' : 'true', type: o.multiline ? null : 'text', autocomplete: 'off' });
    el.addEventListener('input', function () { onInput(el.value, el); });
    return el;
  }
  function numInput(value, onInput, o) {
    o = o || {};
    var el = h('input', { class: 'inp num', type: 'number', value: value == null ? '' : value, min: o.min, max: o.max, step: o.step || 1, inputmode: 'decimal' });
    el.addEventListener('input', function () {
      var v = el.value === '' ? null : parseFloat(el.value);
      onInput(v != null && isFinite(v) ? v : null, el);
    });
    return el;
  }
  /** contador con - / + */
  function stepper(value, onChange, o) {
    o = o || {};
    var min = o.min != null ? o.min : 0, max = o.max != null ? o.max : 99, step = o.step || 1;
    var inp = h('input', { class: 'inp num', type: 'number', value: value, min: min, max: max, step: step });
    function set(v) {
      if (!isFinite(v)) return;
      v = Math.max(min, Math.min(max, Math.round(v / step) * step));
      v = Math.round(v * 1000) / 1000;
      inp.value = v; onChange(v);
    }
    inp.addEventListener('input', function () { var v = parseFloat(inp.value); if (isFinite(v)) { onChange(Math.max(min, Math.min(max, v))); } });
    inp.addEventListener('change', function () { var v = parseFloat(inp.value); set(isFinite(v) ? v : min); });
    var minus = h('button', { class: 'btn ghost sm icon-only', type: 'button', 'aria-label': '-', onclick: function () { set(parseFloat(inp.value || 0) - step); } }, icon('minus', 12));
    var plus = h('button', { class: 'btn ghost sm icon-only', type: 'button', 'aria-label': '+', onclick: function () { set(parseFloat(inp.value || 0) + step); } }, icon('plus', 12));
    var w = h('div', { class: 'stepper' }, minus, inp, plus);
    w.setValue = function (v) { inp.value = v; };
    return w;
  }
  function toggle(label, value, onChange, hint) {
    var cb = h('input', { type: 'checkbox', checked: value });
    cb.addEventListener('change', function () { onChange(cb.checked); });
    return h('label', { class: 'toggle', title: hint || '' }, cb, h('span', { class: 'sw' }), h('span', { class: 'tl' }, label));
  }
  /** grupo de fichas seleccionables. opts [{v,l,icon,color,title}] */
  function chips(opts, value, onChange, o) {
    o = o || {};
    var wrap = h('div', { class: 'chips ' + (o.cls || ''), role: o.multi ? 'group' : 'radiogroup' });
    function isOn(v) { return o.multi ? (value || []).indexOf(v) >= 0 : String(v) === String(value); }
    function paint() { $$('.chip', wrap).forEach(function (c, i) { c.classList.toggle('on', isOn(opts[i].v)); c.setAttribute('aria-pressed', isOn(opts[i].v)); }); }
    opts.forEach(function (op) {
      var b = h('button', { type: 'button', class: 'chip', title: op.title || '', style: op.color ? '--c:' + op.color : '', onclick: function () {
        if (o.multi) { var i = value.indexOf(op.v); if (i >= 0) value.splice(i, 1); else value.push(op.v); onChange(value); }
        else { value = op.v; onChange(op.v); }
        paint();
      } }, op.icon || null, h('span', null, op.l));
      wrap.appendChild(b);
    });
    paint();
    wrap.setValue = function (v) { value = v; paint(); };
    return wrap;
  }
  function slider(value, min, max, step, onInput, o) {
    o = o || {};
    var s = h('input', { type: 'range', class: 'range', min: min, max: max, step: step, value: value, style: o.color ? '--c:' + o.color : '' });
    s.addEventListener('input', function () { onInput(parseFloat(s.value)); });
    return s;
  }
  function section(title, content, open, id) {
    var d = h('details', { class: 'sec', open: open !== false, 'data-id': id || '' }, h('summary', null, h('span', null, title)), h('div', { class: 'sec-body' }, content));
    return d;
  }
  function btn(label, onClick, o) {
    o = o || {};
    return h('button', { type: 'button', class: 'btn ' + (o.kind || '') + (o.sm ? ' sm' : '') + (o.icon && !label ? ' icon-only' : ''), title: o.title || '', 'aria-label': o.title || label || '', disabled: o.disabled, onclick: onClick },
      o.icon ? icon(o.icon, o.iconSize || 16) : null, label ? h('span', null, label) : null);
  }
  function debounce(fn, ms) { var id; return function () { var a = arguments, self = this; clearTimeout(id); id = setTimeout(function () { fn.apply(self, a); }, ms); }; }

  // ------------------------------------------------------------------ descargas
  function download(name, blobOrBytes, mime) {
    var blob = blobOrBytes instanceof Blob ? blobOrBytes : new Blob([blobOrBytes], { type: mime || 'application/octet-stream' });
    var url = URL.createObjectURL(blob);
    var a = h('a', { href: url, download: name, style: 'display:none' });
    document.body.appendChild(a); a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 4000);
  }
  function canvasBlob(canvas, type) {
    return new Promise(function (res, rej) {
      try { canvas.toBlob(function (b) { b ? res(b) : rej(new Error('toBlob')); }, type || 'image/png'); }
      catch (e) { rej(e); }
    });
  }

  // ------------------------------------------------------------------ almacenamiento: localStorage + IndexedDB
  var LS = {
    ok: true,
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { LS.ok = false; return false; } },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) { /* nada */ } }
  };
  var IDB = {
    db: null, failed: false, mem: {},
    open: function () {
      if (IDB.db || IDB.failed) return Promise.resolve(IDB.db);
      return new Promise(function (res) {
        try {
          var rq = indexedDB.open('vesperal-editor', 1);
          rq.onupgradeneeded = function () { rq.result.createObjectStore('images'); };
          rq.onsuccess = function () { IDB.db = rq.result; res(IDB.db); };
          rq.onerror = rq.onblocked = function () { IDB.failed = true; res(null); };
        } catch (e) { IDB.failed = true; res(null); }
      });
    },
    tx: function (mode, fn) {
      return IDB.open().then(function (db) {
        if (!db) return fn(null);
        return new Promise(function (res, rej) {
          var tx = db.transaction('images', mode), st = tx.objectStore('images');
          var r = fn(st);
          tx.oncomplete = function () { res(r && r.result !== undefined ? r.result : undefined); };
          tx.onerror = tx.onabort = function () { rej(tx.error); };
        });
      });
    },
    // La copia en memoria solo se usa si IndexedDB no está disponible (evita duplicar imágenes grandes en RAM).
    put: function (k, v) {
      return IDB.open().then(function (db) {
        if (!db) { IDB.mem[k] = v; return; }
        return IDB.tx('readwrite', function (st) { return st ? st.put(v, k) : null; }).catch(function () { IDB.failed = true; IDB.mem[k] = v; });
      });
    },
    /** Lee varias claves en una sola transacción (mucho más rápido que una por una). -> {clave: valor} */
    getMany: function (keys) {
      return IDB.open().then(function (db) {
        var out = {};
        keys.forEach(function (k) { if (IDB.mem[k]) out[k] = IDB.mem[k]; });
        if (!db || !keys.length) return out;
        return new Promise(function (res) {
          try {
            var tx = db.transaction('images', 'readonly'), st = tx.objectStore('images');
            keys.forEach(function (k) { var rq = st.get(k); rq.onsuccess = function () { if (rq.result) out[k] = rq.result; }; });
            tx.oncomplete = function () { res(out); }; tx.onerror = tx.onabort = function () { res(out); };
          } catch (e) { res(out); }
        });
      });
    },
    get: function (k) {
      return IDB.tx('readonly', function (st) { return st ? st.get(k) : null; }).then(function (v) { return v || IDB.mem[k] || null; }).catch(function () { return IDB.mem[k] || null; });
    },
    del: function (k) { delete IDB.mem[k]; return IDB.tx('readwrite', function (st) { return st ? st.delete(k) : null; }).catch(function () { /* nada */ }); },
    keys: function (prefix) {
      return IDB.tx('readonly', function (st) { return st ? st.getAllKeys() : null; }).then(function (ks) {
        ks = ks || []; Object.keys(IDB.mem).forEach(function (k) { if (ks.indexOf(k) < 0) ks.push(k); });
        return ks.filter(function (k) { return String(k).indexOf(prefix) === 0; });
      }).catch(function () { return Object.keys(IDB.mem).filter(function (k) { return k.indexOf(prefix) === 0; }); });
    }
  };

  // Imágenes del proyecto: blob en IndexedDB, elemento <img> decodificado y URL en memoria.
  var Img = {
    pid: '', items: new Map(),
    decode: function (blob) {
      return new Promise(function (res, rej) {
        var url = URL.createObjectURL(blob);
        var el = new Image();
        el.onload = function () { res({ el: el, url: url, w: el.naturalWidth, h: el.naturalHeight }); };
        el.onerror = function () { URL.revokeObjectURL(url); rej(new Error('Imagen no válida')); };
        el.src = url;
      });
    },
    MAX_DIM: 4096,
    /** Reduce una imagen enorme (fotos de móvil, 8000 px...) antes de guardarla: ahorra RAM e IndexedDB. */
    shrink: function (blob, d) {
      var m = Img.MAX_DIM;
      if (d.w <= m && d.h <= m) return Promise.resolve(null);
      var k = m / Math.max(d.w, d.h), w = Math.max(1, Math.round(d.w * k)), h2 = Math.max(1, Math.round(d.h * k));
      var c = document.createElement('canvas'); c.width = w; c.height = h2;
      var x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; x.drawImage(d.el, 0, 0, w, h2);
      return canvasBlob(c).catch(function () { return null; });
    },
    add: function (blob, name) {
      return Img.decode(blob).then(function (d) {
        return Img.shrink(blob, d).then(function (small) {
          if (!small) return d;
          try { URL.revokeObjectURL(d.url); } catch (e) { /* nada */ }
          blob = small; return Img.decode(small);
        });
      }).then(function (d) {
        var id = 'i' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
        var rec = { id: id, blob: blob, name: name || 'imagen', el: d.el, url: d.url, w: d.w, h: d.h };
        Img.items.set(id, rec);
        IDB.put(Img.pid + '/' + id, { blob: blob, name: rec.name, w: d.w, h: d.h });
        return id;
      });
    },
    addCanvas: function (canvas, name) { return canvasBlob(canvas).then(function (b) { return Img.add(b, name || 'dibujo.png'); }); },
    get: function (id) { return Img.items.get(id) || null; },
    has: function (id) { return Img.items.has(id); },
    release: function () { Img.items.forEach(function (r) { try { URL.revokeObjectURL(r.url); } catch (e) { /* nada */ } }); Img.items.clear(); },
    load: function (pid, ids) {
      Img.release(); Img.pid = pid;
      return IDB.getMany(ids.map(function (id) { return pid + '/' + id; })).then(function (recs) {
        // decodificación con un máximo de 4 a la vez para no bloquear la interfaz con mods grandes
        var queue = ids.slice(), running = 0;
        return new Promise(function (res) {
          function next() {
            if (!queue.length && !running) { res(); return; }
            while (running < 4 && queue.length) {
              (function (id) {
                running++;
                var rec = recs[pid + '/' + id];
                var p = rec && rec.blob ? Img.decode(rec.blob).then(function (d) { Img.items.set(id, { id: id, blob: rec.blob, name: rec.name || 'imagen', el: d.el, url: d.url, w: d.w, h: d.h }); }).catch(function () { /* imagen dañada */ }) : Promise.resolve();
                p.then(function () { running--; next(); });
              })(queue.shift());
            }
          }
          next();
        });
      });
    },
    copyProject: function (fromPid, toPid, ids) {
      return Promise.all(ids.map(function (id) { return IDB.get(fromPid + '/' + id).then(function (rec) { if (rec) return IDB.put(toPid + '/' + id, rec); }); }));
    },
    dropProject: function (pid) { return IDB.keys(pid + '/').then(function (ks) { return Promise.all(ks.map(function (k) { return IDB.del(k); })); }); },
    prune: function (pid, keep) {
      return IDB.keys(pid + '/').then(function (ks) { return Promise.all(ks.filter(function (k) { return keep.indexOf(k.slice(pid.length + 1)) < 0; }).map(function (k) { return IDB.del(k); })); });
    }
  };

  // Documentos del estudio de dibujo (capas): {w,h,layers:[{id,name,visible,opacity,blend,lock,blob}]} en IndexedDB.
  var Docs = {
    newId: function () { return 'd' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3); },
    save: function (id, doc) { return IDB.put(Img.pid + '/' + id, { doc: doc }); },
    load: function (id) { return IDB.get(Img.pid + '/' + id).then(function (r) { return r && r.doc ? r.doc : null; }); }
  };

  root.UI = { t: t, tt: tt, setLang: setLang, getLang: getLang, EN: EN, h: h, $: $, $$: $$, clear: clear, icon: icon, toast: toast, modal: modal, confirm: confirmDialog, prompt: promptDialog,
    field: field, fieldDiv: fieldDiv, select: select, textInput: textInput, numInput: numInput, stepper: stepper, toggle: toggle, chips: chips, slider: slider, section: section, btn: btn,
    debounce: debounce, download: download, canvasBlob: canvasBlob, LS: LS, IDB: IDB, Img: Img, Docs: Docs };
})(typeof self !== 'undefined' ? self : this);
