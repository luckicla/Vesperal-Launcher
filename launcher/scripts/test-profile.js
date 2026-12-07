'use strict';
// Pruebas de las fichas de jugador del launcher (lib/online.js): perfil publico con cosmeticos (get_public_profile, servidor 0035),
// busqueda por nombre exacto, sin sesion (solo la clave publica), servidor antiguo (get_profile) y que no se cuela nada raro.
const assert = require('assert');
const { createOnline } = require('../lib/online');

let pass = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); pass++; console.log('ok  ' + msg); };

const ME = '11111111-1111-1111-1111-111111111111';
const SEL = '22222222-2222-2222-2222-222222222222';
const SELENE = {
  id: SEL, username: 'selene', display_name: 'Selene', avatar_path: null, created_at: '2026-11-02T10:00:00Z', is_bot: false,
  cosmetics: { frame: 'frame:laurel', title: 'title:rey_farol', nameplate: 'nameplate:arcana', emblem: 'emblem:corona', background: 'background:torre_luna',
    phrase: 'phrase:buena_baza', card_back: 'card_back:marea', poker_back: 'poker_back:dorada', foil_style: 'foil_style:holo', entry_fx: 'entry_fx:brasas',
    win_fx: 'win_fx:confeti', hat: 'hat:raro' },
  items: { 'title:rey_farol': { name: 'Rey del farol', rarity: 3, suit: 1 }, 'phrase:buena_baza': { name: '¡Buena baza!', rarity: 1 }, 'x:y': { name: 'no equipado' } },
  stats: { rating: 1640, wins: 40, losses: 12, rank: 1, league: 'Oro' },
  friendship: 'accepted', is_friend: true, presence: { where: 'lobby', room_id: null, updated_at: new Date().toISOString() },
};

function fakes(o) {
  const calls = [];
  const supa = {
    configured: () => true,
    serverNow: () => Date.now(),
    rpc: async (name, args, token) => {
      calls.push({ name, args, token });
      if (name === 'get_public_profile') {
        if (o.old) return { ok: false, status: 404, json: { code: 'PGRST202' }, code: 'not_found' };
        if (args.username === 'selene' || args.user_id === SEL) return { ok: true, status: 200, json: SELENE };
        if (args.user_id === ME) return { ok: true, status: 200, json: { id: ME, username: 'aria', cosmetics: { frame: 'frame:brasas' }, is_self: true, stats: { rating: 1290, wins: 12, losses: 7 } } };
        return { ok: false, status: 400, json: { message: 'not_found' }, code: 'not_found' };
      }
      if (name === 'get_profile') return { ok: true, status: 200, json: { id: args.user_id, username: 'corvo', frame_item: 'frame:laurel', title_item: 'title:vigia', stats: { rating: 1205, wins: 8, losses: 9 } } };
      return { ok: false, status: 400, code: 'unknown' };
    },
    request: async () => ({ ok: true, status: 200, json: [] }),
    raw: async () => ({ ok: false }),
  };
  const auth = {
    accessToken: async () => (o.signedIn ? 'tok' : null),
    refresh: async () => ({ ok: false }),
    userId: () => (o.signedIn ? ME : null),
    loadProfile: async () => {},
  };
  return { online: createOnline({ supa, auth, tmpDir: '/tmp', runningGame: () => null }), calls };
}

(async () => {
  // con sesion: perfil de otro jugador por id, con todos sus cosmeticos
  let f = fakes({ signedIn: true });
  let r = await f.online.profile(SEL);
  ok(r.ok && r.user.cosmetics.background === 'background:torre_luna', 'profile(id): trae el fondo equipado');
  ok(r.user.cosmetics.nameplate === 'nameplate:arcana' && r.user.cosmetics.emblem === 'emblem:corona' && r.user.cosmetics.phrase === 'phrase:buena_baza',
    'profile(id): placa, emblema y frase');
  ok(Object.keys(r.user.cosmetics).length === 11 && !('hat' in r.user.cosmetics), 'solo los 11 tipos conocidos (se descarta lo desconocido)');
  ok(r.user.items['title:rey_farol'].name === 'Rey del farol' && r.user.items['title:rey_farol'].suit === 1, 'nombre y palo del titulo');
  ok(!('x:y' in r.user.items), 'solo los nombres de lo equipado');
  ok(r.user.stats.rating === 1640 && r.user.stats.rank === 1 && r.user.stats.league === 'Oro', 'estadisticas publicas');
  ok(r.user.rel === 'friend' && f.calls[0].name === 'get_public_profile' && f.calls[0].token === 'tok', 'con sesion va con el token (amistad)');
  // por nombre exacto
  r = await f.online.findProfile('@Selene');
  ok(r.ok && r.user.id === SEL && f.calls.some((c) => c.args.username === 'selene'), 'findProfile(nombre): por nombre exacto, sin @ y en minusculas');
  r = await f.online.findProfile('nadie_aqui');
  ok(!r.ok && r.code === 'not_found', 'findProfile: nombre que no existe');
  r = await f.online.findProfile('a b!');
  ok(!r.ok && r.code === 'not_found', 'findProfile: nombre invalido ni se pide');
  r = await f.online.findProfile('');
  ok(r.ok && r.user.rel === 'self' && r.user.cosmetics.frame === 'frame:brasas', 'findProfile(): el propio (Mi perfil)');
  // sin sesion: solo la clave publica
  f = fakes({ signedIn: false });
  r = await f.online.findProfile('selene');
  ok(r.ok && f.calls[0].token === null && r.user.cosmetics.frame === 'frame:laurel', 'sin sesion: perfil publico con la clave anon');
  r = await f.online.findProfile('');
  ok(!r.ok && r.code === 'unauthorized', 'sin sesion no hay perfil propio');
  // servidor sin 0035
  f = fakes({ signedIn: true, old: true });
  r = await f.online.profile(SEL);
  ok(r.ok && r.user.cosmetics.frame === 'frame:laurel' && r.user.cosmetics.title === 'title:vigia', 'servidor antiguo: get_profile con frame_item/title_item');
  r = await f.online.findProfile('selene');
  ok(!r.ok && r.code === 'server_old', 'servidor antiguo: buscar por nombre avisa');
  // datos raros
  const n = f.online._normUser({ id: SEL, cosmetics: { frame: 'frame:../../x', title: 'frame:oro', emblem: 42 }, stats: { rating: 'mucho' } }, ME, 'none');
  ok(Object.keys(n.cosmetics).length === 0, 'ids de cosmetico raros o de otro tipo se descartan');
  ok(n.stats === null, 'estadisticas que no son numeros se descartan');
  console.log('\n' + pass + ' pruebas de perfil ok');
})().catch((e) => { console.error(e); process.exit(1); });
