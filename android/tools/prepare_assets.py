#!/usr/bin/env python3
"""Copia la interfaz del launcher a los assets de Android y adapta renderer/index.html.
Uso: python3 android/tools/prepare_assets.py   (desde la raíz del repo o cualquier sitio)"""
import os
import re
import shutil
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
ASSETS = os.path.join(ROOT, "android", "app", "src", "main", "assets")

CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
       "img-src 'self' data: https:; font-src 'self'; "
       "connect-src 'self' https://api.github.com https://*.supabase.co; "
       "frame-src 'self'; base-uri 'none'; form-action 'none'")


def copy(src, dst, ignore=None):
    if os.path.isdir(src):
        shutil.copytree(src, dst, ignore=ignore, dirs_exist_ok=True)
    elif os.path.isfile(src):
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(src, dst)
    else:
        print("aviso: no existe " + src)


def transform_index(path):
    with open(path, encoding="utf-8") as f:
        html = f.read()

    # 1) CSP
    html, n = re.subn(r'(<meta http-equiv="Content-Security-Policy" content=")[^"]*(")',
                      lambda m: m.group(1) + CSP + m.group(2), html, count=1)
    if n != 1:
        sys.exit("No se encontró la CSP en index.html")

    # 2) <html class="android">
    if re.search(r'<html\b[^>]*\bclass=', html):
        html = re.sub(r'(<html\b[^>]*\bclass=")([^"]*)(")', r'\1\2 android\3', html, count=1)
    else:
        html, n = re.subn(r'<html\b', '<html class="android"', html, count=1)
        if n != 1:
            sys.exit("No se encontró <html>")

    # 3) CSS y backend móviles
    css = '<link rel="stylesheet" href="online.css">'
    if css not in html:
        sys.exit("No se encontró online.css en index.html")
    html = html.replace(css, css + '\n<link rel="stylesheet" href="android/mobile.css">', 1)
    js = '<script src="i18n.js"></script>'
    if js not in html:
        sys.exit("No se encontró i18n.js en index.html")
    html = html.replace(js, '<script src="android/backend.js"></script>\n' + js, 1)

    with open(path, "w", encoding="utf-8") as f:
        f.write(html)


def main():
    shutil.rmtree(ASSETS, ignore_errors=True)
    os.makedirs(ASSETS)
    copy(os.path.join(ROOT, "launcher", "renderer"), os.path.join(ASSETS, "renderer"))
    copy(os.path.join(ROOT, "android", "web"), os.path.join(ASSETS, "renderer", "android"))
    copy(os.path.join(ROOT, "tools", "editor"), os.path.join(ASSETS, "editor"),
         ignore=shutil.ignore_patterns("node_modules", "test"))
    copy(os.path.join(ROOT, "launcher", "games.json"), os.path.join(ASSETS, "games.json"))
    transform_index(os.path.join(ASSETS, "renderer", "index.html"))
    print("assets listos en " + ASSETS)


if __name__ == "__main__":
    main()
