'use strict';
// Rutas de la carpeta de guardado de un juego segun el sistema. La identidad de guardado sale de games.json
// (Vesperal: "arcana-medianoche"). Ver MODS.md: juego fusionado -> <base>/<identidad> ; juego con `love .` -> <base>/LOVE/<identidad>.
const path = require('path');
const os = require('os');

const DEFAULT_IDENTITY = 'arcana-medianoche';

function dataBase(platform, env, home) {
  platform = platform || process.platform;
  env = env || process.env;
  home = home || os.homedir();
  if (platform === 'win32') return env.APPDATA || path.join(home, 'AppData', 'Roaming');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support');
  // Linux y resto: XDG_DATA_HOME (si es una ruta absoluta) o ~/.local/share
  if (env.XDG_DATA_HOME && path.isAbsolute(env.XDG_DATA_HOME)) return env.XDG_DATA_HOME;
  return path.join(home, '.local', 'share');
}

// { merged, love } carpetas de guardado; las de mods cuelgan de "mods". null si la identidad no es valida.
function saveDirs(identity, platform, env, home) {
  if (identity === undefined) identity = DEFAULT_IDENTITY;
  if (typeof identity !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(identity) || identity === '.' || identity === '..') return null;
  const base = dataBase(platform, env, home);
  const merged = path.join(base, identity);
  const love = path.join(base, 'LOVE', identity);
  return { merged, love, mergedMods: path.join(merged, 'mods'), loveMods: path.join(love, 'mods') };
}

module.exports = { DEFAULT_IDENTITY, dataBase, saveDirs };
