'use strict';
// Sesion de Vesperal Online (ONLINE.md, seccion 2): Supabase Auth por REST.
//  - correo y contrasena (registro e inicio), enlace magico y GitHub (PKCE con el navegador del sistema);
//  - el codigo vuelve a un servidor local http://localhost:51735/callback que solo vive mientras dura el inicio de sesion;
//  - la sesion se guarda cifrada con safeStorage (si el sistema no puede cifrar, no se guarda) y se renueva sola antes de caducar.
// Los tokens no salen de este modulo salvo hacia el archivo de sesion del juego (lib/online.js). Nada de esto se escribe en logs.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');

const CALLBACK_PORT = 51735;
const CALLBACK_URL = 'http://localhost:' + CALLBACK_PORT + '/callback';
const FLOW_TIMEOUT_MS = 10 * 60 * 1000;
const RENEW_MARGIN_S = 120;        // se renueva con 2 minutos de margen
const MIN_LEFT_FOR_GAME_S = 1800;  // al lanzar un juego el token debe durarle, al menos, media hora
const HOSTS_OK = new Set(['localhost:' + CALLBACK_PORT, '127.0.0.1:' + CALLBACK_PORT]);
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function pkcePair() {
  const verifier = b64url(crypto.randomBytes(32));
  return { verifier, challenge: b64url(crypto.createHash('sha256').update(verifier).digest()) };
}

function normalizeSession(j) {
  if (!j || typeof j !== 'object' || typeof j.access_token !== 'string' || typeof j.refresh_token !== 'string') return null;
  if (!j.user || typeof j.user.id !== 'string') return null;
  let exp = Number(j.expires_at);
  if (!isFinite(exp) || exp <= 0) exp = Math.floor(Date.now() / 1000) + (Number(j.expires_in) || 3600);
  return { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Math.floor(exp), user: { id: j.user.id, email: typeof j.user.email === 'string' ? j.user.email : '' } };
}

