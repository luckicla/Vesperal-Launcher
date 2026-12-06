'use strict';
// Ajustes del launcher en <userData>/settings.json (escritura atomica).
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  lang: 'es',
  customGamePath: null, // ruta elegida por el usuario (instalacion existente)
  installed: null,      // { version, asset, at } de la copia gestionada por el launcher
  lastRelease: null,    // ultima release conocida (cache para uso sin red)
};

class Settings {
  constructor(file) {
    this.file = file;
    this.data = Object.assign({}, DEFAULTS);
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (raw && typeof raw === 'object') {
        if (raw.lang === 'es' || raw.lang === 'en') this.data.lang = raw.lang;
        if (typeof raw.customGamePath === 'string' && raw.customGamePath) this.data.customGamePath = raw.customGamePath;
        if (raw.installed && typeof raw.installed.version === 'string') this.data.installed = raw.installed;
        if (raw.lastRelease && typeof raw.lastRelease.version === 'string') this.data.lastRelease = raw.lastRelease;
      }
    } catch (e) { /* primera ejecucion o archivo danado: valores por defecto */ }
  }
  get(k) { return this.data[k]; }
  set(k, v) {
    this.data[k] = v;
    this.save();
  }
  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.file);
    } catch (e) { /* no es critico */ }
  }
}

module.exports = { Settings };
