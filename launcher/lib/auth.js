'use strict';
// Sesion de Vesperal Online (ONLINE.md, seccion 2): Supabase Auth por REST.
//  - nombre de usuario y contrasena (sin correo): Supabase Auth exige un correo, asi que la cuenta usa un correo interno
//    <nombre en minusculas>@u.vesperal.invalid (dominio que nunca recibe nada). El servidor reclama el nombre en el alta y no hay
//    confirmacion por correo. El correo real es opcional y solo sirve para recuperar la contrasena y para el enlace magico (PKCE).
//    No hay GitHub ni ningun otro OAuth;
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
const INTERNAL_DOMAIN = 'u.vesperal.invalid';           // ONLINE.md, seccion 2 (tambien en server_config.internal_email_domain)
const NAME_RE = /^[a-z0-9_-]{3,16}$/;                   // se prueba sobre el nombre en minusculas
const validName = (n) => NAME_RE.test(n) && /[a-z0-9]/.test(n);
const internalEmail = (n) => String(n).trim().toLowerCase() + '@' + INTERNAL_DOMAIN;
const isInternalEmail = (e) => typeof e === 'string' && e.trim().toLowerCase().endsWith('@' + INTERNAL_DOMAIN);
const PW_MIN = 8, PW_MAX = 72;                          // minimo del servidor; Auth no admite mas de 72 bytes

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
  let flow = null;             // { kind:'magic'|'recover', email, verifier, server, timer, done }
  let needsPw = false;         // vino de un enlace de recuperacion: toca elegir una contrasena nueva
  let closed = false;

  // ------------------------------------------------------------ estado publico (sin tokens)
  function state() {
    const u = session ? {
      id: session.user.id, email: isInternalEmail(session.user.email) ? '' : session.user.email, noEmail: isInternalEmail(session.user.email) || !session.user.email,
      username: profile ? profile.username : null, displayName: profile ? profile.displayName : null, avatarPath: profile ? profile.avatarPath : null,
    } : null;
    return {
      configured: supa.configured(),
      signedIn: !!session,
      user: u,
      needsUsername: !!session && profileLoaded && !(profile && profile.username),
      needsPassword: !!session && needsPw,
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
    session = null; profile = null; profileLoaded = false; held = false; needsPw = false;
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

  // ------------------------------------------------------------ nombre (o correo) y contrasena
  async function passwordGrant(email, password) {
    const r = await supa.request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
    if (!r.ok) return { ok: false, code: r.code };
    const s = normalizeSession(r.json);
    return s ? { ok: true, s } : { ok: false, code: 'unknown' };
  }
  // `who` es un nombre de usuario o un correo. Un nombre se convierte al correo interno; si no entra (la cuenta ya tiene un
  // correo real o cambio de nombre) se pregunta a login_email, que da el correo solo si la contrasena es correcta.
  async function signIn(who, password) {
    who = String(who || '').trim();
    if (!who || typeof password !== 'string' || !password) return { ok: false, code: 'bad_credentials' };
    let res;
    if (who.includes('@')) {
      if (!EMAIL_RE.test(who)) return { ok: false, code: 'bad_email' };
      res = await passwordGrant(who, password);
    } else {
      const name = who.toLowerCase();
      if (!validName(name)) return { ok: false, code: 'bad_credentials' };
      res = await passwordGrant(internalEmail(name), password);
      if (!res.ok && res.code === 'bad_credentials') {
        const k = await supa.rpc('login_email', { name, password });
        const j = k.ok && k.json && typeof k.json === 'object' ? k.json : null;
        if (j && j.ok === true && typeof j.email === 'string' && j.email.toLowerCase() !== internalEmail(name)) res = await passwordGrant(j.email, password);
        else if (j && j.reason === 'locked') res = { ok: false, code: 'locked' };
      }
    }
    if (!res.ok) return { ok: false, code: res.code };
    await adopt(res.s);
    return { ok: true };
  }
  // Comprobacion en vivo del nombre antes de crear la cuenta (no hace falta sesion). status: free | taken | invalid
  async function nameAvailable(name) {
    name = String(name || '').trim().toLowerCase();
    if (!validName(name)) return { ok: true, status: 'invalid' };
    const r = await supa.rpc('username_available', { name });
    if (!r.ok) return { ok: false, code: r.code };
    const j = r.json && typeof r.json === 'object' ? r.json : {};
    return { ok: true, status: j.available === true ? 'free' : j.reason === 'invalid' ? 'invalid' : 'taken' };
  }
  // Crear cuenta: nombre + contrasena (+ correo opcional). El nombre se reclama en el propio alta; entra con sesion inmediata.
  async function signUp(name, password, email) {
    name = String(name || '').trim();
    const lower = name.toLowerCase();
    if (!validName(lower)) return { ok: false, code: 'username_invalid' };
    if (typeof password !== 'string' || password.length < PW_MIN || password.length > PW_MAX) return { ok: false, code: 'weak_password' };
    email = String(email || '').trim();
    if (email && (!EMAIL_RE.test(email) || isInternalEmail(email))) return { ok: false, code: 'bad_email' };
    if (!supa.configured()) return { ok: false, code: 'not_configured' };
    const r = await supa.request('/auth/v1/signup', { method: 'POST', body: { email: internalEmail(lower), password, data: { username: name } } });
    let s = r.ok ? normalizeSession(r.json) : null;
    if (!s) {
      let code = r.ok ? 'unknown' : r.code;
      if (r.ok && r.json && Array.isArray(r.json.identities) && r.json.identities.length === 0) code = 'username_taken';
      if (code === 'email_taken') code = 'username_taken';
      else if (code === 'server' || code === 'unknown' || code === 'bad_email') {
        // el servidor rechaza el nombre dentro del alta y Auth no dice el motivo: se vuelve a preguntar a username_available
        const a = await nameAvailable(lower);
        if (a.ok && a.status === 'taken') code = 'username_taken'; else if (a.ok && a.status === 'invalid') code = 'username_invalid';
      }
      return { ok: false, code };
    }
    setSession(s);
    const out = { ok: true, emailError: null };
    if (email) { const e = await setEmail(email, password); if (!e.ok) out.emailError = e.code; }
    await loadProfile();
    emitState();
    event({ type: 'signed-in' });
    return out;
  }

  // Anadir o cambiar el correo (solo sirve para recuperar la contrasena y para el enlace magico). Va por la RPC
  // set_account_email, que pide la contrasena: Auth no deja cambiar el correo interno con PUT /auth/v1/user.
  async function setEmail(email, password) {
    email = String(email || '').trim();
    if (!EMAIL_RE.test(email) || isInternalEmail(email)) return { ok: false, code: 'bad_email' };
    if (typeof password !== 'string' || !password) return { ok: false, code: 'bad_credentials' };
    const token = await accessToken();
    if (!token) return { ok: false, code: 'unauthorized' };
    const r = await supa.rpc('set_account_email', { email, password }, token);
    if (!r.ok) return { ok: false, code: r.code };
    const j = r.json && typeof r.json === 'object' ? r.json : {};
    if (j.ok === true && typeof j.email === 'string') {
      if (session) { session.user.email = j.email; persist(); }
      emitState();
      return { ok: true };
    }
    return { ok: false, code: j.reason === 'locked' ? 'locked' : 'bad_credentials' };
  }
  async function setPassword(password) {
    if (typeof password !== 'string' || password.length < PW_MIN || password.length > PW_MAX) return { ok: false, code: 'weak_password' };
    const token = await accessToken();
    if (!token) return { ok: false, code: 'unauthorized' };
    const r = await supa.request('/auth/v1/user', { method: 'PUT', token, body: { password } });
    if (!r.ok) return { ok: false, code: r.code };
    needsPw = false;
    emitState();
    return { ok: true };
  }

  // ------------------------------------------------------------ servidor local del retorno (enlace magico)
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
    if (f.kind === 'recover') needsPw = true;   // enlace de recuperacion: hay que elegir una contrasena nueva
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

  // Enlace por correo (entrar o recuperar la contrasena): servidor local de retorno + PKCE.
  async function mailFlow(kind, email) {
    email = String(email || '').trim();
    if (!EMAIL_RE.test(email) || isInternalEmail(email)) return { ok: false, code: 'bad_email' };
    if (!supa.configured()) return { ok: false, code: 'not_configured' };
    const s = await startFlow(kind, email);
    if (!s.ok) return s;
    const r = kind === 'recover'
      ? await supa.request('/auth/v1/recover?redirect_to=' + encodeURIComponent(CALLBACK_URL), {
        method: 'POST', body: { email, code_challenge: s.flow.challenge, code_challenge_method: 's256' } })
      : await supa.request('/auth/v1/otp?redirect_to=' + encodeURIComponent(CALLBACK_URL), {
        method: 'POST', body: { email, create_user: true, code_challenge: s.flow.challenge, code_challenge_method: 's256' } });
    if (!r.ok) { stopFlow(true); emitState(); return { ok: false, code: r.code }; }
    emitState();
    return { ok: true };
  }
  const magicLink = (email) => mailFlow('magic', email);
  const recover = (email) => mailFlow('recover', email);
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
      url: String(supa.base()), anon_key: opts.anonKey(), // anon_key = clave publishable (sb_publishable_...)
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
    state, init, close, signIn, signUp, nameAvailable, setEmail, setPassword, magicLink, recover, cancelFlow, signOut, refresh, accessToken, loadProfile, sessionForGame, adoptExternal, hold,
    userId: () => (session ? session.user.id : null),
    isHeld: () => held,
  };
}

module.exports = { createAuth, pkcePair, normalizeSession, internalEmail, isInternalEmail, validName, INTERNAL_DOMAIN, CALLBACK_URL, CALLBACK_PORT };
