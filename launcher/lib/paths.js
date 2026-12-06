'use strict';
// Rutas de la carpeta de guardado del juego (identidad "arcana-medianoche") segun el sistema.
// Ver MODS.md: juego fusionado -> <base>/arcana-medianoche ; juego con `love .` -> <base>/LOVE/arcana-medianoche.
const path = require('path');
const os = require('os');

const IDENTITY = 'arcana-medianoche';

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

// { merged, love } carpetas de guardado; las de mods cuelgan de "mods".
function saveDirs(platform, env, home) {
  const base = dataBase(platform, env, home);
  const merged = path.join(base, IDENTITY);
  const love = path.join(base, 'LOVE', IDENTITY);
  return { merged, love, mergedMods: path.join(merged, 'mods'), loveMods: path.join(love, 'mods') };
}

module.exports = { IDENTITY, dataBase, saveDirs };
