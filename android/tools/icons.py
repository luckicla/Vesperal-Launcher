#!/usr/bin/env python3
"""Genera los mipmap ic_launcher (mdpi..xxxhdpi) desde launcher/assets-build/icon.png.
Uso: python3 android/tools/icons.py   (requiere Pillow)"""
import os
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(ROOT, "launcher", "assets-build", "icon.png")
RES = os.path.join(ROOT, "android", "app", "src", "main", "res")
SIZES = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}

img = Image.open(SRC).convert("RGBA")
for name, px in SIZES.items():
    d = os.path.join(RES, "mipmap-" + name)
    os.makedirs(d, exist_ok=True)
    img.resize((px, px), Image.LANCZOS).save(os.path.join(d, "ic_launcher.png"))
    print("mipmap-%s %dpx" % (name, px))
