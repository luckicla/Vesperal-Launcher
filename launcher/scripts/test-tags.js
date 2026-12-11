'use strict';
// Pruebas del filtro de releases por prefijo de tag (Vesperal "v" / Vesperal Online "online-v"), sin red ni Electron.
// Uso: node scripts/test-tags.js   (necesita las dependencias: npm install)
const assert = require('assert');
const path = require('path');
const game = require(path.join(__dirname, '..', 'lib', 'game.js'));
const games = require(path.join(__dirname, '..', 'lib', 'games.js'));

let n = 0;
async function ok(name, fn) { await fn(); n++; console.log('ok  ' + name); }

const rel = (tag, extra) => Object.assign({ tag_name: tag, name: tag, draft: false, prerelease: false, published_at: '2026-12-01T00:00:00Z', html_url: 'https://github.com/luckicla/Vesperial/releases/tag/' + tag, assets: [] }, extra || {});
// Lo que devuelve GitHub (mas nueva primero), con las dos series mezcladas y alguna rareza.
const MIXED = [
  rel('online-v1.0.1', { assets: [{ name: 'Vesperal-Online-Windows.zip', size: 10, browser_download_url: 'https://github.com/luckicla/Vesperial/releases/download/online-v1.0.1/Vesperal-Online-Windows.zip' }] }),
  rel('v1.0.30', { assets: [{ name: 'Vesperal-Windows.zip', size: 20, browser_download_url: 'https://github.com/luckicla/Vesperial/releases/download/v1.0.30/Vesperal-Windows.zip' }] }),
  rel('online-v1.0.0'),
  rel('v1.0.29'),
  rel('online-v1.0.2-beta.1', { prerelease: true }),
  rel('v1.0.31', { draft: true }),
  rel('launcher'),
  rel('vesperal-1.0'),
  rel('v1.0.28'),
];
const fetchOf = (json, status) => async () => ({ ok: (status || 200) < 300, status: status || 200, json: async () => json });
const NORMAL = { id: 'vesperal', repo: 'luckicla/Vesperial', tagPrefix: 'v' };
const ONLINE = { id: 'vesperal-online', repo: 'luckicla/Vesperial', tagPrefix: 'online-v' };

