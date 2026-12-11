'use strict';
// Vesperal Online en la interfaz del launcher: boton de cuenta, ventana de inicio de sesion, eleccion de nombre y panel de amigos.
// Todo pasa por window.launcher.online (preload.js): aqui nunca hay tokens, solo datos ya limpios del proceso principal.
(function () {
  const UI = window.UI;
  const { h, btn, toast, openModal, confirmDialog } = UI;
  const t = (k, v) => window.I18N.t(k, v);
  const $ = (s) => document.querySelector(s);
  const POLL_OPEN_MS = 15000, POLL_CLOSED_MS = 60000, SEARCH_DEBOUNCE_MS = 250, NAME_RE = /^[a-z0-9_-]{3,16}$/;

  let L = null;
  let hooks = { closeDownloads: () => {} };
  let O = { configured: false, signedIn: false, user: null, needsUsername: false, needsPassword: false, flow: null, secure: true };

  const errText = (code) => { const k = 'oe_' + code; const s = t(k); return s !== k ? s : t('oe_unknown'); };
  const nameOf = (u) => (u && (u.displayName || u.username)) || '?';

  // ------------------------------------------------------------ estado en directo (ONLINE.md, seccion 6)
  const ST = { launcher: ['st_launcher', 'launcher'], offline: ['st_playing', 'playing'], online: ['st_online', 'online'], lobby: ['st_lobby', 'lobby'], match: ['st_match', 'match'] };
  function stateOf(p) { return p && ST[p.where] ? { text: t(ST[p.where][0]), cls: ST[p.where][1] } : { text: t('st_offline'), cls: 'off' }; }

  // ------------------------------------------------------------ foto de perfil: la del servidor o la inicial
  const avCache = new Map();   // "uid|ruta" -> url de datos | null
  function avatarEl(u, size, dotCls) {
    const initial = nameOf(u).replace(/^@/, '').slice(0, 1).toUpperCase();
    const box = h('span', { class: 'av stp' }, h('span', { class: 'avi', text: initial }));
    // el marco que lleva equipado (arte del juego reducido: renderer/assets/cosmetics, ver cosmetics-art.js)
    const frame = size >= 32 && u && u.cosmetics ? cosArt(u.cosmetics.frame) : null;
    const wrap = h('span', { class: 'avw' + (frame ? ' framed' : ''), style: '--sz:' + size + 'px' }, box,
      frame ? h('img', { class: 'avframe', src: frame, alt: '' }) : null, dotCls ? h('i', { class: 'dot st-' + dotCls }) : null);
    if (u && u.id && u.avatarPath) {
      const key = u.id + '|' + u.avatarPath;
      const apply = (url) => { if (url) box.replaceChildren(h('img', { src: url, alt: '' })); };
      if (avCache.has(key)) apply(avCache.get(key));
      else L.online.avatar(u.id, u.avatarPath).then((r) => { const url = r && r.ok ? r.url : null; avCache.set(key, url); apply(url); }).catch(() => {});
    }
    return wrap;
  }

  // ------------------------------------------------------------ cosmeticos (ficha de jugador)
  const COS_ID = /^[a-z_]{3,16}:[a-z0-9_]{1,40}$/;
  const cosArt = (id) => (typeof id === 'string' && COS_ID.test(id) && window.COS_ART && window.COS_ART[id]) || null;
  // Nombre de un cosmetico: el del catalogo (get_public_profile.items) o el id sin prefijo ("frame:oro_viejo" -> "Oro viejo").
  function cosName(p, id) {
    const it = p && p.items && p.items[id];
    if (it && it.name) return it.name;
    const short = String(id || '').replace(/^[a-z_]+:/, '').replace(/_/g, ' ');
    return short.charAt(0).toUpperCase() + short.slice(1);
  }
  const cosRarity = (p, id) => { const it = p && p.items && p.items[id]; return it && it.rarity ? it.rarity : 0; };
  const SUIT_CLS = { 1: 'su1', 2: 'su2', 3: 'su3', 4: 'su4' };
  const LEAGUE_CLS = { Bronce: 'lg1', Plata: 'lg2', Oro: 'lg3', Arcano: 'lg4', Eclipse: 'lg5' };

  // Icono de pixel art (assets/icons/<name>.png) para botones de la barra, cabeceras y campos.
  const gicon = (name, size, cls) => h('img', { class: 'gi oic' + (cls ? ' ' + cls : ''), src: 'assets/icons/' + name + '.png', alt: '', width: size, height: size, 'aria-hidden': 'true' });

  // ------------------------------------------------------------ campos de texto
  function field(label, o) {
    const input = h('input', {
      type: o.type || 'text', class: 'inp', value: o.value || '', placeholder: o.placeholder || null, autocomplete: o.autocomplete || 'off',
      maxlength: o.max || null, spellcheck: 'false', 'aria-label': label, id: o.id || null, disabled: o.disabled,
    });
    input.addEventListener('input', () => o.onInput && o.onInput(input));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (o.onEnter) o.onEnter(); } });
    return { input, el: h('label', { class: 'fld' }, label ? h('span', { class: 'cap', text: label }) : null,
      h('span', { class: 'fbox stp' + (o.prefix ? ' pre' : '') + (o.icon ? ' ico' : '') }, o.icon ? gicon(o.icon, 20, 'finp') : null, o.prefix ? h('b', { class: 'pfx', text: o.prefix }) : null, input)) };
  }

  // ============================================================ ventana de inicio de sesion
  // Dos pestanas: Entrar (nombre o correo + contrasena) y Crear cuenta (nombre + contrasena, correo opcional plegado).
  // Vistas extra: forgot (recuperar contrasena, solo con correo), waiting (enlace enviado), newpw (tras recuperar) y username
  // (cuentas con correo que aun no tienen nombre).
  let login = null; // { panel, api, mode:'signin'|'signup'|'forgot', who, pw, pw2, mail, showMail, busy, error, un:{value,status,seq,timer,err}, refs }

  function openLogin(mode) {
    if (login) { if (mode) login.mode = mode; renderLogin(); return; }
    const panel = h('div', { class: 'panel gold modal loginbox', role: 'dialog', 'aria-modal': 'true' });
    login = { panel, mode: mode || 'signin', who: '', pw: '', pw2: '', mail: '', showMail: false, busy: null, error: '', un: { value: '', status: 'idle', seq: 0, timer: null, err: null }, refs: {} };
    login.api = openModal(panel, { onClose: onLoginClosed });
    renderLogin();
  }
  // Resuelve a true cuando hay una cuenta lista para jugar (ya la habia, o se acaba de entrar) y a false si se cierra la ventana sin entrar.
  // Sin Vesperal Online configurado no hay cuenta que pedir: resuelve a true y el juego muestra su propia pantalla.
  let waiters = [];
  const ready = () => O.signedIn && !O.needsUsername && !O.needsPassword;
  function requireSession() {
    if (!L || !O.configured || ready()) return Promise.resolve(true);
    return new Promise((resolve) => { waiters.push(resolve); openLogin('signin'); });
  }
  function onLoginClosed() {
    const l = login;
    login = null;
    const ok = ready();
    for (const w of waiters.splice(0)) w(ok);
    if (l && l.un.timer) clearTimeout(l.un.timer);
    if (O.flow && L) L.online.cancelFlow();
  }
  function closeLogin() { if (login) login.api.close(); }
  const loginView = () => (O.signedIn && O.needsPassword ? 'newpw' : O.signedIn && O.needsUsername ? 'username' : O.flow && !O.signedIn ? 'waiting' : login.mode);
  const switchMode = (mode) => { login.mode = mode; login.error = ''; login.pw2 = ''; renderLogin(); };

  function renderLogin() {
    if (!login) return;
    const l = login;
    const view = loginView();
    const kids = [];
    const closeBtn = h('button', { type: 'button', class: 'xbtn', title: t('close'), 'aria-label': t('close'), onclick: closeLogin }, h('img', { class: 'gi', src: 'assets/icons/cerrar.png', alt: '', width: 18, height: 18 }));
    const mount = () => l.panel.replaceChildren(closeBtn, h('div', { class: 'lin' }, kids));
    const tabs = (up) => h('div', { class: 'ltabs', role: 'tablist' },
      btn(t('lg_tab_in'), { size: 'xs', style: 'ghost', sel: !up, disabled: !!l.busy, onClick: () => switchMode('signin') }),
      btn(t('lg_tab_up'), { size: 'xs', style: 'ghost', sel: up, disabled: !!l.busy, onClick: () => switchMode('signup') }));
    const errLine = (hint) => h('div', { class: 'lerr' + (l.error ? ' bad' : ' faint'), role: 'alert', text: l.error || hint || '' });
    const working = (k) => l.busy === k;
    const busy = !!l.busy;
    l.refs = {};

    if (view === 'signin') {
      const go = () => submit('signin');
      const who = field(t('lg_id'), { value: l.who, placeholder: t('lg_id_ph'), autocomplete: 'username', max: 200, id: 'lgWho', disabled: busy, onInput: (i) => { l.who = i.value; if (l.refs.alt) l.refs.alt.hidden = !i.value.includes('@'); }, onEnter: go });
      const pw = field(t('lg_pass'), { type: 'password', value: l.pw, autocomplete: 'current-password', max: 200, id: 'lgPass', disabled: busy, onInput: (i) => { l.pw = i.value; }, onEnter: go });
      kids.push(h('h3', { class: 'outline', text: 'Vesperial Online' }), h('p', { class: 'lsub', text: t('lg_sub') }), tabs(false), who.el, pw.el, errLine());
      kids.push(btn(working('signin') ? t('lg_working') : t('lg_btn_in'), { style: 'gold', size: 'lg', fs: 22, disabled: busy, pulse: !busy, onClick: go }));
      kids.push(h('div', { class: 'lforgot' }, btn(t('lg_forgot'), { size: 'xs', style: 'ghost', disabled: busy, onClick: () => switchMode('forgot') })));
      // el enlace por correo solo tiene sentido si lo escrito es un correo
      l.refs.alt = h('div', { class: 'lmail', hidden: !l.who.includes('@') },
        h('div', { class: 'rule' }, h('span', { class: 'faint', text: t('lg_or') })),
        h('div', { class: 'lalt' }, btn(working('magic') ? t('lg_working') : t('lg_magic'), { size: 'sm', style: 'ghost', icon: 'sobre', disabled: busy, onClick: () => submit('magic') })));
      kids.push(l.refs.alt);
      mount();
      (l.who ? pw : who).input.focus();
    } else if (view === 'signup') {
      const go = () => submit('signup');
      const nm = field(t('un_label'), { value: l.un.value, max: 16, id: 'lgName', autocomplete: 'username', disabled: busy, onInput: (i) => onUsernameInput(i, true), onEnter: go });
      const pw = field(t('lg_pass'), { type: 'password', value: l.pw, placeholder: t('lg_pass_hint'), autocomplete: 'new-password', max: 72, id: 'lgPass', disabled: busy, onInput: (i) => { l.pw = i.value; }, onEnter: go });
      const pw2 = field(t('lg_pass2'), { type: 'password', value: l.pw2, autocomplete: 'new-password', max: 72, id: 'lgPass2', disabled: busy, onInput: (i) => { l.pw2 = i.value; }, onEnter: go });
      l.refs.status = h('div', { class: 'lerr lname' });
      kids.push(h('h3', { class: 'outline', text: 'Vesperial Online' }), tabs(true), nm.el, l.refs.status, pw.el, pw2.el);
      // correo opcional, plegado
      kids.push(h('button', { type: 'button', class: 'lfold' + (l.showMail ? ' open' : ''), id: 'lgFold', 'aria-expanded': String(l.showMail), disabled: busy,
        onclick: () => { l.showMail = !l.showMail; renderLogin(); } }, h('span', { class: 'lcaret', 'aria-hidden': 'true', text: '▶' }), h('span', { text: t('lg_add_email') })));
      if (l.showMail) {
        const em = field(t('lg_email'), { type: 'email', value: l.mail, autocomplete: 'email', max: 200, id: 'lgMail', disabled: busy, onInput: (i) => { l.mail = i.value; }, onEnter: go });
        kids.push(em.el, h('p', { class: 'lhint', text: t('lg_email_note') }));
      }
      kids.push(errLine());
      kids.push(btn(working('signup') ? t('lg_working') : t('lg_btn_up'), { style: 'gold', size: 'lg', fs: 22, disabled: busy, pulse: !busy, onClick: go }));
      mount();
      patchUsername();
      if (!l.un.value) nm.input.focus();
    } else if (view === 'forgot') {
      const go = () => submit('recover');
      const em = field(t('lg_email'), { type: 'email', value: l.mail, autocomplete: 'email', max: 200, id: 'lgMail', disabled: busy, onInput: (i) => { l.mail = i.value; }, onEnter: go });
      kids.push(h('h3', { class: 'outline', text: t('lg_forgot_t') }), h('p', { class: 'lbody lwarn', text: t('lg_forgot_p') }), em.el, errLine());
      kids.push(btn(working('recover') ? t('lg_working') : t('lg_forgot_btn'), { style: 'gold', size: 'lg', fs: 22, disabled: busy, onClick: go }));
      kids.push(h('div', { class: 'row lrow' }, btn(t('lg_back'), { size: 'sm', style: 'ghost', disabled: busy, onClick: () => switchMode('signin') })));
      mount();
      em.input.focus();
    } else if (view === 'waiting') {
      const rec = O.flow && O.flow.kind === 'recover';
      kids.push(gicon('sobre', 40, 'lbig'), h('h3', { class: 'outline', text: t('lg_magic_t') }),
        h('p', { class: 'lbody', text: t(rec ? 'lg_recover_p' : 'lg_magic_p', { e: O.flow.email || l.mail || l.who }) }),
        h('div', { class: 'lwait' }, h('span', { class: 'spin' }), h('span', { class: 'muted', text: t('lg_waiting') })),
        h('div', { class: 'row lrow' }, btn(t('cancel'), { size: 'sm', style: 'ghost', onClick: () => { L.online.cancelFlow(); } })));
      mount();
    } else if (view === 'newpw') {
      const go = () => submit('newpw');
      const pw = field(t('lg_pass'), { type: 'password', value: l.pw, placeholder: t('lg_pass_hint'), autocomplete: 'new-password', max: 72, id: 'lgPass', disabled: busy, onInput: (i) => { l.pw = i.value; }, onEnter: go });
      const pw2 = field(t('lg_pass2'), { type: 'password', value: l.pw2, autocomplete: 'new-password', max: 72, id: 'lgPass2', disabled: busy, onInput: (i) => { l.pw2 = i.value; }, onEnter: go });
      kids.push(h('h3', { class: 'outline', text: t('lg_newpw_t') }), h('p', { class: 'lbody', text: t('lg_newpw_p') }), pw.el, pw2.el, errLine());
      kids.push(btn(working('newpw') ? t('lg_working') : t('lg_newpw_btn'), { style: 'gold', size: 'lg', fs: 22, disabled: busy, onClick: go }));
      kids.push(h('div', { class: 'row lrow lsmall' }, btn(t('lg_later'), { size: 'xs', style: 'ghost', onClick: closeLogin })));
      mount();
      pw.input.focus();
    } else { // username (cuentas con correo que aun no tienen nombre)
      const un = field(t('un_label'), { value: l.un.value, max: 16, id: 'unInput', autocomplete: 'off', onInput: (i) => onUsernameInput(i, false), onEnter: claim });
      kids.push(h('h3', { class: 'outline', text: t('un_title') }), h('p', { class: 'lbody', text: t('un_p') }), un.el);
      l.refs.status = h('div', { class: 'lerr' });
      l.refs.claim = btn(t('un_btn'), { style: 'green', size: 'lg', fs: 22, disabled: true, onClick: claim });
      kids.push(l.refs.status, l.refs.claim,
        h('div', { class: 'row lrow lsmall' }, btn(t('acc_signout'), { size: 'xs', style: 'ghost', onClick: () => { closeLogin(); L.online.signOut(); } })));
      mount();
      patchUsername();
      un.input.focus();
    }
  }

  async function submit(kind) {
    const l = login;
    if (!l || l.busy) return;
    l.error = '';
    const fail = (code) => { l.error = errText(code); renderLogin(); };
    const mail = l.mail.trim();
    if (kind === 'signin') {
      if (!l.who.trim() || !l.pw) return fail('bad_credentials');
    } else if (kind === 'magic') {
      if (!l.who.includes('@')) return fail('bad_email');
    } else if (kind === 'recover') {
      if (!mail.includes('@')) return fail('bad_email');
    } else if (kind === 'signup' || kind === 'newpw') {
      if (kind === 'signup' && !NAME_RE.test(l.un.value.toLowerCase())) return fail('username_invalid');
      if (l.pw.length < 8) return fail('weak_password');
      if (l.pw !== l.pw2) { l.error = t('lg_mismatch'); renderLogin(); return; }
      if (kind === 'signup' && l.showMail && mail && !mail.includes('@')) return fail('bad_email');
    }
    l.busy = kind;
    renderLogin();
    let r;
    try {
      r = kind === 'signin' ? await L.online.signIn(l.who.trim(), l.pw)
        : kind === 'signup' ? await L.online.signUp(l.un.value.trim(), l.pw, l.showMail ? mail : '')
          : kind === 'magic' ? await L.online.magicLink(l.who.trim())
            : kind === 'recover' ? await L.online.recover(mail)
              : await L.online.setPassword(l.pw);
    } catch (e) { r = { ok: false, code: 'unknown' }; }
    if (kind === 'signup' && r && r.ok && r.emailError) toast(t('lg_email_failed'), 'info');
    if (login !== l) return;
    l.busy = null;
    if (!r || !r.ok) l.error = errText(r && r.code);
    if (kind === 'signup' && r && !r.ok && (r.code === 'username_taken' || r.code === 'username_invalid')) l.un.status = r.code === 'username_taken' ? 'taken' : 'invalid';
    if (!O.signedIn || O.needsUsername || O.needsPassword) renderLogin();
  }

  // ---- nombre de usuario con comprobacion en vivo (crear cuenta y eleccion de nombre)
  function onUsernameInput(input, keepCase) {
    const u = login.un;
    const v = keepCase ? input.value.trim() : input.value.toLowerCase();
    if (!keepCase && v !== input.value) input.value = v;
    u.value = v;
    u.seq++;
    clearTimeout(u.timer);
    const low = v.toLowerCase();
    if (!v) u.status = 'idle';
    else if (!NAME_RE.test(low)) u.status = 'invalid';
    else {
      u.status = 'checking';
      const seq = u.seq, l = login;
      u.timer = setTimeout(async () => {
        let r;
        try { r = await (O.signedIn ? L.online.checkUsername(low) : L.online.nameAvailable(low)); } catch (e) { r = { ok: false, code: 'unknown' }; }
        if (login !== l || u.seq !== seq) return;
        if (r && r.ok) u.status = r.status === 'free' ? 'free' : r.status === 'mine' ? 'mine' : r.status === 'taken' ? 'taken' : 'invalid';
        else { u.status = 'error'; u.err = r && r.code; }
        patchUsername();
      }, 350);
    }
    patchUsername();
  }
  function patchUsername() {
    const l = login;
    if (!l || !l.refs.status) return;
    const s = l.un.status;
    const map = {
      idle: ['faint', t('un_hint'), null], invalid: ['bad', t('un_invalid'), null], checking: ['muted', t('un_checking'), 'spin'],
      free: ['ok', t('un_free'), null], taken: ['bad', t('un_taken'), null], mine: ['ok', t('un_mine'), null], error: ['bad', errText(l.un.err), null],
    };
    const m = map[s] || map.idle;
    l.refs.status.className = 'lerr ' + (l.mode === 'signup' && !O.signedIn ? 'lname ' : '') + m[0];
    l.refs.status.replaceChildren(...[m[2] ? h('span', { class: 'spin' }) : null, m[1]].filter(Boolean));
    if (l.refs.claim) l.refs.claim.disabled = s !== 'free' || !!l.busy;
  }
  async function claim() {
    const l = login;
    if (!l || l.un.status !== 'free' || l.busy) return;
    l.busy = 'claim';
    patchUsername();
    let r;
    try { r = await L.online.claimUsername(l.un.value); } catch (e) { r = { ok: false, code: 'unknown' }; }
    if (login !== l) return;
    l.busy = null;
    if (!r || !r.ok) { l.un.status = r && (r.code === 'username_taken') ? 'taken' : r && r.code === 'username_invalid' ? 'invalid' : 'error'; l.un.err = r && r.code; }
    patchUsername();
    // si ha ido bien, el proceso principal avisa con el nuevo estado y la ventana se cierra sola (onState)
  }

  // ---- anadir un correo a una cuenta que no lo tiene (solo sirve para recuperar la contrasena)
  function openEmailModal() {
    let busy = false, error = '', value = '', pass = '';
    const panel = h('div', { class: 'panel gold modal loginbox', role: 'dialog', 'aria-modal': 'true' });
    let api;
    const render = () => {
      const em = field(t('lg_email'), { type: 'email', value, autocomplete: 'email', max: 200, id: 'emInput', disabled: busy, onInput: (i) => { value = i.value; }, onEnter: save });
      const pw = field(t('em_pass'), { type: 'password', value: pass, autocomplete: 'current-password', max: 200, id: 'emPass', disabled: busy, onInput: (i) => { pass = i.value; }, onEnter: save });
      const closeBtn = h('button', { type: 'button', class: 'xbtn', title: t('close'), 'aria-label': t('close'), onclick: () => api.close() }, h('img', { class: 'gi', src: 'assets/icons/cerrar.png', alt: '', width: 18, height: 18 }));
      panel.replaceChildren(closeBtn, h('div', { class: 'lin' },
        h('h3', { class: 'outline', text: t('em_title') }), h('p', { class: 'lbody', text: t('em_p') }), em.el, pw.el,
        h('div', { class: 'lerr' + (error ? ' bad' : ''), role: 'alert', text: error }),
        btn(busy ? t('lg_working') : t('em_btn'), { style: 'gold', size: 'lg', fs: 22, disabled: busy, onClick: save })));
      (value ? pw : em).input.focus();
    };
    async function save() {
      if (busy) return;
      error = '';
      if (!value.trim().includes('@')) { error = errText('bad_email'); render(); return; }
      if (!pass) { error = errText('bad_credentials'); render(); return; }
      busy = true; render();
      let r;
      try { r = await L.online.setEmail(value.trim(), pass); } catch (e) { r = { ok: false, code: 'unknown' }; }
      busy = false;
      if (r && r.ok) { api.close(); toast(t(r.pending ? 'em_pending' : 'em_ok'), 'ok'); return; }
      error = errText(r && r.code); render();
    }
    api = openModal(panel, {});
    render();
  }

  // ============================================================ boton de cuenta y menu
  let accOpen = false;

  function renderSlot() {
    const slot = $('#onlineSlot');
    if (!O.configured) { slot.replaceChildren(); return; }
    if (!O.signedIn) {
      slot.replaceChildren(h('button', { type: 'button', class: 'tbtn signin', id: 'accBtn', onclick: () => openLogin('signin') }, gicon('cuenta', 20), h('span', { text: t('acc_signin') })));
      return;
    }
    const u = O.user || {};
    const inc = F.loaded ? F.incoming.length : 0;
    const onl = F.loaded ? F.friends.filter((f) => f.presence).length : 0;
    const fb = h('button', { type: 'button', class: 'tbtn' + (frOpen ? ' on' : '') + (inc ? ' alert' : ''), id: 'frBtn', title: t('fr_title'), 'aria-label': t('fr_title'), 'aria-expanded': String(frOpen), onclick: () => toggleFriends() },
      gicon('amigos', 20),
      h('span', { text: t('acc_friends') }),
      inc ? h('span', { class: 'tbadge req', text: String(inc) }) : onl ? h('span', { class: 'tbadge onl', text: String(onl) }) : null);
    const label = O.needsUsername ? t('acc_pick_name') : nameOf(u);
    const ab = h('button', { type: 'button', class: 'tbtn acct' + (accOpen ? ' on' : '') + (O.needsUsername ? ' alert' : ''), id: 'accBtn', title: t('acc_menu'), 'aria-label': t('acc_menu') + ': ' + label, 'aria-expanded': String(accOpen),
      onclick: () => { if (O.needsUsername || O.needsPassword) openLogin(); else toggleAcc(); } },
      O.needsUsername ? gicon('cuenta', 20) : avatarEl(Object.assign({ id: u.id }, u), 20, null), h('span', { class: 'acct-name', text: label }));
    slot.replaceChildren(fb, ab);
  }

  function toggleAcc(force) {
    accOpen = typeof force === 'boolean' ? force : !accOpen;
    if (accOpen) { closeFriends(true); hooks.closeDownloads(); }
    renderAcc();
    renderSlot();
    UI.onModalChange();
  }
  function renderAcc() {
    const pop = $('#accpop');
    pop.hidden = !accOpen || !O.signedIn;
    if (pop.hidden) { pop.replaceChildren(); return; }
    const u = O.user || {};
    pop.replaceChildren(h('div', { class: 'panel gold sm flat accpanel' },
      h('div', { class: 'acchead' },
        avatarEl(Object.assign({ id: u.id }, u), 48, null),
        h('div', { class: 'acctxt' },
          h('b', { class: 'accname', text: nameOf(u) }),
          u.username ? h('small', { class: 'accuser', text: '@' + u.username }) : null,
          u.email ? h('small', { class: 'accmail', text: u.email }) : null)),
      u.noEmail ? h('p', { class: 'hint accwarn', text: t('acc_no_email') }) : null,
      !O.secure ? h('p', { class: 'hint accwarn', text: t('acc_not_secure') }) : null,
      h('div', { class: 'accact' },
        btn(t('acc_profile'), { size: 'sm', style: 'gold', icon: 'cuenta', onClick: () => { toggleAcc(false); openProfile(Object.assign({}, u, { rel: 'self' })); } }),
        btn(t('acc_friends'), { size: 'sm', style: 'ghost', icon: 'amigos', onClick: () => { toggleAcc(false); openFriends(); } }),
        u.noEmail ? btn(t('acc_add_email'), { size: 'sm', style: 'ghost', icon: 'sobre', onClick: () => { toggleAcc(false); openEmailModal(); } }) : null,
        btn(t('acc_signout'), { size: 'sm', style: 'danger', onClick: () => { toggleAcc(false); L.online.signOut(); toast(t('acc_signed_out'), 'info'); } }))));
  }

  // ============================================================ panel de amigos
  let frOpen = false;
  let F = { loaded: false, error: null, friends: [], incoming: [], outgoing: [], me: null, sig: '' };
  let SQ = { q: '', status: 'idle', users: [], seq: 0, timer: null, code: null };
  let expanded = null;          // id del amigo con las acciones desplegadas
  let animateNext = false;      // la proxima pintura anima la entrada (al abrir, no en cada actualizacion)
  const busyIds = new Set();
  let pollTimer = null;
  let summaryShown = false;
  let alertTimer = null;

  function buildDrawer() {
    const dr = $('#friends');
    const searchField = field(null, { value: SQ.q, placeholder: t('fr_search'), icon: 'lupa', max: 40, id: 'frSearch', autocomplete: 'off', onInput: onSearchInput, onEnter: findByName });
    const clear = h('button', { type: 'button', class: 'xbtn sclear', id: 'frClear', title: t('fr_clear'), 'aria-label': t('fr_clear'), hidden: !SQ.q, onclick: () => { searchField.input.value = ''; onSearchInput(searchField.input); searchField.input.focus(); } },
      h('img', { class: 'gi', src: 'assets/icons/cerrar.png', alt: '', width: 16, height: 16 }));
    searchField.el.querySelector('.fbox').appendChild(clear);
    dr.className = 'panel gold flat' + (frOpen ? ' open' : '');
    dr.setAttribute('aria-label', t('fr_title'));
    dr.replaceChildren(
      h('div', { class: 'fhead' },
        gicon('amigos', 28, 'fhico'),
        h('h2', { class: 'outline', text: t('fr_title') }),
        h('span', { class: 'chip ok', id: 'frOnline', hidden: true }),
        h('div', { class: 'grow' }),
        h('button', { type: 'button', class: 'xbtn', title: t('close'), 'aria-label': t('close'), onclick: () => closeFriends() }, h('img', { class: 'gi', src: 'assets/icons/cerrar.png', alt: '', width: 18, height: 18 }))),
      h('div', { class: 'fsearch' }, searchField.el),
      h('div', { class: 'fbody', id: 'frBody' }));
    dr.searchInput = searchField.input;
  }

  function toggleFriends(force) { if (typeof force === 'boolean' ? force : !frOpen) openFriends(); else closeFriends(); }
  function openFriends() {
    if (!O.configured) return;
    if (!O.signedIn) { openLogin('signin'); return; }
    if (O.needsUsername) { openLogin(); return; }
    toggleAcc(false);
    hooks.closeDownloads();
    frOpen = true;
    document.body.classList.add('fr-open');
    animateNext = true;
    const dr = $('#friends');
    dr.classList.add('open');
    dr.setAttribute('aria-hidden', 'false');
    $('#frback').classList.add('on');
    renderFriends();
    renderSlot();
    pollNow();
    UI.onModalChange();
    setTimeout(() => { if (frOpen && dr.searchInput && UI.modalOpen === 0) dr.searchInput.focus(); }, 260);
  }
  function closeFriends(silent) {
    if (!frOpen) return;
    frOpen = false;
    document.body.classList.remove('fr-open');
    const dr = $('#friends');
    dr.classList.remove('open');
    dr.setAttribute('aria-hidden', 'true');
    $('#frback').classList.remove('on');
    schedulePoll();
    if (!silent) { renderSlot(); UI.onModalChange(); }
  }

  // ---- datos y avisos
  const sigOf = (r) => JSON.stringify([r.friends.map((u) => [u.id, u.username, u.displayName, u.avatarPath, u.presence && u.presence.where, u.presence && u.presence.roomId, u.cosmetics && u.cosmetics.frame]),
    r.incoming.map((u) => [u.id, u.username]), r.outgoing.map((u) => [u.id, u.username]), r.me && r.me.roomId]);

  async function pollFriends() {
    if (!O.signedIn || O.needsUsername || !L) return;
    let r;
    try { r = await L.online.friends.list(); } catch (e) { r = { ok: false, code: 'unknown' }; }
    if (!O.signedIn) return;
    if (!r || !r.ok) {
      if (r && r.code === 'unauthorized') return;
      const changed = F.error !== (r && r.code);
      F.error = (r && r.code) || 'unknown';
      if (changed && frOpen) renderFriends();
      return;
    }
    const prev = F.loaded ? F : null;
    // avisos suaves: solicitudes nuevas y solicitudes aceptadas
    if (prev) {
      for (const u of r.incoming) if (!prev.incoming.some((x) => x.id === u.id)) { toast(t('fr_new_req', { n: nameOf(u) }), 'info'); flashAlert(); }
      for (const u of r.friends) if (prev.outgoing.some((x) => x.id === u.id)) toast(t('fr_accepted', { n: nameOf(u) }), 'info');
    } else if (!summaryShown && r.incoming.length) {
      toast(r.incoming.length === 1 ? t('fr_pending_1') : t('fr_pending_n', { n: r.incoming.length }), 'info');
      flashAlert();
    }
    summaryShown = true;
    const sig = sigOf(r);
    const wasLoaded = F.loaded, hadError = !!F.error;
    const changed = sig !== F.sig;
    F = { loaded: true, error: null, friends: r.friends, incoming: r.incoming, outgoing: r.outgoing, me: r.me, sig };
    if (changed || !wasLoaded || hadError) { renderSlot(); if (frOpen) renderFriends(); }
  }
  function flashAlert() {
    const b = $('#frBtn');
    if (!b) return;
    b.classList.add('flash');
    clearTimeout(alertTimer);
    alertTimer = setTimeout(() => { const x = $('#frBtn'); if (x) x.classList.remove('flash'); }, 6000);
  }
  function schedulePoll() {
    clearTimeout(pollTimer);
    pollTimer = null;
    if (!O.signedIn || O.needsUsername) return;
    pollTimer = setTimeout(async () => { if (!document.hidden) await pollFriends(); schedulePoll(); }, frOpen ? POLL_OPEN_MS : POLL_CLOSED_MS);
  }
  async function pollNow() { await pollFriends(); schedulePoll(); }

  // ---- busqueda con autocompletado
  function onSearchInput(input) {
    SQ.q = input.value;
    const clear = $('#frClear');
    if (clear) clear.hidden = !SQ.q;
    clearTimeout(SQ.timer);
    SQ.seq++;
    const q = SQ.q.trim().replace(/^@/, '');
    if (q.length < 2) { SQ.status = 'idle'; SQ.users = []; animateNext = false; renderFriends(); return; }
    SQ.status = 'loading';
    animateNext = false;
    renderFriends();
    const seq = SQ.seq;
    SQ.timer = setTimeout(async () => {
      let r;
      try { r = await L.online.friends.search(q); } catch (e) { r = { ok: false, code: 'unknown' }; }
      if (seq !== SQ.seq) return;
      if (r && r.ok) { SQ.status = 'ok'; SQ.users = r.users; } else { SQ.status = 'error'; SQ.code = r && r.code; SQ.users = []; }
      animateNext = true;
      renderFriends();
    }, SEARCH_DEBOUNCE_MS);
  }
  // Intro en el buscador: abre el perfil de quien se llame exactamente asi (con sus cosmeticos).
  async function findByName() {
    const q = SQ.q.trim().replace(/^@/, '');
    if (!NAME_RE.test(q.toLowerCase())) return;
    let r;
    try { r = await L.online.friends.findProfile(q); } catch (e) { r = null; }
    if (r && r.ok) openProfile(r.user, r.user);
    else toast(errText(r && r.code), 'err');
  }
  const isMe = (u) => !!(u && (u.rel === 'self' || (O.user && O.user.id && u.id === O.user.id)));
  const relFor = (u) => isMe(u) ? 'self' : (F.friends.some((x) => x.id === u.id) ? 'friend' : F.incoming.some((x) => x.id === u.id) ? 'incoming' : F.outgoing.some((x) => x.id === u.id) ? 'outgoing' : u.rel === 'friend' ? 'friend' : u.rel === 'incoming' || u.rel === 'outgoing' ? u.rel : 'none');

  // ---- acciones
  async function run(u, fn, okMsg) {
    if (busyIds.has(u.id)) return false;
    busyIds.add(u.id);
    renderFriends();
    let r;
    try { r = await fn(); } catch (e) { r = { ok: false, code: 'unknown' }; }
    busyIds.delete(u.id);
    if (r && r.ok) { if (okMsg) toast(okMsg, 'ok'); await pollNow(); } else toast(errText(r && r.code), 'err');
    animateNext = false;
    renderFriends();
    return !!(r && r.ok);
  }
  const doAdd = async (u) => {
    if (await run(u, () => L.online.friends.request(u.id), t('fr_req_sent', { n: nameOf(u) })) && !F.outgoing.some((x) => x.id === u.id) && !F.friends.some((x) => x.id === u.id)) {
      F.outgoing = F.outgoing.concat([Object.assign({}, u, { rel: 'outgoing' })]); renderFriends(); renderSlot();
    }
  };
  const doAccept = (u) => run(u, () => L.online.friends.respond(u.id, true), t('fr_now_friends', { n: nameOf(u) }));
  const doDecline = (u) => run(u, () => L.online.friends.respond(u.id, false), t('fr_declined'));
  const doCancel = (u) => run(u, () => L.online.friends.remove(u.id), t('fr_cancelled'));
  const doInvite = (u) => run(u, () => L.online.friends.invite(u.id), t('fr_invited', { n: nameOf(u) }));
  const doJoin = (u) => run(u, () => L.online.friends.join(u.presence.roomId), t('fr_joined', { n: nameOf(u) }));
  async function doRemove(u) {
    if (!(await confirmDialog(t('fr_remove_t', { n: nameOf(u) }), t('fr_remove_p'), t('fr_yes_remove')))) return;
    run(u, () => L.online.friends.remove(u.id), t('fr_removed', { n: nameOf(u) }));
  }

  // ---- piezas de la lista
  function rowAction(label, o) { return btn(label, Object.assign({ size: 'xs' }, o)); }

  function friendRow(u) {
    const st = stateOf(u.presence);
    const open = expanded === u.id;
    const busy = busyIds.has(u.id);
    const canInvite = !!(F.me && F.me.roomId);
    const canJoin = !!(u.presence && u.presence.roomId);
    const row = h('div', { class: 'frow' + (open ? ' open' : '') + (u.presence ? '' : ' away'), 'data-id': u.id });
    const main = h('button', { type: 'button', class: 'fmain', 'aria-expanded': String(open), title: t('fr_row_tip'),
      onclick: () => {
        const was = row.classList.contains('open');
        for (const r of document.querySelectorAll('#frBody .frow.open')) { r.classList.remove('open'); const b = r.querySelector('.fmain'); if (b) b.setAttribute('aria-expanded', 'false'); }
        row.classList.toggle('open', !was);
        main.setAttribute('aria-expanded', String(!was));
        expanded = was ? null : u.id;
      } },
      avatarEl(u, 40, st.cls),
      h('span', { class: 'ftxt' },
        h('span', { class: 'fname' }, h('b', { text: nameOf(u) }), u.displayName && u.username ? h('em', { text: '@' + u.username }) : null),
        h('small', { class: 'fst ' + st.cls, text: st.text })),
      h('img', { class: 'gi fcaret', src: 'assets/icons/flecha_der.png', alt: '', width: 16, height: 16 }));
    const acts = h('div', { class: 'fact' }, h('div', null, h('div', { class: 'fbtns' },
      rowAction(t('fr_profile'), { style: 'ghost', onClick: () => openProfile(u) }),
      rowAction(t('fr_invite'), { style: 'green', icon: 'sobre', disabled: busy || !canInvite, title: canInvite ? null : t('fr_invite_tip'), onClick: () => doInvite(u) }),
      rowAction(t('fr_join'), { style: 'gold', disabled: busy || !canJoin, title: canJoin ? null : t('fr_join_tip'), onClick: () => doJoin(u) }),
      rowAction(t('fr_remove'), { style: 'danger', disabled: busy, onClick: () => doRemove(u) }))));
    row.append(main, acts);
    return row;
  }

  // fila de solicitud o de resultado de busqueda: arriba la persona, abajo los botones
  function personRow(u, sub, subCls, actions, inline) {
    const st = stateOf(u.presence);
    return h('div', { class: 'frow req' + (u.presence || subCls ? '' : ' away'), 'data-id': u.id },
      h('div', { class: 'fmain static' },
        avatarEl(u, 40, st.cls),
        h('span', { class: 'ftxt' },
          h('span', { class: 'fname' }, h('b', { text: nameOf(u) }), u.displayName && u.username ? h('em', { text: '@' + u.username }) : null),
          h('small', { class: 'fst ' + (subCls || st.cls), text: sub || st.text })),
        inline && actions ? h('span', { class: 'finl' }, actions) : null),
      !inline && actions && actions.length ? h('div', { class: 'fbtns pad' }, actions) : null);
  }

  const section = (title, n, cls, icon) => h('div', { class: 'fsec' }, h('span', { class: 'cap fcap ' + (cls || '') }, icon ? gicon(icon, 18, 'fsico') : null, h('span', { text: title })), h('span', { class: 'fcount', text: String(n) }));
  const skeleton = () => h('div', { class: 'fskel' }, [0, 1, 2, 3].map(() => h('div', { class: 'sk' }, h('span', { class: 'av stp' }), h('span', { class: 'sk-t' }, h('i'), h('i')))));
  const empty = (title, text, action) => h('div', { class: 'fempty' }, h('h3', { text: title }), text ? h('p', { text }) : null, action || null);

  function searchView() {
    if (SQ.status === 'loading') return [h('div', { class: 'fnote' }, h('span', { class: 'spin' }), t('fr_searching'))];
    if (SQ.status === 'error') return [empty(errText(SQ.code), null, btn(t('retry'), { size: 'sm', style: 'ghost', svg: 'retry', onClick: () => onSearchInput($('#frSearch')) }))];
    if (!SQ.users.length) return [empty(t('fr_none_found'), null)];
    const rows = SQ.users.map((u) => {
      const rel = relFor(u);
      const busy = busyIds.has(u.id);
      const pf = rowAction(t('fr_profile'), { style: 'ghost', onClick: () => openProfile(u) });
      if (rel === 'friend') return personRow(u, null, null, [pf, h('span', { class: 'chip ok', text: t('fr_is_friend') })], true);
      if (rel === 'outgoing') return personRow(u, t('fr_sent'), 'muted', [pf, h('span', { class: 'chip faint', text: t('fr_sent_chip') })], true);
      if (rel === 'incoming') return personRow(u, t('fr_wants'), 'gold', [pf, rowAction(t('fr_accept'), { style: 'green', icon: 'hecho', disabled: busy, onClick: () => doAccept(u) })], true);
      return personRow(u, null, null, [pf, rowAction(t('fr_add'), { style: 'green', disabled: busy, onClick: () => doAdd(u) })], true);
    });
    return [section(t('fr_results'), SQ.users.length, 'gold'), h('div', { class: 'flist' }, rows)];
  }

  function listsView() {
    if (!F.loaded) {
      if (F.error) return [empty(t('fr_load_error'), errText(F.error), btn(t('retry'), { size: 'sm', style: 'ghost', svg: 'retry', onClick: () => { F.error = null; renderFriends(); pollNow(); } }))];
      return [skeleton()];
    }
    const out = [];
    if (F.incoming.length) {
      out.push(section(t('fr_incoming'), F.incoming.length, 'gold', 'sobre'));
      out.push(h('div', { class: 'flist' }, F.incoming.map((u) => personRow(u, t('fr_wants'), 'gold', [
        rowAction(t('fr_accept'), { style: 'green', icon: 'hecho', disabled: busyIds.has(u.id), onClick: () => doAccept(u) }),
        rowAction(t('fr_decline'), { style: 'ghost', icon: 'cerrar', disabled: busyIds.has(u.id), onClick: () => doDecline(u) }),
      ]))));
    }
    const on = F.friends.filter((u) => u.presence), off = F.friends.filter((u) => !u.presence);
    if (on.length) { out.push(section(t('fr_online'), on.length, 'ok')); out.push(h('div', { class: 'flist' }, on.map(friendRow))); }
    if (off.length) { out.push(section(t('fr_offline'), off.length)); out.push(h('div', { class: 'flist' }, off.map(friendRow))); }
    if (F.outgoing.length) {
      out.push(section(t('fr_outgoing'), F.outgoing.length, '', 'sobre'));
      out.push(h('div', { class: 'flist' }, F.outgoing.map((u) => personRow(u, t('fr_sent'), 'muted', [rowAction(t('fr_cancel_req'), { style: 'ghost', disabled: busyIds.has(u.id), onClick: () => doCancel(u) })], true))));
    }
    if (!F.friends.length && !F.incoming.length && !F.outgoing.length) out.push(empty(t('fr_empty_t'), t('fr_empty_p')));
    return out;
  }

  function renderFriends() {
    const body = $('#frBody');
    if (!body) return;
    const chip = $('#frOnline');
    const dr = $('#friends');
    if (dr.searchInput) dr.searchInput.disabled = !O.signedIn;
    if (!O.signedIn) {
      chip.hidden = true;
      body.replaceChildren(empty(t('fr_login_t'), t('fr_login_p'), btn(t('acc_signin'), { style: 'gold', size: 'sm', onClick: () => openLogin('signin') })));
      return;
    }
    const n = F.loaded ? F.friends.filter((u) => u.presence).length : 0;
    chip.hidden = !n;
    chip.textContent = t('fr_online_n', { n });
    const q = SQ.q.trim().replace(/^@/, '');
    const kids = q.length >= 2 ? searchView() : listsView();
    body.classList.toggle('fresh', animateNext);
    animateNext = false;
    body.replaceChildren(...kids);
  }

  // ---- ficha de un jugador: tarjeta con sus cosmeticos (fondo, marco, placa, emblema, titulo y frase), estadisticas y vitrina
  // (dorsos, foil y efectos). Los datos llegan de get_public_profile (servidor 0035); el arte, de renderer/assets/cosmetics.
  function profileCard(p, st) {
    const cos = p.cosmetics || {};
    const bg = cosArt(cos.background);
    const plate = cosArt(cos.nameplate);
    const emb = cosArt(cos.emblem);
    const banner = h('div', { class: 'pcbanner' + (bg ? ' hasbg' : ''), style: bg ? '--bg:url("' + bg + '")' : null });
    const nameEl = h('div', { class: 'pcname' + (plate ? ' plated' : ''), style: plate ? '--plate:url("' + plate + '")' : null },
      h('b', { class: 'outline', text: nameOf(p) }));
    const title = cos.title ? h('div', { class: 'pctitle ' + (SUIT_CLS[((p.items || {})[cos.title] || {}).suit] || ''), text: cosName(p, cos.title) })
      : h('div', { class: 'pctitle none', text: t('pc_no_title') });
    banner.append(
      h('div', { class: 'pcav' }, avatarEl(p, 96, null)),
      h('div', { class: 'pctxt' },
        h('div', { class: 'pcnamerow' }, nameEl, emb ? h('img', { class: 'pcemb', src: emb, alt: cosName(p, cos.emblem), title: cosName(p, cos.emblem) }) : null),
        title,
        cos.phrase ? h('div', { class: 'pcphrase', text: '«' + cosName(p, cos.phrase) + '»' }) : null),
      h('div', { class: 'pcfoot' },
        p.username ? h('span', { class: 'muted', text: '@' + p.username }) : null,
        p.presence ? h('span', { class: 'pfst ' + st.cls, text: st.text }) : null,
        p.isBot ? h('span', { class: 'chip faint', text: t('pc_bot') }) : null));
    // estadisticas publicas
    const s2 = p.stats || {};
    const wins = s2.wins || 0, losses = s2.losses || 0, games = wins + losses;
    const tile = (label, value, cls) => h('div', { class: 'pctile stp' }, h('small', { text: label }), h('b', { class: cls || '', text: String(value) }));
    const stats = h('div', { class: 'pcstats' },
      tile(t('pc_league'), s2.league || '-', LEAGUE_CLS[s2.league] || 'faint'),
      tile(t('pc_rating'), s2.rating !== null && s2.rating !== undefined ? s2.rating : '-'),
      tile(t('pc_rank'), s2.rank ? '#' + s2.rank : '-', s2.rank ? '' : 'faint'),
      tile(t('pc_wl'), wins + ' / ' + losses, 'ok'),
      tile(t('pc_pct'), (games ? Math.round(wins * 100 / games) : 0) + ' %'));
    // vitrina
    const SHOW = [['card_back', 'pc_card_back'], ['poker_back', 'pc_poker_back'], ['foil_style', 'pc_foil'], ['entry_fx', 'pc_entry'], ['win_fx', 'pc_win']];
    const show = h('div', { class: 'pcshow' }, SHOW.map(([k, label]) => {
      const id = cos[k];
      const art = cosArt(id);
      const r = id ? cosRarity(p, id) : 0;
      const pic = art ? h('img', { class: 'pcback', src: art, alt: '' })
        : id ? h('img', { class: 'gi pcico', src: 'assets/icons/' + (k === 'foil_style' ? 'star' : k === 'win_fx' ? 'crown' : k === 'entry_fx' ? 'star' : 'deck') + '.png', alt: '', width: 28, height: 28 })
          : h('span', { class: 'pcnone' });
      return h('div', { class: 'pcslot stp' + (id ? ' r' + r : ' empty') }, h('small', { text: t(label) }), pic,
        h('span', { class: 'pcsn' + (id ? '' : ' faint'), text: id ? cosName(p, id) : t('pc_none') }));
    }));
    return h('div', { class: 'pcwrap' }, banner, stats, show);
  }

  async function openProfile(u, known) {
    const box = h('div', { class: 'panel gold modal profile pcard' });
    const api = openModal(box);
    const paint = (p, loading) => {
      const rel = relFor(p);
      const st = stateOf(p.presence || u.presence);
      const busy = busyIds.has(p.id);
      box.replaceChildren(
        h('button', { type: 'button', class: 'xbtn', title: t('close'), 'aria-label': t('close'), onclick: () => api.close() }, h('img', { class: 'gi', src: 'assets/icons/cerrar.png', alt: '', width: 18, height: 18 })),
        h('h3', { class: 'outline pchead', text: rel === 'self' ? t('pc_mine') : t('pc_title') }),
        profileCard(p, st),
        loading ? h('div', { class: 'lwait' }, h('span', { class: 'spin' })) : (p.createdAt && UI.fmtDate(p.createdAt) ? h('p', { class: 'pfsince', text: t('pf_since', { d: UI.fmtDate(p.createdAt) }) }) : null),
        h('div', { class: 'row lrow' },
          rel === 'friend' ? btn(t('fr_remove'), { size: 'sm', style: 'danger', disabled: busy, onClick: async () => { api.close(); doRemove(p); } }) : null,
          rel === 'none' && O.signedIn && !p.isBot ? btn(t('fr_add'), { size: 'sm', style: 'green', disabled: busy, onClick: async () => { await doAdd(p); api.close(); } }) : null,
          rel === 'incoming' ? btn(t('fr_accept'), { size: 'sm', style: 'green', icon: 'hecho', disabled: busy, onClick: async () => { await doAccept(p); api.close(); } }) : null,
          rel === 'outgoing' ? h('span', { class: 'chip faint', text: t('fr_sent') }) : null,
          rel === 'self' ? h('span', { class: 'pchint muted', text: t('pc_mine_hint') }) : null,
          btn(t('close'), { size: 'sm', style: 'ghost', onClick: () => api.close() })));
    };
    if (known) { paint(Object.assign({}, u, known), false); return; }
    paint(u, true);
    let r;
    try { r = await L.online.friends.profile(u.id); } catch (e) { r = null; }
    if (!box.isConnected) return;
    paint(r && r.ok ? Object.assign({}, u, r.user, { presence: r.user.presence || u.presence, rel: r.user.rel === 'self' ? 'self' : u.rel }) : u, false);
  }

  // ============================================================ estado y eventos del proceso principal
  let welcomeAt = 0;
  function welcome() { if (Date.now() - welcomeAt < 4000) return; welcomeAt = Date.now(); toast(t('acc_signed_in', { n: nameOf(O.user) }), 'ok'); }

  function onState(st) {
    const was = O;
    O = st;
    if (!was.signedIn && O.signedIn) { summaryShown = false; schedulePoll(); pollNow(); }
    if (was.signedIn && !O.signedIn) {
      clearTimeout(pollTimer); pollTimer = null;
      F = { loaded: false, error: null, friends: [], incoming: [], outgoing: [], me: null, sig: '' };
      SQ = { q: '', status: 'idle', users: [], seq: SQ.seq + 1, timer: null, code: null };
      expanded = null; avCache.clear(); accOpen = false;
      const dr = $('#friends'); if (dr && dr.searchInput) dr.searchInput.value = '';
      closeFriends(true);
      renderAcc();
      UI.onModalChange();
    }
    if (was.needsUsername && !O.needsUsername && O.signedIn) { schedulePoll(); pollNow(); }
    renderSlot();
    if (accOpen) renderAcc();
    if (frOpen) renderFriends();
    if (login) {
      if (O.signedIn && !O.needsUsername && !O.needsPassword) { welcome(); closeLogin(); }
      else renderLogin();
    }
  }
  function onEvent(ev) {
    if (!ev) return;
    if (ev.type === 'flow-error') {
      if (login) { login.error = errText(ev.code); login.busy = null; renderLogin(); } else toast(errText(ev.code), 'err');
    } else if (ev.type === 'session-expired') {
      toast(t('acc_expired'), 'err');
    } else if (ev.type === 'signed-in') {
      if (O.needsUsername || O.needsPassword) openLogin();
      else welcome();
    }
  }

  function onKey(e) {
    if (e.key !== 'Escape' || UI.modalOpen !== 0) return;
    if (accOpen) { toggleAcc(false); e.stopPropagation(); }
    else if (frOpen) { closeFriends(); e.stopPropagation(); }
  }

  function wire() {
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', (e) => {
      if (accOpen && !e.target.closest('#accpop') && !e.target.closest('#accBtn')) toggleAcc(false);
    });
    $('#frback').addEventListener('mousedown', () => closeFriends());
  }

  async function init(launcherApi, h2) {
    L = launcherApi;
    if (!L || !L.online) return;
    hooks = Object.assign(hooks, h2 || {});
    buildDrawer();
    wire();
    L.online.onState(onState);
    L.online.onEvent(onEvent);
    try { O = await L.online.state(); } catch (e) { return; }
    renderSlot();
    renderFriends();
    if (O.signedIn) { schedulePoll(); pollNow(); }
  }

  // Cambio de idioma: se repinta todo lo que tiene texto.
  function relabel() {
    if (!L || !L.online) return;
    buildDrawer();
    renderSlot();
    renderAcc();
    renderFriends();
    if (login) renderLogin();
  }
  const blocksEditor = () => frOpen || accOpen;
  function closePanels() { const was = accOpen || frOpen; if (accOpen) toggleAcc(false); if (frOpen) closeFriends(); return was; }

  window.Online = { init, relabel, blocksEditor, closePanels, requireSession, openProfile, _state: () => ({ O, F }) };
})();
