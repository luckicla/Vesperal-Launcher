# Vesperal · Taller de mods

Editor offline para diseñar cartas y paquetes (mods) de Vesperal. Genera exactamente el formato de `MODS.md`.

**Uso:** abre `tools/editor/index.html` con doble clic (`file://`, sin servidor ni conexión). Interfaz ES/EN.

- **Paquete:** id, nombre, autor, versión, descripción, icono y **presentación**: banner 16:9 con vista previa en el menú de mods, hasta 8 capturas (subir, recortar 16:9, reordenar, dibujar), etiquetas y web. Exporta `.vesmod` (ZIP con `mod.json` + `art/`) o `mod.json` suelto; importa ambos (también arrastrando el archivo a la ventana).
- **Cartas:** vista previa fiel al juego (normal, foil animado, full art, mejorada) y vistas «en mano» y «en tablero»; todos los campos del contrato; textos ES/EN con «Sugerir texto»; PNG por carta. La sección **Aspecto y estilo** personaliza cada carta (`style`): pixelado 0–8 con vista previa en vivo, encuadre (`artFit`) arrastrando sobre la vista previa, colores de nombre/texto/números, marco propio (subir, dibujar o partir de la plantilla del palo) y fondos de caja de texto, coste, ataque y vida (del juego, bronce, plata, oro, PNG propio o dibujado). Solo se exporta lo que cambies.
- **Estudio de dibujo** (botón «Dibujar» en cualquier ilustración, marco, fondo, retrato, banner o captura): lienzo a la resolución exacta de la pieza; lápiz de píxel (con tamaño de píxel de dibujo 1–8), pincel suave, goma, cubo (tolerancia, contiguo, mirar todas las capas), cuentagotas, línea, rectángulo, elipse, degradado lineal y radial, mover capa y mano; capas (añadir, duplicar, reordenar, opacidad, mezcla, ocultar, bloquear transparencia, fusionar, voltear); paletas del juego (palos, rarezas, pergamino, metales), paleta propia, recientes y extraer colores de una imagen; deshacer/rehacer; zoom, mano, cuadrícula de píxeles, guías de la pieza (zona de ilustración, texto y números) y simetría; importar una imagen (botón, Ctrl+I, pegar o soltar) y encuadrarla moviendo, escalando, girando y volteando, con pixelado opcional; entrada táctil y lápiz con presión (rechazo de palma opcional). El PNG se guarda en `art/` y el dibujo (capas) se conserva para reabrirlo. Atajos: `N B E F I` herramientas, `L R O D` formas, `M H` mover/mano, `X` intercambiar colores, `G` cuadrícula, `Y` simetría, `[ ]` tamaño, `+ - 0 1` zoom, `Ctrl+Z`/`Ctrl+Mayús+Z`, `Ctrl+J`, `Ctrl+S`.
- **Sobres:** odds con sliders que suman 1, selector de cartas del mod y del juego base.
- **Jefes:** como los gestiona el juego: retrato circular (recorte con vista previa del mapa y del combate), imagen de tarjeta, vida, acto, tipo (duelo/élite/jefe), palo, mazo, reglas con explicación, pasiva, baraja de póker, música (`boss`/`final`) y diálogos. El retrato se ve como rival, en el nodo del mapa y en el combate.
- **Runs:** actos con tablero de arrastrar y soltar (ratón, táctil con el asa, lápiz; también «Poner aquí»): rivales, élites y jefe final por acto, interruptor `inRuns` por jefe del mod, vista previa del mapa de la expedición, mazo, reliquias y recompensas.
- **Avisos:** validación en tiempo real (ids, referencias rotas, odds, obligatorios, `style`, banner/capturas, retrato/música, jefes sin run).
- Autoguardado en `localStorage` (imágenes y dibujos en IndexedDB; las muy grandes se reducen a 4096 px), varios proyectos.
- Dentro del launcher (`window.vesperal`): «Instalar en el juego» y pestaña «Instalados».

### Cómo se interpreta `style` en la vista previa

El juego aún no lo implementa; `MODS.md` («Ampliación visual») es el contrato y la vista previa lo aplica así. Un `frame` propio sustituye al fondo, bordes, placa del nombre y barra de tipo, y se dibuja por encima de la ilustración y de la caja de texto. Un `textBox` propio se estira sobre el rectángulo de la caja. Las gemas e insignias propias son cuadradas y el número va centrado. En full art no se aplica el marco; sí las piezas, los colores, el pixelado y el encuadre. `artFit` se aplica sobre la imagen ya recortada a 4:3. Las piezas «bronce/plata/oro» son PNG normales generados por el editor y se exportan como tal. Las vistas «en mano» y «en tablero» son aproximaciones.

Compatibilidad: los mods exportados con versiones anteriores se importan igual, y los campos nuevos (`style`, `banner`, `screenshots`, `tags`, `website`, `portrait`, `music`) solo se escriben si se usan.

## Archivos

`index.html`, `style.css`, `app.js` (estado, guardado, import/export, launcher), `views-*.js` (pantallas; `views-style.js` aspecto de carta y presentación del mod, `views-runs.js` runs con arrastrar y soltar), `studio.js` (estudio de dibujo), `render.js` (carta en canvas), `model.js` (modelo, export/import, validación), `zip.js` (ZIP propio: escribe stored, lee stored/deflate), `ui.js`, `i18n-en.js`, `assets/`.

## Regenerar el catálogo base

```
node tools/editor/build-base.mjs
```
Lee `game/data/cards.lua` y `content.lua` (solo lectura) y escribe `assets/base.json`, `assets/base.js` y `assets/embedded.js`; con Python+Pillow (`prep-assets.py`) crea miniaturas e imágenes reducidas. Las piezas de la carta van incrustadas como data URI para poder exportar PNG desde `file://`.
Notas de formato: efectos sin número (`stun_front`...) se exportan como `["stun_front"]` igual que en el juego base; un hechizo `summon` guarda la carta en `token`.

## Pruebas

```
node tools/editor/test/model.test.js
```
Cubre en Node las partes puras: exportación mínima, `style`, ida y vuelta, import de mods antiguos, claves desconocidas, validación y ZIP. Cada `.js` se comprueba con `node --check`.
