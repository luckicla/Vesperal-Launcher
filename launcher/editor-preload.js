'use strict';
// Contrato con la web de diseno de mods (tools/editor): window.vesperal
//   installMod(fileName, Uint8Array) -> Promise<{ok, file?, id?, name?, version?, error?}>
//   listMods() -> Promise<[{file, id, name, version}]>
//   removeMod(file) -> Promise<{ok, error?}>
// Solo se aceptan nombres simples que terminen en .vesmod; la validacion definitiva esta en el proceso principal.
const { contextBridge, ipcRenderer } = require('electron');

function toBytes(data) {
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (Object.prototype.toString.call(data) === '[object ArrayBuffer]') return new Uint8Array(data);
  return null;
}
const bad = (error) => ({ ok: false, code: 'bad_name', error });

contextBridge.exposeInMainWorld('vesperal', {
  isLauncher: true,
  installMod(fileName, data) {
    if (typeof fileName !== 'string') return Promise.resolve(bad('Nombre de archivo no valido.'));
    const bytes = toBytes(data);
    if (!bytes) return Promise.resolve({ ok: false, code: 'not_zip', error: 'Los datos del mod no son validos.' });
    // se copia a un Uint8Array propio para no depender de memoria compartida con la pagina
    return ipcRenderer.invoke('mods:install', fileName, new Uint8Array(bytes));
  },
  listMods() {
    return ipcRenderer.invoke('web:list');
  },
  removeMod(file) {
    if (typeof file !== 'string') return Promise.resolve(bad('Nombre de archivo no valido.'));
    return ipcRenderer.invoke('mods:remove', file);
  },
});
