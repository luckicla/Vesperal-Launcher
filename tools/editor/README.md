# Vesperal · Taller de mods

Editor offline para diseñar cartas y paquetes (mods) de Vesperal. Genera exactamente el formato de `MODS.md`.

**Uso:** abre `tools/editor/index.html` con doble clic (`file://`, sin servidor ni conexión). Interfaz ES/EN.

- **Paquete:** id, nombre, autor, versión, descripción, icono. Exporta `.vesmod` (ZIP con `mod.json` + `art/`) o `mod.json` suelto; importa ambos (también arrastrando el archivo a la ventana).
- **Cartas:** vista previa fiel al juego (normal, foil animado, full art, mejorada), todos los campos del contrato, textos ES/EN con «Sugerir texto», encuadre 4:3 y 5:7 con pixelado opcional, PNG por carta.
- **Sobres, Jefes, Runs:** odds con sliders que suman 1, selector de cartas del mod y del juego base, mazos, reglas, diálogos, actos.
- **Avisos:** validación en tiempo real (ids, referencias rotas, odds, obligatorios).
- Autoguardado en `localStorage` (imágenes en IndexedDB), varios proyectos.
- Dentro del launcher (`window.vesperal`): «Instalar en el juego» y pestaña «Instalados».

## Archivos

`index.html`, `style.css`, `app.js` (estado, guardado, import/export, launcher), `views-*.js` (pantallas), `render.js` (carta en canvas), `model.js` (modelo, export/import, validación), `zip.js` (ZIP propio: escribe stored, lee stored/deflate), `ui.js`, `i18n-en.js`, `assets/`.

## Regenerar el catálogo base

```
node tools/editor/build-base.mjs
```
Lee `game/data/cards.lua` y `content.lua` (solo lectura) y escribe `assets/base.json`, `assets/base.js` y `assets/embedded.js`; con Python+Pillow (`prep-assets.py`) crea miniaturas e imágenes reducidas. Las piezas de la carta van incrustadas como data URI para poder exportar PNG desde `file://`.
Notas de formato: efectos sin número (`stun_front`...) se exportan como `["stun_front"]` igual que en el juego base; un hechizo `summon` guarda la carta en `token`.
