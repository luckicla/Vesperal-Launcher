/* Vesperal · Taller de mods — Estudio de dibujo integrado.
 * Lienzo a la resolución de la carta, capas, lápiz de píxel y pincel, goma, cubo, cuentagotas, líneas/rectángulos/elipses,
 * degradado, simetría, cuadrícula, paletas, importar imagen con mover/escalar/rotar, deshacer/rehacer, atajos,
 * táctil y lápiz (pointer events con presión). Sin librerías.
 *
 *   Studio.open({ title, w, h, doc, baseCanvas, guides(ctx,z), guideLabel, mask:'circle'|'', base (catálogo), onSave(canvas, docProvider) -> Promise })
 */
(function (root) {
  'use strict';
  var U = root.UI, h = U.h, t = U.t, icon = U.icon;
  var Studio = root.Studio = {};
  var PAL_KEY = 'vesperal-editor/palette';
  var BLENDS = [['source-over', 'Normal'], ['multiply', 'Multiplicar'], ['screen', 'Pantalla'], ['overlay', 'Superponer'], ['lighter', 'Sumar']];
  var SNAPS = [1, 2, 3, 4, 6, 8];
  var HIST_BYTES = 160 * 1024 * 1024;

  // ------------------------------------------------------------------ utilidades
  function mkCanvas(w, hh) { var c = document.createElement('canvas'); c.width = w; c.height = hh; c.getContext('2d', { willReadFrequently: true }); return c; }
  function clone(cv) { var c = mkCanvas(cv.width, cv.height); c.getContext('2d').drawImage(cv, 0, 0); return c; }
  function hex2rgb(hex) { return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]; }
  function rgb2hex(r, g, b) { function x(n) { n = Math.max(0, Math.min(255, Math.round(n))); return (n < 16 ? '0' : '') + n.toString(16); } return '#' + x(r) + x(g) + x(b); }
  function rgba(hex, a) { var c = hex2rgb(hex); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (a == null ? 1 : a) + ')'; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function mixc(a, b, k) { return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
  function f2hex(c) { return rgb2hex(c[0] * 255, c[1] * 255, c[2] * 255); }
  function lsGet(k, d) { try { return JSON.parse(U.LS.get(k)) || d; } catch (e) { return d; } }

  /** Paletas del juego: un grado por palo, rarezas, pergamino y oro. */
  function gamePalettes(base) {
    var out = [], W = [1, 1, 1], B = [0, 0, 0], GOLD = [1, .78, .42], PAPER = [.96, .92, .84], INK = [.03, .02, .04];
    ((base && base.suits) || []).forEach(function (su) {
      var c = su.color, d = su.dark;
      out.push({ id: 'suit' + su.id, name: su.name, en: su.en, colors: [mixc(d, B, .55), d, mixc(d, c, .5), mixc(c, B, .35), c, mixc(c, W, .35), mixc(c, W, .7), GOLD, PAPER, INK].map(f2hex) });
    });
    out.push({ id: 'rar', name: 'Rarezas', en: 'Rarities', colors: ((base && base.rarities) || []).map(function (r) { return f2hex(r.color); }).concat([f2hex(mixc(GOLD, B, .4)), f2hex(PAPER)]) });
    out.push({ id: 'parch', name: 'Pergamino y oro', en: 'Parchment and gold', colors: [[.96, .92, .84], [.86, .78, .62], [.95, .90, .78], [.80, .62, .28], [.85, .68, .32], [.55, .12, .08], [.38, .27, .18], [.17, .10, .07], [.08, .05, .04], [.05, .035, .07]].map(f2hex) });
    out.push({ id: 'metal', name: 'Bronce, plata y oro', en: 'Bronze, silver and gold', colors: [[.45, .26, .12], [.72, .45, .2], [.88, .62, .35], [.55, .58, .66], [.78, .8, .86], [.94, .95, .98], [.62, .44, .12], [1, .78, .42], [1, .92, .65], [.3, .2, .08]].map(f2hex) });
    return out;
  }

  // ------------------------------------------------------------------ apertura
  Studio.open = function (o) {
    var W = o.w, H = o.h;
    var st = {
      layers: [], cur: 0, tool: 'pencil', fg: '#ffffff', bg: '#000000', fgA: 1, size: 1, hard: .8, flow: 1, snap: 1, symH: false, symV: false,
      tol: 24, contig: true, sampleAll: false, filled: false, aa: false, grad: 'linear', gradEnd: 'bg', eraseRound: false, grid: false, guides: !!o.guides && o.guidesOn !== false,
      z: 1, ox: 0, oy: 0, hist: [], hpos: 0, histBytes: 0, dirty: false, space: false, ptrs: {}, stroke: null, xf: null, hover: null, penSeen: false, recent: [], palId: 'suit1',
      customPal: lsGet(PAL_KEY, ['#000000', '#ffffff', '#ffc76b', '#e65c29']), delPal: false, hist0: 0
    };
    var tools = [
      { id: 'pencil', key: 'n', ic: 'pencil', l: t('Lápiz de píxel') }, { id: 'brush', key: 'b', ic: 'brush', l: t('Pincel suave') },
      { id: 'eraser', key: 'e', ic: 'eraser', l: t('Goma') }, { id: 'bucket', key: 'f', ic: 'bucket', l: t('Cubo de relleno') },
      { id: 'picker', key: 'i', ic: 'picker', l: t('Cuentagotas') }, { id: 'line', key: 'l', ic: 'line', l: t('Línea') },
      { id: 'rect', key: 'r', ic: 'rect', l: t('Rectángulo') }, { id: 'ellipse', key: 'o', ic: 'ellipse', l: t('Elipse') },
      { id: 'gradient', key: 'd', ic: 'gradient', l: t('Degradado') }, { id: 'move', key: 'm', ic: 'move', l: t('Mover capa') },
      { id: 'hand', key: 'h', ic: 'hand', l: t('Mano (desplazar)') }
    ];

    // ---------------- capas
    var lid = 0;
    function newLayer(name, cv) { return { id: 'L' + (++lid), name: name || t('Capa {0}', lid), visible: true, opacity: 1, blend: 'source-over', lock: false, cv: cv || mkCanvas(W, H) }; }
    function L() { return st.layers[st.cur]; }
    function layerCtx(l) { return (l || L()).cv.getContext('2d', { willReadFrequently: true }); }

    // ---------------- historial
    function pushHist(e) {
      st.hist.length = st.hpos;
      st.hist.push(e); st.hpos = st.hist.length; st.histBytes += e.bytes || 0; st.dirty = true;
      while (st.hist.length > 1 && (st.hist.length > 120 || st.histBytes > HIST_BYTES)) { var d = st.hist.shift(); st.histBytes -= d.bytes || 0; st.hpos--; }
      paintTop(); thumbsSoon();
    }
    function undo() {
      if (st.xf) { cancelXf(); return; }
      if (st.hpos <= 0) return; st.hpos--; st.hist[st.hpos].undo(); st.dirty = true; afterHist();
    }
    function redo() { if (st.xf || st.hpos >= st.hist.length) return; st.hist[st.hpos].redo(); st.hpos++; st.dirty = true; afterHist(); }
    function afterHist() { if (st.cur >= st.layers.length) st.cur = st.layers.length - 1; paintLayers(); paintTop(); render(); }
    /** Entrada de historial por diferencia de píxeles entre `base` (antes) y la capa (ahora). */
    function commitPixels(l, base) {
      var a = base.getContext('2d').getImageData(0, 0, W, H), b = layerCtx(l).getImageData(0, 0, W, H);
      var A = new Uint32Array(a.data.buffer), B = new Uint32Array(b.data.buffer);
      var x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (var y = 0; y < H; y++) {
        var row = y * W;
        for (var x = 0; x < W; x++) if (A[row + x] !== B[row + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      if (x1 < 0) return false;
      var w = x1 - x0 + 1, hh = y1 - y0 + 1;
      var before = base.getContext('2d').getImageData(x0, y0, w, hh), after = layerCtx(l).getImageData(x0, y0, w, hh);
      pushHist({
        bytes: w * hh * 8,
        undo: function () { layerCtx(l).putImageData(before, x0, y0); },
        redo: function () { layerCtx(l).putImageData(after, x0, y0); }
      });
      return true;
    }
    function snapshotLayer(l) { return clone(l.cv); }

    // ---------------- DOM
    var view = h('canvas', { class: 'st-view', tabindex: 0, 'aria-label': t('Lienzo de dibujo') });
    var vctx = view.getContext('2d');
    var stage = h('div', { class: 'st-stage' }, view);
    var toolbar = h('div', { class: 'st-tools', role: 'toolbar' });
    var topbar = h('div', { class: 'st-top' });
    var side = h('div', { class: 'st-side' });
    var statusBar = h('div', { class: 'st-status' });
    var root0 = h('div', { class: 'studio', role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title || t('Estudio de dibujo') },
      topbar, h('div', { class: 'st-body' }, toolbar, h('div', { class: 'st-center' }, stage, statusBar), side));
    document.body.appendChild(root0);
    document.body.classList.add('modal-open');
    var closed = false;

    // ---------------- composición
    var comp = mkCanvas(W, H);
    function composite(skipHidden) {
      var c = comp.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.clearRect(0, 0, W, H);
      st.layers.forEach(function (l) {
        if (!l.visible && !skipHidden) return;
        c.globalAlpha = l.opacity; c.globalCompositeOperation = l.blend; c.drawImage(l.cv, 0, 0);
      });
      c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
      return comp;
    }
    function flatten() { var c = mkCanvas(W, H); c.getContext('2d').drawImage(composite(), 0, 0); return c; }

    // ---------------- vista: zoom, desplazamiento, dibujo
    var raf = 0, dpr = 1;
    function render() { if (!raf) raf = requestAnimationFrame(function () { raf = 0; draw(); }); }
    function resize() {
      dpr = window.devicePixelRatio || 1;
      var r = stage.getBoundingClientRect();
      view.width = Math.max(10, Math.round(r.width * dpr)); view.height = Math.max(10, Math.round(r.height * dpr));
      view.style.width = r.width + 'px'; view.style.height = r.height + 'px';
      render();
    }
    function fit() {
      var r = stage.getBoundingClientRect();
      var z = Math.min((r.width - 30) / W, (r.height - 30) / H);
      st.z = z >= 1 ? Math.floor(z * 4) / 4 || 1 : z;
      st.ox = (r.width - W * st.z) / 2; st.oy = (r.height - H * st.z) / 2;
      paintTop(); render();
    }
    function zoomAt(cx, cy, nz) {
      nz = clamp(nz, .1, 64);
      var dx = (cx - st.ox) / st.z, dy = (cy - st.oy) / st.z;
      st.z = nz; st.ox = cx - dx * nz; st.oy = cy - dy * nz; paintTop(); render();
    }
    function zoomCenter(f) { var r = stage.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, st.z * f); }
    var checkerCv = (function () { var c = mkCanvas(16, 16), x = c.getContext('2d'); x.fillStyle = '#2a2038'; x.fillRect(0, 0, 16, 16); x.fillStyle = '#382c4b'; x.fillRect(0, 0, 8, 8); x.fillRect(8, 8, 8, 8); return c; })();
    function draw() {
      var cw = view.width, ch = view.height;
      vctx.setTransform(1, 0, 0, 1, 0, 0); vctx.clearRect(0, 0, cw, ch);
      vctx.fillStyle = '#0a0610'; vctx.fillRect(0, 0, cw, ch);
      vctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var z = st.z, x0 = st.ox, y0 = st.oy, dw = W * z, dh = H * z;
      // damero
      vctx.save(); vctx.beginPath(); vctx.rect(x0, y0, dw, dh); vctx.clip();
      vctx.fillStyle = vctx.createPattern(checkerCv, 'repeat'); vctx.fillRect(x0, y0, dw, dh);
      vctx.imageSmoothingEnabled = z < 1;
      vctx.drawImage(composite(), x0, y0, dw, dh);
      if (st.xf) drawXf(vctx);
      vctx.restore();
      vctx.lineWidth = 1; vctx.strokeStyle = 'rgba(255,199,107,.7)'; vctx.strokeRect(x0 - .5, y0 - .5, dw + 1, dh + 1);
      // cuadrícula de píxeles
      var gs = st.snap > 1 ? st.snap : 1;
      if (st.grid && z * gs >= 5) {
        vctx.save(); vctx.beginPath(); vctx.rect(x0, y0, dw, dh); vctx.clip();
        vctx.strokeStyle = z * gs >= 9 ? 'rgba(255,255,255,.2)' : 'rgba(255,255,255,.12)'; vctx.lineWidth = 1; vctx.beginPath();
        for (var gx = 0; gx <= W; gx += gs) { var px = Math.round(x0 + gx * z) + .5; vctx.moveTo(px, y0); vctx.lineTo(px, y0 + dh); }
        for (var gy = 0; gy <= H; gy += gs) { var py = Math.round(y0 + gy * z) + .5; vctx.moveTo(x0, py); vctx.lineTo(x0 + dw, py); }
        vctx.stroke(); vctx.restore();
      }
      // guías de la pieza (hueco de ilustración, texto...)
      if (st.guides && o.guides) { vctx.save(); vctx.translate(x0, y0); vctx.scale(z, z); vctx.lineWidth = 1.5 / z; vctx.font = (12 / z) + 'px sans-serif'; o.guides(vctx, z); vctx.restore(); }
      // simetría
      if (st.symH || st.symV) {
        vctx.save(); vctx.strokeStyle = 'rgba(102,199,255,.85)'; vctx.setLineDash([6, 4]); vctx.lineWidth = 1; vctx.beginPath();
        if (st.symH) { vctx.moveTo(x0 + dw / 2, y0); vctx.lineTo(x0 + dw / 2, y0 + dh); }
        if (st.symV) { vctx.moveTo(x0, y0 + dh / 2); vctx.lineTo(x0 + dw, y0 + dh / 2); }
        vctx.stroke(); vctx.restore();
      }
      // máscara circular (retratos)
      if (st.guides && o.mask === 'circle') {
        vctx.save(); vctx.beginPath(); vctx.rect(x0, y0, dw, dh); vctx.arc(x0 + dw / 2, y0 + dh / 2, Math.min(dw, dh) / 2, 0, Math.PI * 2, true); vctx.clip('evenodd');
        vctx.fillStyle = 'rgba(5,2,10,.62)'; vctx.fillRect(x0, y0, dw, dh); vctx.restore();
        vctx.strokeStyle = 'rgba(255,199,107,.85)'; vctx.lineWidth = 1.5; vctx.beginPath(); vctx.arc(x0 + dw / 2, y0 + dh / 2, Math.min(dw, dh) / 2, 0, Math.PI * 2); vctx.stroke();
      }
      if (st.xf) drawXfHandles(vctx);
      // cursor del pincel
      if (st.hover && !st.xf && /^(pencil|brush|eraser)$/.test(st.tool) && !st.space && !st.stroke) {
        var hp = st.hover, g = st.snap, sz = brushDim();
        vctx.save(); vctx.strokeStyle = 'rgba(255,255,255,.9)'; vctx.lineWidth = 1; vctx.setLineDash([]);
        if (st.tool === 'brush' || (st.tool === 'eraser' && st.eraseRound)) { vctx.beginPath(); vctx.arc(x0 + hp.x * z, y0 + hp.y * z, Math.max(1.5, sz * z / 2), 0, Math.PI * 2); vctx.stroke(); }
        else {
          var cx = Math.floor(hp.x / g), cy = Math.floor(hp.y / g), n = st.size, off = Math.floor((n - 1) / 2);
          vctx.strokeRect(x0 + (cx - off) * g * z + .5, y0 + (cy - off) * g * z + .5, n * g * z - 1, n * g * z - 1);
        }
        vctx.restore();
      }
      // vista previa del degradado
    }
    function brushDim() { return st.size * (st.tool === 'brush' ? 1 : st.snap); }

    // ---------------- coordenadas
    function toDoc(e) {
      var r = view.getBoundingClientRect();
      return { x: (e.clientX - r.left - st.ox) / st.z, y: (e.clientY - r.top - st.oy) / st.z };
    }
    function scr(e) { var r = view.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

    // ---------------- primitivas de dibujo (en píxeles del documento)
    function mirrors(x, y) {
      var out = [[x, y]];
      if (st.symH) out.push([W - x, y]);
      if (st.symV) out.push([x, H - y]);
      if (st.symH && st.symV) out.push([W - x, H - y]);
      return out;
    }
    function mirrorCell(cx, cy) {
      var g = st.snap, nw = Math.ceil(W / g), nh = Math.ceil(H / g), out = [[cx, cy]];
      if (st.symH) out.push([nw - 1 - cx, cy]);
      if (st.symV) out.push([cx, nh - 1 - cy]);
      if (st.symH && st.symV) out.push([nw - 1 - cx, nh - 1 - cy]);
      return out;
    }
    function setPaint(c, erase) {
      var l = L();
      if (erase) { c.globalCompositeOperation = 'destination-out'; c.fillStyle = '#000'; c.strokeStyle = '#000'; c.globalAlpha = 1; }
      else { c.globalCompositeOperation = l.lock ? 'source-atop' : 'source-over'; c.fillStyle = rgba(st.fg, st.fgA); c.strokeStyle = rgba(st.fg, st.fgA); c.globalAlpha = 1; }
    }
    function resetPaint(c) { c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.setLineDash([]); }
    /** Cuadrado de `size` celdas alrededor de la celda (cx,cy). */
    function plotCell(c, cx, cy, painted) {
      var g = st.snap, n = st.size, off = Math.floor((n - 1) / 2);
      mirrorCell(cx, cy).forEach(function (m) {
        if (painted) { var k = m[0] + ',' + m[1]; if (painted[k]) return; painted[k] = 1; }
        c.fillRect((m[0] - off) * g, (m[1] - off) * g, n * g, n * g);
      });
    }
    function bresenham(x0, y0, x1, y1, fn) {
      var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy, guard = 0;
      for (;;) {
        fn(x0, y0);
        if ((x0 === x1 && y0 === y1) || guard++ > 20000) break;
        var e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    }
    function stamp(c, x, y, d, pressure) {
      var r = Math.max(.5, d / 2), erase = st.tool === 'eraser', a = st.flow;
      mirrors(x, y).forEach(function (m) {
        if (st.hard >= .98) { c.beginPath(); c.arc(m[0], m[1], r, 0, Math.PI * 2); c.globalAlpha = a; c.fill(); }
        else {
          var g = c.createRadialGradient(m[0], m[1], r * st.hard, m[0], m[1], r);
          var col = erase ? '0,0,0' : hex2rgb(st.fg).join(',');
          g.addColorStop(0, 'rgba(' + col + ',' + (st.fgA * a) + ')'); g.addColorStop(1, 'rgba(' + col + ',0)');
          c.globalAlpha = 1; c.fillStyle = g; c.beginPath(); c.arc(m[0], m[1], r, 0, Math.PI * 2); c.fill();
        }
      });
    }
    function brushSeg(c, a, b, p0, p1) {
      var dist = Math.hypot(b.x - a.x, b.y - a.y), base = brushDim();
      var step = Math.max(.6, base * .12), n = Math.max(1, Math.ceil(dist / step));
      for (var i = (a.first ? 0 : 1); i <= n; i++) {
        var k = i / n, p = p0 + (p1 - p0) * k;
        var d = st.penSeen ? base * (.12 + .88 * p) : base;
        stamp(c, a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, d, p);
      }
    }
    function eraseSquareCells(c, cx, cy, painted) { plotCell(c, cx, cy, painted); }

    // formas (en celdas si no hay suavizado)
    function shapeCells(c, tool, a, b) {
      var g = st.snap, n = st.size, off = Math.floor((n - 1) / 2);
      var ax = Math.floor(a.x / g), ay = Math.floor(a.y / g), bx = Math.floor(b.x / g), by = Math.floor(b.y / g);
      function dot(cx, cy) { c.fillRect((cx - off) * g, (cy - off) * g, n * g, n * g); }
      if (tool === 'line') bresenham(ax, ay, bx, by, dot);
      else if (tool === 'rect') {
        var x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), y0 = Math.min(ay, by), y1 = Math.max(ay, by);
        if (st.filled) c.fillRect(x0 * g, y0 * g, (x1 - x0 + 1) * g, (y1 - y0 + 1) * g);
        else {
          var t2 = Math.min(n, Math.floor((x1 - x0 + 1) / 2) + 1, Math.floor((y1 - y0 + 1) / 2) + 1);
          c.fillRect(x0 * g, y0 * g, (x1 - x0 + 1) * g, t2 * g); c.fillRect(x0 * g, (y1 - t2 + 1) * g, (x1 - x0 + 1) * g, t2 * g);
          c.fillRect(x0 * g, y0 * g, t2 * g, (y1 - y0 + 1) * g); c.fillRect((x1 - t2 + 1) * g, y0 * g, t2 * g, (y1 - y0 + 1) * g);
        }
      } else if (tool === 'ellipse') {
        var ex0 = Math.min(ax, bx), ex1 = Math.max(ax, bx), ey0 = Math.min(ay, by), ey1 = Math.max(ay, by);
        var cx = (ex0 + ex1) / 2, cy = (ey0 + ey1) / 2, rx = (ex1 - ex0 + 1) / 2, ry = (ey1 - ey0 + 1) / 2;
        function inside(px, py, rxx, ryy) { var dx = (px + .5 - (cx + .5)) / rxx, dy = (py + .5 - (cy + .5)) / ryy; return dx * dx + dy * dy <= 1; }
        for (var py = ey0; py <= ey1; py++) for (var px = ex0; px <= ex1; px++) {
          var inn = inside(px, py, rx, ry);
          if (!inn) continue;
          if (st.filled) { c.fillRect(px * g, py * g, g, g); continue; }
          var rx2 = Math.max(.01, rx - n), ry2 = Math.max(.01, ry - n);
          if (!(rx - n > 0 && ry - n > 0) || !inside(px, py, rx2, ry2)) c.fillRect(px * g, py * g, g, g);
        }
      }
    }
    function shapeAA(c, tool, a, b) {
      var g = st.snap, lw = Math.max(1, st.size * g);
      c.lineWidth = lw; c.lineCap = 'round'; c.lineJoin = 'round';
      c.beginPath();
      if (tool === 'line') { c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); return; }
      if (tool === 'rect') { c.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); }
      else c.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.max(.5, Math.abs(b.x - a.x) / 2), Math.max(.5, Math.abs(b.y - a.y) / 2), 0, 0, Math.PI * 2);
      if (st.filled) c.fill(); else c.stroke();
    }
    function drawShape(c, tool, a, b) {
      setPaint(c, false);
      var pairs = [[a, b]];
      if (st.symH) pairs.push([{ x: W - a.x, y: a.y }, { x: W - b.x, y: b.y }]);
      if (st.symV) pairs.push([{ x: a.x, y: H - a.y }, { x: b.x, y: H - b.y }]);
      if (st.symH && st.symV) pairs.push([{ x: W - a.x, y: H - a.y }, { x: W - b.x, y: H - b.y }]);
      pairs.forEach(function (p) {
        if (st.aa) shapeAA(c, tool, p[0], p[1]);
        else shapeCells(c, tool, { x: Math.min(W - .001, Math.max(0, p[0].x)), y: Math.min(H - .001, Math.max(0, p[0].y)) }, { x: Math.min(W - .001, Math.max(0, p[1].x)), y: Math.min(H - .001, Math.max(0, p[1].y)) });
      });
      resetPaint(c);
    }
    function drawGradient(c, a, b) {
      var l = L();
      var d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d < 1) return;
      var g = st.grad === 'radial' ? c.createRadialGradient(a.x, a.y, 0, a.x, a.y, d) : c.createLinearGradient(a.x, a.y, b.x, b.y);
      g.addColorStop(0, rgba(st.fg, st.fgA));
      g.addColorStop(1, st.gradEnd === 'bg' ? rgba(st.bg, 1) : rgba(st.fg, 0));
      c.globalCompositeOperation = l.lock ? 'source-atop' : 'source-over'; c.fillStyle = g; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over';
    }
    function floodFill(x, y) {
      var l = L(), c = layerCtx(l);
      x = Math.floor(x); y = Math.floor(y);
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      var img = c.getImageData(0, 0, W, H), d = img.data;
      var src = d;
      if (st.sampleAll) src = composite().getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
      var i0 = (y * W + x) * 4, tr = src[i0], tg = src[i0 + 1], tb = src[i0 + 2], ta = src[i0 + 3], tol = st.tol;
      var fc = hex2rgb(st.fg), fa = Math.round(st.fgA * 255);
      function match(i) { return Math.abs(src[i] - tr) <= tol && Math.abs(src[i + 1] - tg) <= tol && Math.abs(src[i + 2] - tb) <= tol && Math.abs(src[i + 3] - ta) <= tol; }
      var mask = new Uint8Array(W * H);
      if (st.contig) {
        var stack = [x, y];
        while (stack.length) {
          var cy = stack.pop(), cx = stack.pop();
          var left = cx;
          while (left >= 0 && !mask[cy * W + left] && match((cy * W + left) * 4)) left--;
          left++;
          var up = false, dn = false;
          for (var px = left; px < W && !mask[cy * W + px] && match((cy * W + px) * 4); px++) {
            mask[cy * W + px] = 1;
            if (cy > 0) { var mu = !mask[(cy - 1) * W + px] && match(((cy - 1) * W + px) * 4); if (mu && !up) { stack.push(px, cy - 1); up = true; } else if (!mu) up = false; }
            if (cy < H - 1) { var md = !mask[(cy + 1) * W + px] && match(((cy + 1) * W + px) * 4); if (md && !dn) { stack.push(px, cy + 1); dn = true; } else if (!md) dn = false; }
          }
        }
      } else for (var i = 0; i < W * H; i++) if (match(i * 4)) mask[i] = 1;
      for (var k = 0; k < mask.length; k++) {
        if (!mask[k]) continue;
        var j = k * 4;
        if (l.lock && d[j + 3] === 0) continue;
        d[j] = fc[0]; d[j + 1] = fc[1]; d[j + 2] = fc[2]; d[j + 3] = l.lock ? d[j + 3] : fa;
      }
      c.putImageData(img, 0, 0);
    }
    function pickColor(x, y, all) {
      x = Math.floor(x); y = Math.floor(y);
      if (x < 0 || y < 0 || x >= W || y >= H) return;
      var src = all ? composite() : L().cv;
      var p = src.getContext('2d', { willReadFrequently: true }).getImageData(x, y, 1, 1).data;
      if (p[3] === 0) { setTool('eraser'); return; }
      setFg(rgb2hex(p[0], p[1], p[2]), p[3] / 255);
    }

    // ---------------- ratón / táctil / lápiz
    var spacePan = null, gesture = null;
    function canvasPoint(e) { var p = toDoc(e); return p; }
    view.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    view.addEventListener('pointerdown', function (e) {
      view.focus({ preventScroll: true });
      view.setPointerCapture(e.pointerId);
      st.ptrs[e.pointerId] = { x: e.clientX, y: e.clientY, type: e.pointerType };
      if (e.pointerType === 'pen') st.penSeen = true;
      var n = Object.keys(st.ptrs).length;
      if (n >= 2) { // gesto de dos dedos: cancela el trazo y pasa a desplazar/zoom
        if (st.stroke) cancelStroke();
        startGesture(); return;
      }
      if (e.button === 1 || e.button === 2 || st.space || st.tool === 'hand') { spacePan = { x: e.clientX, y: e.clientY, ox: st.ox, oy: st.oy }; view.classList.add('grab'); return; }
      if (e.pointerType === 'touch' && st.penSeen && st.penOnly) return;
      if (st.xf) { xfDown(e); return; }
      if (e.altKey && st.tool !== 'hand') { var p0 = canvasPoint(e); pickColor(p0.x, p0.y, true); return; }
      beginTool(e);
    });
    view.addEventListener('pointermove', function (e) {
      var pr = st.ptrs[e.pointerId];
      st.hover = canvasPoint(e);
      if (pr) { pr.x = e.clientX; pr.y = e.clientY; }
      if (gesture) { moveGesture(); return; }
      if (spacePan) { st.ox = spacePan.ox + (e.clientX - spacePan.x); st.oy = spacePan.oy + (e.clientY - spacePan.y); render(); return; }
      if (st.xf && st.xf.drag) { xfMove(e); return; }
      if (st.stroke) {
        var evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
        if (!evs.length) evs = [e];
        evs.forEach(function (ev) { moveTool(ev); });
      }
      updateStatus(); render();
    });
    function up(e) {
      delete st.ptrs[e.pointerId];
      if (gesture && Object.keys(st.ptrs).length < 2) gesture = null;
      if (spacePan) { spacePan = null; view.classList.remove('grab'); }
      if (st.xf && st.xf.drag) { st.xf.drag = null; }
      if (st.stroke) endTool(e);
    }
    view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
    view.addEventListener('pointerleave', function () { st.hover = null; render(); });
    view.addEventListener('wheel', function (e) {
      e.preventDefault();
      var p = scr(e);
      if (e.ctrlKey || !e.shiftKey) zoomAt(p.x, p.y, st.z * Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0016)));
      else { st.ox -= e.deltaY; render(); }
    }, { passive: false });
    function startGesture() {
      var ids = Object.keys(st.ptrs), a = st.ptrs[ids[0]], b = st.ptrs[ids[1]];
      gesture = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    }
    function moveGesture() {
      var ids = Object.keys(st.ptrs); if (ids.length < 2) return;
      var a = st.ptrs[ids[0]], b = st.ptrs[ids[1]], r = view.getBoundingClientRect();
      var d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      st.ox += cx - gesture.cx; st.oy += cy - gesture.cy;
      if (gesture.d > 0) zoomAt(cx - r.left, cy - r.top, st.z * d / gesture.d);
      gesture = { d: d, cx: cx, cy: cy }; render();
    }

    // ---- herramientas
    function beginTool(e) {
      var p = canvasPoint(e), l = L(), tool = st.tool;
      if (e.pointerType === 'pen' && (e.buttons & 32) && tool !== 'eraser') tool = 'eraser'; // borrador del lápiz
      if (!l.visible) { U.toast(t('La capa está oculta.'), 'warn', 1800); return; }
      if (tool === 'picker') { pickColor(p.x, p.y, !e.shiftKey); return; }
      if (tool === 'bucket') {
        var base = snapshotLayer(l); floodFill(p.x, p.y); commitPixels(l, base); render(); return;
      }
      var s = { tool: tool, layer: l, base: snapshotLayer(l), a: p, last: p, painted: {}, first: true, p0: e.pointerType === 'pen' ? Math.max(.05, e.pressure) : 1 };
      st.stroke = s;
      var c = layerCtx(l);
      var erase = tool === 'eraser';
      if (tool === 'pencil' || (erase && !st.eraseRound)) {
        setPaint(c, erase); var g = st.snap;
        var cx = Math.floor(p.x / g), cy = Math.floor(p.y / g); s.cell = [cx, cy];
        plotCell(c, cx, cy, s.painted); resetPaint(c);
      } else if (tool === 'brush' || erase) {
        setPaint(c, erase); brushSeg(c, { x: p.x, y: p.y, first: true }, p, s.p0, s.p0); resetPaint(c);
      } else if (tool === 'move') {
        // se arrastra al mover
      } else { previewShape(p); }
      render();
    }
    function moveTool(e) {
      var s = st.stroke; if (!s) return;
      var p = canvasPoint(e), c = layerCtx(s.layer), tool = s.tool, erase = tool === 'eraser';
      var pr = e.pointerType === 'pen' ? Math.max(.05, e.pressure) : 1;
      if (tool === 'pencil' || (erase && !st.eraseRound)) {
        setPaint(c, erase); var g = st.snap;
        var cx = Math.floor(p.x / g), cy = Math.floor(p.y / g);
        bresenham(s.cell[0], s.cell[1], cx, cy, function (x, y) { plotCell(c, x, y, s.painted); });
        s.cell = [cx, cy]; resetPaint(c);
      } else if (tool === 'brush' || erase) {
        setPaint(c, erase); brushSeg(c, { x: s.last.x, y: s.last.y }, p, s.p0, pr); s.p0 = pr; resetPaint(c);
      } else if (tool === 'move') {
        var dx = Math.round(p.x - s.a.x), dy = Math.round(p.y - s.a.y);
        c.clearRect(0, 0, W, H); c.drawImage(s.base, dx, dy);
      } else previewShape(p, e.shiftKey);
      s.last = p; s.first = false;
    }
    function previewShape(p, shift) {
      var s = st.stroke, c = layerCtx(s.layer);
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, W, H); c.drawImage(s.base, 0, 0);
      var b = p;
      if (shift && (s.tool === 'rect' || s.tool === 'ellipse')) { var m = Math.max(Math.abs(p.x - s.a.x), Math.abs(p.y - s.a.y)); b = { x: s.a.x + Math.sign(p.x - s.a.x || 1) * m, y: s.a.y + Math.sign(p.y - s.a.y || 1) * m }; }
      else if (shift && s.tool === 'line') { var ang = Math.round(Math.atan2(p.y - s.a.y, p.x - s.a.x) / (Math.PI / 4)) * Math.PI / 4, d = Math.hypot(p.x - s.a.x, p.y - s.a.y); b = { x: s.a.x + Math.cos(ang) * d, y: s.a.y + Math.sin(ang) * d }; }
      if (s.tool === 'gradient') drawGradient(c, s.a, b); else drawShape(c, s.tool, s.a, b);
    }
    function endTool() {
      var s = st.stroke; if (!s) return;
      st.stroke = null;
      commitPixels(s.layer, s.base);
      render();
    }
    function cancelStroke() {
      var s = st.stroke; if (!s) return;
      var c = layerCtx(s.layer); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, W, H); c.drawImage(s.base, 0, 0);
      st.stroke = null; render();
    }

    // ---------------- importar imagen: mover, escalar, rotar
    function xfCorners() {
      var x = st.xf, hw = x.w * x.s / 2, hh = x.h * x.s / 2, cs = Math.cos(x.r), sn = Math.sin(x.r);
      return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(function (q) { return { x: x.x + q[0] * cs - q[1] * sn, y: x.y + q[0] * sn + q[1] * cs }; });
    }
    function xfDraw(c, target, smooth) {
      var x = st.xf;
      c.save(); c.translate(x.x, x.y); c.rotate(x.r); c.scale(x.flipH ? -1 : 1, x.flipV ? -1 : 1);
      var im = x.src;
      if (x.pix > 0 && target === 'apply') {
        var dw = x.w * x.s, dh = x.h * x.s;
        var pw = Math.max(2, Math.round(dw / x.pix)), ph = Math.max(2, Math.round(dh / x.pix));
        var sm = mkCanvas(pw, ph), sx = sm.getContext('2d'); sx.imageSmoothingQuality = 'high'; sx.drawImage(im, 0, 0, pw, ph);
        c.imageSmoothingEnabled = false; c.drawImage(sm, -dw / 2, -dh / 2, dw, dh);
      } else { c.imageSmoothingEnabled = smooth !== false; c.imageSmoothingQuality = 'high'; c.drawImage(im, -x.w * x.s / 2, -x.h * x.s / 2, x.w * x.s, x.h * x.s); }
      c.restore();
    }
    function drawXf(c) {
      c.save(); c.translate(st.ox, st.oy); c.scale(st.z, st.z); c.globalAlpha = .98;
      xfDraw(c, 'preview', st.xf.smooth); c.restore();
    }
    function drawXfHandles(c) {
      var cs = xfCorners().map(function (p) { return { x: st.ox + p.x * st.z, y: st.oy + p.y * st.z }; });
      c.save(); c.strokeStyle = '#ffc76b'; c.lineWidth = 1.5; c.setLineDash([6, 3]); c.beginPath(); c.moveTo(cs[0].x, cs[0].y);
      for (var i = 1; i < 4; i++) c.lineTo(cs[i].x, cs[i].y); c.closePath(); c.stroke(); c.setLineDash([]);
      c.fillStyle = '#ffc76b'; cs.forEach(function (p) { c.fillRect(p.x - 6, p.y - 6, 12, 12); });
      var rh = rotHandle(); c.beginPath(); c.moveTo((cs[0].x + cs[1].x) / 2, (cs[0].y + cs[1].y) / 2); c.lineTo(rh.x, rh.y); c.stroke();
      c.beginPath(); c.arc(rh.x, rh.y, 8, 0, Math.PI * 2); c.fill(); c.restore();
    }
    function rotHandle() {
      var cs = xfCorners(), mx = (cs[0].x + cs[1].x) / 2, my = (cs[0].y + cs[1].y) / 2, x = st.xf;
      var ux = Math.sin(x.r), uy = -Math.cos(x.r);
      return { x: st.ox + mx * st.z + ux * 34, y: st.oy + my * st.z + uy * 34 };
    }
    function xfDown(e) {
      var x = st.xf, p = scr(e), d = toDoc(e);
      var rh = rotHandle();
      if (Math.hypot(p.x - rh.x, p.y - rh.y) < 16) { x.drag = { m: 'rot' }; return; }
      var cs = xfCorners();
      for (var i = 0; i < 4; i++) { if (Math.hypot(p.x - (st.ox + cs[i].x * st.z), p.y - (st.oy + cs[i].y * st.z)) < 16) { x.drag = { m: 'scale', d0: Math.hypot(cs[i].x - x.x, cs[i].y - x.y), s0: x.s }; return; } }
      x.drag = { m: 'move', dx: x.x - d.x, dy: x.y - d.y };
    }
    function xfMove(e) {
      var x = st.xf, d = toDoc(e), dr = x.drag;
      if (dr.m === 'move') { x.x = d.x + dr.dx; x.y = d.y + dr.dy; }
      else if (dr.m === 'scale') { x.s = clamp(dr.s0 * Math.hypot(d.x - x.x, d.y - x.y) / dr.d0, .02, 40); }
      else if (dr.m === 'rot') { var a = Math.atan2(d.y - x.y, d.x - x.x) + Math.PI / 2; if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * Math.PI / 12; x.r = a; }
      syncXfPanel(); render();
    }
    function startXf(src, w, hh, mode) {
      var l = newLayer(t('Imagen'));
      st.layers.push(l); st.cur = st.layers.length - 1;
      var s = mode === 'cover' ? Math.max(W / w, H / hh) : Math.min(W / w, H / hh);
      st.xf = { src: src, w: w, h: hh, x: W / 2, y: H / 2, s: s, r: 0, flipH: false, flipV: false, pix: 0, smooth: true, layer: l, drag: null, own: true };
      setTool('move'); paintLayers(); paintSide(); render();
    }
    function applyXf() {
      var x = st.xf; if (!x) return;
      var l = x.layer, base = snapshotLayer(l), c = layerCtx(l);
      xfDraw(c, 'apply', x.smooth);
      var idx = st.layers.indexOf(l);
      st.xf = null;
      // el alta de la capa y el dibujado se deshacen juntos
      var after = snapshotLayer(l);
      pushHist({ bytes: W * H * 4, undo: function () { var i = st.layers.indexOf(l); if (i >= 0) st.layers.splice(i, 1); }, redo: function () { l.cv.getContext('2d').clearRect(0, 0, W, H); l.cv.getContext('2d').drawImage(after, 0, 0); st.layers.splice(Math.min(idx, st.layers.length), 0, l); } });
      setTool('move'); paintLayers(); paintSide(); render();
    }
    function cancelXf() {
      var x = st.xf; if (!x) return;
      var i = st.layers.indexOf(x.layer); if (i >= 0) st.layers.splice(i, 1);
      st.cur = clamp(st.cur, 0, st.layers.length - 1); st.xf = null; paintLayers(); paintSide(); render();
    }
    function importFile(file) {
      if (!file) return;
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var src = im, w = im.naturalWidth, hh = im.naturalHeight;
        if (Math.max(w, hh) > 4096) { var k = 4096 / Math.max(w, hh); src = mkCanvas(Math.round(w * k), Math.round(hh * k)); src.getContext('2d').drawImage(im, 0, 0, src.width, src.height); w = src.width; hh = src.height; }
        if (st.xf) applyXf();
        startXf(src, w, hh, 'contain'); URL.revokeObjectURL(url);
      };
      im.onerror = function () { URL.revokeObjectURL(url); U.toast(t('No he podido leer esa imagen.'), 'error'); };
      im.src = url;
    }
    function importCanvas(cv) { if (st.xf) applyXf(); startXf(cv, cv.width, cv.height, 'contain'); }
    var xfPanel = null;
    function syncXfPanel() {
      if (!xfPanel || !st.xf) return;
      xfPanel.scale.value = Math.round(st.xf.s * 100); xfPanel.scaleOut.textContent = Math.round(st.xf.s * 100) + ' %';
      var deg = Math.round(st.xf.r * 180 / Math.PI); deg = ((deg + 180) % 360 + 360) % 360 - 180;
      xfPanel.rot.value = deg; xfPanel.rotOut.textContent = deg + '°';
    }

    // ---------------- acciones de capa
    function addLayer() {
      var l = newLayer(), idx = st.cur + 1;
      st.layers.splice(idx, 0, l); st.cur = idx;
      pushHist({ undo: function () { var i = st.layers.indexOf(l); if (i >= 0) st.layers.splice(i, 1); }, redo: function () { st.layers.splice(Math.min(idx, st.layers.length), 0, l); } });
      paintLayers(); render();
    }
    function dupLayer() {
      var src = L(), l = newLayer(src.name + ' ' + t('(copia)'), clone(src.cv)); l.opacity = src.opacity; l.blend = src.blend; l.lock = src.lock;
      var idx = st.cur + 1; st.layers.splice(idx, 0, l); st.cur = idx;
      pushHist({ bytes: W * H * 4, undo: function () { var i = st.layers.indexOf(l); if (i >= 0) st.layers.splice(i, 1); }, redo: function () { st.layers.splice(Math.min(idx, st.layers.length), 0, l); } });
      paintLayers(); render();
    }
    function delLayer() {
      if (st.layers.length <= 1) { var b0 = snapshotLayer(L()); layerCtx().clearRect(0, 0, W, H); commitPixels(L(), b0); render(); return; }
      var l = L(), idx = st.cur;
      st.layers.splice(idx, 1); st.cur = clamp(idx, 0, st.layers.length - 1);
      pushHist({ bytes: W * H * 4, undo: function () { st.layers.splice(Math.min(idx, st.layers.length), 0, l); }, redo: function () { var i = st.layers.indexOf(l); if (i >= 0) st.layers.splice(i, 1); } });
      paintLayers(); render();
    }
    function moveLayer(from, to) {
      if (to < 0 || to >= st.layers.length || from === to) return;
      var l = st.layers.splice(from, 1)[0]; st.layers.splice(to, 0, l); st.cur = to;
      pushHist({ undo: function () { var i = st.layers.indexOf(l); st.layers.splice(i, 1); st.layers.splice(from, 0, l); }, redo: function () { var i = st.layers.indexOf(l); st.layers.splice(i, 1); st.layers.splice(to, 0, l); } });
      paintLayers(); render();
    }
    function mergeDown() {
      if (st.cur <= 0) return;
      var up = L(), lo = st.layers[st.cur - 1], base = snapshotLayer(lo), idx = st.cur;
      var c = layerCtx(lo); c.globalAlpha = up.opacity; c.globalCompositeOperation = up.blend; c.drawImage(up.cv, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
      var after = snapshotLayer(lo);
      st.layers.splice(idx, 1); st.cur = idx - 1;
      pushHist({ bytes: W * H * 8,
        undo: function () { lo.cv.getContext('2d').clearRect(0, 0, W, H); lo.cv.getContext('2d').drawImage(base, 0, 0); st.layers.splice(idx, 0, up); },
        redo: function () { lo.cv.getContext('2d').clearRect(0, 0, W, H); lo.cv.getContext('2d').drawImage(after, 0, 0); var i = st.layers.indexOf(up); if (i >= 0) st.layers.splice(i, 1); } });
      paintLayers(); render();
    }
    function flipLayer(horiz) {
      var l = L(), base = snapshotLayer(l), c = layerCtx(l);
      c.save(); c.clearRect(0, 0, W, H); c.translate(horiz ? W : 0, horiz ? 0 : H); c.scale(horiz ? -1 : 1, horiz ? 1 : -1); c.drawImage(base, 0, 0); c.restore();
      commitPixels(l, base); render();
    }
    function clearLayer() { var l = L(), b0 = snapshotLayer(l); layerCtx(l).clearRect(0, 0, W, H); commitPixels(l, b0); render(); }
    function setProp(l, key, val) {
      var old = l[key]; if (old === val) return;
      l[key] = val;
      pushHist({ undo: function () { l[key] = old; paintLayers(); render(); }, redo: function () { l[key] = val; paintLayers(); render(); } });
      render();
    }

    // ---------------- interfaz: barra superior, herramientas, panel lateral
    function setTool(id) { if (st.xf && id !== 'move' && id !== 'hand') { applyXf(); } st.tool = id; paintTools(); paintOptions(); render(); }
    function setFg(hex, a) {
      st.fg = hex; if (a != null) st.fgA = a;
      var i = st.recent.indexOf(hex); if (i >= 0) st.recent.splice(i, 1); st.recent.unshift(hex); st.recent = st.recent.slice(0, 14);
      paintColors();
    }
    function paintTools() {
      U.clear(toolbar);
      tools.forEach(function (tl) {
        toolbar.appendChild(h('button', { type: 'button', class: 'st-tool' + (st.tool === tl.id ? ' on' : ''), title: tl.l + ' (' + tl.key.toUpperCase() + ')', 'aria-label': tl.l, 'aria-pressed': st.tool === tl.id, onclick: function () { setTool(tl.id); } }, icon(tl.ic, 20)));
      });
      toolbar.appendChild(h('span', { class: 'st-sep' }));
      toolbar.appendChild(h('button', { type: 'button', class: 'st-tool', title: t('Importar imagen… (Ctrl+I)'), 'aria-label': t('Importar imagen'), onclick: function () { root.Views.pickFile('image/*', importFile); } }, icon('upload', 20)));
    }
    var zoomOut = h('span', { class: 'st-zoom' });
    var undoBtn, redoBtn;
    function paintTop() {
      if (!undoBtn) return;
      undoBtn.disabled = st.hpos <= 0 && !st.xf; redoBtn.disabled = st.hpos >= st.hist.length || !!st.xf;
      zoomOut.textContent = Math.round(st.z * 100) + ' %';
    }
    function buildTop() {
      undoBtn = U.btn('', undo, { icon: 'undo', sm: true, kind: 'ghost', title: t('Deshacer (Ctrl+Z)') });
      redoBtn = U.btn('', redo, { icon: 'redo', sm: true, kind: 'ghost', title: t('Rehacer (Ctrl+Mayús+Z)') });
      var gridBtn = U.toggle(t('Cuadrícula'), st.grid, function (v) { st.grid = v; render(); }, t('Cuadrícula de píxeles (G)'));
      var gridWrap = h('span', { class: 'st-gridtog' }, gridBtn);
      gridBtn.id = 'st-grid';
      topbar.appendChild(h('div', { class: 'st-title' }, h('b', null, o.title || t('Estudio de dibujo')), h('small', null, W + ' × ' + H + ' px')));
      topbar.appendChild(h('div', { class: 'st-group' }, undoBtn, redoBtn));
      topbar.appendChild(h('div', { class: 'st-group' },
        U.btn('', function () { zoomCenter(1 / 1.25); }, { icon: 'minus', sm: true, kind: 'ghost', title: t('Alejar (-)') }), zoomOut,
        U.btn('', function () { zoomCenter(1.25); }, { icon: 'plus', sm: true, kind: 'ghost', title: t('Acercar (+)') }),
        U.btn('', fit, { icon: 'fit', sm: true, kind: 'ghost', title: t('Ajustar a la ventana (0)') }),
        U.btn('1:1', function () { var r = stage.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1); }, { sm: true, kind: 'ghost', title: t('Tamaño real (1)') })));
      topbar.appendChild(gridWrap);
      if (o.guides) topbar.appendChild(U.toggle(t('Guías'), st.guides, function (v) { st.guides = v; render(); }, o.guideLabel || t('Muestra dónde van la ilustración, el texto y los números.')));
      topbar.appendChild(h('span', { class: 'spacer' }));
      topbar.appendChild(U.btn('', function () { helpDialog(); }, { icon: 'info', sm: true, kind: 'ghost', title: t('Atajos de teclado') }));
      topbar.appendChild(U.btn(t('PNG'), function () { U.canvasBlob(flatten()).then(function (b) { U.download((o.fileName || 'dibujo') + '.png', b); }); }, { icon: 'download', sm: true, kind: 'ghost', title: t('Descargar el dibujo como PNG') }));
      topbar.appendChild(U.btn(o.saveLabel || t('Guardar en la carta'), save, { icon: 'save', sm: true, kind: 'primary' }));
      topbar.appendChild(U.btn(t('Cerrar'), function () { closeStudio(false); }, { icon: 'x', sm: true, kind: 'ghost' }));
    }
    function helpDialog() {
      var rows = [['N B E F I', t('Lápiz, pincel, goma, cubo, cuentagotas')], ['L R O D', t('Línea, rectángulo, elipse, degradado')], ['M H', t('Mover capa, mano')], [t('Espacio + arrastrar'), t('Desplazar el lienzo')],
        [t('Rueda / pellizco'), t('Zoom')], ['+ - 0 1', t('Zoom, ajustar, tamaño real')], ['[ ]', t('Tamaño del pincel')], ['X', t('Intercambiar colores')], ['G', t('Cuadrícula')], ['Y', t('Simetría: ninguna, horizontal, vertical, ambas')],
        [t('Alt + clic'), t('Cuentagotas temporal')], [t('Mayús'), t('Línea a 45° o forma proporcional')], [t('Ctrl+Z / Ctrl+Mayús+Z'), t('Deshacer / rehacer')], ['Ctrl+J', t('Duplicar capa')], ['Ctrl+I / Ctrl+V', t('Importar imagen / pegar del portapapeles')],
        [t('Intro / Esc'), t('Aplicar / cancelar la imagen importada')], ['Ctrl+S', t('Guardar')]];
      U.modal({ title: t('Atajos del estudio'), body: h('div', { class: 'st-help' }, rows.map(function (r) { return h('div', { class: 'st-hrow' }, h('kbd', null, r[0]), h('span', null, r[1])); })), buttons: [{ label: t('Cerrar'), kind: 'primary' }] });
    }

    // panel lateral: colores, paletas, opciones, capas
    var colorBox = h('div', { class: 'st-colors' }), palBox = h('div', { class: 'st-pal' }), optBox = h('div', { class: 'st-opts' }), layerBox = h('div', { class: 'st-layers' });
    function paintSide() {
      U.clear(side);
      side.appendChild(h('details', { class: 'st-sec', open: true }, h('summary', null, t('Color')), colorBox, palBox));
      side.appendChild(h('details', { class: 'st-sec', open: true }, h('summary', null, t('Herramienta')), optBox));
      side.appendChild(h('details', { class: 'st-sec', open: true }, h('summary', null, t('Capas')), layerBox));
      paintColors(); paintOptions(); paintLayers();
    }
    var fgIn, bgIn, hexIn, alphaIn, alphaOut;
    function paintColors() {
      U.clear(colorBox);
      fgIn = h('input', { type: 'color', value: st.fg, class: 'st-colorin', title: t('Color principal'), 'aria-label': t('Color principal') });
      bgIn = h('input', { type: 'color', value: st.bg, class: 'st-colorin bg', title: t('Color secundario'), 'aria-label': t('Color secundario') });
      fgIn.addEventListener('input', function () { st.fg = fgIn.value; hexIn.value = st.fg; paintSwatches(); });
      fgIn.addEventListener('change', function () { setFg(fgIn.value); });
      bgIn.addEventListener('input', function () { st.bg = bgIn.value; });
      hexIn = h('input', { type: 'text', class: 'inp mono st-hex', value: st.fg, maxlength: 7, spellcheck: 'false', 'aria-label': 'hex' });
      hexIn.addEventListener('change', function () { var v = hexIn.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) setFg(v[0] === '#' ? v.toLowerCase() : '#' + v.toLowerCase()); else hexIn.value = st.fg; });
      alphaIn = U.slider(Math.round(st.fgA * 100), 0, 100, 1, function (v) { st.fgA = v / 100; alphaOut.textContent = v + ' %'; });
      alphaOut = h('output', null, Math.round(st.fgA * 100) + ' %');
      colorBox.appendChild(h('div', { class: 'st-colrow' },
        h('div', { class: 'st-pair' }, fgIn, bgIn), hexIn,
        U.btn('', function () { var a = st.fg; st.fg = st.bg; st.bg = a; paintColors(); }, { icon: 'swap', sm: true, kind: 'ghost', title: t('Intercambiar (X)') })));
      colorBox.appendChild(h('div', { class: 'sl st-alpha' }, h('span', { class: 'lbl' }, t('Opacidad')), alphaIn, alphaOut));
      paintSwatches();
    }
    function swatch(hex, onClick, extra) {
      return h('button', { type: 'button', class: 'st-sw' + (hex === st.fg ? ' on' : ''), style: 'background:' + hex, title: hex, 'aria-label': hex, onclick: onClick }, extra || null);
    }
    function paintSwatches() {
      U.clear(palBox);
      var pals = gamePalettes(o.base);
      var opts = pals.map(function (p) { return { v: p.id, l: U.getLang() === 'en' ? p.en : p.name }; }).concat([{ v: 'custom', l: t('Mi paleta') }, { v: 'recent', l: t('Recientes') }]);
      palBox.appendChild(U.select(opts, st.palId, function (v) { st.palId = v; paintSwatches(); }, 'sm'));
      var list = st.palId === 'custom' ? st.customPal : st.palId === 'recent' ? st.recent : (pals.filter(function (p) { return p.id === st.palId; })[0] || pals[0] || { colors: [] }).colors;
      var grid = h('div', { class: 'st-swatches' });
      list.forEach(function (c, i) {
        grid.appendChild(swatch(c, function (e) {
          if (st.palId === 'custom' && st.delPal) { st.customPal.splice(i, 1); savePal(); paintSwatches(); return; }
          if (e.shiftKey) { st.bg = c; paintColors(); } else setFg(c);
        }));
      });
      palBox.appendChild(grid);
      if (st.palId === 'custom') {
        palBox.appendChild(h('div', { class: 'btn-row' },
          U.btn(t('Añadir color'), function () { if (st.customPal.indexOf(st.fg) < 0) st.customPal.push(st.fg); savePal(); paintSwatches(); }, { sm: true, icon: 'plus' }),
          U.btn(st.delPal ? t('Terminar') : t('Quitar'), function () { st.delPal = !st.delPal; paintSwatches(); }, { sm: true, kind: st.delPal ? 'danger' : 'ghost', icon: 'trash' }),
          U.btn(t('Extraer del dibujo'), function () { st.customPal = extractPalette(14); savePal(); paintSwatches(); }, { sm: true, kind: 'ghost', icon: 'wand', title: t('Los colores más usados de la imagen') })));
      } else palBox.appendChild(h('small', { class: 'hint' }, t('Clic: color principal. Mayús+clic: secundario.')));
    }
    function savePal() { U.LS.set(PAL_KEY, JSON.stringify(st.customPal)); }
    function extractPalette(n) {
      var d = composite().getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data, cnt = {};
      for (var i = 0; i < d.length; i += 16) { if (d[i + 3] < 128) continue; var k = (d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | (d[i + 2] >> 3); cnt[k] = (cnt[k] || 0) + 1; }
      return Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; }).slice(0, n).map(function (k) { k = +k; return rgb2hex(((k >> 10) & 31) * 8 + 4, ((k >> 5) & 31) * 8 + 4, (k & 31) * 8 + 4); });
    }

    function sliderRow(label, val, min, max, step, fn, fmt) {
      var out = h('output', null, fmt ? fmt(val) : val);
      return h('div', { class: 'st-row' }, h('span', { class: 'lbl' }, label), h('div', { class: 'sl' }, U.slider(val, min, max, step, function (v) { out.textContent = fmt ? fmt(v) : v; fn(v); }), out));
    }
    function paintOptions() {
      U.clear(optBox);
      var tl = st.tool, nm = tools.filter(function (x) { return x.id === tl; })[0];
      optBox.appendChild(h('div', { class: 'st-toolname' }, icon(nm.ic, 16), h('b', null, nm.l)));
      var sized = /^(pencil|brush|eraser|line|rect|ellipse)$/.test(tl);
      if (sized) optBox.appendChild(sliderRow(tl === 'brush' ? t('Tamaño (px)') : (st.snap > 1 ? t('Tamaño (celdas)') : t('Tamaño (px)')), st.size, 1, tl === 'brush' ? 160 : 48, 1, function (v) { st.size = v; render(); }));
      if (tl === 'brush' || (tl === 'eraser' && st.eraseRound)) optBox.appendChild(sliderRow(t('Dureza'), Math.round(st.hard * 100), 0, 100, 1, function (v) { st.hard = v / 100; }, function (v) { return v + ' %'; }));
      if (tl === 'brush') optBox.appendChild(sliderRow(t('Flujo'), Math.round(st.flow * 100), 5, 100, 1, function (v) { st.flow = v / 100; }, function (v) { return v + ' %'; }));
      if (tl === 'eraser') optBox.appendChild(U.toggle(t('Goma redonda y suave'), st.eraseRound, function (v) { st.eraseRound = v; paintOptions(); }));
      if (/^(pencil|eraser|line|rect|ellipse)$/.test(tl) && !(tl === 'eraser' && st.eraseRound)) optBox.appendChild(h('div', { class: 'st-row' }, h('span', { class: 'lbl' }, t('Píxel de dibujo')),
        U.chips(SNAPS.map(function (n) { return { v: n, l: n + '' }; }), st.snap, function (v) { st.snap = +v; paintOptions(); render(); }, { cls: 'small' }),
        h('small', { class: 'hint' }, t('Dibuja en bloques de N×N píxeles, como el pixelado del juego (0–8).'))));
      if (tl === 'rect' || tl === 'ellipse') optBox.appendChild(U.toggle(t('Relleno'), st.filled, function (v) { st.filled = v; }));
      if (tl === 'line' || tl === 'rect' || tl === 'ellipse') optBox.appendChild(U.toggle(t('Suavizado (bordes con antialias)'), st.aa, function (v) { st.aa = v; }));
      if (tl === 'bucket') {
        optBox.appendChild(sliderRow(t('Tolerancia'), st.tol, 0, 128, 1, function (v) { st.tol = v; }));
        optBox.appendChild(U.toggle(t('Solo zona contigua'), st.contig, function (v) { st.contig = v; }));
        optBox.appendChild(U.toggle(t('Mirar todas las capas'), st.sampleAll, function (v) { st.sampleAll = v; }, t('Útil para rellenar un contorno dibujado en otra capa')));
      }
      if (tl === 'gradient') {
        optBox.appendChild(h('div', { class: 'st-row' }, h('span', { class: 'lbl' }, t('Tipo')), U.chips([{ v: 'linear', l: t('Lineal') }, { v: 'radial', l: t('Radial') }], st.grad, function (v) { st.grad = v; }, { cls: 'small' })));
        optBox.appendChild(h('div', { class: 'st-row' }, h('span', { class: 'lbl' }, t('Termina en')), U.chips([{ v: 'bg', l: t('Color secundario') }, { v: 'alpha', l: t('Transparente') }], st.gradEnd, function (v) { st.gradEnd = v; }, { cls: 'small' })));
        optBox.appendChild(h('small', { class: 'hint' }, t('Arrastra de donde empieza a donde acaba el degradado.')));
      }
      if (tl === 'move') optBox.appendChild(h('small', { class: 'hint' }, st.xf ? t('Arrastra la imagen; las esquinas la escalan y el círculo la gira.') : t('Arrastra para desplazar el contenido de la capa.')));
      if (tl === 'picker') optBox.appendChild(h('small', { class: 'hint' }, t('Clic: color de lo que ves. Mayús+clic: solo de la capa.')));
      if (/^(pencil|brush|eraser|line|rect|ellipse)$/.test(tl)) {
        optBox.appendChild(h('div', { class: 'st-row' }, h('span', { class: 'lbl' }, t('Simetría')),
          h('div', { class: 'toggles' }, U.toggle(t('Horizontal'), st.symH, function (v) { st.symH = v; render(); }), U.toggle(t('Vertical'), st.symV, function (v) { st.symV = v; render(); }))));
      }
      if (/^(pencil|brush|eraser)$/.test(tl)) optBox.appendChild(U.toggle(t('Con lápiz: ignorar el dedo'), st.penOnly, function (v) { st.penOnly = v; }, t('Rechazo de palma: si usas lápiz, el dedo solo mueve y hace zoom.')));
      if (st.xf) optBox.appendChild(xfControls());
      else xfPanel = null;
    }
    function xfControls() {
      var x = st.xf;
      var scaleOut = h('output', null, Math.round(x.s * 100) + ' %'), rotOut = h('output', null, '0°');
      var scale = U.slider(Math.round(x.s * 100), 2, 400, 1, function (v) { x.s = v / 100; scaleOut.textContent = v + ' %'; render(); });
      var rot = U.slider(0, -180, 180, 1, function (v) { x.r = v * Math.PI / 180; rotOut.textContent = v + '°'; render(); });
      var pixOut = h('output', null, x.pix ? x.pix + ' px' : t('no'));
      var pix = U.slider(x.pix, 0, 8, 1, function (v) { x.pix = v; pixOut.textContent = v ? v + ' px' : t('no'); }, {});
      xfPanel = { scale: scale, scaleOut: scaleOut, rot: rot, rotOut: rotOut };
      return h('div', { class: 'st-xf panel2' }, h('h4', { class: 'sub' }, t('Encuadrar imagen')),
        h('div', { class: 'st-row' }, h('span', { class: 'lbl' }, t('Escala')), h('div', { class: 'sl' }, scale, scaleOut)),
        h('div', { class: 'st-row' }, h('span', { class: 'lbl' }, t('Giro')), h('div', { class: 'sl' }, rot, rotOut)),
        h('div', { class: 'st-row' }, h('span', { class: 'lbl' }, t('Pixelar al aplicar')), h('div', { class: 'sl' }, pix, pixOut)),
        h('div', { class: 'btn-row' },
          U.btn(t('Cubrir'), function () { x.s = Math.max(W / x.w, H / x.h); x.x = W / 2; x.y = H / 2; syncXfPanel(); render(); }, { sm: true, kind: 'ghost', title: t('Llena todo el lienzo') }),
          U.btn(t('Ajustar'), function () { x.s = Math.min(W / x.w, H / x.h); x.x = W / 2; x.y = H / 2; syncXfPanel(); render(); }, { sm: true, kind: 'ghost', title: t('Cabe entera en el lienzo') }),
          U.btn('100%', function () { x.s = 1; syncXfPanel(); render(); }, { sm: true, kind: 'ghost' }),
          U.btn('', function () { x.flipH = !x.flipH; render(); }, { sm: true, kind: 'ghost', icon: 'flipH', title: t('Voltear horizontal') }),
          U.btn('', function () { x.flipV = !x.flipV; render(); }, { sm: true, kind: 'ghost', icon: 'flipV', title: t('Voltear vertical') })),
        U.toggle(t('Suavizado'), x.smooth, function (v) { x.smooth = v; render(); }),
        h('div', { class: 'btn-row' }, U.btn(t('Aplicar'), applyXf, { sm: true, kind: 'primary', icon: 'check' }), U.btn(t('Cancelar'), cancelXf, { sm: true, kind: 'ghost', icon: 'x' })));
    }

    // capas
    var thumbTimer = 0;
    function thumbsSoon() { clearTimeout(thumbTimer); thumbTimer = setTimeout(paintThumbs, 120); }
    function paintThumbs() {
      Array.prototype.forEach.call(layerBox.querySelectorAll('canvas.st-lth'), function (cv) {
        var l = st.layers.filter(function (x) { return x.id === cv.dataset.id; })[0]; if (!l) return;
        var c = cv.getContext('2d'); c.clearRect(0, 0, cv.width, cv.height); c.imageSmoothingEnabled = false; c.drawImage(l.cv, 0, 0, cv.width, cv.height);
      });
    }
    function paintLayers() {
      U.clear(layerBox);
      var list = h('div', { class: 'st-llist' });
      var dragFrom = -1;
      for (var i = st.layers.length - 1; i >= 0; i--) {
        (function (idx) {
          var l = st.layers[idx];
          var th = h('canvas', { class: 'st-lth checker', width: 40, height: Math.max(8, Math.round(40 * H / W)), 'data-id': l.id });
          var row = h('div', { class: 'st-layer' + (idx === st.cur ? ' on' : ''), draggable: true,
            onclick: function () { st.cur = idx; paintLayers(); paintOptions(); },
            ondragstart: function (e) { dragFrom = idx; try { e.dataTransfer.setData('text/plain', String(idx)); } catch (x) { /* nada */ } },
            ondragover: function (e) { if (dragFrom >= 0) { e.preventDefault(); row.classList.add('over'); } }, ondragleave: function () { row.classList.remove('over'); },
            ondrop: function (e) { e.preventDefault(); row.classList.remove('over'); if (dragFrom >= 0 && dragFrom !== idx) moveLayer(dragFrom, idx); dragFrom = -1; } },
            h('button', { type: 'button', class: 'st-eye', title: l.visible ? t('Ocultar') : t('Mostrar'), 'aria-label': l.visible ? t('Ocultar') : t('Mostrar'), 'aria-pressed': l.visible, onclick: function (e) { e.stopPropagation(); setProp(l, 'visible', !l.visible); paintLayers(); } }, icon(l.visible ? 'eye' : 'eyeoff', 16)),
            th, h('span', { class: 'st-lname', ondblclick: function () { U.prompt(t('Nombre de la capa'), l.name).then(function (n) { if (n) { setProp(l, 'name', n.slice(0, 40)); paintLayers(); } }); } }, l.name),
            l.lock ? icon('lock', 12) : null, l.opacity < 1 ? h('small', null, Math.round(l.opacity * 100) + '%') : null);
          list.appendChild(row);
        })(i);
      }
      layerBox.appendChild(list);
      var l = L();
      var opOut = h('output', null, Math.round(l.opacity * 100) + ' %');
      var op = U.slider(Math.round(l.opacity * 100), 0, 100, 1, function (v) { l.opacity = v / 100; opOut.textContent = v + ' %'; render(); });
      var opStart = l.opacity;
      op.addEventListener('pointerdown', function () { opStart = l.opacity; });
      op.addEventListener('change', function () { var nv = l.opacity, ov = opStart; if (nv !== ov) pushHist({ undo: function () { l.opacity = ov; paintLayers(); render(); }, redo: function () { l.opacity = nv; paintLayers(); render(); } }); paintLayers(); });
      layerBox.appendChild(h('div', { class: 'st-row' }, h('span', { class: 'lbl' }, t('Opacidad de la capa')), h('div', { class: 'sl' }, op, opOut)));
      layerBox.appendChild(h('div', { class: 'st-row' }, h('span', { class: 'lbl' }, t('Mezcla')), U.select(BLENDS.map(function (b) { return { v: b[0], l: t(b[1]) }; }), l.blend, function (v) { setProp(l, 'blend', v); })));
      layerBox.appendChild(U.toggle(t('Bloquear transparencia'), l.lock, function (v) { setProp(l, 'lock', v); paintLayers(); }, t('Solo pinta donde ya hay píxeles en la capa')));
      layerBox.appendChild(h('div', { class: 'btn-row' },
        U.btn('', addLayer, { icon: 'plus', sm: true, title: t('Nueva capa') }),
        U.btn('', dupLayer, { icon: 'copy', sm: true, kind: 'ghost', title: t('Duplicar capa (Ctrl+J)') }),
        U.btn('', function () { moveLayer(st.cur, st.cur + 1); }, { icon: 'up', sm: true, kind: 'ghost', title: t('Subir capa'), disabled: st.cur >= st.layers.length - 1 }),
        U.btn('', function () { moveLayer(st.cur, st.cur - 1); }, { icon: 'down', sm: true, kind: 'ghost', title: t('Bajar capa'), disabled: st.cur <= 0 }),
        U.btn('', mergeDown, { icon: 'merge', sm: true, kind: 'ghost', title: t('Fusionar con la de abajo'), disabled: st.cur <= 0 }),
        U.btn('', function () { flipLayer(true); }, { icon: 'flipH', sm: true, kind: 'ghost', title: t('Voltear la capa en horizontal') }),
        U.btn('', function () { flipLayer(false); }, { icon: 'flipV', sm: true, kind: 'ghost', title: t('Voltear la capa en vertical') }),
        U.btn('', clearLayer, { icon: 'eraser', sm: true, kind: 'ghost', title: t('Vaciar capa') }),
        U.btn('', delLayer, { icon: 'trash', sm: true, kind: 'danger-ghost', title: t('Borrar capa') })));
      thumbsSoon();
    }
    function updateStatus() {
      var hp = st.hover;
      statusBar.textContent = (hp && hp.x >= 0 && hp.y >= 0 && hp.x < W && hp.y < H ? Math.floor(hp.x) + ', ' + Math.floor(hp.y) : '–') + '   ·   ' + (st.layers[st.cur] ? st.layers[st.cur].name : '') + '   ·   ' + (st.dirty ? t('sin guardar') : t('sin cambios'));
    }

    // ---------------- teclado
    function keydown(e) {
      if (closed) return;
      var tg = e.target; var typing = tg && (tg.tagName === 'INPUT' && tg.type !== 'range' && tg.type !== 'checkbox' && tg.type !== 'color' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT');
      if (document.querySelector('.modal-back') && !typing && e.key !== 'Escape') return; // un diálogo está abierto encima
      if (typing) return;
      var k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (ctrl && k === 'y') { e.preventDefault(); redo(); return; }
      if (ctrl && k === 's') { e.preventDefault(); e.stopPropagation(); save(); return; }
      if (ctrl && k === 'j') { e.preventDefault(); dupLayer(); return; }
      if (ctrl && k === 'i') { e.preventDefault(); root.Views.pickFile('image/*', importFile); return; }
      if (ctrl) return;
      if (k === ' ') { e.preventDefault(); if (!st.space) { st.space = true; view.classList.add('pan'); } return; }
      if (k === 'enter' && st.xf) { e.preventDefault(); applyXf(); return; }
      if (k === 'escape') { if (st.xf) { e.preventDefault(); cancelXf(); e.stopPropagation(); } else if (st.stroke) cancelStroke(); return; }
      var tl = tools.filter(function (x) { return x.key === k; })[0];
      if (tl) { setTool(tl.id); return; }
      if (k === 'x') { var a = st.fg; st.fg = st.bg; st.bg = a; paintColors(); }
      else if (k === 'g') { st.grid = !st.grid; var cb = topbar.querySelector('#st-grid input'); if (cb) cb.checked = st.grid; render(); }
      else if (k === 'y') { var m = (st.symH ? 1 : 0) + (st.symV ? 2 : 0); m = (m + 1) % 4; st.symH = !!(m & 1); st.symV = !!(m & 2); paintOptions(); render(); }
      else if (k === '[') { st.size = Math.max(1, st.size - 1); paintOptions(); render(); }
      else if (k === ']') { st.size = Math.min(160, st.size + 1); paintOptions(); render(); }
      else if (k === '+' || k === '=') zoomCenter(1.25);
      else if (k === '-') zoomCenter(1 / 1.25);
      else if (k === '0') fit();
      else if (k === '1') { var r = stage.getBoundingClientRect(); zoomAt(r.width / 2, r.height / 2, 1); }
      else if (k === 'delete' || k === 'backspace') { e.preventDefault(); clearLayer(); }
    }
    function keyup(e) { if (e.key === ' ') { st.space = false; view.classList.remove('pan'); } }
    function paste(e) {
      if (closed || !e.clipboardData) return;
      var items = e.clipboardData.items || [];
      for (var i = 0; i < items.length; i++) if (items[i].type.indexOf('image/') === 0) { e.preventDefault(); importFile(items[i].getAsFile()); return; }
    }
    document.addEventListener('keydown', keydown, true); document.addEventListener('keyup', keyup, true); document.addEventListener('paste', paste);
    stage.addEventListener('dragover', function (e) { if (e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) { e.preventDefault(); e.stopPropagation(); } });
    stage.addEventListener('drop', function (e) { var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f && /^image\//.test(f.type)) { e.preventDefault(); e.stopPropagation(); importFile(f); } });
    var ro = window.ResizeObserver ? new ResizeObserver(function () { resize(); }) : null;
    if (ro) ro.observe(stage); else window.addEventListener('resize', resize);

    // ---------------- guardar y cerrar
    function serialize() {
      var jobs = st.layers.map(function (l) {
        return U.canvasBlob(l.cv).then(function (b) { return { id: l.id, name: l.name, visible: l.visible, opacity: l.opacity, blend: l.blend, lock: l.lock, blob: b }; });
      });
      return Promise.all(jobs).then(function (layers) { return { v: 1, w: W, h: H, layers: layers }; });
    }
    function save() {
      if (st.xf) applyXf();
      if (!o.onSave) return;
      var p = o.onSave(flatten(), serialize);
      Promise.resolve(p).then(function (ok) { if (ok !== false) { st.dirty = false; closeStudio(true); } }).catch(function (e) { U.toast(t('No se pudo guardar: {0}', e && e.message || e), 'error'); });
    }
    function closeStudio(force) {
      if (closed) return;
      function fin() {
        closed = true; document.removeEventListener('keydown', keydown, true); document.removeEventListener('keyup', keyup, true); document.removeEventListener('paste', paste);
        if (ro) ro.disconnect(); else window.removeEventListener('resize', resize);
        root0.remove(); document.body.classList.toggle('modal-open', !!document.querySelector('.modal-back'));
        if (o.onClose) o.onClose();
      }
      if (force || !st.dirty) { fin(); return; }
      U.confirm(t('Hay cambios sin guardar en el dibujo. ¿Salir sin guardar?'), { danger: true, yes: t('Salir sin guardar') }).then(function (ok) { if (ok) fin(); });
    }

    // ---------------- arranque: documento previo, imagen base o lienzo vacío
    function load() {
      var first = function () {
        if (!st.layers.length) { var l = newLayer(t('Fondo')); st.layers.push(l); }
        st.cur = st.layers.length - 1;
        buildTop(); paintTools(); paintSide(); resize(); fit(); updateStatus(); paintTop();
        view.focus({ preventScroll: true });
      };
      if (o.doc && o.doc.layers && o.doc.layers.length) {
        Promise.all(o.doc.layers.map(function (ld) {
          return new Promise(function (res) {
            var url = URL.createObjectURL(ld.blob), im = new Image();
            im.onload = function () { var l = newLayer(ld.name); l.visible = ld.visible !== false; l.opacity = ld.opacity != null ? ld.opacity : 1; l.blend = ld.blend || 'source-over'; l.lock = !!ld.lock; l.cv.getContext('2d').drawImage(im, 0, 0, W, H); URL.revokeObjectURL(url); res(l); };
            im.onerror = function () { URL.revokeObjectURL(url); res(null); };
            im.src = url;
          });
        })).then(function (ls) { st.layers = ls.filter(Boolean); first(); });
      } else {
        if (o.baseCanvas) { var l = newLayer(o.baseName || t('Imagen')); l.cv.getContext('2d').drawImage(o.baseCanvas, 0, 0, W, H); st.layers.push(l); }
        first();
      }
    }
    // pequeña API para pruebas
    root0._studio = { st: st, undo: undo, redo: redo, flatten: flatten, importCanvas: importCanvas, applyXf: applyXf, addLayer: addLayer, setTool: setTool, save: save };
    load();
    return root0._studio;
  };
})(typeof self !== 'undefined' ? self : this);
