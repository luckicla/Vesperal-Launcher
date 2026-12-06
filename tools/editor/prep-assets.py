#!/usr/bin/env python3
"""Prepara las imágenes pequeñas del editor a partir de game/art (solo lectura).
Uso: prep-assets.py <raiz del repo> <carpeta assets>
Genera piezas de carta, iconos, miniaturas de cartas base, retratos, reliquias y fuentes."""
import json
import os
import re
import shutil
import sys

from PIL import Image, ImageOps

ROOT, OUT = sys.argv[1], sys.argv[2]
ART = os.path.join(ROOT, 'game', 'art')
FONTS = os.path.join(ROOT, 'game', 'fonts')


def mk(*p):
    d = os.path.join(OUT, *p)
    os.makedirs(d, exist_ok=True)
    return d


def save_png(im, path):
    im.save(path, optimize=True)


# ---- fuentes
fd = mk('fonts')
shutil.copy(os.path.join(FONTS, 'titulo.ttf'), os.path.join(fd, 'pixelify.ttf'))
for src, dst in (('caja-texto.ttf', 'cardo.ttf'), ('caja.ttf', 'cardo-bold.ttf')):
    done = False
    try:
        from fontTools import subset
        from fontTools.ttLib import TTFont
        opts = subset.Options()
        opts.layout_features = ['*']
        font = TTFont(os.path.join(FONTS, src))
        sub = subset.Subsetter(opts)
        sub.populate(unicodes=list(range(0x20, 0x17F)) + [0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x00AB, 0x00BB, 0x20AC])
        sub.subset(font)
        font.save(os.path.join(fd, dst))
        done = True
    except Exception as e:  # sin fontTools: copia completa
        print('fontTools no disponible (', e, ') copio la fuente completa')
    if not done:
        shutil.copy(os.path.join(FONTS, src), os.path.join(fd, dst))
for lic in ('Pixelify-OFL.txt', 'OFL-Cardo.txt'):
    shutil.copy(os.path.join(FONTS, lic), os.path.join(fd, lic))

# ---- piezas de la carta (se incrustan: el lienzo no se mancha con file://)
cd = mk('cartas')
for n in os.listdir(os.path.join(ART, 'cartas')):
    if not n.endswith('.png'):
        continue
    im = Image.open(os.path.join(ART, 'cartas', n)).convert('RGBA')
    if n.startswith('pergamino'):
        im = im.resize((804, 450), Image.LANCZOS)   # proporción 268x150 conservada
    else:
        im = im.resize((256, 256), Image.LANCZOS)
    save_png(im, os.path.join(cd, n))

# ---- iconos
idir = mk('iconos')
for n in os.listdir(os.path.join(ART, 'iconos')):
    if not n.endswith('.png'):
        continue
    im = Image.open(os.path.join(ART, 'iconos', n)).convert('RGBA')
    size = 128 if n.startswith('palo_') else 64
    save_png(im.resize((size, size), Image.LANCZOS), os.path.join(idir, n))

# ---- reverso, logo y fondo
im = Image.open(os.path.join(ART, 'ui', 'reverso.png')).convert('RGBA')
save_png(im.resize((200, 280), Image.LANCZOS), os.path.join(OUT, 'reverso.png'))
im = Image.open(os.path.join(ART, 'ui', 'icono.png')).convert('RGBA')
save_png(im.resize((64, 64), Image.LANCZOS), os.path.join(OUT, 'logo.png'))
im = Image.open(os.path.join(ART, 'fondos', 'menu.png')).convert('RGB')
im.resize((960, 540), Image.LANCZOS).save(os.path.join(OUT, 'fondo.jpg'), quality=62, optimize=True)

# ---- miniaturas de cartas base (mismo recorte que cardview.lua)
base = json.load(open(os.path.join(OUT, 'base.json'), encoding='utf-8'))
byid = {c['id']: c for c in base['cards']}
atlases = {}
VARIANT = {'s1_2': 0, 's1_5': 1, 's2_3': 2, 's2_5': 3, 's3_2': 4, 's3_5': 5, 's4_3': 6, 's4_5': 7}
BASECOL = [[0, 0, 1, 2, 2, 3], [0, 1, 1, 2, 2, 3], [0, 1, 1, 2, 2, 3], [0, 1, 1, 2, 2, 3]]


def atlas(name):
    if name not in atlases:
        p = os.path.join(ART, name + '.png')
        atlases[name] = Image.open(p).convert('RGB') if os.path.exists(p) else None
    return atlases[name]


def art_rect(cid):
    m = re.match(r'^s(\d)_(\d+)$', cid)
    if not m:
        return None
    suit, idx = int(m.group(1)), int(m.group(2))
    if idx >= 7:
        name, row, col, rows = 'tarot', suit - 1, idx - 7, 4
    elif cid in VARIANT:
        v = VARIANT[cid]
        name, row, col, rows = 'extra', v // 4, v % 4, 2
    else:
        name, row, col, rows = 'cards', suit - 1, BASECOL[suit - 1][idx - 1], 4
    im = atlas(name)
    if im is None:
        return None
    aw, ah = im.size
    tw, th = aw / 4, ah / rows
    ins = 4
    return im, (col * tw + ins, row * th + ins, tw - 2 * ins, th - 2 * ins)


def source(cid, seen=()):
    p = os.path.join(ART, 'ilustraciones', cid + '.png')
    if os.path.exists(p):
        im = Image.open(p).convert('RGB')
        return im, (0, 0, im.width, im.height), True
    c = byid.get(cid)
    if c and c.get('artOf') and c['artOf'] != cid and c['artOf'] not in seen:
        return source(c['artOf'], seen + (cid,))
    r = art_rect(cid)
    if r:
        return r[0], r[1], False
    return None


bd = mk('base-art')
TW, TH = 128, 96
n = 0
for c in base['cards']:
    s = source(c['id'])
    if not s:
        continue
    im, (x, y, w, h), custom = s
    fy = c.get('artY', .45)
    scale = max(TW / w, TH / h)
    qw, qh = TW / scale, TH / scale
    qx, qy = x + (w - qw) / 2, y + (h - qh) * fy
    th = im.crop((int(qx), int(qy), int(qx + qw), int(qy + qh))).resize((TW, TH), Image.LANCZOS)
    if c.get('gray') and not custom:
        g = ImageOps.grayscale(th).convert('RGB')
        th = Image.blend(th, g, c['gray'])
    if c.get('invert') and not custom:
        th = ImageOps.invert(th)
    th.save(os.path.join(bd, c['id'] + '.jpg'), quality=80, optimize=True)
    n += 1
print('miniaturas de cartas base:', n)

# ---- retratos de rivales y reliquias
rd = mk('retratos')
for e in base['enemies']:
    p = os.path.join(ART, 'retratos', e['id'] + '.png')
    if os.path.exists(p):
        im = Image.open(p).convert('RGBA').resize((96, 96), Image.LANCZOS)
        save_png(im, os.path.join(rd, e['id'] + '.png'))
reld = mk('reliquias')
for r in base['relics']:
    p = os.path.join(ART, 'reliquias', r['id'] + '.png')
    if os.path.exists(p):
        im = Image.open(p).convert('RGBA').resize((64, 64), Image.LANCZOS)
        save_png(im, os.path.join(reld, r['id'] + '.png'))
print('retratos y reliquias listos')