(async () => {
  await ok('tagVersion: cada prefijo solo reconoce su serie', () => {
    assert.strictEqual(game.tagVersion('v1.0.30', 'v'), '1.0.30');
    assert.strictEqual(game.tagVersion('online-v1.0.0', 'online-v'), '1.0.0');
    assert.strictEqual(game.tagVersion('online-v1.0.0', 'v'), null);      // "online-v..." no empieza por "v"
    assert.strictEqual(game.tagVersion('v1.0.30', 'online-v'), null);
    assert.strictEqual(game.tagVersion('v1.0.30-beta.2', 'v'), '1.0.30-beta.2');
    for (const bad of ['launcher', 'vesperal-1.0', 'v', 'v1.x', 'v1.0.0.0.0', 'ov1.0.0', '']) assert.strictEqual(game.tagVersion(bad, 'v'), null, bad);
    assert.strictEqual(game.tagVersion(null, 'v'), null);
  });

  await ok('tagPrefixOf: por defecto "v"', () => {
    assert.strictEqual(game.tagPrefixOf({}), 'v');
    assert.strictEqual(game.tagPrefixOf(null), 'v');
    assert.strictEqual(game.tagPrefixOf({ tagPrefix: 'online-v' }), 'online-v');
  });

  const rn = await game.fetchReleases(fetchOf(MIXED), NORMAL, 'stable');
  await ok('juego normal: solo v<version>, ninguna online-v', () => {
    assert.strictEqual(rn.ok, true);
    assert.deepStrictEqual(rn.releases.map((r) => r.tag), ['v1.0.30', 'v1.0.29', 'v1.0.28']);
    assert.strictEqual(rn.latest.tag, 'v1.0.30');
    assert.strictEqual(rn.latest.version, '1.0.30');
    assert.deepStrictEqual(rn.latest.assets.map((a) => a.name), ['Vesperal-Windows.zip']);
  });

  // GitHub puede devolverlas por orden alfabético del tag: 1.8.9 antes que 1.8.16
  const ALPHA = ['online-v1.8.9', 'online-v1.8.4', 'online-v1.8.16', 'online-v1.8.11'].map((t) => Object.assign({}, MIXED.find((j) => j.tag_name === 'online-v1.0.1'), { tag_name: t }));
  const ra = await game.fetchReleases(fetchOf(ALPHA), ONLINE, 'stable');
  await ok('ordena por versión, no por texto (1.8.16 es la más nueva)', () => {
    assert.strictEqual(ra.ok, true);
    assert.strictEqual(ra.latest.tag, 'online-v1.8.16');
    assert.deepStrictEqual(ra.releases.map((r) => r.tag), ['online-v1.8.16', 'online-v1.8.11', 'online-v1.8.9', 'online-v1.8.4']);
  });

  const ro = await game.fetchReleases(fetchOf(MIXED), ONLINE, 'stable');
  await ok('Vesperal Online: solo online-v<version>, con su version sin el prefijo', () => {
    assert.strictEqual(ro.ok, true);
    assert.deepStrictEqual(ro.releases.map((r) => r.tag), ['online-v1.0.2-beta.1', 'online-v1.0.1', 'online-v1.0.0']);
    assert.strictEqual(ro.latest.tag, 'online-v1.0.1');          // estable: la prerelease no cuenta
    assert.strictEqual(ro.latest.version, '1.0.1');
    assert.deepStrictEqual(ro.latest.assets.map((a) => a.name), ['Vesperal-Online-Windows.zip']);
  });

  await ok('canal beta: la más nueva de SU serie, prerelease incluida (el normal no se contagia de las online)', async () => {
    const b = await game.fetchReleases(fetchOf(MIXED), ONLINE, 'beta');
    assert.strictEqual(b.latest.tag, 'online-v1.0.2-beta.1');
    const bn = await game.fetchReleases(fetchOf(MIXED), NORMAL, 'beta');
    assert.strictEqual(bn.latest.tag, 'v1.0.30');
  });

  await ok('versiones independientes: comparar cada ficha con su propia serie', () => {
    // 1.0.0 online instalada vs 1.0.1 online publicada: hay actualizacion, aunque el normal vaya por la 1.0.30
    assert.ok(game.compareVersions(ro.latest.version, '1.0.0') > 0);
    assert.ok(game.compareVersions(rn.latest.version, '1.0.30') === 0);
    // la 1.0.30 del normal nunca se compara con la online
    assert.ok(game.compareVersions('1.0.0', rn.latest.version) < 0);
  });

  await ok('sin releases de su serie: norelease (no se cuela la del otro juego)', async () => {
    const only = [rel('v1.0.30'), rel('v1.0.29')];
    const r = await game.fetchReleases(fetchOf(only), ONLINE, 'stable');
    assert.deepStrictEqual({ ok: r.ok, code: r.code }, { ok: false, code: 'norelease' });
    const r2 = await game.fetchReleases(fetchOf([rel('online-v1.0.0')]), NORMAL, 'stable');
    assert.deepStrictEqual({ ok: r2.ok, code: r2.code }, { ok: false, code: 'norelease' });
  });

  await ok('un def sin tagPrefix se comporta como "v"', async () => {
    const r = await game.fetchReleases(fetchOf(MIXED), { id: 'x', repo: 'luckicla/Vesperial' }, 'stable');
    assert.deepStrictEqual(r.releases.map((x) => x.tag), ['v1.0.30', 'v1.0.29', 'v1.0.28']);
  });

  await ok('la peticion pide suficientes releases (las dos series comparten pagina)', async () => {
    let url = '';
    await game.fetchReleases(async (u) => { url = u; return { ok: true, status: 200, json: async () => [] }; }, NORMAL, 'stable');
    const m = /per_page=(\d+)/.exec(url);
    assert.ok(m && Number(m[1]) >= 30, url);
  });

  // ---- games.json
  const lib = games.loadGames();
  const byId = (id) => lib.find((g) => g.id === id);
  await ok('games.json: Vesperal (v) y Vesperal Online (online-v) con instalacion propia', () => {
    const v = byId('vesperal'), o = byId('vesperal-online');
    assert.ok(v && o);
    assert.strictEqual(v.tagPrefix, 'v');
    assert.strictEqual(o.tagPrefix, 'online-v');
    assert.strictEqual(o.repo, 'luckicla/Vesperial');
    assert.strictEqual(o.presence, 'online');
    assert.strictEqual(o.status, 'available');
    assert.strictEqual('runs' in o, false);
    assert.deepStrictEqual(o.assets, { win32: 'Vesperal-Online-Windows.zip', darwin: 'Vesperal-Online-Mac.zip', linux: 'Vesperal-Online-Linux.AppImage' });
    assert.deepStrictEqual(o.exe, { win32: 'Vesperal-Online.exe', darwin: 'Vesperal-Online.app', linux: 'Vesperal-Online-Linux.AppImage' });
    assert.strictEqual(o.folder, 'Vesperal-Online');
    assert.strictEqual(o.saveIdentity, 'arcana-medianoche');
    assert.strictEqual(o.mods, false);
    assert.strictEqual(o.editor, false);
    assert.strictEqual(o.legacySelfUpdateFile, null);
    // no comparten carpeta de instalacion, archivos ni ejecutables
    assert.notStrictEqual(o.folder, v.folder);
    for (const p of ['win32', 'darwin', 'linux']) { assert.notStrictEqual(o.assets[p], v.assets[p]); assert.notStrictEqual(o.exe[p], v.exe[p]); }
  });
  await ok('games.json: los juegos que comparten repo tienen prefijo de tag distinto y ninguno es prefijo de otro con version', () => {
    const seen = new Map();
    for (const g of lib.filter((x) => x.status === 'available')) {
      const k = g.repo;
      if (!seen.has(k)) seen.set(k, []);
      seen.get(k).push(g);
    }
    for (const list of seen.values()) {
      for (const a of list) for (const b of list) {
        if (a === b) continue;
        // ningun tag de a (prefijo + 1.0.0) puede ser reconocido por b
        assert.strictEqual(game.tagVersion(a.tagPrefix + '1.0.0', b.tagPrefix), null, a.id + ' / ' + b.id);
      }
    }
  });

  await ok('validateGame: una ficha antigua con runs/start no rompe (se trata como juego normal si es valida)', () => {
    const old = games.validateGame({ id: 'vesperal-online', name: 'Vesperal Online', status: 'available', runs: 'vesperal', start: 'online', repo: null, assets: {}, exe: {} });
    assert.strictEqual(old, null);   // sin repo ni archivos no es instalable: se descarta, nunca lanza
    const g = games.validateGame({ id: 'x-game', name: 'X', status: 'available', repo: 'a/b', assets: { win32: 'X.zip' }, exe: { win32: 'X.exe' }, runs: 'vesperal', start: 'online' });
    assert.ok(g && g.tagPrefix === 'v' && !('runs' in g) && !('start' in g));
    assert.strictEqual(games.validateGame({ id: 'x-game', name: 'X', status: 'available', repo: 'a/b', assets: { win32: 'X.zip' }, exe: { win32: 'X.exe' }, tagPrefix: '../x' }).tagPrefix, 'v');
    assert.strictEqual(games.validateGame({ id: 'x-game', name: 'X', status: 'available', repo: 'a/b', assets: { win32: 'X.zip' }, exe: { win32: 'X.exe' }, tagPrefix: 'online-v' }).tagPrefix, 'online-v');
  });

  console.log('\n' + n + ' pruebas ok');
})().catch((e) => { console.error('FALLO: ' + (e && e.stack || e)); process.exit(1); });
