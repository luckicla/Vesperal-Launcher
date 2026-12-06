/* Vesperal · Taller de mods — ZIP propio (sin librerías).
 * Escritor: sin compresión (método 0) con CRC32. Lector: método 0 (stored) y 8 (deflate) con DecompressionStream('deflate-raw').
 * Funciona en el navegador (window.VZip) y en Node (module.exports). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VZip = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- CRC32
  var TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes, crc) {
    var c = (crc === undefined ? 0 : crc) ^ 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  var enc = new TextEncoder();
  var dec = new TextDecoder('utf-8');

  function dosDateTime(d) {
    d = d || new Date();
    var year = Math.max(1980, d.getFullYear());
    var time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    var date = ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    return { time: time & 0xFFFF, date: date & 0xFFFF };
  }

  /** files: [{name: 'art/x.png', data: Uint8Array | string}] -> Uint8Array (ZIP) */
  function write(files, opts) {
    opts = opts || {};
    var stamp = dosDateTime(opts.date);
    var parts = [];       // trozos en orden
    var central = [];
    var offset = 0;
    function push(u8) { parts.push(u8); offset += u8.length; }
    files.forEach(function (f) {
      var name = String(f.name).replace(/\\/g, '/').replace(/^\/+/, '');
      var nameBytes = enc.encode(name);
      var data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      var crc = crc32(data);
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true);
      h.setUint16(4, 20, true);              // versión necesaria
      h.setUint16(6, 0x0800, true);          // nombres en UTF-8
      h.setUint16(8, 0, true);               // método: stored
      h.setUint16(10, stamp.time, true);
      h.setUint16(12, stamp.date, true);
      h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true);
      h.setUint32(22, data.length, true);
      h.setUint16(26, nameBytes.length, true);
      h.setUint16(28, 0, true);
      var localOffset = offset;
      push(new Uint8Array(h.buffer)); push(nameBytes); push(data);
      central.push({ nameBytes: nameBytes, crc: crc, size: data.length, offset: localOffset });
    });
    var cdStart = offset;
    central.forEach(function (c) {
      var h = new DataView(new ArrayBuffer(46));
      h.setUint32(0, 0x02014b50, true);
      h.setUint16(4, 20, true);              // versión creada
      h.setUint16(6, 20, true);              // versión necesaria
      h.setUint16(8, 0x0800, true);
      h.setUint16(10, 0, true);
      h.setUint16(12, stamp.time, true);
      h.setUint16(14, stamp.date, true);
      h.setUint32(16, c.crc, true);
      h.setUint32(20, c.size, true);
      h.setUint32(24, c.size, true);
      h.setUint16(28, c.nameBytes.length, true);
      h.setUint16(30, 0, true);              // extra
      h.setUint16(32, 0, true);              // comentario
      h.setUint16(34, 0, true);              // disco
      h.setUint16(36, 0, true);              // atributos internos
      h.setUint32(38, 0, true);              // atributos externos
      h.setUint32(42, c.offset, true);
      push(new Uint8Array(h.buffer)); push(c.nameBytes);
    });
    var cdSize = offset - cdStart;
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, central.length, true);
    e.setUint16(10, central.length, true);
    e.setUint32(12, cdSize, true);
    e.setUint32(16, cdStart, true);
    push(new Uint8Array(e.buffer));
    var out = new Uint8Array(offset), p = 0;
    parts.forEach(function (u) { out.set(u, p); p += u.length; });
    return out;
  }

  function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('Este navegador no puede descomprimir ZIP (falta DecompressionStream).'));
    var ds = new DecompressionStream('deflate-raw');
    var stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Response(stream).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }

  /** bytes: Uint8Array | ArrayBuffer -> Promise<[{name, data: Uint8Array, size}]> */
  function read(bytes) {
    if (bytes instanceof ArrayBuffer) bytes = new Uint8Array(bytes);
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var eocd = -1;
    for (var i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return Promise.reject(new Error('No es un ZIP válido.'));
    var total = dv.getUint16(eocd + 10, true);
    var p = dv.getUint32(eocd + 16, true);
    var entries = [];
    for (var n = 0; n < total; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) return Promise.reject(new Error('Directorio central dañado.'));
      var flags = dv.getUint16(p + 8, true);
      var method = dv.getUint16(p + 10, true);
      var crc = dv.getUint32(p + 16, true);
      var csize = dv.getUint32(p + 20, true);
      var usize = dv.getUint32(p + 24, true);
      var nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      var lho = dv.getUint32(p + 42, true);
      var name = dec.decode(bytes.subarray(p + 46, p + 46 + nlen));
      entries.push({ name: name, flags: flags, method: method, crc: crc, csize: csize, usize: usize, lho: lho });
      p += 46 + nlen + elen + clen;
    }
    var jobs = entries.filter(function (e) { return !/\/$/.test(e.name); }).map(function (e) {
      if (dv.getUint32(e.lho, true) !== 0x04034b50) return Promise.reject(new Error('Cabecera local dañada: ' + e.name));
      var start = e.lho + 30 + dv.getUint16(e.lho + 26, true) + dv.getUint16(e.lho + 28, true);
      var raw = bytes.subarray(start, start + e.csize);
      var done;
      if (e.method === 0) done = Promise.resolve(new Uint8Array(raw));
      else if (e.method === 8) done = inflateRaw(raw);
      else return Promise.reject(new Error('Método de compresión no soportado (' + e.method + ') en ' + e.name));
      return done.then(function (data) {
        if (crc32(data) !== e.crc) throw new Error('CRC incorrecto en ' + e.name);
        return { name: e.name, data: data, size: data.length };
      });
    });
    return Promise.all(jobs);
  }

  return { crc32: crc32, write: write, read: read, text: function (u8) { return dec.decode(u8); } };
});
