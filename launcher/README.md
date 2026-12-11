# Vesperal Launcher

Launcher de escritorio de Vesperal y de los juegos que vengan después (Electron, sin frameworks). Reutiliza el diseño del juego: colores, paneles, botones dorados, fuentes y el fondo de remolino en WebGL.

- **Biblioteca de juegos** en una columna lateral. Cada juego tiene su página: clave visual, botón JUGAR / INSTALAR / ACTUALIZAR, versión, novedades (notas de las releases de su repositorio), mods (si los admite), editor de mods (si lo tiene) y ajustes propios (ruta, carpeta de instalación, verificar archivos, desinstalar).
- **Inicio**: tus juegos con su botón principal y las novedades de todos ellos juntas.
- **Descargas**: cola de instalaciones y actualizaciones (de una en una) con progreso, velocidad, tiempo restante, cancelar y reintentar. Se abre con el icono de la barra superior o con `Ctrl+J`.
- **Mods**: lista de los `.vesmod` (y carpetas con `mod.json`) del juego, con banner, capturas (galería), etiquetas y lo que añade (cartas, sobres, jefes, runs). Instalar arrastrando archivos, eliminar y abrir la carpeta. Formato: `../MODS.md`.
- **Diseñar**: carga el editor de mods (`tools/editor`) empaquetado como recurso. La web recibe `window.vesperal = { installMod(fileName, Uint8Array), listMods(), removeMod(file) }` y siempre trabaja con el juego que declara `"editor": true`; solo acepta nombres simples terminados en `.vesmod`.
- **Ajustes generales**: idioma (ES/EN), qué hacer al jugar (seguir abierto, minimizar o cerrar), carpeta de instalación por defecto, canal de actualizaciones (estable o beta) y estado de la autoactualización del propio launcher.
- **Atajos**: `Ctrl+1...9` (Inicio y cada juego), `Ctrl+Enter` (jugar / instalar / actualizar), `Ctrl+J` (descargas), `Ctrl+,` (ajustes), `Ctrl+Tab` (pestañas del juego), `Esc` (cerrar). Con `prefers-reduced-motion` se desactivan las animaciones.

## Añadir un juego

Basta con añadir una entrada a `games.json` (se valida entrada por entrada en `lib/games.js`; una entrada mal formada se ignora y `npm run check` la señala). No hay que tocar código.

```jsonc
{
  "id": "mi-juego",                        // a-z, 0-9, guion y guion bajo
  "name": "Mi juego",
  "subtitle": { "es": "...", "en": "..." },
  "description": { "es": "...", "en": "..." },
  "status": "available",                    // "available" o "soon" (próximamente: solo tarjeta "En desarrollo")
  "repo": "usuario/repositorio",            // releases de GitHub: tag <tagPrefix>X.Y.Z, notas = cuerpo de la release
  "tagPrefix": "v",                         // opcional (por defecto "v"): prefijo de los tags de este juego (ver abajo)
  "folder": "Mi-juego",                     // subcarpeta de instalación
  "assets": { "win32": "Juego-Windows.zip", "darwin": "Juego-Mac.zip", "linux": "Juego-Linux.AppImage" },
  "archs": { "linux": ["x64"] },            // opcional: arquitecturas con archivo oficial
  "exe": { "win32": "Juego.exe", "darwin": "Juego.app", "linux": "Juego-Linux.AppImage" },
  "saveIdentity": "mi-juego",               // carpeta de guardado (para la carpeta de mods); null si no hay mods
  "mods": true,                             // muestra la pestaña Mods (requiere saveIdentity)
  "editor": false,                          // muestra Diseñar (editor de mods empaquetado)
  "art": { "logo": "assets/...", "hero": "assets/...", "icon": "assets/...", "badge": "ONLINE" },
  "colors": {
    "accent": "#ffc76b",                    // color de acento de la página
    "button": ["#e65c29", "#ff8540", "#85290f"],   // botón principal: base, claro, oscuro
    "scenes": { "play": "hub", "mods": "collection", "design": "shop" },   // fondos del juego, o bien:
    "palette": { "c0": "#02060e", "c1": "#0a2a5e", "c2": "#2f8fb8", "gold": "#9fe0ff" }   // paleta propia del remolino
  }
}
```

Las imágenes van dentro de `renderer/assets/` (PNG, WebP, JPG o SVG). Con `"status": "soon"` el juego sale en la lista con su página de "En desarrollo" y sin botones de instalación.