// Pagina que ve el usuario en el navegador al terminar. Solo texto propio (nada que venga de la URL).
function callbackPage(ok, lang, bridge) {
  const en = lang === 'en';
  const title = ok ? (en ? 'You are signed in' : 'Sesión iniciada') : (en ? 'Could not sign in' : 'No se pudo iniciar sesión');
  const text = ok ? (en ? 'You can close this tab and go back to the Vesperal Launcher.' : 'Ya puedes cerrar esta pestaña y volver al Vesperal Launcher.')
    : (en ? 'Go back to the launcher and try again.' : 'Vuelve al launcher e inténtalo de nuevo.');
  const script = bridge ? '<script>if(location.hash.length>1){location.replace("/callback?"+location.hash.slice(1));}</script>' : '';
  return '<!doctype html><html lang="' + (en ? 'en' : 'es') + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Vesperal</title><style>html,body{height:100%;margin:0}body{display:flex;align-items:center;justify-content:center;background:#0e0a14;color:#f5ebd6;font-family:Georgia,serif;text-align:center}' +
    'main{max-width:460px;padding:32px 36px;background:#17111f;border:2px solid #4d3d61;box-shadow:0 6px 0 #05030a}h1{margin:0 0 12px;font-weight:400;font-size:28px;color:' + (ok ? '#ffc76b' : '#ff5c54') + '}p{margin:0;font-size:17px;line-height:1.4;color:#b3a6c2}</style></head>' +
    '<body><main><h1>' + title + '</h1><p>' + text + '</p></main>' + script + '</body></html>';
}

// opts: { supa, file, storage:{available(),encrypt(str),decrypt(buf)}, openExternal(url)->bool, lang()->'es'|'en', emit(state), event(obj), log(msg) }
function createAuth(opts) {
  const { supa, file, storage } = opts;
  const emitState = () => { try { opts.emit(state()); } catch (e) { /* nada */ } };
  const event = (ev) => { try { opts.event(ev); } catch (e) { /* nada */ } };
  const log = (m) => { try { (opts.log || (() => {}))(m); } catch (e) { /* nada */ } };
  const nowS = () => Math.floor(Date.now() / 1000);

  let session = null;
  let profile = null;          // { username, displayName, avatarPath } o null si aun no se ha leido
  let profileLoaded = false;
  let held = false;            // un juego tiene el token: el launcher no renueva (el refresh_token rota y chocarian)
  let timer = null;
  let refreshing = null;
  let flow = null;             // { kind:'magic'|'github', email, verifier, server, timer, done }
  let closed = false;

  // ------------------------------------------------------------ estado publico (sin tokens)
  function state() {
    const u = session ? {
      id: session.user.id, email: session.user.email,
      username: profile ? profile.username : null, displayName: profile ? profile.displayName : null, avatarPath: profile ? profile.avatarPath : null,
    } : null;
    return {
      configured: supa.configured(),
      signedIn: !!session,
      user: u,
      needsUsername: !!session && profileLoaded && !(profile && profile.username),
      flow: flow ? { kind: flow.kind, email: flow.email || null } : null,
      secure: storage.available(),
    };
  }

  // ------------------------------------------------------------ guardado cifrado
  function persist() {
    try {
      if (!session || !storage.available()) { fs.rmSync(file, { force: true }); return; }
      const enc = storage.encrypt(JSON.stringify({ v: 1, session }));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, enc, { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch (e) { log('no se pudo guardar la sesion'); }
  }
  function loadFromDisk() {
    try {
      if (!storage.available() || !fs.existsSync(file)) return null;
      const j = JSON.parse(storage.decrypt(fs.readFileSync(file)));
      return j && j.v === 1 ? normalizeSession(j.session) : null;
    } catch (e) { return null; }
  }

  function setSession(s) {
    const changedUser = !session || session.user.id !== s.user.id;
    session = s;
    if (changedUser) { profile = null; profileLoaded = false; }
    persist();
    schedule();
  }
  function clearSession() {
    session = null; profile = null; profileLoaded = false; held = false;
    if (timer) { clearTimeout(timer); timer = null; }
    try { fs.rmSync(file, { force: true }); } catch (e) { /* nada */ }
  }

  // ------------------------------------------------------------ renovacion
  const secondsLeft = () => (session ? session.expires_at - nowS() : -1);
  function schedule(retryS) {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!session || held || closed) return;
    const wait = retryS || Math.max(5, secondsLeft() - RENEW_MARGIN_S);
    timer = setTimeout(() => { timer = null; refresh(); }, Math.min(wait, 2000000) * 1000);
    if (timer.unref) timer.unref();
  }
  function refresh() {
    if (!session) return Promise.resolve({ ok: false, code: 'no_session' });
    if (refreshing) return refreshing;
    const sentWith = session.refresh_token;
    refreshing = (async () => {
      const r = await supa.request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: sentWith } });
      if (r.ok) {
        const s = normalizeSession(r.json);
        if (s) { if (session) setSession(s); emitState(); return { ok: true }; }
        schedule(60);
        return { ok: false, code: 'unknown' };
      }
      // solo se cierra la sesion si el servidor rechaza el token; sin red o con errores del servidor se reintenta
      if (r.status === 400 || r.status === 401 || r.status === 403) {
        if (session && session.refresh_token === sentWith) { clearSession(); emitState(); event({ type: 'session-expired' }); }
        return { ok: false, code: 'session_expired' };
      }
      schedule(30);
      return { ok: false, code: r.code || 'network' };
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  // Token valido para las llamadas del launcher (renueva si le quedan menos de 60 s).
  async function accessToken() {
    if (!session) return null;
    if (secondsLeft() > 60) return session.access_token;
    if (held) return secondsLeft() > 0 ? session.access_token : null;
    const r = await refresh();
    return r.ok && session ? session.access_token : (session && secondsLeft() > 0 ? session.access_token : null);
  }

  // ------------------------------------------------------------ perfil
  async function loadProfile() {
    if (!session) return;
    const token = await accessToken();
    if (!token) return;
    const r = await supa.rpc('get_profile', { user_id: session.user.id }, token);
    if (!session) return;
    if (r.ok) {
      let o = Array.isArray(r.json) ? r.json[0] : r.json;
      if (o && typeof o === 'object' && o.profile && typeof o.profile === 'object') o = o.profile;
      const str = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null);
      profile = o && typeof o === 'object'
        ? { username: str(o.username, 16), displayName: str(o.display_name, 40), avatarPath: str(o.avatar_path, 120) }
        : { username: null, displayName: null, avatarPath: null };
      profileLoaded = true;
    } else if (r.code === 'not_found') {
      profile = { username: null, displayName: null, avatarPath: null };
      profileLoaded = true;
    }
    emitState();
  }

  async function adopt(s) {
    setSession(s);
    await loadProfile();
    emitState();
    event({ type: 'signed-in' });
  }

  // ------------------------------------------------------------ correo y contrasena
  const badInput = (email, password) => {
    if (!EMAIL_RE.test(String(email || ''))) return 'bad_email';
    if (password !== undefined && (typeof password !== 'string' || password.length < 6 || password.length > 200)) return 'weak_password';
    return null;
  };
  async function signIn(email, password) {
    email = String(email || '').trim();
    const bad = badInput(email, password);
    if (bad) return { ok: false, code: bad === 'weak_password' ? 'bad_credentials' : bad };
    const r = await supa.request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
    if (!r.ok) return { ok: false, code: r.code };
    const s = normalizeSession(r.json);
    if (!s) return { ok: false, code: 'unknown' };
    await adopt(s);
    return { ok: true };
  }
  async function signUp(email, password) {
    email = String(email || '').trim();
    const bad = badInput(email, password);
    if (bad) return { ok: false, code: bad };
    const r = await supa.request('/auth/v1/signup', { method: 'POST', body: { email, password } });
    if (!r.ok) return { ok: false, code: r.code };
    const s = normalizeSession(r.json);
    if (s) { await adopt(s); return { ok: true, signedIn: true }; }
    // con confirmacion de correo el servidor no devuelve sesion; si el correo ya existia, devuelve un usuario sin identidades
    if (r.json && Array.isArray(r.json.identities) && r.json.identities.length === 0) return { ok: false, code: 'email_taken' };
    return { ok: true, signedIn: false, confirm: true };
  }

  // ------------------------------------------------------------ servidor local del retorno (enlace magico y GitHub)
  function stopFlow(silent) {
    const f = flow;
    if (!f) return;
    flow = null;
    clearTimeout(f.timer);
    try { f.server.close(); if (f.server.closeAllConnections) f.server.closeAllConnections(); } catch (e) { /* nada */ }
    if (!silent) emitState();
  }
  function finishFlow(f, ok, code) {
    if (f.done) return;
    f.done = true;
    setTimeout(() => { if (flow === f) stopFlow(); }, 400);
    if (!ok) event({ type: 'flow-error', code });
  }
  async function exchange(f, code) {
    const r = await supa.request('/auth/v1/token?grant_type=pkce', { method: 'POST', body: { auth_code: code, code_verifier: f.verifier } });
    const s = r.ok ? normalizeSession(r.json) : null;
    if (!s) return { ok: false, code: r.code || 'flow_failed' };
    await adopt(s);
    return { ok: true };
  }
  function startFlow(kind, email) {
    stopFlow(true);
    const pk = pkcePair();
    return new Promise((resolve) => {
      const f = { kind, email, verifier: pk.verifier, challenge: pk.challenge, server: null, timer: null, done: false };
      const server = http.createServer(async (req, res) => {
        const reply = (code, html) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'close', 'X-Content-Type-Options': 'nosniff' }); res.end(html); };
        let u;
        try { u = new URL(req.url, 'http://localhost:' + CALLBACK_PORT); } catch (e) { reply(400, ''); return; }
        if (req.method !== 'GET' || u.pathname !== '/callback' || !HOSTS_OK.has(String(req.headers.host || '').toLowerCase())) { reply(404, ''); return; }
        if (flow !== f || f.done) { reply(410, callbackPage(false, opts.lang(), false)); return; }
        const code = u.searchParams.get('code');
        const err = u.searchParams.get('error') || u.searchParams.get('error_code');
        if (err) {
          const c = u.searchParams.get('error_code') === 'otp_expired' ? 'link_expired' : 'flow_failed';
          reply(200, callbackPage(false, opts.lang(), false));
          finishFlow(f, false, c);
        } else if (code) {
          const r = await exchange(f, code.slice(0, 600));
          reply(200, callbackPage(r.ok, opts.lang(), false));
          finishFlow(f, r.ok, r.code);
        } else {
          reply(200, callbackPage(false, opts.lang(), true)); // quiza los datos vienen en el fragmento (#): la pagina los reenvia
        }
      });
      server.on('error', (e) => resolve({ ok: false, code: e && e.code === 'EADDRINUSE' ? 'port_busy' : 'flow_failed' }));
      server.listen(CALLBACK_PORT, '127.0.0.1', () => {
        f.server = server;
        f.timer = setTimeout(() => { if (flow === f) { event({ type: 'flow-error', code: 'flow_timeout' }); stopFlow(); } }, FLOW_TIMEOUT_MS);
        if (f.timer.unref) f.timer.unref();
        flow = f;
        resolve({ ok: true, flow: f });
      });
    });
  }

  async function magicLink(email) {
    email = String(email || '').trim();
    if (badInput(email)) return { ok: false, code: 'bad_email' };
    if (!supa.configured()) return { ok: false, code: 'not_configured' };
    const s = await startFlow('magic', email);
    if (!s.ok) return s;
    const r = await supa.request('/auth/v1/otp?redirect_to=' + encodeURIComponent(CALLBACK_URL), {
      method: 'POST', body: { email, create_user: true, code_challenge: s.flow.challenge, code_challenge_method: 's256' },
    });
    if (!r.ok) { stopFlow(true); emitState(); return { ok: false, code: r.code }; }
    emitState();
    return { ok: true };
  }
  async function github() {
    if (!supa.configured()) return { ok: false, code: 'not_configured' };
    const s = await startFlow('github', null);
    if (!s.ok) return s;
    const url = supa.base() + '/auth/v1/authorize?provider=github&redirect_to=' + encodeURIComponent(CALLBACK_URL) +
      '&code_challenge=' + encodeURIComponent(s.flow.challenge) + '&code_challenge_method=s256';
    if (!opts.openExternal(url)) { stopFlow(true); emitState(); return { ok: false, code: 'flow_failed' }; }
    emitState();
    return { ok: true };
  }
  function cancelFlow() { stopFlow(); return { ok: true }; }

  // ------------------------------------------------------------ cerrar sesion y juego
  async function signOut() {
    stopFlow(true);
    const s = session;
    clearSession();
    emitState();
    if (s) supa.request('/auth/v1/logout?scope=local', { method: 'POST', token: s.access_token }).catch(() => {});
    return { ok: true };
  }

  // Sesion para el archivo temporal del juego (contrato, seccion 2). null si no hay sesion o ya la tiene otro juego.
  async function sessionForGame() {
    if (!session || held || !supa.configured()) return null;
    if (refreshing) await refreshing;
    if (session && secondsLeft() < MIN_LEFT_FOR_GAME_S) await refresh();
    if (!session || secondsLeft() <= 30) return null;
    return {
      access_token: session.access_token, refresh_token: session.refresh_token, expires_at: session.expires_at,
      user: { id: session.user.id, username: profile ? profile.username : null },
      url: String(supa.base()), anon_key: opts.anonKey(),
    };
  }
  // El juego ha renovado el token y entrega la sesion nueva (<archivo de sesion>.out.json). Solo se acepta la del mismo usuario.
  function adoptExternal(j) {
    if (!session || !j || typeof j !== 'object') return false;
    const s = normalizeSession({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at, user: { id: j.user && j.user.id, email: session.user.email } });
    if (!s || s.user.id !== session.user.id) return false;
    if (s.refresh_token === session.refresh_token && s.expires_at <= session.expires_at) return false;
    session = s;
    persist();
    if (!held) schedule();
    emitState();
    return true;
  }
  // Mientras un juego tiene el token, el launcher no lo renueva.
  function hold(on) {
    held = !!on;
    if (held) { if (timer) { clearTimeout(timer); timer = null; } }
    else if (session) { if (secondsLeft() < 60) refresh(); else schedule(); }
  }

  async function init() {
    const s = loadFromDisk();
    if (!s) { emitState(); return; }
    session = s;
    emitState();
    if (secondsLeft() < RENEW_MARGIN_S) await refresh(); else schedule();
    if (session) await loadProfile();
  }
  function close() { closed = true; stopFlow(true); if (timer) clearTimeout(timer); }

  return {
    state, init, close, signIn, signUp, magicLink, github, cancelFlow, signOut, refresh, accessToken, loadProfile, sessionForGame, adoptExternal, hold,
    userId: () => (session ? session.user.id : null),
    isHeld: () => held,
  };
}

module.exports = { createAuth, pkcePair, normalizeSession, CALLBACK_URL, CALLBACK_PORT };
