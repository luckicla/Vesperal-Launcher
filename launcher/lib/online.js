'use strict';
// Parte "online" del launcher (ONLINE.md, secciones 2, 3, 4 y 6): llamadas a las RPC de cuenta y amigos,
// fotos de perfil, presencia (heartbeat) y entrega de la sesion al juego. Corre en el proceso principal:
// el renderer nunca ve tokens y solo puede pedir las operaciones que expone lib/online.js a traves de main.js.
const fs = require('fs');
const path = require('path');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME_RE = /^[a-z0-9_-]{3,16}$/;
const PREFIX_RE = /^[A-Za-z0-9_-]{2,16}$/;
const WHERES = ['launcher', 'offline', 'online', 'lobby', 'match'];
const BEAT_MS = 15000;
const FRESH_S = 50;                 // la presencia caduca a los 45 s (ONLINE.md); 5 s de margen
const HANDOFF_WATCH_MS = 2000;
const OUT_WATCH_MS = 3000;          // cada cuanto se mira si el juego ha entregado una sesion renovada
const HANDOFF_GIVEUP_MS = 90000;    // si el juego no lee el archivo en este tiempo, se borra
const HOLD_MAX_MS = 12 * 3600 * 1000;
const AVATAR_TTL_MS = 10 * 60 * 1000;
const AVATAR_MISS_MS = 3 * 60 * 1000;
const AVATAR_MAX = 300;

const str = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null);
const COS_KINDS = ['frame', 'title', 'card_back', 'emblem', 'background', 'poker_back', 'foil_style', 'nameplate', 'entry_fx', 'win_fx', 'phrase'];
const COS_ID_RE = /^[a-z_]{3,16}:[a-z0-9_]{1,40}$/;
const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

// Escribe un archivo con permisos de solo el usuario, sin seguir enlaces simbolicos que otro haya dejado en la carpeta temporal.
function writeSecret(file, text) {
  let fd;
  try { fd = fs.openSync(file, 'wx', 0o600); } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    fs.rmSync(file, { force: true });
    fd = fs.openSync(file, 'wx', 0o600);
  }
  try { fs.writeSync(fd, text); } finally { fs.closeSync(fd); }
  try { fs.chmodSync(file, 0o600); } catch (e) { /* Windows */ }
}