**Dos juegos en un mismo repositorio (`tagPrefix`).** Vesperal y Vesperal Online son dos fichas con instalación, versión y actualizaciones independientes aunque comparten repositorio (`luckicla/Vesperial`). Se distinguen por el prefijo del tag de sus releases: `"tagPrefix": "v"` (por defecto) para `v1.0.30` y `"tagPrefix": "online-v"` para `online-v1.0.0`. Al buscar la última versión de una ficha (`lib/game.js`, `fetchReleases`) solo cuentan las releases cuyo tag es `<tagPrefix><versión>`: el juego normal ignora las `online-v…` y al revés, y cada ficha instala, actualiza y muestra su propia versión y sus novedades. Si dos fichas comparten repositorio, sus prefijos no pueden confundirse (`npm run check` lo vigila; `npm test` prueba el filtro con releases mezcladas). Vesperal Online (`"presence": "online"`) tiene sus propios archivos (`Vesperal-Online-Windows.zip`, `Vesperal-Online-Mac.zip`, `Vesperal-Online-Linux.AppImage`) y comparte con Vesperal solo los datos personales (`saveIdentity` `arcana-medianoche`), sin mods ni editor. Al jugarlo, el launcher le pasa la sesión (`VESPERAL_SESSION_FILE`) y `VESPERAL_START=online` (inofensivo: esa compilación ya arranca en modo online); sin sesión, el botón abre antes la ventana de Entrar / Crear cuenta. La presencia mientras está abierto es `online`; si están abiertos los dos, gana la de Vesperal Online.

## Juego de la biblioteca: instalación

Cada copia gestionada se instala en `<carpeta por defecto>/<folder>` (por defecto `<datos del launcher>/games/<folder>`; las instalaciones de versiones anteriores del launcher siguen en `<datos del launcher>/game`). Cada juego puede tener su propia carpeta en sus ajustes (solo antes de instalarlo; no se mueven archivos). El launcher solo toca lo que instala (`current/`, el AppImage, `downloads/`, `manifest.json`).

| Sistema | Archivo de la release | Dónde queda |
|---|---|---|
| Windows | zip (se extrae) | `<carpeta>/current/` |
| Linux (x64) | AppImage (chmod +x) | `<carpeta>/` |
| macOS | zip (ditto) | `<carpeta>/current/<App>.app` |

Al instalar se guarda `manifest.json` con tamaño y SHA-256 de cada archivo; "Verificar archivos" lo vuelve a comprobar y ofrece reparar (reinstalar). "Desinstalar" borra solo la copia del launcher, nunca las partidas guardadas ni los mods. Si ya tienes el juego instalado por otra vía se detecta, o puedes elegir su ruta; esas copias el launcher no las puede actualizar (puedes instalar una copia gestionada al lado).

## Autoactualización del launcher

El launcher se actualiza desde las releases de `luckicla/Vesperal-Launcher` (tag `v<versión de launcher/package.json>`, la última queda como `latest`). Se comprueba unos segundos después de arrancar y cada 4 horas; también con "Buscar actualizaciones" en Ajustes.

| Copia | Qué ocurre |
|---|---|
| Windows instalado (NSIS) | Automática con `electron-updater`: descarga en segundo plano (con `.blockmap`, solo lo que cambia) y aparece «Reiniciar para actualizar» en la barra superior |
| Linux AppImage | Igual |
| Windows portable | Aviso «Hay una versión nueva» con botón que abre la descarga de `Vesperal-Launcher-Portable.exe` |
| macOS (sin firmar) | Aviso con botón que abre la descarga del `.dmg` de su arquitectura (Squirrel.Mac exige firma) |
| Linux sin AppImage, o si falla la actualización automática | Aviso manual, igual que arriba |
| Desarrollo (`npm start`) | Sin comprobación |

La lógica está en `lib/updater.js` (con pruebas sin Electron). El canal «Beta» incluye prereleases (versiones con guion como `1.2.0-beta.1`, que el workflow publica como prerelease).

## Vesperal Online: cuenta, amigos y presencia

Sigue el contrato `ONLINE.md` (raíz del repo). Mientras `lib/online-config.js` tenga `URL` o `ANON_KEY` vacías, el launcher no muestra nada de cuenta ni de amigos.

