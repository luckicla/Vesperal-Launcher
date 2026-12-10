'use strict';
// Fondo de remolino del juego (game/fondo.glsl + paletas de game/ui/backdrop.lua) portado a WebGL.
// Se dibuja a 640x360 y se estira sin suavizar, igual que el juego.
// createSwirl(canvas, opts) crea un fondo independiente (el de la ventana y el de cada cabecera de juego).
(function () {
  const RW = 640, RH = 360;
  const VERT = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }';
  // Mismo codigo que fondo.glsl. Cambios: main() en lugar de effect(), y los smoothstep con bordes invertidos
  // se escriben como 1 - smoothstep (resultado identico, sin comportamiento indefinido en GLSL ES).
  const FRAG = `
precision highp float;
uniform vec2 uRes; uniform float uTime, uSpinT, uFlowT, uPix;
uniform vec3 uC0, uC1, uC2, uGold, uPulseC;
uniform float uGoldAmt, uContrast, uIntensity, uZoom, uSigil, uStars, uCenter, uSwirl, uPulse, uPulseR, uCrt;
uniform vec2 uFocus;

float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash12(i), hash12(i + vec2(1., 0.)), f.x), mix(hash12(i + vec2(0., 1.)), hash12(i + vec2(1., 1.)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= .5; }
  return s * 1.143;
}
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0., 1.)); }
float ln(float d, float w) { return 1. - smoothstep(0., w, d); }

void main() {
  vec2 screen = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);   // origen arriba a la izquierda, como LOVE
  vec2 fc = (floor(screen / uPix) + .5) * uPix;
  vec2 center = vec2(uFocus.x, 1. - uFocus.y) * uRes;
  float L = length(uRes);
  vec2 p = (fc - center) / L * 2.;
  float r = length(p);

  float ang = atan(p.y, p.x) + uSpinT + uSwirl * (1.35 * r + 1.7 * exp(-2.4 * r));
  vec2 uv = r * vec2(cos(ang), sin(ang)) * (15. * uZoom);

  float t = uFlowT * 2.;
  vec2 uv2 = vec2(uv.x + uv.y);
  for (int i = 0; i < 5; i++) {
    uv2 += sin(max(uv.x, uv.y)) + uv;
    uv += .5 * vec2(cos(5.1123314 + .353 * uv2.y + t * .131121), sin(uv2.x - .113 * t));
    uv -= cos(uv.x + uv.y) - sin(uv.x * .711 - uv.y);
  }
  float d = length(uv) * .035;

  vec2 wq = uv * .048 + vec2(uFlowT * .055, -uFlowT * .04);
  float n1 = fbm(wq);
  float n2 = fbm(wq * 1.65 - n1 * 2.1 + vec2(4.3, 1.7));
  float n3 = fbm(wq * 3.1 + n2 * 2.6 + vec2(-2.7, 8.1));

  float tt = smoothstep(-.15, 1.15, d * uContrast * .5 + (n1 - .5) * .85);
  float c1p = smoothstep(0., .5, tt);
  float c2p = smoothstep(.38, .98, tt);
  float paint = clamp(d, 0., 1.);
  vec3 col = mix(uC0, uC1, c1p);
  col = mix(col, uC2, c2p * .9);

  float wisp = pow(clamp(1. - abs(n3 * 2. - 1.) * 1.15, 0., 1.), 4.5);
  float haze = smoothstep(.3, .8, n2) * .5;
  col += (uC1 * 1.0 + uC2 * .7) * (wisp * .95 + haze * .35) * (.4 + .5 * c1p);
  col *= .74 + .5 * n1;

  float x = fract(d * 2.7 + n1 * .8 + n2 * .35);
  float vein = (1. - smoothstep(0., .04 + .04 * n2, abs(x - .5))) * smoothstep(.36, .7, n2);
  float vein2 = (1. - smoothstep(0., .032, abs(fract(d * 6.1 - n3 * .9) - .5))) * smoothstep(.48, .78, n3) * .65;
  col += uGold * (vein + vein2) * uGoldAmt * (.75 + .5 * c1p);

  float cl = exp(-r * r * 5.2);
  col += mix(uC2, uGold, .55) * uCenter * cl * (.45 + .55 * wisp);

  if (uSigil > .004) {
    float mn = min(uRes.x, uRes.y);
    vec2 s = (fc - center) / mn + (vec2(n1, n2) - .5) * .028;
    float sr = length(s);
    if (sr < .56) {
      float a0 = -uSpinT * .33;
      float ca = cos(a0), sa = sin(a0);
      vec2 q = vec2(ca * s.x - sa * s.y, sa * s.x + ca * s.y);
      float w = uPix * 1.05 / mn;
      float sg = 0.;
      sg += ln(abs(sr - .46), w) + .6 * ln(abs(sr - .445), w) + .8 * ln(abs(sr - .305), w) + .5 * ln(abs(sr - .12), w);
      float qa = atan(q.y, q.x);
      float tick = step(.72, abs(fract(qa * 8.9127 + .5) - .5) * 2.) * step(.445, sr) * step(sr, .46) * .9;
      float dash = ln(abs(sr - .515), w) * step(.18, fract(qa * 1.1141 + .5));
      sg += tick + dash * .7;
      float star = 1e3;
      for (int i = 0; i < 7; i++) {
        float a = float(i) * .8975979, b = float(i + 3) * .8975979;
        star = min(star, seg(q, .44 * vec2(cos(a), sin(a)), .44 * vec2(cos(b), sin(b))));
      }
      sg += ln(star, w) * .95;
      for (int i = 0; i < 7; i++) {
        float a = float(i) * .8975979;
        sg += ln(abs(length(q - .44 * vec2(cos(a), sin(a))) - .016), w) * .8;
      }
      sg += ln(abs(sr - .028), w) + step(sr, .008);
      float breathe = .62 + .38 * sin(uTime * .45);
      vec3 sc = mix(uGold, uC2, .25);
      col += sc * clamp(sg, 0., 1.) * uSigil * breathe * (.55 + .8 * wisp) * (1. - smoothstep(.4, .56, sr));
    }
  }

  if (uStars > .004) {
    float cell = 34. * uPix;
    vec2 g = floor(fc / cell);
    float h = hash12(g);
    if (h > .86) {
      vec2 sp = (g + .15 + .7 * hash22(g + 7.)) * cell;
      float dd = length(fc - sp);
      float tw = .5 + .5 * sin(uTime * (.35 + h * .9) + h * 61.);
      float ss = (1. - smoothstep(0., uPix * 1.1, dd)) * (.25 + .75 * tw * tw);
      col += vec3(.95, .88, .7) * ss * uStars * .5 * (1. - clamp(paint, 0., 1.) * .6);
    }
  }

  if (uPulse > .002) {
    float rr = (r - uPulseR) * 7.;
    float ring = exp(-rr * rr);
    col += uPulseC * uPulse * (.22 * exp(-r * r * 2.2) + .12 + .7 * ring * (1. - uPulseR * .6));
  }

  col *= uIntensity;

  vec2 sc2 = screen / uRes - .5;
  float vg = 1. - smoothstep(.28, .98, length(sc2 * vec2(1.05, 1.18)) * 1.35);
  col *= mix(.18, 1., vg);
  col *= 1. - uCrt * .07 * (.5 + .5 * sin(screen.y * 3.14159 / max(uPix, 1.)));
  float gn = hash12(fc + floor(uTime * 14.) * 17.31) - .5;
  col += gn * uCrt * .035 * (.4 + col.r + col.g + col.b);
  col += (hash12(screen + 3.7) - .5) / 255.;
  gl_FragColor = vec4(max(col, vec3(0.)), 1.);
}`;

  
  function createSwirl(canvas, opts) {
    opts = opts || {};
    const onLost = opts.onLost;
    canvas.width = RW;
    canvas.height = RH;
    let gl = null;
    try {
      gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'low-power' });
    } catch (e) { gl = null; }
    if (!gl) return null;
  function shader(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.warn('shader:', gl.getShaderInfoLog(s));
      return null;
    }
    return s;
  }
  const vs = shader(gl.VERTEX_SHADER, VERT), fs = shader(gl.FRAGMENT_SHADER, FRAG);
  const prog = vs && fs ? gl.createProgram() : null;
  if (prog) {
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('link:', gl.getProgramInfoLog(prog)); }
  }
  if (!prog || !gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    return null;
  }
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.viewport(0, 0, RW, RH);

  const U = {};
  ['uRes', 'uTime', 'uSpinT', 'uFlowT', 'uPix', 'uC0', 'uC1', 'uC2', 'uGold', 'uPulseC', 'uGoldAmt', 'uContrast', 'uIntensity',
    'uZoom', 'uSigil', 'uStars', 'uCenter', 'uSwirl', 'uPulse', 'uPulseR', 'uCrt', 'uFocus'].forEach((n) => { U[n] = gl.getUniformLocation(prog, n); });

  function hex(h) { return [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255]; }
  // Paletas de game/ui/backdrop.lua (hub = menu, collection = album, shop = bazar)
  const PAL = {
    hub:        { c0: hex('#04020a'), c1: hex('#1f0a3d'), c2: hex('#6d2a8f'), gold: hex('#d4ab55'), goldAmt: .62, spin: .0059, flow: .068, swirl: 1.55, zoom: 1.0,  contrast: 2.0,  intensity: .88, sigil: .27, stars: .6,  center: .10 },
    collection: { c0: hex('#010309'), c1: hex('#0e2250'), c2: hex('#4a74b4'), gold: hex('#c7d2e8'), goldAmt: .55, spin: .0042, flow: .052, swirl: 1.4,  zoom: .95,  contrast: 1.9,  intensity: 1.0, sigil: .25, stars: .85, center: .08 },
    shop:       { c0: hex('#060105'), c1: hex('#3e0a1a'), c2: hex('#972438'), gold: hex('#f0c867'), goldAmt: .95, spin: .0105, flow: .11,  swirl: 1.7,  zoom: 1.08, contrast: 2.25, intensity: .92, sigil: .22, stars: .5,  center: .14 },
  };
  const NUM = ['goldAmt', 'spin', 'flow', 'swirl', 'zoom', 'contrast', 'intensity', 'sigil', 'stars', 'center'];
  const COL = ['c0', 'c1', 'c2', 'gold'];
  let target = PAL.hub;
  const cur = {};
  NUM.forEach((k) => { cur[k] = target[k]; });
  COL.forEach((k) => { cur[k] = target[k].slice(); });

  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let spinT = Math.random() * 6.28, flowT = Math.random() * 40;
  let last = null;
  const t0 = performance.now();

  function frame(now) {
    if (!alive) return;
    requestAnimationFrame(frame);
    if (!canvas.isConnected) return;
    const t = (now - t0) / 1000;
    if (last !== null && t - last < 1 / 30) return; // 30 pasos por segundo, como el juego
    const dt = Math.min(.1, t - (last === null ? t : last));
    last = t;
    const k = Math.min(1, dt * 2.6);
    NUM.forEach((n) => { cur[n] += (target[n] - cur[n]) * k; });
    COL.forEach((n) => { for (let j = 0; j < 3; j++) cur[n][j] += (target[n][j] - cur[n][j]) * k; });
    const m = reduce ? .12 : 1;
    spinT = (spinT + dt * cur.spin * m) % (Math.PI * 2 * 64);
    flowT += dt * cur.flow * m;
    gl.uniform2f(U.uRes, RW, RH);
    gl.uniform1f(U.uTime, t);
    gl.uniform1f(U.uSpinT, spinT);
    gl.uniform1f(U.uFlowT, flowT);
    gl.uniform1f(U.uPix, 1);
    gl.uniform3fv(U.uC0, cur.c0);
    gl.uniform3fv(U.uC1, cur.c1);
    gl.uniform3fv(U.uC2, cur.c2);
    gl.uniform3fv(U.uGold, cur.gold);
    gl.uniform3f(U.uPulseC, 1, .8, .4);
    gl.uniform1f(U.uGoldAmt, cur.goldAmt);
    gl.uniform1f(U.uContrast, cur.contrast);
    gl.uniform1f(U.uIntensity, cur.intensity);
    gl.uniform1f(U.uZoom, cur.zoom);
    gl.uniform1f(U.uSigil, 0);   // sin sigilo (estrella del fondo)
    gl.uniform1f(U.uStars, cur.stars);
    gl.uniform1f(U.uCenter, cur.center);
    gl.uniform1f(U.uSwirl, cur.swirl);
    gl.uniform1f(U.uPulse, 0);
    gl.uniform1f(U.uPulseR, 1.5);
    gl.uniform1f(U.uCrt, .6);
    gl.uniform2f(U.uFocus, .5, .5);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (onLost) onLost(); });
  let alive = true;
  requestAnimationFrame(frame);

  // Paleta propia de un juego (colores #rrggbb y, opcionalmente, los valores numericos de PAL.hub).
  function custom(p) {
    const o = {};
    NUM.forEach((k) => { o[k] = typeof p[k] === 'number' ? p[k] : PAL.hub[k]; });
    COL.forEach((k) => { o[k] = /^#[0-9a-fA-F]{6}$/.test(p[k] || '') ? hex(p[k]) : PAL.hub[k].slice(); });
    return o;
  }

  if (opts.palette) target = custom(opts.palette);
  if (opts.snap) { NUM.forEach((k) => { cur[k] = target[k]; }); COL.forEach((k) => { cur[k] = target[k].slice(); }); }
  return {
    // 'hub' | 'collection' | 'shop': el fondo se funde hacia la paleta nueva
    setScene(name) { if (PAL[name]) target = PAL[name]; },
    // objeto de paleta de un juego (games.json -> colors.palette)
    setPalette(p) { if (p && typeof p === 'object') target = custom(p); },
    destroy() { alive = false; },
  };
  }
  window.createSwirl = createSwirl;

  const main = document.getElementById('bg');
  const sw = main ? createSwirl(main, { onLost: () => document.body.classList.add('no-gl') }) : null;
  if (!sw) { document.body.classList.add('no-gl'); window.Backdrop = { setScene() {}, setPalette() {} }; return; }
  window.Backdrop = sw;
})();