// opts: { supa, auth, tmpDir, runningGame()->{id,presence}|null, log(msg) }
function createOnline(opts) {
  const { supa, auth } = opts;
  const log = (m) => { try { (opts.log || (() => {}))(m); } catch (e) { /* nada */ } };

  // ------------------------------------------------------------ llamadas autenticadas
  async function call(name, args) {
    let token = await auth.accessToken();
    if (!token) return { ok: false, code: 'unauthorized' };
    let r = await supa.rpc(name, args, token);
    if (r.status === 401) { // token rechazado: se renueva una vez y se repite
      const rf = await auth.refresh();
      token = rf.ok ? await auth.accessToken() : null;
      if (!token) return { ok: false, code: 'unauthorized' };
      r = await supa.rpc(name, args, token);
    }
    return r;
  }
  async function get(pathq) {
    const token = await auth.accessToken();
    if (!token) return { ok: false, code: 'unauthorized' };
    return supa.request(pathq, { token });
  }

  // ------------------------------------------------------------ normalizadores (el servidor puede anidar o aplanar la presencia)
  function pickPresence(row) {
    if (!row || typeof row !== 'object') return null;
    let p = row.presence;
    if (Array.isArray(p)) p = p[0];
    const src = p && typeof p === 'object' ? p : row;
    const where = src.where !== undefined ? src.where : row.presence_where;
    if (typeof where !== 'string' || !WHERES.includes(where)) return null;
    if (row.online === false || src.online === false) return null;
    const at = Date.parse(src.updated_at || row.presence_updated_at || row.last_seen || '');
    if (isFinite(at) && (supa.serverNow() - at) / 1000 > FRESH_S) return null; // caducada
    return { where, detail: str(src.detail, 40), roomId: isUuid(src.room_id) ? src.room_id : null };
  }

  function relationOf(row, myId, dflt) {
    const f = row.friendship && typeof row.friendship === 'object' ? row.friendship : {};
    const st = String(row.status || row.friendship_status || f.status || '').toLowerCase();
    if (row.is_friend === true || row.friend === true || row.friends === true || st === 'accepted') return 'friend';
    if (st === 'blocked') return 'blocked';
    if (st === 'pending') {
      const by = row.requested_by || f.requested_by;
      if (by) return by === myId ? 'outgoing' : 'incoming';
      const d = String(row.direction || row.request || '').toLowerCase();
      return d === 'outgoing' || d === 'sent' ? 'outgoing' : 'incoming';
    }
    return dflt;
  }

  // Cosmeticos equipados ({frame: "frame:brasas", ...}): solo ids con forma "<tipo>:<id>" de los tipos conocidos.
  function pickCosmetics(row) {
    const c = row && typeof row.cosmetics === 'object' && row.cosmetics ? row.cosmetics : {};
    const out = {};
    for (const k of COS_KINDS) {
      const v = c[k] !== undefined ? c[k] : row[k + '_item'];
      if (typeof v === 'string' && COS_ID_RE.test(v) && v.startsWith(k + ':')) out[k] = v;
    }
    return out;
  }
  // Nombre, rareza y palo de los cosmeticos equipados (get_public_profile.items).
  function pickItems(row, cos) {
    const it = row && typeof row.items === 'object' && row.items ? row.items : {};
    const out = {};
    for (const id of Object.values(cos)) {
      const x = it[id];
      if (!x || typeof x !== 'object') continue;
      const r = Number(x.rarity), su = Number(x.suit);
      out[id] = { name: str(x.name, 60), rarity: r >= 1 && r <= 4 ? Math.floor(r) : null, suit: su >= 1 && su <= 4 ? Math.floor(su) : null };
    }
    return out;
  }
  function pickStats(row) {
    const s = row && typeof row.stats === 'object' && row.stats ? row.stats : row || {};
    const n = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.max(0, Math.floor(Number(v))) : null);
    const st = { rating: n(s.rating), wins: n(s.wins), losses: n(s.losses), rank: n(s.rank), league: str(s.league, 20) };
    return st.rating === null && st.wins === null ? null : st;
  }

  function normUser(row, myId, dflt) {
    if (!row || typeof row !== 'object') return null;
    const id = isUuid(row.id) ? row.id : isUuid(row.user_id) ? row.user_id : isUuid(row.friend_id) ? row.friend_id : null;
    if (!id) return null;
    const cosmetics = pickCosmetics(row);
    return {
      id,
      username: str(row.username, 16),
      displayName: str(row.display_name, 40),
      avatarPath: str(row.avatar_path, 120),
      createdAt: str(row.created_at, 40),
      presence: pickPresence(row),
      rel: relationOf(row, myId, dflt),
      cosmetics,
      items: pickItems(row, cosmetics),
      stats: pickStats(row),
      isBot: row.is_bot === true,
    };
  }
  const asRows = (j) => (Array.isArray(j) ? j : j && typeof j === 'object' ? (Array.isArray(j.rows) ? j.rows : Array.isArray(j.data) ? j.data : [j]) : []);

  // ------------------------------------------------------------ cuenta
  async function checkUsername(name) {
    name = String(name || '').trim().toLowerCase();
    if (!NAME_RE.test(name)) return { ok: true, status: 'invalid' };
    const r = await call('search_users', { prefix: name, limit: 6 });
    if (!r.ok) return { ok: false, code: r.code };
    const me = auth.userId();
    const hit = asRows(r.json).map((x) => normUser(x, me, 'none')).find((u) => u && u.username && u.username.toLowerCase() === name);
    return { ok: true, status: hit ? (hit.id === me ? 'mine' : 'taken') : 'free' };
  }
  async function claimUsername(name) {
    name = String(name || '').trim().toLowerCase();
    if (!NAME_RE.test(name)) return { ok: false, code: 'username_invalid' };
    const r = await call('claim_username', { name });
    if (!r.ok) return { ok: false, code: r.code };
    await auth.loadProfile();
    return { ok: true };
  }

  // ------------------------------------------------------------ amigos
  async function search(prefix) {
    prefix = String(prefix || '').trim().replace(/^@/, '');
    if (!PREFIX_RE.test(prefix)) return { ok: true, users: [] };
    const r = await call('search_users', { prefix, limit: 8 });
    if (!r.ok) return { ok: false, code: r.code };
    const me = auth.userId();
    return { ok: true, users: asRows(r.json).map((x) => normUser(x, me, 'none')).filter((u) => u && u.id !== me && u.rel !== 'blocked').slice(0, 8) };
  }

  const RANK = { match: 0, lobby: 1, online: 2, offline: 3, launcher: 4 };
  const byState = (a, b) => {
    const ra = a.presence ? RANK[a.presence.where] : 9, rb = b.presence ? RANK[b.presence.where] : 9;
    return ra - rb || String(a.displayName || a.username || '').localeCompare(String(b.displayName || b.username || ''));
  };

  async function myPresence() {
    const me = auth.userId();
    if (!me) return null;
    const r = await get('/rest/v1/presence?select=where,detail,room_id,updated_at&user_id=eq.' + me + '&limit=1');
    const row = r.ok ? asRows(r.json)[0] : null;
    const p = row ? pickPresence(row) : null;
    return p ? { where: p.where, roomId: p.roomId } : null;
  }

  async function friends() {
    const me = auth.userId();
    if (!me) return { ok: false, code: 'unauthorized' };
    const [fl, pend, mine] = await Promise.all([
      call('friends_list', {}),
      get('/rest/v1/friendships?select=a,b,requested_by&status=eq.pending'),
      myPresence(),
    ]);
    if (!fl.ok) return { ok: false, code: fl.code };
    const map = new Map();
    for (const row of asRows(fl.json)) { const u = normUser(row, me, 'friend'); if (u && u.id !== me && u.rel !== 'blocked') map.set(u.id, u); }
    // por si friends_list solo devuelve a los amigos aceptados: las solicitudes pendientes se leen tambien de la tabla (RLS) y se completan con get_profile
    if (pend.ok) {
      const missing = [];
      for (const row of asRows(pend.json).slice(0, 40)) {
        const other = row.a === me ? row.b : row.a;
        if (!isUuid(other) || other === me || map.has(other)) continue;
        missing.push({ id: other, rel: row.requested_by === me ? 'outgoing' : 'incoming' });
      }
      await Promise.all(missing.slice(0, 20).map(async (m) => {
        const r = await call('get_profile', { user_id: m.id });
        const o = r.ok ? normUser(Array.isArray(r.json) ? r.json[0] : (r.json && r.json.profile) || r.json, me, m.rel) : null;
        if (o) { o.rel = m.rel; map.set(o.id, o); }
      }));
    }
    const all = Array.from(map.values());
    const named = (a, b) => String(a.displayName || a.username || '').localeCompare(String(b.displayName || b.username || ''));
    return {
      ok: true,
      friends: all.filter((u) => u.rel === 'friend').sort(byState),
      incoming: all.filter((u) => u.rel === 'incoming').sort(named),
      outgoing: all.filter((u) => u.rel === 'outgoing').sort(named),
      me: mine,
    };
  }

  const act = async (name, args) => { const r = await call(name, args); return r.ok ? { ok: true } : { ok: false, code: r.code }; };
  const request = (id) => (isUuid(id) ? act('friend_request', { user_id: id }) : { ok: false, code: 'unknown' });
  const respond = (id, accept) => (isUuid(id) ? act('friend_respond', { user_id: id, accept: !!accept }) : { ok: false, code: 'unknown' });
  const remove = (id) => (isUuid(id) ? act('friend_remove', { user_id: id }) : { ok: false, code: 'unknown' });
  // Invitar y Unirse esperan a que existan las salas: llaman a las RPC del contrato (invite_send / room_join).
  async function invite(id) {
    if (!isUuid(id)) return { ok: false, code: 'unknown' };
    const mine = await myPresence();
    if (!mine || !mine.roomId) return { ok: false, code: 'no_room' };
    return act('invite_send', { user_id: id, room_id: mine.roomId });
  }
  const join = (roomId) => (isUuid(roomId) ? act('room_join', { code_or_id: roomId }) : { ok: false, code: 'unknown' });
  // Perfil publico (0035: get_public_profile, con los cosmeticos equipados y su nombre). Lo ve todo el mundo: con sesion va con el
  // token (amistad y presencia de amigos); sin sesion, solo con la clave publica. Servidor antiguo: get_profile (con sesion).
  async function publicProfile(args) {
    const token = await auth.accessToken().catch(() => null);
    let r = await supa.rpc('get_public_profile', args, token || null);
    if (r.status === 401 && token) { const rf = await auth.refresh(); r = await supa.rpc('get_public_profile', args, rf.ok ? await auth.accessToken() : null); }
    return r;
  }
  async function profile(id) {
    if (!isUuid(id)) return { ok: false, code: 'unknown' };
    let r = await publicProfile({ user_id: id });
    if (!r.ok && r.status === 404) r = await call('get_profile', { user_id: id });   // servidor sin 0035
    if (!r.ok) return { ok: false, code: r.code };
    let o = Array.isArray(r.json) ? r.json[0] : r.json;
    if (o && o.profile && typeof o.profile === 'object') o = o.profile;
    const u = normUser(o && typeof o === 'object' && !o.id && !o.user_id ? Object.assign({ id }, o) : o, auth.userId(), 'none');
    if (u && o && o.is_self) u.rel = 'self';
    return u ? { ok: true, user: u } : { ok: false, code: 'not_found' };
  }
  // Perfil de un jugador por su nombre exacto (o el propio, sin nombre).
  async function findProfile(name) {
    name = String(name || '').trim().replace(/^@/, '').toLowerCase();
    if (name && !NAME_RE.test(name)) return { ok: false, code: 'not_found' };
    if (!name && !auth.userId()) return { ok: false, code: 'unauthorized' };
    const r = name ? await publicProfile({ username: name }) : await publicProfile({ user_id: auth.userId() });
    if (!r.ok) return { ok: false, code: r.status === 404 ? 'server_old' : r.code };
    const o = Array.isArray(r.json) ? r.json[0] : r.json;
    const u = normUser(o, auth.userId(), 'none');
    if (u && o && o.is_self) u.rel = 'self';
    return u ? { ok: true, user: u } : { ok: false, code: 'not_found' };
  }

  // ------------------------------------------------------------ fotos de perfil (Storage avatars/<uid>.png)
  const avatarCache = new Map();   // clave -> { at, url }
  const avatarBusy = new Map();    // clave -> promesa
  const magic = (b) => (b.length > 12 && ((b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) ? 'image/png'
    : (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ? 'image/jpeg'
    : (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') ? 'image/webp' : null));
  async function fetchAvatar(name) {
    const token = await auth.accessToken();
    let r = token ? await supa.raw('/storage/v1/object/authenticated/avatars/' + name, { token }) : { ok: false };
    if (!r.ok) r = await supa.raw('/storage/v1/object/public/avatars/' + name, {}); // por si el bucket es publico
    const type = r.ok ? magic(r.buf) : null;
    return type ? 'data:' + type + ';base64,' + r.buf.toString('base64') : null;
  }
  async function avatar(uid, avatarPath) {
    if (!isUuid(uid) || !avatarPath) return { ok: true, url: null };
    const name = String(avatarPath).replace(/^\/?avatars\//, '');
    if (!/^[0-9a-f-]{36}\.(png|jpe?g|webp)$/i.test(name) || !name.toLowerCase().startsWith(uid.toLowerCase())) return { ok: true, url: null };
    const key = name.toLowerCase();
    const hit = avatarCache.get(key);
    if (hit && Date.now() - hit.at < (hit.url ? AVATAR_TTL_MS : AVATAR_MISS_MS)) return { ok: true, url: hit.url };
    if (!avatarBusy.has(key)) {
      avatarBusy.set(key, fetchAvatar(name).catch(() => null).then((url) => {
        avatarCache.set(key, { at: Date.now(), url });
        while (avatarCache.size > AVATAR_MAX) avatarCache.delete(avatarCache.keys().next().value);
        avatarBusy.delete(key);
        return url;
      }));
    }
    return { ok: true, url: await avatarBusy.get(key) };
  }

  // ------------------------------------------------------------ presencia
  let beatTimer = null;
  let beating = false;
  async function beat() {
    if (beating || !auth.userId() || !supa.configured()) return;
    beating = true;
    try {
      const g = opts.runningGame();
      let where = 'launcher', detail = 'launcher';
      if (g) {
        where = g.presence === 'online' ? 'online' : 'offline';
        detail = 'launcher:' + g.id;
        // si el propio juego tiene la sesion y manda su presencia, el launcher no la pisa (evita parpadeos entre estados)
        if (handoff && handoff.taken) {
          const r = await get('/rest/v1/presence?select=detail,updated_at&user_id=eq.' + auth.userId() + '&limit=1');
          const row = r.ok ? asRows(r.json)[0] : null;
          const at = row ? Date.parse(row.updated_at || '') : NaN;
          if (row && isFinite(at) && (supa.serverNow() - at) / 1000 < 20 && !String(row.detail || '').startsWith('launcher')) return;
        }
      }
      const token = await auth.accessToken();
      if (!token) return;
      const r = await supa.rpc('heartbeat', { where, detail, room_id: null }, token);
      if (!r.ok) log('heartbeat: ' + r.code);
    } finally { beating = false; }
  }
  function startPresence() {
    if (beatTimer) return;
    beat();
    beatTimer = setInterval(beat, BEAT_MS);
    if (beatTimer.unref) beatTimer.unref();
  }
  function stopPresence() { if (beatTimer) { clearInterval(beatTimer); beatTimer = null; } }
  // Llamado cuando cambia la sesion (main.js).
  function onAuthChange(st) {
    if (st.signedIn && st.configured) startPresence(); else stopPresence();
  }

  // ------------------------------------------------------------ sesion para el juego (ONLINE.md, seccion 2)
  let handoff = null;   // { file, gameId, taken, timer, since }
  let holdTimer = null;
  function releaseHold() { if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; } if (auth.isHeld()) auth.hold(false); }
  // El juego renueva el token por su cuenta y escribe la sesion nueva en <archivo>.out.json (0600, misma carpeta). El launcher la adopta y la borra.
  function readRenewed(h) {
    const out = h.file + '.out.json';
    try {
      const st = fs.lstatSync(out);
      if (!st.isFile() || st.size > 16384 || (typeof process.getuid === 'function' && st.uid !== process.getuid())) { fs.rmSync(out, { force: true }); return; }
      const j = JSON.parse(fs.readFileSync(out, 'utf8'));
      fs.rmSync(out, { force: true });
      if (auth.adoptExternal(j)) log('sesion renovada por el juego');
    } catch (e) { if (e && e.code !== 'ENOENT') { try { fs.rmSync(out, { force: true }); } catch (e2) { /* nada */ } } }
  }
  function dropHandoff() {
    if (!handoff) return;
    clearInterval(handoff.timer);
    clearInterval(handoff.outTimer);
    if (handoff.taken) readRenewed(handoff); // ultima lectura antes de retomar la renovacion normal
    try { fs.rmSync(handoff.file, { force: true }); fs.rmSync(handoff.file + '.out.json', { force: true }); } catch (e) { /* nada */ }
    handoff = null;
  }
  // Antes de lanzar un juego: crea el archivo temporal y devuelve el entorno extra, o null si no hay sesion.
  async function prepareLaunch(def) {
    dropHandoff();
    releaseHold();
    let s;
    try { s = await auth.sessionForGame(); } catch (e) { s = null; }
    if (!s) return null;
    const file = path.join(opts.tmpDir, 'vesperal-session-' + process.pid + '.json');
    try { writeSecret(file, JSON.stringify(s)); } catch (e) { log('no se pudo crear el archivo de sesion'); return null; }
    const h = { file, gameId: def.id, taken: false, since: Date.now(), timer: null, outTimer: null };
    h.timer = setInterval(() => {
      if (handoff !== h) { clearInterval(h.timer); return; }
      if (!fs.existsSync(file)) { // el juego lo ha leido y borrado: desde ahora el juego renueva el token
        h.taken = true; clearInterval(h.timer);
        auth.hold(true);
        h.outTimer = setInterval(() => { if (handoff === h) readRenewed(h); else clearInterval(h.outTimer); }, OUT_WATCH_MS);
        if (h.outTimer.unref) h.outTimer.unref();
        holdTimer = setTimeout(releaseHold, HOLD_MAX_MS);
        if (holdTimer.unref) holdTimer.unref();
        beat();
      } else if (Date.now() - h.since > HANDOFF_GIVEUP_MS) { // el juego no lo ha pedido (version sin online): se borra y el launcher sigue con la sesion
        dropHandoff();
      }
    }, HANDOFF_WATCH_MS);
    if (h.timer.unref) h.timer.unref();
    handoff = h;
    return { VESPERAL_SESSION_FILE: file };
  }
  // El lanzamiento ha fallado: no se deja el archivo.
  function abortLaunch() { dropHandoff(); }
  // Un juego se ha abierto o cerrado (game.js). Al cerrarse el ultimo, el launcher recupera la sesion.
  let exitTimer = null;
  function onGameChange() {
    beat();
    if (exitTimer) clearTimeout(exitTimer);
    exitTimer = setTimeout(() => {
      exitTimer = null;
      if (opts.runningGame()) return;
      dropHandoff();
      releaseHold();
    }, 2000);
    if (exitTimer.unref) exitTimer.unref();
  }
  // Resuelve cuando el juego ya ha leido el archivo de sesion (o pasa el tiempo): main.js lo espera antes de cerrar el launcher.
  function waitHandoff(ms) {
    return new Promise((resolve) => {
      const t0 = Date.now();
      const iv = setInterval(() => {
        if (!handoff || !fs.existsSync(handoff.file) || Date.now() - t0 > ms) { clearInterval(iv); resolve(); }
      }, 300);
    });
  }
  function shutdown() { stopPresence(); dropHandoff(); }

  return {
    checkUsername, claimUsername, search, friends, request, respond, remove, invite, join, profile, findProfile, avatar,
    startPresence, stopPresence, onAuthChange, prepareLaunch, abortLaunch, onGameChange, waitHandoff, shutdown,
    _pickPresence: pickPresence, _normUser: normUser, _beat: beat,
  };
}

module.exports = { createOnline, writeSecret, UUID_RE, NAME_RE };
