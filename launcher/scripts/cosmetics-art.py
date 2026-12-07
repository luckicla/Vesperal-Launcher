#!/usr/bin/env python3
# Genera el arte de los cosméticos de Vesperal Online para las fichas de jugador del launcher (renderer/online.js):
#   renderer/assets/cosmetics/<tipo>/<id>.webp  (copias pequeñas del arte del juego: marcos, emblemas, fondos, placas, dorsos)
#   renderer/cosmetics-art.js                    (window.COS_ART = {"frame:brasas": "assets/cosmetics/frame/brasas.webp", ...})
# Sale del repositorio del juego: game/art/cosmeticos/<carpeta>/<id>.png y, para los que aún no tienen arte propio, el dibujo del
# juego que usa online/cosdata.lua (existing). Nada se dibuja aquí: solo se reduce lo que ya existe.
# Uso: python3 scripts/cosmetics-art.py <ruta al repo vesperal>     (necesita Pillow)
import os, re, sys, json
from PIL import Image

GAME = os.path.join(sys.argv[1] if len(sys.argv) > 1 else "../../vesperal", "game")
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "renderer", "assets", "cosmetics")
DIRS = {"frame": "marcos", "emblem": "emblemas", "background": "fondos", "nameplate": "placas", "card_back": "dorsos", "poker_back": "dorsos_poker"}
# tamaño máximo (ancho, alto) de cada tipo en el launcher
SIZE = {"frame": (160, 160), "emblem": (64, 64), "background": (480, 270), "nameplate": (400, 100), "card_back": (100, 140), "poker_back": (98, 140)}
ID_RE = re.compile(r"^[a-z_]+:[a-z0-9_]+$")

def existing():
    src = open(os.path.join(GAME, "online", "cosdata.lua"), encoding="utf-8").read()
    return dict(re.findall(r'\["([a-z_]+:[a-z0-9_]+)"\]\s*=\s*"(art/[^"]+\.png)"', src))

def convert(src, dst, kind):
    im = Image.open(src).convert("RGBA")
    w, h = SIZE[kind]
    im.thumbnail((w, h), Image.LANCZOS)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    im.save(dst, "WEBP", quality=(70 if kind == "background" else 82), method=6)

def main():
    art = {}
    ex = existing()
    for kind, folder in DIRS.items():
        d = os.path.join(GAME, "art", "cosmeticos", folder)
        for name in sorted(os.listdir(d)) if os.path.isdir(d) else []:
            if not name.endswith(".png"): continue
            cid = kind + ":" + name[:-4]
            if not ID_RE.match(cid): continue
            rel = "assets/cosmetics/%s/%s.webp" % (kind, name[:-4])
            convert(os.path.join(d, name), os.path.join(ROOT, "renderer", rel), kind)
            art[cid] = rel
    for cid, path in sorted(ex.items()):
        kind = cid.split(":")[0]
        if cid in art or kind not in DIRS: continue
        src = os.path.join(GAME, path)
        if not os.path.exists(src): continue
        rel = "assets/cosmetics/%s/%s.webp" % (kind, cid.split(":")[1])
        convert(src, os.path.join(ROOT, "renderer", rel), kind)
        art[cid] = rel
    js = ("'use strict';\n// Generado por scripts/cosmetics-art.py a partir del arte del juego (no editar a mano).\n"
          "// id del cosmético -> imagen reducida en renderer/assets/cosmetics/. Lo usa renderer/online.js (fichas de jugador).\n"
          "window.COS_ART = " + json.dumps(art, indent=0, sort_keys=True) + ";\n")
    open(os.path.join(ROOT, "renderer", "cosmetics-art.js"), "w", encoding="utf-8").write(js)
    total = sum(os.path.getsize(os.path.join(ROOT, "renderer", p)) for p in art.values())
    print("%d imágenes, %.1f KB" % (len(art), total / 1024))

main()
