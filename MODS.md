# Formato de mods de Vesperal (versión 1)

Este documento es el **contrato** entre el juego (`game/`), la web de diseño (`tools/editor/`) y el launcher (`launcher/`). Las tres partes tienen que leer y escribir exactamente esto.

## Dónde viven los mods

Un mod es una carpeta o un archivo `.vesmod` (un ZIP con otra extensión) dentro de la carpeta `mods/` de la partida guardada del juego:

| Sistema | Carpeta de guardado (juego fusionado, identidad `arcana-medianoche`) |
|---|---|
| Windows | `%APPDATA%\arcana-medianoche\mods\` |
| macOS | `~/Library/Application Support/arcana-medianoche/mods/` |
| Linux | `~/.local/share/arcana-medianoche/mods/` (o `$XDG_DATA_HOME`) |
| Android | carpeta interna del juego: los mods se importan desde el propio juego |

Si el juego se ejecuta sin fusionar (con `love .`), la carpeta es `LOVE/arcana-medianoche/` dentro de la misma ruta base. El launcher comprueba las dos.

Dentro del ZIP o la carpeta:

```
mod.json            obligatorio
art/...             imágenes PNG a las que apunta mod.json (rutas relativas)
```

## mod.json

Codificación UTF-8. Los campos que no se indican toman el valor por defecto.

```json
{
  "format": 1,
  "id": "bestiario_lunar",
  "name": "Bestiario lunar",
  "author": "FerenJoy",
  "version": "1.0.0",
  "description": "Criaturas de la luna negra.",
  "icon": "art/icono.png",
  "cards": [],
  "packs": [],
  "bosses": [],
  "runs": []
}
```

- `id`: solo `a-z`, `0-9` y `_`, entre 3 y 32 caracteres. Debe ser único.
- `format`: siempre `1` en esta versión. El juego ignora los mods con un formato mayor y lo avisa.

### Identificadores y referencias

- Cada carta, sobre, jefe o run tiene un `id` local (`a-z0-9_`).
- Dentro del juego su identificador completo es `<idmod>:<idlocal>`, por ejemplo `bestiario_lunar:lobo`.
- Cuando un mod cita una carta (mazos de jefes, de runs, contenido de sobres o cartas que se invocan):
  - `"lobo"` es una carta de este mismo mod,
  - `"s1_5"` es una carta del juego base,
  - `"otro_mod:dragon"` es una carta de otro mod (si no está instalado, se ignora sin romper nada).

### Cartas

```json
{
  "id": "lobo",
  "name": "Lobo de la luna negra",
  "type": "unit",
  "suit": 4,
  "rarity": 2,
  "cost": 3,
  "atk": 3, "hp": 2,
  "kw": ["flying", "stealth"],
  "enter": ["damage_front", 2],
  "death": ["hero_damage", 2],
  "aura": {"atk": 1},
  "text": "Al entrar: 2 de daño a la criatura de enfrente.",
  "flavor": "Aúlla a una luna que nadie más ve.",
  "art": "art/lobo.png",
  "fullart": "art/lobo_full.png",
  "foil": true,
  "inRuns": true,
  "i18n": {"en": {"name": "Black Moon Wolf", "text": "On enter: deal 2 damage to the creature in front.", "flavor": "It howls at a moon no one else can see."}}
}
```

| Campo | Valores |
|---|---|
| `type` | `unit` (criatura), `spell` (hechizo), `artifact` (artefacto), `equip` (equipo), `reinforce` (refuerzo) |
| `suit` | `1` Ascuas, `2` Marea, `3` Zarza, `4` Eclipse |
| `rarity` | `1` Común, `2` Rara, `3` Mítica, `4` Arcano |
| `cost` | 0–10 |
| `atk`, `hp` | solo `unit` y `reinforce` |
| `kw` | lista de: `haste`, `flying`, `stealth`, `aegis`, `thorns`, `deadly`, `drain`, `grow`, `fury`, `echo`, `vengeance`, `brutal` |
| `enter`, `death` | `[efecto, número]` o `[efecto, número, idcarta]` para `summon`. Efectos: `hero_damage`, `damage_front`, `damage_enemy_units`, `damage_random_enemy`, `shield`, `heal`, `draw`, `mana`, `stun_front`, `stun_enemy_units`, `buff_random_ally`, `buff_others`, `bounce_front`, `destroy_strongest`, `summon` |
| `aura` | `{"atk": n}` (tus otras criaturas) o `{"poker": n}` (potencia de tus bazas) |
| `equip` | solo `equip`: `{"atk": n, "hp": n, "kw": "flying"}` |
| `target` | hechizos/equipos/artefactos: `none`, `enemy_any`, `enemy_unit`, `ally_unit`, `any_unit`, `hand` |
| `effect` | hechizos: `damage`, `damage_all_enemy`, `damage_split`, `destroy_all`, `destroy_small`, `execute`, `steal`, `copy`, `bounce`, `bounce_all_enemy`, `buff_all`, `buff_thorns`, `aegis_all`, `heal_buff`, `heal_shield`, `draw`, `draw_shield`, `drain_hero`, `mana`, `poker_mult`, `reap`, `summon`, `swap_top`, `wheel` |
| `v`, `uv` | valor normal y valor mejorado (el texto usa `$` donde va el número) |
| `instant` | `true`: se puede lanzar en el turno del rival (nunca se puede mejorar) |
| `once` | `true`: un solo uso por duelo |
| `token` | `true`: no sale en sobres ni recompensas, solo se invoca |
| `art` | ilustración (PNG, idealmente 4:3, por ejemplo 768x576). Si falta, se usa un dorso genérico |
| `fullart` | ilustración vertical 5:7 para la versión full art (opcional) |
| `foil` | `true`: la carta puede salir en versión foil en los sobres |
| `inRuns` | `true` (por defecto): puede salir como recompensa en las expediciones |
| `i18n.en` | traducción al inglés de `name`, `text` y `flavor` (el juego está en inglés por defecto) |

### Sobres

```json
{
  "id": "luna_negra",
  "name": "Sobre de la luna negra",
  "text": "5 cartas del bestiario lunar",
  "price": 90,
  "count": 5,
  "odds": [0.4, 0.38, 0.16, 0.06],
  "guarantee": 2,
  "foil": 0.1,
  "full": 0.08,
  "cards": ["lobo", "s4_2"],
  "art": "art/sobre.png",
  "back": "art/sobre_dorso.png"
}
```

- `odds`: probabilidad de Común, Rara, Mítica y Arcano (suman 1).
- `guarantee`: rareza mínima asegurada en la última carta.
- `cards`: si falta, entran todas las cartas no-token del mod.
- `art`: cara del sobre (PNG 2:3, 1024x1536, fondo transparente). `back`: dorso (opcional).
- La última carta del sobre es siempre la más especial.

### Jefes y rivales

```json
{
  "id": "madre_lobo",
  "name": "La Madre Loba",
  "title": "Reina de la luna negra",
  "kind": "boss",
  "act": 2,
  "hp": 34,
  "suit": 4,
  "art": "art/madre.png",
  "portraitCard": "lobo",
  "deck": ["lobo", "lobo", "s4_1", "s4_4"],
  "passive": "Sus criaturas entran con +1/+1.",
  "rule": {"unitBuff": 1},
  "poker": "maldita",
  "dialogue": {"intro": "...", "win": "...", "lose": "..."},
  "inRuns": true,
  "i18n": {"en": {"name": "...", "title": "...", "passive": "...", "dialogue": {"intro": "...", "win": "...", "lose": "..."}}}
}
```

- `kind`: `duel`, `elite` o `boss`. `act`: 1, 2 o 3.
- `rule`: cualquiera de `turnShield`, `turnHeal`, `unitBuff`, `unitHp`, `pokerDamage`, `pokerBonus`, `pokerMult`.
- `art` o `portraitCard`: retrato (imagen propia o la ilustración de una carta).
- `inRuns: true`: puede aparecer en las expediciones normales cuando el mod está activado.

### Runs personalizadas

```json
{
  "id": "noche_eterna",
  "name": "La noche eterna",
  "description": "Tres actos bajo la luna negra.",
  "hp": 40,
  "fichas": 40,
  "poker": "clasica",
  "deck": ["lobo", "lobo", "s4_1"],
  "relics": ["brasa"],
  "acts": [
    {"name": "El bosque sin sol", "enemies": ["madre_lobo", "polilla"], "elites": [], "boss": "madre_lobo"}
  ],
  "rewards": ["lobo", "s4_5"],
  "rules": {"enemyHp": 1.0}
}
```

- `acts`: de 1 a 3 actos. `enemies`/`elites`/`boss` admiten ids de jefes del mod o del juego base.
- `rewards`: cartas que pueden salir como recompensa (si falta, las normales + las del mod).
- `rules.enemyHp`: multiplicador de vida de los rivales.
- Las runs salen en el juego en «Nueva expedición» → «Expediciones de mods».

## Comportamiento en el juego

- Pantalla **Mods** en el menú principal: lista los mods instalados, permite activarlos o desactivarlos e importar uno (en el móvil, desde un archivo).
- Un mod con errores no puede romper el juego: se desactiva, se muestra el motivo y el resto sigue.
- Las cartas de mods aparecen en el álbum (pestaña con el nombre del mod), en sus sobres del Bazar y, si `inRuns`, en las recompensas de la expedición.
- La partida guardada solo guarda ids completos; si se desinstala un mod, sus cartas se ignoran sin borrar nada.

## Ampliación visual (opcional, sigue siendo `format: 1`)

Todos estos campos son opcionales; si faltan, el juego usa su aspecto normal.

### Presentación del mod

```json
{
  "banner": "art/banner.png",
  "screenshots": ["art/captura1.png", "art/captura2.png"],
  "tags": ["cartas", "jefes"],
  "website": "https://..."
}
```

- `banner`: PNG 16:9 (por ejemplo 1280x720) que se muestra en el menú de mods del juego y en el launcher.
- `screenshots`: hasta 8 PNG 16:9 con capturas o arte del mod.
- `tags`: etiquetas cortas. `website`: enlace opcional.

### Estilo de cada carta (`style`)

```json
"style": {
  "frame": "art/marco_lobo.png",
  "textBox": "art/pergamino_lobo.png",
  "costGem": "art/gema_lobo.png",
  "atkBadge": "art/ataque_lobo.png",
  "hpBadge": "art/vida_lobo.png",
  "pixel": 4,
  "nameColor": "#ffe7a8",
  "textColor": "#2a1a10",
  "numberColor": "#ffffff",
  "artFit": {"x": 0.5, "y": 0.4, "zoom": 1.15}
}
```

| Campo | Qué es |
|---|---|
| `frame` | marco completo de la carta: PNG 5:7 (por ejemplo 500x700) con el hueco de la ilustración y del texto transparentes; sustituye al marco del palo |
| `textBox` | fondo de la caja de texto (sustituye al pergamino), PNG que se estira a la caja |
| `costGem`, `atkBadge`, `hpBadge` | fondo del número de coste, ataque y vida (PNG cuadrado, transparente) |
| `pixel` | tamaño del píxel de la ilustración: `0` sin pixelar, `1`–`8` (el juego usa 3 por defecto) |
| `nameColor`, `textColor`, `numberColor` | colores en `#rrggbb` |
| `artFit` | encuadre de la ilustración: centro `x`, `y` (0–1) y `zoom` (1 = cubrir) |

Las ilustraciones dibujadas en el taller se exportan como PNG normales en `art/` y se citan con `art`/`fullart`.

### Jefes

Además de lo anterior, un jefe puede llevar `"portrait": "art/retrato.png"` (PNG cuadrado, retrato circular del mapa y del combate) y `"music": "boss"|"final"`. Para que salga en una expedición personalizada, pon su id en `acts[].boss`, `acts[].elites` o `acts[].enemies`; con `inRuns: true` también puede salir en las expediciones normales en su acto.
