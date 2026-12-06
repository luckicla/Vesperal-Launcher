'use strict';
// Piezas de interfaz compartidas: DOM, botones del juego, iconos de pixeles, avisos, dialogos y formatos.
(function () {
  const t = (k, v) => window.I18N.t(k, v);

  // ------------------------------------------------------------ DOM
  function h(tag, props) {
    const el = document.createElement(tag);
    if (props) {
      for (const k of Object.keys(props)) {
        const v = props[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (let i = 2; i < arguments.length; i++) {
      const kids = Array.isArray(arguments[i]) ? arguments[i] : [arguments[i]];
      for (const c of kids) {
        if (c === null || c === undefined || c === false) continue;
        el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      }
    }
    return el;
  }

  // ------------------------------------------------------------ iconos de pixeles (rect x,y,w,h en una rejilla de 12)
  const ICONS = {
    download: [[5, 0, 2, 6], [3, 6, 6, 1], [4, 7, 4, 1], [5, 8, 2, 1], [1, 9, 2, 3], [9, 9, 2, 3], [1, 10, 10, 2]],
    sliders: [[1, 2, 10, 1], [7, 1, 2, 3], [1, 6, 10, 1], [3, 5, 2, 3], [1, 10, 10, 1], [8, 9, 2, 3]],
    check: [[1, 6, 2, 2], [3, 8, 2, 2], [5, 6, 2, 2], [7, 4, 2, 2], [9, 2, 2, 2]],
    warn: [[5, 1, 2, 1], [5, 2, 2, 1], [4, 3, 4, 1], [4, 4, 4, 1], [3, 5, 6, 1], [3, 6, 6, 1], [2, 7, 8, 1], [2, 8, 8, 1], [1, 9, 10, 2]],
    left: [[7, 1, 2, 2], [5, 3, 2, 2], [3, 5, 2, 2], [5, 7, 2, 2], [7, 9, 2, 2]],
    right: [[3, 1, 2, 2], [5, 3, 2, 2], [7, 5, 2, 2], [5, 7, 2, 2], [3, 9, 2, 2]],
    retry: [[3, 1, 6, 2], [1, 3, 2, 5], [9, 3, 2, 3], [7, 6, 4, 1], [8, 7, 2, 1], [3, 9, 5, 2]],
    globe: [[4, 1, 4, 1], [2, 2, 8, 1], [1, 3, 10, 1], [1, 4, 10, 1], [1, 5, 10, 2], [1, 7, 10, 1], [1, 8, 10, 1], [2, 9, 8, 1], [4, 10, 4, 1]],
  };
  function svgIcon(name, size) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('width', String(size || 16));
    svg.setAttribute('height', String(size || 16));
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.setAttribute('class', 'svgi');
    svg.setAttribute('aria-hidden', 'true');
    for (const r of ICONS[name] || []) {
      const e = document.createElementNS(ns, 'rect');
      e.setAttribute('x', r[0]); e.setAttribute('y', r[1]); e.setAttribute('width', r[2]); e.setAttribute('height', r[3]);
      e.setAttribute('fill', 'currentColor');
      svg.appendChild(e);
    }
    return svg;
  }

  // ------------------------------------------------------------ boton con el aspecto de T.button del juego
  // o: {style: gold|green|danger|ghost|accent, size: sm|xs|lg, icon (png), svg (icono de pixeles), pulse, sel, disp, fs, w, disabled, title, onClick}
  function btn(label, o) {
    o = o || {};
    const cls = ['btn', o.style, o.size, o.pulse && 'pulse', o.sel && 'sel', o.disp && 'disp'].filter(Boolean).join(' ');
    const b = h('button', { class: cls, type: 'button', disabled: o.disabled, title: o.title, 'aria-label': o.title || label || null, onclick: o.onClick },
      h('i', { class: 's' }), h('i', { class: 'e' }),
      h('span', { class: 'f' },
        o.icon ? h('img', { class: 'ic', src: 'assets/icons/' + o.icon + '.png', alt: '' }) : null,
        o.svg ? svgIcon(o.svg, o.svgSize || 16) : null,
        label ? h('span', { class: 't', text: label }) : null));
    if (o.fs) b.style.setProperty('--fs', o.fs + 'px');
    if (o.w) b.style.width = o.w + 'px';
    b.style.setProperty('--delay', '-' + (Math.random() * 3.2).toFixed(2) + 's');
    return b;
  }

  // ------------------------------------------------------------ avisos
  function toast(msg, kind) {
    const root = document.getElementById('toasts');
    while (root.children.length >= 4) root.removeChild(root.firstChild);
    const el = h('div', { class: 'panel sm flat toast ' + (kind || 'info'), role: 'status' }, msg);
    root.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 4500);
  }

  // ------------------------------------------------------------ dialogos
  // Mientras hay un dialogo abierto el editor (una vista nativa encima de la web) se oculta: ver app.js.
  const UI = { modalOpen: 0, onModalChange: () => {} };
  function modalDelta(d) { UI.modalOpen += d; try { UI.onModalChange(); } catch (e) { /* nada */ } }

  // Dialogo generico: content es un nodo; devuelve {close}. onClose(valor) al cerrar.
  function openModal(content, opts) {
    opts = opts || {};
    const root = document.getElementById('modal-root');
    modalDelta(1);
    const prevFocus = document.activeElement;
    let closed = false;
    const close = (v) => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      root.replaceChildren();
      modalDelta(-1);
      if (prevFocus && prevFocus.focus) { try { prevFocus.focus(); } catch (e) { /* nada */ } }
      if (opts.onClose) opts.onClose(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(false); }
      else if (opts.onKey) opts.onKey(e);
    };
    const ov = h('div', { class: 'overlay', onmousedown: (e) => { if (e.target === ov) close(false); } }, content);
    root.replaceChildren(ov);
    document.addEventListener('keydown', onKey, true);
    return { close };
  }

  function confirmDialog(title, body, yes, danger) {
    return new Promise((resolve) => {
      let api;
      const panel = h('div', { class: 'panel gold modal', role: 'dialog', 'aria-modal': 'true' },
        h('h3', { class: 'outline', text: title }),
        h('p', { text: body }),
        h('div', { class: 'row' },
          btn(t('cancel'), { style: 'ghost', size: 'sm', onClick: () => api.close(false) }),
          btn(yes, { style: danger === false ? 'green' : 'danger', size: 'sm', onClick: () => api.close(true) })));
      api = openModal(panel, { onClose: resolve });
    });
  }

  // ------------------------------------------------------------ formatos
  const fmtMB = (n) => (n / 1048576).toFixed(n >= 104857600 ? 0 : 1) + ' MB';
  function fmtSize(n) {
    if (n >= 1073741824) return (n / 1073741824).toFixed(2) + ' GB';
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    return Math.max(1, Math.round(n / 1024)) + ' KB';
  }
  const fmtSpeed = (bps) => (bps >= 1048576 ? (bps / 1048576).toFixed(1) + ' MB/s' : Math.round(bps / 1024) + ' KB/s');
  function fmtDur(sec) {
    sec = Math.max(0, Math.round(sec));
    if (sec < 60) return sec + ' s';
    if (sec < 3600) return Math.floor(sec / 60) + ' min ' + (sec % 60) + ' s';
    return Math.floor(sec / 3600) + ' h ' + Math.floor((sec % 3600) / 60) + ' min';
  }
  function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString(window.I18N.lang === 'en' ? 'en-GB' : 'es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function cmpVer(a, b) {
    const pa = String(a).replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b).replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || 0, y = pb[i] || 0;
      if (x !== y) return x > y ? 1 : -1;
    }
    return 0;
  }
  // '#rrggbb' -> 'r, g, b'
  function rgb(hex) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return '255, 199, 107';
    const n = parseInt(m[1], 16);
    return ((n >> 16) & 255) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255);
  }

  Object.assign(UI, { h, btn, svgIcon, toast, openModal, confirmDialog, fmtMB, fmtSize, fmtSpeed, fmtDur, fmtDate, cmpVer, rgb });
  window.UI = UI;
})();
