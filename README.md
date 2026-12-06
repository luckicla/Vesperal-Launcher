# Vesperal Launcher

Launcher de escritorio de [Vesperal](https://github.com/luckicla/Vesperal): instala y actualiza el juego, gestiona los mods y trae dentro el taller para diseñar cartas, sobres, jefes y expediciones.

## Descargar

| Sistema | Archivo |
|---|---|
| Windows | [Vesperal-Launcher-Setup.exe](https://github.com/luckicla/Vesperal-Launcher/releases/latest/download/Vesperal-Launcher-Setup.exe) · [portátil](https://github.com/luckicla/Vesperal-Launcher/releases/latest/download/Vesperal-Launcher-Portable.exe) |
| macOS (Apple Silicon) | [Vesperal-Launcher-Mac-arm64.dmg](https://github.com/luckicla/Vesperal-Launcher/releases/latest/download/Vesperal-Launcher-Mac-arm64.dmg) |
| macOS (Intel) | [Vesperal-Launcher-Mac-x64.dmg](https://github.com/luckicla/Vesperal-Launcher/releases/latest/download/Vesperal-Launcher-Mac-x64.dmg) |
| Linux | [Vesperal-Launcher-Linux-x86_64.AppImage](https://github.com/luckicla/Vesperal-Launcher/releases/latest/download/Vesperal-Launcher-Linux-x86_64.AppImage) |

El taller de mods también se puede usar en el navegador: https://luckicla.github.io/Vesperal-Launcher/

## Estructura

- `launcher/`: la app (Electron). `cd launcher && npm install && npm start`.
- `tools/editor/`: el taller de mods (HTML sin dependencias). Se empaqueta dentro del launcher y se publica en GitHub Pages.
- `MODS.md`: formato de los mods que leen el juego, el taller y el launcher.

Cada cambio en `main` compila el launcher para Windows, Mac y Linux y publica una release con la versión de `launcher/package.json` (súbela para sacar una versión nueva).