- **Configuración:** `URL` y `ANON_KEY` en `lib/online-config.js` (ya rellenos con el proyecto de Vesperal Online). `ANON_KEY` es la clave **publishable** (`sb_publishable_...`, pública, no es un JWT): va solo en la cabecera `apikey`; en `Authorization: Bearer` solo va el `access_token` del usuario. La clave secreta (`sb_secret_...`) nunca va aquí. Inicio de sesión con **nombre de usuario y contraseña** (sin correo; ver abajo), o con correo (contraseña y enlace mágico PKCE); no hay GitHub ni ningún OAuth. La redirección `http://localhost:51735/callback` ya está permitida en el proyecto (la configura el despliegue del servidor). Los secretos del repo (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_PROJECT_REF`) son públicos y los usa la compilación.
- **Cuenta con nombre de usuario (1.2.2):** ventana con dos pestañas, *Entrar* y *Crear cuenta*. Supabase Auth exige un correo, así que la cuenta usa uno interno, `<nombre en minúsculas>@u.vesperal.invalid` (el dominio nunca recibe nada; no hay confirmación por correo). *Crear cuenta* = nombre (comprobación en vivo con la RPC `username_available`, sin sesión; 3-16 caracteres: letras, números, `_` y `-`) + contraseña (mínimo 8) + repetirla + correo opcional plegado («Añadir correo (opcional, para recuperar la contraseña)»); el servidor reclama el nombre en el propio alta y entra con sesión inmediata. *Entrar* = «Nombre o correo» + contraseña: lo que no lleva `@` se convierte al correo interno y, si no entra (la cuenta ya tiene un correo real), `login_email` da el correo solo si la contraseña es correcta. «¿Olvidaste la contraseña?» envía un enlace (PKCE, como el enlace mágico) y solo funciona si la cuenta tiene correo: la ventana lo dice claramente; al volver del enlace pide una contraseña nueva. El enlace por correo solo aparece cuando lo escrito en «Nombre o correo» es un correo. Quien aún no tiene correo lo añade desde el menú de cuenta («Añadir correo», pide la contraseña; RPC `set_account_email`). No hay paso aparte para elegir nombre en estas cuentas; las de correo que no tengan nombre lo siguen eligiendo al entrar. Textos ES/EN en `renderer/i18n.js`.
- **Sesión:** `lib/auth.js` (Supabase Auth por REST). Se guarda cifrada con `safeStorage` en `<datos>/online-session.bin`; si el sistema no cifra de verdad (Linux sin llavero), no se guarda. Los tokens viven solo en el proceso principal; el renderer recibe datos limpios por `window.launcher.online`.
- **Al lanzar un juego con sesión:** `lib/online.js` crea `vesperal-session-<pid>.json` (0600) en la carpeta temporal y pasa `VESPERAL_SESSION_FILE`. El juego lo lee y lo borra. Sin sesión, el juego se lanza igual que antes.
- **Renovación del token (acordado con el juego):** el `refresh_token` rota, así que no puede renovarlo quien no lo tiene. Cuando el juego ha leído el archivo, el launcher deja de renovar. Si el juego renueva, escribe la sesión nueva en `<archivo de sesión>.out.json` (0600, misma carpeta). El launcher lo sondea cada 3 s, adopta la sesión (solo si es del mismo usuario), la guarda y borra el archivo. Al cerrarse el juego lo lee una última vez y retoma la renovación normal. Si el juego no lee el archivo en 90 s (versión sin online), se borra y el launcher sigue renovando él.
- **Presencia:** `heartbeat` cada 15 s con `where="launcher"`; con un juego abierto, `"offline"` (Vesperal) u `"online"` (Vesperal Online, campo `presence` de `games.json`). Si el propio juego manda su presencia, el launcher no la pisa. Se para al cerrar.
- **Amigos:** panel lateral (botón Amigos de la barra superior). `Invitar` y `Unirse` llaman a `invite_send` y `room_join` del contrato.
- **Fichas de jugador con cosméticos:** *Perfil* (amigos y resultados de búsqueda), *Mi perfil* (menú de cuenta) e Intro en el buscador (nombre exacto) abren la ficha: fondo, marco sobre el retrato, placa con el nombre, emblema, título y frase, liga/puntuación/puesto/victorias y una vitrina con dorsos, foil y efectos. Datos: RPC `get_public_profile` (servidor 0035; también sin sesión, con la clave publishable); con un servidor antiguo, `get_profile`. El arte son copias pequeñas del del juego en `renderer/assets/cosmetics/` con su índice `renderer/cosmetics-art.js`, generados con `python3 scripts/cosmetics-art.py <repo vesperal>` (Pillow); vuelve a ejecutarlo cuando el juego añada cosméticos. Los amigos y la búsqueda llevan también su marco.

## Desarrollo y construcción

```
cd launcher
npm install
npm run check          # sintaxis de todos los .js, package.json, games.json y textos ES/EN
npm start              # ejecutar (usa ../tools/editor si no hay launcher/editor)
npm run dist           # copia tools/editor a launcher/editor y construye en launcher/dist
```

Para publicar una versión nueva: subir `version` en `package.json` y hacer push a `main`.

`.github/workflows/launcher.yml` construye en Windows, macOS y Linux con `--publish never`, sube los archivos como artefactos y un job final crea la release `v<versión>` con todo a la vez: instaladores, `latest.yml` / `latest-linux.yml` (y `latest-mac.yml` si existe) y los `.blockmap`. Así no hay releases a medias ni tres `electron-builder` compitiendo por crear la misma release. La config `build.publish` de `package.json` solo sirve para que cada build incluya `app-update.yml` (de dónde mirar actualizaciones).

Los instaladores no están firmados: en macOS, clic derecho y Abrir (o `xattr -dr com.apple.quarantine`); en Windows, SmartScreen avisará. En Linux, si el AppImage no abre en sistemas con AppArmor restrictivo, ejecútalo con `--no-sandbox`.
