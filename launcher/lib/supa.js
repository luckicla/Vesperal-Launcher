'use strict';
// Cliente HTTP minimo de Supabase (Auth, PostgREST y Storage) para el proceso principal.
// Toda llamada lleva la clave publishable (sb_publishable_..., no es un JWT) en la cabecera `apikey`; las del usuario, ademas, su
// access_token en `Authorization: Bearer`. Una clave sb_... jamas va en Authorization. Los tokens nunca se escriben en logs.

const TIMEOUT_MS = 15000;

// Convierte la respuesta de error del servidor en un codigo corto y estable (los textos estan en renderer/i18n.js).
function errorCode(status, json) {
  const o = json && typeof json === 'object' ? json : {};
  const tag = String(o.error_code || o.code || '').toLowerCase();
  const msg = String(o.msg || o.message || o.error_description || o.error || '').toLowerCase();
  const has = (re) => re.test(tag) || re.test(msg);
  if (has(/invalid_credentials|invalid login credentials/)) return 'bad_credentials';
  if (has(/email_not_confirmed|not confirmed/)) return 'email_not_confirmed';
  if (has(/user_already_exists|email_exists|email_taken|already registered|already been registered/)) return 'email_taken';
  if (has(/weak_password|password should be|weak password/)) return 'weak_password';
  if (status === 429 || has(/over_email_send_rate_limit|over_request_rate_limit|rate limit|security purposes/)) return 'rate_limited';
  if (has(/signup_disabled|signups not allowed|signups are disabled/)) return 'signup_disabled';
  if (has(/email_address_invalid|unable to validate email|invalid email|invalid_email/)) return 'bad_email';
  if (has(/refresh_token_not_found|refresh_token_already_used|session_not_found|session_expired|invalid refresh token|refresh token not found|already used/)) return 'session_expired';
  if (has(/otp_expired|expired/)) return 'link_expired';
  if (has(/flow_state|code verifier|bad_code_verifier|invalid flow/)) return 'flow_failed';
  // errores de las RPC del contrato (raise exception '...' o violaciones de unicidad)
  if (has(/23505|duplicate key|username.*(taken|exists|duplicate|in use)|taken/)) return 'username_taken';
  if (has(/username.*(invalid|format|length|short|long|reserved)|invalid_username|bad_username/)) return 'username_invalid';
  if (has(/already.*friend|already_friends/)) return 'already_friends';
  if (has(/already.*request|already_requested|pending/)) return 'already_requested';
  if (has(/block/)) return 'blocked';
  if (has(/room.*full|room_full/)) return 'room_full';
  if (has(/room.*(not found|closed|started)|no_room/)) return 'room_gone';
  if (has(/not found|not_found|no existe|no rows/)) return 'not_found';
  if (status === 401 || status === 403) return 'unauthorized';
  if (status >= 500) return 'server';
  return 'unknown';
}

function createSupa({ config, fetchFn, timeoutMs }) {
  let skewMs = 0; // reloj del servidor menos reloj local (cabecera Date)

  function configured() {
    const u = String(config.URL || '');
    return !!(config.ANON_KEY && !/^sb_secret_/.test(String(config.ANON_KEY)) && (/^https:\/\/[^/\s]+/.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(u)));
  }
  const base = () => String(config.URL).replace(/\/+$/, '');

  async function send(pathq, o) {
    if (!configured()) return { ok: false, status: 0, code: 'not_configured' };
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs || TIMEOUT_MS);
    try {
      const headers = Object.assign({ apikey: config.ANON_KEY }, o.headers || {});
      if (o.token && !String(o.token).startsWith('sb_')) headers.Authorization = 'Bearer ' + o.token;
      let body;
      if (o.body !== undefined) { body = JSON.stringify(o.body); headers['Content-Type'] = 'application/json'; }
      const res = await fetchFn(base() + pathq, { method: o.method || 'GET', headers, body, signal: ctl.signal, redirect: 'error' });
      const d = res.headers && res.headers.get ? Date.parse(res.headers.get('date') || '') : NaN;
      if (isFinite(d)) skewMs = d - Date.now();
      return { res, status: res.status, ok: res.ok };
    } catch (e) {
      return { ok: false, status: 0, code: 'network' };
    } finally { clearTimeout(timer); }
  }

  // Peticion JSON: { ok, status, json, code }
  async function request(pathq, o) {
    o = o || {};
    const r = await send(pathq, Object.assign({}, o, { headers: Object.assign({ Accept: 'application/json' }, o.headers || {}) }));
    if (!r.res) return { ok: false, status: r.status, json: null, code: r.code };
    let json = null;
    try { const text = await r.res.text(); json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
    return { ok: r.ok, status: r.status, json, code: r.ok ? null : errorCode(r.status, json) };
  }

  // Descarga binaria con tope de tamano: { ok, status, buf, type }
  async function raw(pathq, o) {
    o = o || {};
    const r = await send(pathq, o);
    if (!r.res) return { ok: false, status: r.status, code: r.code };
    if (!r.ok) return { ok: false, status: r.status, code: errorCode(r.status, null) };
    const len = Number(r.res.headers.get('content-length')) || 0;
    if (len > (o.max || 524288)) return { ok: false, status: r.status, code: 'too_big' };
    try {
      const buf = Buffer.from(await r.res.arrayBuffer());
      if (buf.length > (o.max || 524288)) return { ok: false, status: r.status, code: 'too_big' };
      return { ok: true, status: r.status, buf, type: String(r.res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() };
    } catch (e) { return { ok: false, status: r.status, code: 'network' }; }
  }

  const rpc = (name, args, token) => request('/rest/v1/rpc/' + encodeURIComponent(name), { method: 'POST', body: args || {}, token });

  return { configured, base, request, raw, rpc, serverNow: () => Date.now() + skewMs };
}

module.exports = { createSupa, errorCode };
