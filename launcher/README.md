# Vesperal Launcher

Launcher de escritorio de Vesperal (Electron, sin frameworks). Reutiliza el diseno del juego (colores, paneles, botones, fuentes y fondo de remolino en WebGL).

- **Inicio**: boton JUGAR, notas de la ultima release de `luckicla/Vesperal`, version instalada frente a la ultima y actualizacion con barra de progreso.
- **Mods**: lista los `.vesmod` (y carpetas con `mod.json`) de la carpeta de guardado del juego (se comprueban la ruta fusionada y `LOVE/`; ver `../MODS.md`), instalar arrastrando archivos, eliminar y abrir la carpeta.
- **Disenar**: carga el editor de mods (`tools/editor`) empaquetado como recurso. La web recibe `window.vesperal = { installMod(fileName, Uint8Array), listMods(), removeMod(file) }`; solo acepta nombres simples terminados en `.vesmod`.
- Textos en espanol e ingles (ES/EN en la barra de titulo).

## Juego

| Sistema | Archivo de la release | Donde se instala |
|---|---|---|
| Windows | `Vesperal-Windows.zip` (se extrae) | `<datos del launcher>/game/current/` |
| Linux (x64) | `Vesperal-Linux.AppImage` (chmod +x) | `<datos del launcher>/game/` |
| macOS | `Vesperal-Mac.zip` (ditto) | `<datos del launcher>/game/current/Vesperal.app` |

Si ya tienes el juego instalado (por ejemplo con `Vesperal-Instalar.exe`) se detecta, o puedes elegir su ruta en Inicio. Esas instalaciones se actualizan solas al abrir el juego.

## Desarrollo y construccion

```
cd launcher
npm install
npm run check          # sintaxis de todos los .js
npm start              # ejecutar (usa ../tools/editor si no hay launcher/editor)
npm run dist           # copia tools/editor a launcher/editor y construye en launcher/dist
```

`.github/workflows/launcher.yml` construye en Windows, macOS y Linux y publica los instaladores en la release con tag `launcher` (prerelease, para no tocar `releases/latest`, que usa el juego).

Los instaladores no estan firmados: en macOS, clic derecho y Abrir (o `xattr -dr com.apple.quarantine`); en Windows, SmartScreen avisara. En Linux, si el AppImage no abre en sistemas con AppArmor restrictivo, ejecutalo con `--no-sandbox`.
