/* Vesperal · Taller de mods — dibujo de la carta en <canvas>, fiel a game/ui/cardview.lua.
 * Lógica de diseño: 300x420 (V.CW x V.CH). Todo se dibuja con ctx.scale(k) para exportar a cualquier resolución.
 * Las piezas (pergamino, gemas, escudos) vienen incrustadas como data URI (window.VES_ASSETS) para que el
 * lienzo no se «manche» con file:// y se pueda exportar a PNG. */
(function (root) {
  'use strict';
  var W = 300, H = 420;
  var FONT = 'VPixel, "Pixelify Sans", monospace';
  var INK_BG = [.03, .02, .04];
  var PAPER = [.96, .92, .84], MUTED = [.70, .65, .76], GOLD = [1.00, .78, .42];
  var STYLES = ['bronce', 'plata', 'oro', 'oro'];
  var CENTER = {
    ataque_bronce: [.482, .405], ataque_plata: [.498, .405], ataque_oro: [.551, .40],
    vida_bronce: [.455, .465], vida_plata: [.498, .465], vida_oro: [.533, .480],
    gema_coste_bronce: [.459, .451], gema_coste_plata: [.496, .455], gema_coste_oro: [.547, .451]
  };
  var DIGITS = {
    '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
    '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
    '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
    '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
    '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
    '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
    '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
    '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
    '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
    '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
    '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....']
  };
  var PARCH_W = 1072, PARCH_H = 600;

  var imgs = {};          // nombre -> HTMLImageElement
  var base = null;        // catálogo base (palos, rarezas)
  var ready = null;

  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
  function rgba(c, a) {
    var al = (c[3] == null ? 1 : c[3]) * (a == null ? 1 : a);
    return 'rgba(' + Math.round(c[0] * 255) + ',' + Math.round(c[1] * 255) + ',' + Math.round(c[2] * 255) + ',' + al + ')';
  }

  // ---------------------------------------------------------------- carga de piezas
  function init(b) {
    base = b;
    if (ready) return ready;
    var A = root.VES_ASSETS || { img: {}, fonts: {} };
    var jobs = [];
    Object.keys(A.img || {}).forEach(function (k) {
      if (!A.img[k]) return;
      jobs.push(new Promise(function (res) {
        var im = new Image();
        im.onload = function () { imgs[k] = im; res(); };
        im.onerror = function () { res(); };
        im.src = A.img[k];
      }));
    });
    if (A.fonts && A.fonts.pixel && root.FontFace) {
      var ff = new FontFace('VPixel', 'url(' + A.fonts.pixel + ')', { weight: '400 700' });
      jobs.push(ff.load().then(function (f) { document.fonts.add(f); }).catch(function () {}));
    }
    ready = Promise.all(jobs).then(function () { return true; });
    return ready;
  }
  function suitOf(n) { return (base && base.suits && base.suits[n - 1]) || { color: [1, 1, 1], dark: [.2, .2, .2], name: '?', key: 'ascuas' }; }
  function rarOf(n) { return (base && base.rarities && base.rarities[n - 1]) || { color: [.8, .8, .8], name: '?' }; }

  // ---------------------------------------------------------------- primitivas (equivalen a theme.lua)
  function rrectPath(ctx, x, y, w, h, r, line) {
    var s = r > 0 && w >= 8 && h >= 8 ? Math.max(2, Math.min(Math.floor(r / 3 + .5), 5, Math.floor(w / 6), Math.floor(h / 6))) : 0;
    var p = new Path2D();
    if (!s) { p.rect(x, y, w, h); return p; }
    if (!line) {
      p.rect(x, y + 2 * s, w, h - 4 * s);
      p.rect(x + s, y + s, w - 2 * s, s);
      p.rect(x + s, y + h - 2 * s, w - 2 * s, s);
      p.rect(x + 2 * s, y, w - 4 * s, s);
      p.rect(x + 2 * s, y + h - s, w - 4 * s, s);
    } else {
      var pts = [x + 2 * s, y, x + w - 2 * s, y, x + w - 2 * s, y + s, x + w - s, y + s, x + w - s, y + 2 * s,
        x + w, y + 2 * s, x + w, y + h - 2 * s, x + w - s, y + h - 2 * s, x + w - s, y + h - s, x + w - 2 * s, y + h - s,
        x + w - 2 * s, y + h, x + 2 * s, y + h, x + 2 * s, y + h - s, x + s, y + h - s, x + s, y + h - 2 * s,
        x, y + h - 2 * s, x, y + 2 * s, x + s, y + 2 * s, x + s, y + s, x + 2 * s, y + s];
      p.moveTo(pts[0], pts[1]);
      for (var i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]);
      p.closePath();
    }
    return p;
  }
  function rrect(ctx, x, y, w, h, r, c, a, line, lw) {
    var p = rrectPath(ctx, x, y, w, h, r, line);
    if (line) { ctx.lineWidth = lw || 1; ctx.strokeStyle = rgba(c, a); ctx.stroke(p); }
    else { ctx.fillStyle = rgba(c, a); ctx.fill(p); }
  }
  function rect(ctx, x, y, w, h, c, a) { ctx.fillStyle = rgba(c, a); ctx.fillRect(x, y, w, h); }
  function vgrad(ctx, x, y, w, h, c, a, flip) {
    var g = ctx.createLinearGradient(0, y, 0, y + h);
    var top = flip ? 0 : 1, bot = flip ? 1 : 0;
    g.addColorStop(0, rgba(c, (a == null ? 1 : a) * top));
    g.addColorStop(1, rgba(c, (a == null ? 1 : a) * bot));
    ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  }

  // ---------------------------------------------------------------- texto
  var mctx = null;
  function mc() { if (!mctx) mctx = document.createElement('canvas').getContext('2d'); return mctx; }
  function setFont(ctx, size) { ctx.font = size + 'px ' + FONT; }
  function width(str, size) { var c = mc(); setFont(c, size); return c.measureText(str).width; }
  function lineH(size) { return Math.ceil(size * 1.2); }
  function wrap(str, size, w) {
    var out = [];
    String(str).split('\n').forEach(function (para) {
      var words = para.split(' '), cur = '';
      words.forEach(function (wd) {
        var test = cur ? cur + ' ' + wd : wd;
        if (width(test, size) <= w || !cur) {
          if (!cur && width(wd, size) > w) {            // palabra más larga que la caja: corta por letras
            var piece = '';
            for (var i = 0; i < wd.length; i++) {
              if (width(piece + wd[i], size) > w && piece) { out.push(piece); piece = ''; }
              piece += wd[i];
            }
            cur = piece;
          } else cur = test;
        } else { out.push(cur); cur = wd; }
      });
      out.push(cur);
    });
    return out;
  }
  function lines(str, size, w) { return wrap(str, size, w).length; }
  /** Dibuja texto con la cabeza de línea en y (como love.graphics.print). */
  function text(ctx, str, x, y, size, c, w, align, a, outline) {
    str = String(str);
    setFont(ctx, size);
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    var asc = Math.round(size * .92);
    var ls = w ? wrap(str, size, w) : [str];
    var lh = lineH(size);
    function pass(color, dx, dy, al) {
      ctx.fillStyle = rgba(color, al);
      ls.forEach(function (line, i) {
        var lx = 0;
        if (w && align === 'center') lx = (w - ctx.measureText(line).width) / 2;
        else if (w && align === 'right') lx = w - ctx.measureText(line).width;
        ctx.fillText(line, Math.floor(x + lx + .5) + dx, y + i * lh + asc + dy);
      });
    }
    if (outline) {
      var o = Math.max(1, Math.floor(size / 13 + .5));
      [[-o, 0], [o, 0], [0, -o], [0, o], [-o, -o], [o, -o], [-o, o], [o, o], [0, o * 2], [o, o * 2], [-o, o * 2]].forEach(function (d) {
        pass([.06, .02, .08], d[0], d[1], .95 * (a == null ? 1 : a));
      });
    }
    pass(c, 0, 0, a);
    return ls.length;
  }

  // ---------------------------------------------------------------- piezas
  function pieceName(style, name) { return name + '_' + style; }
  function piece(style, name) { return imgs[pieceName(style, name)] || imgs[name] || null; }
  function pieceCenter(style, name) { var c = CENTER[pieceName(style, name)]; return c ? c : [.5, .5]; }

  function bigNumber(ctx, value, cx, cy, size, col, plain) {
    var s = String(value);
    var P = Math.max(1, Math.floor(size / 12 + .5));
    var n = s.length;
    var w = n * 5 * P + (n - 1) * P, h = 7 * P;
    var x0 = Math.floor(cx - w / 2 + .5), y0 = Math.floor(cy - h / 2 + .5);
    var o = Math.max(1, Math.floor(P * .7 + .5));
    col = col || [1, .97, .9];
    for (var pass = 1; pass <= 3; pass++) {
      ctx.fillStyle = pass === 1 ? rgba([.05, .02, .05]) : pass === 2 ? rgba(mix(col, [0, 0, 0], .35)) : rgba(col);
      for (var k = 0; k < n; k++) {
        var glyph = DIGITS[s[k]];
        if (!glyph) continue;
        var gx = x0 + k * 6 * P;
        for (var j = 0; j < glyph.length; j++) for (var i = 0; i < 5; i++) {
          if (glyph[j][i] !== '#') continue;
          var px = gx + i * P, py = y0 + j * P;
          if (pass === 1) ctx.fillRect(px - o, py - o, P + 2 * o, P + 2 * o + (plain ? 0 : Math.max(1, Math.floor(P / 2))));
          else if (pass === 2) ctx.fillRect(px, py + Math.max(1, Math.floor(P / 2)), P, P);
          else ctx.fillRect(px, py, P, P);
        }
      }
    }
  }
  function drawImg(ctx, im, x, y, w, h) { if (im) ctx.drawImage(im, x, y, w, h); }
  function costGem(ctx, style, x, y, r, cost) {
    var im = piece(style, 'gema_coste');
    if (im) {
      var c = pieceCenter(style, 'gema_coste');
      drawImg(ctx, im, x - r * 1.25, y - r * 1.25, r * 2.5, r * 2.5);
      bigNumber(ctx, cost, x - r * 1.25 + c[0] * r * 2.5, y - r * 1.25 + c[1] * r * 2.5, r * 1.15);
      return;
    }
    // sin pieza: gema octogonal de respaldo (igual que el juego)
    function oct(rr, cx, cy) {
      var p = new Path2D();
      for (var k = 0; k < 8; k++) { var an = k * Math.PI / 4 + Math.PI / 8; var px = cx + Math.cos(an) * rr, py = cy + Math.sin(an) * rr; if (k) p.lineTo(px, py); else p.moveTo(px, py); }
      p.closePath(); return p;
    }
    ctx.fillStyle = rgba(GOLD); ctx.fill(oct(r + 2, x, y));
    ctx.fillStyle = rgba([.14, .20, .52]); ctx.fill(oct(r - 1, x, y));
    ctx.fillStyle = rgba([.30, .44, .92]); ctx.fill(oct(r * .68, x, y - r * .05));
    bigNumber(ctx, cost, x, y + r * .02, r * 1.3);
  }
  function statBadge(ctx, style, kind, x, y, r, value, txtCol) {
    var name = kind === 'atk' ? 'ataque' : 'vida';
    var im = piece(style, name);
    if (im) {
      var c = pieceCenter(style, name);
      drawImg(ctx, im, x - r * 1.3, y - r * 1.3, r * 2.6, r * 2.6);
      bigNumber(ctx, value, x - r * 1.3 + c[0] * r * 2.6, y - r * 1.3 + c[1] * r * 2.6, r * 1.15, txtCol);
      return;
    }
    var col = kind === 'atk' ? [.82, .14, .16] : [.22, .62, .30];
    ctx.fillStyle = rgba([.85, .68, .32]); ctx.beginPath(); ctx.arc(x, y, r * 1.1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = rgba(col); ctx.beginPath(); ctx.arc(x, y, r * .9, 0, Math.PI * 2); ctx.fill();
    bigNumber(ctx, value, x, y, r * 1.25, txtCol);
  }
  function suitIcon(ctx, suit, x, y, r) {
    var key = suitOf(suit).key;
    var im = imgs['ico_palo_' + key];
    if (!im) { ctx.fillStyle = rgba(suitOf(suit).color); ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); return; }
    var s = r * 1.15 * 2;
    ctx.drawImage(im, x - s / 2, y - s / 2, s, s);
  }

  // Caja de texto de pergamino (estilo carta de Magic)
  function parchQuad(im, qx, qy, qw, qh) {
    var sc = im.width / PARCH_W;
    return [qx * sc, qy * (im.height / PARCH_H), qw * sc, qh * (im.height / PARCH_H)];
  }
  function textBox(ctx, x, y, w, h) {
    var im = imgs.pergamino;
    x = Math.floor(x); y = Math.floor(y); w = Math.floor(w); h = Math.floor(h);
    rect(ctx, x - 3, y - 3, w + 6, h + 6, [.08, .05, .04]);
    rect(ctx, x - 1, y - 1, w + 2, h + 2, [.80, .62, .28]);
    if (im) {
      var q = parchQuad(im, 300, 130, 470, 340);
      ctx.drawImage(im, q[0], q[1], q[2], q[3], x + 1, y + 1, w - 2, h - 2);
    } else {
      rect(ctx, x + 1, y + 1, w - 2, h - 2, [.86, .78, .62]);
      vgrad(ctx, x + 1, y + 1, w - 2, h * .7, [.95, .90, .78], .9);
    }
    rect(ctx, x + 1, y + 1, w - 2, 2, [.35, .22, .10], .25);
    rect(ctx, x + 1, y + 1, 2, h - 2, [.35, .22, .10], .25);
    [[x - 3, y - 3], [x + w - 3, y - 3], [x - 3, y + h - 3], [x + w - 3, y + h - 3]].forEach(function (c) { rect(ctx, c[0], c[1], 6, 6, [.80, .62, .28]); });
    [[x - 1, y - 1], [x + w - 1, y - 1], [x - 1, y + h - 1], [x + w - 1, y + h - 1]].forEach(function (c) { rect(ctx, c[0], c[1], 2, 2, [.08, .05, .04]); });
    if (im) {
      var e = parchQuad(im, 438, 6, 196, 90);
      var ew = 56, sc = ew / e[2];
      ctx.drawImage(im, e[0], e[1], e[2], e[3], Math.floor(x + w / 2 - ew / 2), y - Math.floor(e[3] * sc * .45), ew, e[3] * sc);
    }
  }

  // ---------------------------------------------------------------- ilustraciones
  /** Rectángulo de recorte en la imagen origen para un marco de proporción `aspect` (ancho/alto). */
  function cropRect(iw, ih, aspect, art) {
    var sw, sh;
    if (iw / ih > aspect) { sh = ih; sw = ih * aspect; } else { sw = iw; sh = iw / aspect; }
    var z = art && art.z ? art.z : 1;
    sw /= z; sh /= z;
    var cx = (art && art.cx != null ? art.cx : .5) * iw, cy = (art && art.cy != null ? art.cy : .5) * ih;
    var sx = Math.max(0, Math.min(iw - sw, cx - sw / 2)), sy = Math.max(0, Math.min(ih - sh, cy - sh / 2));
    return { sx: sx, sy: sy, sw: sw, sh: sh };
  }
  var scratch = [null, null];
  function scratchCanvas(i, w, h) {
    var c = scratch[i] || (scratch[i] = document.createElement('canvas'));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    var x = c.getContext('2d'); x.clearRect(0, 0, w, h); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    return c;
  }
  /** Pinta la imagen recortada en (dx,dy,dw,dh). pixel: tamaño de píxel (3 = como el juego) o 0 para suave. */
  function drawArt(ctx, im, r, dx, dy, dw, dh, pixel) {
    if (!pixel) { ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(im, r.sx, r.sy, r.sw, r.sh, dx, dy, dw, dh); return; }
    var pw = Math.max(4, Math.floor(dw / pixel + .5)), ph = Math.max(4, Math.floor(dh / pixel + .5));
    var mid = scratchCanvas(0, pw * 2, ph * 2);
    mid.getContext('2d').drawImage(im, r.sx, r.sy, r.sw, r.sh, 0, 0, pw * 2, ph * 2);
    var small = scratchCanvas(1, pw, ph);
    small.getContext('2d').drawImage(mid, 0, 0, pw * 2, ph * 2, 0, 0, pw, ph);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, pw, ph, dx, dy, dw, dh);
    ctx.imageSmoothingEnabled = true;
  }
  function drawGeneric(ctx, suit, x, y, w, h) {
    var s = suitOf(suit);
    rect(ctx, x, y, w, h, s.dark);
    vgrad(ctx, x, y, w, h, s.color, .25);
    var im = imgs.reverso;
    if (im) { var ih = h * .8, iw = ih * im.width / im.height; ctx.globalAlpha = .5; ctx.drawImage(im, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih); ctx.globalAlpha = 1; }
  }

  // ---------------------------------------------------------------- foil
  function hue(h) {
    h = ((h % 1) + 1) % 1;
    var r = Math.abs(h * 6 - 3) - 1, g = 2 - Math.abs(h * 6 - 2), b = 2 - Math.abs(h * 6 - 4);
    var cl = function (v) { return Math.max(0, Math.min(1, v)); };
    return [cl(r), cl(g), cl(b)];
  }
  var foilCanvas = null;
  function foilOverlay(ctx, t) {
    var GX = 6, GY = 8;
    if (!foilCanvas) { foilCanvas = document.createElement('canvas'); foilCanvas.width = GX + 1; foilCanvas.height = GY + 1; }
    var fx = foilCanvas.getContext('2d');
    var id = fx.createImageData(GX + 1, GY + 1);
    for (var j = 0; j <= GY; j++) for (var i = 0; i <= GX; i++) {
      var u = i / GX, v = j / GY;
      var band = Math.sin((u * 1.3 + v * 1.0) * 5.5 - t * 1.6) * .5 + .5;
      var c = hue(t * .08 + u * .35 + v * .25);
      var a = .06 + band * band * .16;
      var k = (j * (GX + 1) + i) * 4;
      id.data[k] = c[0] * 255; id.data[k + 1] = c[1] * 255; id.data[k + 2] = c[2] * 255; id.data[k + 3] = a * 255;
    }
    fx.putImageData(id, 0, 0);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(foilCanvas, 8, 8, W - 16, H - 16);
    var P = 3;
    for (var k2 = 1; k2 <= 9; k2++) {
      var px = Math.floor(((k2 * 97.3) % (W - 40) + 20) / P) * P;
      var py = Math.floor(((k2 * 151.7) % (H - 40) + 20) / P) * P;
      var tw = Math.max(0, Math.sin(t * 3 + k2 * 1.7));
      if (tw > .55) {
        var a2 = (tw - .55) * 2.2, arm = tw > .85 ? 2 : 1;
        ctx.fillStyle = 'rgba(255,255,255,' + Math.min(1, a2) + ')';
        ctx.fillRect(px, py, P, P);
        for (var d = 1; d <= arm; d++) {
          ctx.fillRect(px - d * P, py, P, P); ctx.fillRect(px + d * P, py, P, P);
          ctx.fillRect(px, py - d * P, P, P); ctx.fillRect(px, py + d * P, P, P);
        }
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- carta
  /** opts: {up, lang, foil, full, t, pixel, getImg(art)->{el,w,h}|null, name(ref)} */
  function fitName(name, maxW) { var size = 22; while (width(name, size) > maxW && size > 14) size--; return size; }

  function cardData(card, opts, VM) {
    var lang = opts.lang === 'en' ? 'en' : 'es';
    var up = !!opts.up;
    var name = (lang === 'en' && card.en.name ? card.en.name : card.name) || (lang === 'en' ? 'Unnamed' : 'Sin nombre');
    var flavor = lang === 'en' && card.en.flavor ? card.en.flavor : card.flavor;
    return {
      lang: lang, up: up, name: name + (up ? '+' : ''), flavor: flavor || '',
      text: VM.describe(card, up, lang), kwLine: VM.keywordLine(card, base, lang), type: VM.typeLine(card, base, lang),
      rarity: VM.rarityName(card.rarity, base, lang), cost: VM.costOf(card, up), stats: VM.statsOf(card, up)
    };
  }

  function drawFace(ctx, card, d, opts) {
    var suit = suitOf(card.suit), rar = rarOf(card.rarity);
    var tint = suit.color, dark = suit.dark, rc = rar.color;
    var style = STYLES[(card.rarity || 1) - 1] || 'bronce';
    rrect(ctx, 0, 0, W, H, 20, INK_BG);
    rrect(ctx, 3, 3, W - 6, H - 6, 18, mix(dark, [.02, .01, .03], .35));
    vgrad(ctx, 3, 3, W - 6, H * .5, tint, .18);
    rrect(ctx, 4.5, 4.5, W - 9, H - 9, 17, rc, .95, true, 3);
    rrect(ctx, 10.5, 10.5, W - 21, H - 21, 13, tint, .55, true, 1);
    // ilustración 4:3 exacta
    var ax = 16, ay = 52, aw = W - 32, ah = 201;
    var im = card.art && opts.getImg ? opts.getImg(card.art) : null;
    if (im) drawArt(ctx, im.el, cropRect(im.w, im.h, 4 / 3, card.art), ax, ay, aw, ah, opts.pixel === false ? 0 : 3);
    else drawGeneric(ctx, card.suit, ax, ay, aw, ah);
    vgrad(ctx, ax, ay + ah - 50, aw, 50, [0, 0, 0], .55, true);
    rrect(ctx, ax - 1, ay - 1, aw + 2, ah + 2, 3, tint, .8, true, 2);
    // nombre
    rrect(ctx, 16, 14, W - 32, 34, 8, [.05, .035, .07], .95);
    rrect(ctx, 16.5, 14.5, W - 33, 33, 8, tint, .45, true, 1);
    var size = fitName(d.name, W - 96);
    text(ctx, d.name, 60, 14 + (34 - lineH(size)) / 2 + 1, size, d.up ? GOLD : PAPER, W - 84, 'center', 1, true);
    costGem(ctx, style, 36, 32, 25, d.cost);
    // línea de tipo
    var ty = ay + ah + 6;
    rrect(ctx, 16, ty, W - 32, 26, 6, tint, .22);
    suitIcon(ctx, card.suit, 32, ty + 13, 9);
    text(ctx, d.type, 46, ty + 4, 15, PAPER);
    ctx.fillStyle = rgba(rc); ctx.beginPath(); ctx.moveTo(W - 32, ty + 5); ctx.lineTo(W - 25, ty + 13); ctx.lineTo(W - 32, ty + 21); ctx.lineTo(W - 39, ty + 13); ctx.closePath(); ctx.fill();
    text(ctx, d.rarity, W - 160, ty + 4, 14, rc, 114, 'right');
    // texto
    var bx = 16, by = ty + 32, bw = W - 32, bh = H - by - 14;
    textBox(ctx, bx, by, bw, bh);
    var INK = [.17, .10, .07], KW = [.55, .12, .08], FL = [.38, .27, .18];
    var unit = card.type === 'unit' || card.type === 'reinforce';
    var top = by + 14;
    var tw = unit ? bw - 104 : bw - 28;
    var tx = bx + (bw - tw) / 2;
    var mainBottom = H - 20;
    var sz, kwSize, blockH;
    for (sz = 18; sz >= 12; sz--) {
      kwSize = sz + 1; blockH = 0;
      if (d.kwLine) blockH += lines(d.kwLine, kwSize, tw) * lineH(kwSize) + 4;
      if (d.text) blockH += lines(d.text, sz, tw) * lineH(sz);
      if (top + blockH <= mainBottom) break;
    }
    if (sz < 12) sz = 12;
    ctx.canvas._overflow = (top + blockH > mainBottom);
    var flN, flY;
    if (d.flavor) {
      var n = lines(d.flavor, 14, tw), fy = top + blockH + 10;
      if (fy + n * lineH(14) <= H - 20) { flN = n; flY = fy; }
    }
    var used = blockH + (flY ? (10 + flN * lineH(14)) : 0);
    var cy = Math.floor(top + Math.max(0, mainBottom - top - used) * .4);
    if (d.kwLine) { text(ctx, d.kwLine, tx, cy, kwSize, KW, tw, 'center'); cy += lines(d.kwLine, kwSize, tw) * lineH(kwSize) + 4; }
    if (d.text) { text(ctx, d.text, tx, cy, sz, INK, tw, 'center'); cy += lines(d.text, sz, tw) * lineH(sz); }
    if (flY) {
      var fy2 = cy + 10;
      rect(ctx, Math.floor(bx + bw / 2 - 24), fy2 - 5, 48, 1, FL, .45);
      text(ctx, d.flavor, tx, fy2, 14, FL, tw, 'center');
    }
    if (d.stats) {
      statBadge(ctx, style, 'atk', 38, H - 36, 24, d.stats[0]);
      statBadge(ctx, style, 'hp', W - 38, H - 36, 24, d.stats[1]);
    }
    if (d.up) star(ctx, W - 30, 66, 8, GOLD);
  }
  function star(ctx, x, y, r, c, a) {
    ctx.fillStyle = rgba(c, a); ctx.beginPath();
    ctx.moveTo(x, y - r); ctx.lineTo(x + r * .22, y - r * .22); ctx.lineTo(x + r, y); ctx.lineTo(x + r * .22, y + r * .22);
    ctx.lineTo(x, y + r); ctx.lineTo(x - r * .22, y + r * .22); ctx.lineTo(x - r, y); ctx.lineTo(x - r * .22, y - r * .22);
    ctx.closePath(); ctx.fill();
  }

  function drawFull(ctx, card, d, opts) {
    var suit = suitOf(card.suit), rar = rarOf(card.rarity);
    var tint = suit.color, rc = rar.color;
    var style = STYLES[(card.rarity || 1) - 1] || 'bronce';
    rrect(ctx, 0, 0, W, H, 20, INK_BG);
    var aw = W - 10, ah = H - 10;
    var fim = card.fullart && opts.getImg ? opts.getImg(card.fullart) : null;
    if (fim) {
      var r = cropRect(fim.w, fim.h, aw / ah, card.fullart);
      drawArt(ctx, fim.el, r, 5, 5, aw, ah, 0);
    } else {
      var im = card.art && opts.getImg ? opts.getImg(card.art) : null;
      if (im) {
        // sin full art: el juego recorta la ilustración 4:3 para cubrir la carta (ancla vertical .3)
        var rr = cropRect(im.w, im.h, aw / ah, { cx: .5, cy: .3, z: 1 });
        drawArt(ctx, im.el, rr, 5, 5, aw, ah, opts.pixel === false ? 0 : 3);
      } else drawGeneric(ctx, card.suit, 5, 5, aw, ah);
    }
    vgrad(ctx, 5, 5, W - 10, 90, [0, 0, 0], .55);
    vgrad(ctx, 5, H * .45, W - 10, H * .55, [0, 0, 0], .75, true);
    rrect(ctx, 4.5, 4.5, W - 9, H - 9, 17, rc, .95, true, 3);
    var size = fitName(d.name, W - 96);
    rrect(ctx, 16, 14, W - 32, 34, 8, [0, 0, 0], .45);
    text(ctx, d.name, 60, 14 + (34 - lineH(size)) / 2 + 1, size, d.up ? GOLD : PAPER, W - 84, 'center', 1, true);
    if (!card.token) costGem(ctx, style, 36, 32, 25, d.cost);
    var by = H - 152;
    rrect(ctx, 16, by, W - 32, 138, 10, [.02, .01, .04], .55);
    rrect(ctx, 16.5, by + .5, W - 33, 137, 10, tint, .5, true, 1);
    suitIcon(ctx, card.suit, 34, by + 16, 8);
    text(ctx, d.type, 48, by + 7, 14, PAPER, W - 100);
    var cy = by + 32;
    if (d.kwLine) { text(ctx, d.kwLine, 26, cy, 18, GOLD, W - 52, 'center'); cy += 24; }
    if (d.text) text(ctx, d.text, 28, cy, 16, PAPER, W - 56, 'center');
    if (d.flavor && !d.text && d.kwLine) text(ctx, d.flavor, 40, cy + 4, 15, MUTED, W - 80, 'center');
    if (d.stats) {
      statBadge(ctx, style, 'atk', 38, H - 36, 24, d.stats[0]);
      statBadge(ctx, style, 'hp', W - 38, H - 36, 24, d.stats[1]);
    }
    if (card.token) text(ctx, lang(d) === 'en' ? 'TOKEN' : 'FICHA', 0, H - 30, 13, MUTED, W, 'center');
  }
  function lang(d) { return d.lang; }

  /** Dibuja la carta en el lienzo `canvas` a escala k (px por unidad de diseño). */
  function drawCard(canvas, card, opts, VM, k) {
    opts = opts || {};
    k = k || 1;
    canvas.width = Math.round(W * k); canvas.height = Math.round(H * k);
    canvas._overflow = false;
    var ctx = canvas.getContext('2d');
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    var d = cardData(card, opts, VM);
    var full = opts.full || card.token;
    if (full) drawFull(ctx, card, d, opts); else drawFace(ctx, card, d, opts);
    if (opts.foil) foilOverlay(ctx, opts.t != null ? opts.t : 1.2);
    return canvas;
  }

  // ---------------------------------------------------------------- rival (retrato redondo con marco de píxeles)
  function pixelDisc(ctx, cx, cy, r, P) {
    var n = Math.ceil(r / P);
    for (var j = -n; j <= n; j++) {
      var half = Math.floor(Math.sqrt(Math.max(0, r * r - (j * P) * (j * P))) / P);
      ctx.fillRect(cx - half * P, cy + j * P - P / 2, (half * 2 + 1) * P, P);
    }
  }
  function gem(ctx, cx, cy, P, col) {
    var rows = ['...O...', '..OGO..', '.OGHCO.', 'OGHCCSO', '.OCCSO.', '..OSO..', '...O...'];
    var cols = { O: [.04, .02, .05], G: GOLD, H: mix(col, [1, 1, 1], .55), C: col, S: mix(col, [0, 0, 0], .35) };
    var x = Math.floor(cx / P) * P - 3 * P, y = Math.floor(cy / P) * P - 3 * P;
    rows.forEach(function (row, j) { for (var i = 0; i < row.length; i++) { var ch = row[i]; if (ch !== '.') { ctx.fillStyle = rgba(cols[ch]); ctx.fillRect(x + i * P, y + j * P, P, P); } } });
  }
  function crown(ctx, cx, y, P, elite) {
    var rows = ['O.....O.....O', 'OGO..OGO..OGO', 'OGGOOGHGOOGGO', 'OGGGGGHGGGGGO', 'OGRGGGGGGGRGO', 'OGGGGGRGGGGGO', '.OGGGGGGGGGO.', '..OOOOOOOOO..'];
    var cols = { O: [.04, .02, .05], G: elite ? [.80, .82, .90] : GOLD, H: [1, .95, .7], R: [.85, .15, .20] };
    var x = Math.floor(cx / P) * P - 6 * P;
    rows.forEach(function (row, j) { for (var i = 0; i < row.length; i++) { var ch = row[i]; if (ch !== '.') { ctx.fillStyle = rgba(cols[ch]); ctx.fillRect(x + i * P, y + j * P, P, P); } } });
  }
  /** Tarjeta de rival: 240 x 330 de diseño. */
  function drawRival(canvas, boss, opts, VM, k) {
    opts = opts || {};
    k = k || 1;
    var RW = 240, RH = 362;
    canvas.width = Math.round(RW * k); canvas.height = Math.round(RH * k);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(k, 0, 0, k, 0, 0); ctx.clearRect(0, 0, RW, RH);
    var lang = opts.lang === 'en' ? 'en' : 'es';
    var suit = suitOf(boss.suit), tint = suit.color, dark = suit.dark;
    var kindCol = boss.kind === 'boss' ? GOLD : boss.kind === 'elite' ? [.80, .84, .95] : [.70, .65, .76];
    rrect(ctx, 0, 0, RW, RH, 20, INK_BG);
    rrect(ctx, 3, 3, RW - 6, RH - 6, 18, mix(dark, [.02, .01, .03], .35));
    vgrad(ctx, 3, 3, RW - 6, RH * .5, tint, .22);
    rrect(ctx, 4.5, 4.5, RW - 9, RH - 9, 17, kindCol, .95, true, 3);
    rrect(ctx, 10.5, 10.5, RW - 21, RH - 21, 13, tint, .5, true, 1);
    var P = 3, cx = RW / 2, cy = 112, r = 66;
    ctx.fillStyle = rgba([0, 0, 0], .45); pixelDisc(ctx, cx + P, cy + 2 * P, r + 3 * P, P);
    ctx.fillStyle = rgba([.04, .02, .05]); pixelDisc(ctx, cx, cy, r + 3 * P, P);
    ctx.fillStyle = rgba(mix(tint, [0, 0, 0], .4)); pixelDisc(ctx, cx, cy + P, r + 2 * P, P);
    ctx.fillStyle = rgba(mix(tint, [1, 1, 1], .35)); pixelDisc(ctx, cx, cy - P, r + 2 * P, P);
    ctx.fillStyle = rgba(tint); pixelDisc(ctx, cx, cy, r + P, P);
    ctx.fillStyle = rgba([.04, .02, .05]); pixelDisc(ctx, cx, cy, r, P);
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r - 2 * P, 0, Math.PI * 2); ctx.clip();
    var done = false;
    var im = boss.art && opts.getImg ? opts.getImg(boss.art) : null;
    if (im) { drawArt(ctx, im.el, cropRect(im.w, im.h, 1, boss.art), cx - r, cy - r, r * 2, r * 2, 3); done = true; }
    else if (boss.portraitCard && opts.getCardImg) {
      var ci = opts.getCardImg(boss.portraitCard);
      if (ci) { drawArt(ctx, ci.el, cropRect(ci.w, ci.h, 1, { cx: .5, cy: .42, z: 1.15 }), cx - r, cy - r, r * 2, r * 2, 3); done = true; }
    }
    if (!done) { ctx.fillStyle = rgba(mix(dark, [0, 0, 0], .3)); ctx.fillRect(cx - r, cy - r, r * 2, r * 2); text(ctx, '?', cx - 30, cy - 30, 60, MUTED, 60, 'center'); }
    ctx.restore();
    ctx.fillStyle = rgba(GOLD); ctx.lineWidth = P; ctx.strokeStyle = rgba(GOLD, .9);
    ctx.beginPath(); ctx.arc(cx, cy, r - P, 0, Math.PI * 2); ctx.stroke();
    if (boss.kind === 'boss' || boss.kind === 'elite') crown(ctx, cx, cy - r - 11 * P / 1.2, P, boss.kind === 'elite');
    else gem(ctx, cx, cy - r - 2 * P, P, mix(tint, [1, 1, 1], .15));
    gem(ctx, cx, cy + r + 2 * P, P, mix(tint, [1, 1, 1], .15));
    var name = (lang === 'en' && boss.en.name ? boss.en.name : boss.name) || (lang === 'en' ? 'Unnamed' : 'Sin nombre');
    var title = lang === 'en' && boss.en.title ? boss.en.title : boss.title;
    var passive = lang === 'en' && boss.en.passive ? boss.en.passive : boss.passive;
    rrect(ctx, 14, 198, RW - 28, 30, 8, [.05, .035, .07], .95);
    rrect(ctx, 14.5, 198.5, RW - 29, 29, 8, tint, .45, true, 1);
    var size = 20; while (width(name, size) > RW - 50 && size > 12) size--;
    text(ctx, name, 20, 198 + (30 - lineH(size)) / 2 + 1, size, PAPER, RW - 40, 'center', 1, true);
    if (title) text(ctx, title, 20, 232, 14, MUTED, RW - 40, 'center');
    // pasiva en pergamino
    textBox(ctx, 18, 258, RW - 36, 58);
    var psz = 14; while (passive && lines(passive, psz, RW - 60) * lineH(psz) > 48 && psz > 10) psz--;
    if (passive) text(ctx, passive, 30, 258 + Math.max(2, (58 - lines(passive, psz, RW - 60) * lineH(psz)) / 2), psz, [.17, .10, .07], RW - 60, 'center');
    // vida y acto
    var kindName = { duel: lang === 'en' ? 'Duel' : 'Duelo', elite: lang === 'en' ? 'Elite' : 'Élite', boss: lang === 'en' ? 'Boss' : 'Jefe' }[boss.kind] || boss.kind;
    statBadge(ctx, "oro", "hp", 38, RH - 28, 17, boss.hp, null);
    text(ctx, kindName + " · " + (lang === "en" ? "Act " : "Acto ") + boss.act, 66, RH - 36, 14, kindCol, RW - 84, "right");
    return canvas;
  }

  /** Recorta y devuelve un lienzo con la ilustración lista para exportar (spec: {w,h}). */
  function bakeArt(im, art, spec) {
    var c = document.createElement('canvas');
    c.width = spec.w; c.height = spec.h;
    var ctx = c.getContext('2d');
    var r = cropRect(im.w, im.h, spec.w / spec.h, art);
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    if (art.pix && art.pix > 0) {
      var pw = Math.max(8, art.pix), ph = Math.max(8, Math.round(pw * spec.h / spec.w));
      var s = document.createElement('canvas'); s.width = pw; s.height = ph;
      var sx = s.getContext('2d'); sx.imageSmoothingQuality = 'high';
      var m = document.createElement('canvas'); m.width = pw * 2; m.height = ph * 2;
      m.getContext('2d').drawImage(im.el, r.sx, r.sy, r.sw, r.sh, 0, 0, pw * 2, ph * 2);
      sx.drawImage(m, 0, 0, pw * 2, ph * 2, 0, 0, pw, ph);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(s, 0, 0, pw, ph, 0, 0, spec.w, spec.h);
    } else {
      ctx.drawImage(im.el, r.sx, r.sy, r.sw, r.sh, 0, 0, spec.w, spec.h);
    }
    return c;
  }

  root.VR = { W: W, H: H, init: init, drawCard: drawCard, drawRival: drawRival, cropRect: cropRect, bakeArt: bakeArt, drawArt: drawArt, foilOverlay: foilOverlay, imgs: imgs, suitOf: suitOf, rarOf: rarOf,
    ready: function () { return ready; } };
})(typeof self !== 'undefined' ? self : this);
