'use strict';
// Logica de la ventana del launcher: biblioteca de juegos, paginas de juego, mods, ajustes, descargas y avisos.
(function () {
  const L = window.launcher;
  const UI = window.UI;
  const { h, btn, svgIcon, toast, openModal, confirmDialog, fmtMB, fmtSpeed, fmtDur, fmtDate, cmpVer, rgb } = UI;
  const t = (k, v) => window.I18N.t(k, v);
  const $ = (s) => document.querySelector(s);
  const loc = (o) => (o && (o[window.I18N.lang] || o.es)) || '';
  const SUBS = ['play', 'news', 'mods', 'design', 'settings'];
  // Launcher de Android (android/web/backend.js): misma interfaz, sin carpetas ni mods instalables desde aqui
  const IS_ANDROID = document.documentElement.classList.contains('android');

  // ------------------------------------------------------------ estado
  let S = null;                         // estado que da el proceso principal
  let view = { page: 'home', gameId: null, sub: 'play' };
  const rel = {};                       // id -> { status: loading|ok|error, releases, latest, code, at, checkedAt }
  const relBusy = {};                   // id -> promesa de la comprobacion en curso de ese juego
  const REL_STALE_MS = 150 * 1000;      // al enfocar la ventana o abrir la ficha, si la ultima comprobacion es mas vieja se repite
  let queue = [];                       // trabajos de la cola de descargas
  let upd = { mode: 'off', phase: 'idle' };
  let updDismissed = null;              // version del aviso manual que el usuario cerro
  const modsSt = {};                    // id -> { list, loaded }
  const verifyBusy = {}, verifyRes = {};
  const starting = {}, cancelling = {};
  const relOpen = {};                   // "id:tag" -> true (notas desplegadas)
  let dlOpen = false;
  let designStatus = '';
  let pollTimer = null;
  let resizeObs = null;
  let animNext = false;                 // la proxima pintura del juego anima su entrada (al cambiar de pagina o pestana)
  const T0 = performance.now();
  // fase del balanceo del logo: no se reinicia al repintar
  const phaseVars = (el) => { const t = performance.now() - T0; el.style.setProperty('--bob', '-' + Math.round(t % 4800) + 'ms'); el.style.setProperty('--glow', '-' + Math.round(t % 3100) + 'ms'); };

  const def = (id) => (S ? S.games.find((g) => g.id === id) || null : null);
  // Vesperal Online es un juego mas de la biblioteca: se instala, se actualiza y tiene su version aparte del juego normal.
  const isOnlineGame = (d) => !!d && d.presence === 'online';
  const curGame = () => (view.page === 'game' ? def(view.gameId) : null);

  async function refreshState() {
    try { S = await L.getState(); } catch (e) { return; /* ventana cerrandose */ }
    queue = S.queue || queue;
    upd = S.updater || upd;
    if (S.games.some((g) => g.state.running) && !pollTimer) {
      pollTimer = setInterval(async () => {
        const before = S.games.map((g) => g.state.running).join();
        await refreshState();
        if (!S.games.some((g) => g.state.running)) { clearInterval(pollTimer); pollTimer = null; }
        if (S.games.map((g) => g.state.running).join() !== before) renderAll(); // no se repinta si no ha cambiado nada
      }, 3000);
    }
  }

  function errText(code) {
    const k = 'e_' + code;
    const a = t(k);
    if (a !== k) return a;
    const b = t(String(code));
    return b !== String(code) ? b : t('e_unknown');
  }

  // ------------------------------------------------------------ informacion derivada de un juego
  const activeJob = (id) => queue.find((j) => j.gameId === id && (j.status === 'queued' || j.status === 'active')) || null;
  const lastJob = (id) => queue.filter((j) => j.gameId === id).slice(-1)[0] || null;

  function info(d) {
    const b = d;
    const s = b.state;
    const r = rel[b.id];
    const latest = r && r.latest ? r.latest : null;
    const latestV = latest ? latest.version : null;
    const has = !!s.source;
    const managed = s.source === 'managed';
    const newer = !!(has && latestV && s.version && cmpVer(latestV, s.version) > 0);
    // gestionado por el launcher: actualiza en su sitio; instalado aparte: ofrece instalar la versión nueva
    const canUpdate = !!(latestV && (managed ? (!s.version || newer) : newer));
    const job = activeJob(b.id);
    return { b, s, r, latest, latestV, has, managed, newer, canUpdate, job, busy: !!job, fail: !job && lastJob(b.id) && lastJob(b.id).status === 'error' ? lastJob(b.id) : null };
  }

  // ------------------------------------------------------------ acciones
  async function enqueue(d) {
    const r = await L.queue.add(d.id);
    if (!r || !r.ok) toast(errText(r ? r.code : 'unknown'), 'err');
    else { await refreshState(); renderAll(); }
  }

  async function doPlay(d) {
    // Vesperal Online necesita la cuenta: sin sesion se abre antes la ventana de Entrar / Crear cuenta y, si se entra, se lanza
    if (!IS_ANDROID && isOnlineGame(d) && window.Online && window.Online.requireSession && !(await window.Online.requireSession())) return;
    starting[d.id] = true;
    renderPage();
    const r = await L.game.play(d.id);
    starting[d.id] = false;
    if (r && r.ok) toast(t('game_started', { n: d.name }), 'info'); else toast(errText(r ? r.code : 'unknown'), 'err');
    await refreshState();
    setTimeout(async () => { await refreshState(); renderAll(); }, 1500);
    renderAll();
  }

  // Boton principal de un juego: INSTALAR / ACTUALIZAR / JUGAR segun el estado.
  function primary(d) {
    const i = info(d);
    if (d.status !== 'available') return { label: t('soon_btn'), disabled: true, fs: 22 };
    if (i.busy) return { label: i.job.status === 'queued' ? t('queued_btn') : t('installing_btn'), disabled: true };
    if (!i.has && !i.s.supported) return { label: t('unsupported'), disabled: true, fs: 17 };
    if (!i.has) return { label: t('install_game'), pulse: true, fs: 26, onClick: () => enqueue(d) };
    if (i.s.running) return { label: t('playing'), disabled: true };
    if (starting[d.id]) return { label: t('starting'), disabled: true };
    if (i.canUpdate) return { label: t('update_btn'), style: 'green', pulse: true, fs: 26, onClick: () => enqueue(d) };
    return { label: playLabel(d), pulse: true, onClick: () => doPlay(d) };
  }
  const playLabel = (d) => (isOnlineGame(d) ? t('play_online') : t('play'));

  // ------------------------------------------------------------ navegacion
  function go(page, gameId, sub) {
    view = { page, gameId: page === 'game' ? gameId : null, sub: page === 'game' ? (sub || 'play') : 'play' };
    animNext = true;
    if (page === 'game') {
      L.setPref('lastGame', gameId);
      const d = def(gameId);
      if (d && d.mods && !modsSt[gameId]) loadMods(gameId);
      refreshIfStale(gameId);
    }
    dlOpen = false;
    renderAll(true);
  }
  function goSub(sub) {
    const d = curGame();
    if (!d || !visibleSubs(d).includes(sub)) return;
    view.sub = sub;
    animNext = true;
    if (sub === 'mods') loadMods(d.id);
    renderPage();
    renderSide();
    applyScene();
    requestAnimationFrame(syncEditor);
  }
  function visibleSubs(d) {
    if (d.status !== 'available') return [];
    return SUBS.filter((s) => (s === 'mods' ? d.mods && !IS_ANDROID : s === 'design' ? d.editor && d.mods : true));
  }

  function applyScene() {
    if (!window.Backdrop) return;
    const d = curGame();
    if (!d) { window.Backdrop.setScene('hub'); return; }
    if (d.colors.palette && window.Backdrop.setPalette) window.Backdrop.setPalette(d.colors.palette);
    else window.Backdrop.setScene(d.colors.scenes[view.sub] || 'hub');
  }

  // ------------------------------------------------------------ barra lateral
  function badgeOf(d) {
    const i = info(d);
    if (d.status !== 'available') return { text: t('soon'), kind: 'faint' };
    if (i.job) {
      const j = i.job;
      if (j.status === 'queued') return { text: t('queued'), kind: 'gold' };
      return { text: j.phase === 'download' && j.total > 0 ? Math.round(100 * j.received / j.total) + '%' : t('installing_short'), kind: 'gold' };
    }
    if (i.canUpdate && i.has) return { text: t('badge_update'), kind: 'warn' };
    if (i.has) return { text: i.s.version ? 'v' + i.s.version : t('installed'), kind: 'ok' };
    return { text: t('not_installed'), kind: 'faint' };
  }

  function renderSide() {
    if (!S) return;
    const item = (opts) => h('button', {
      type: 'button', class: 'gitem' + (opts.sel ? ' sel' : '') + (opts.soon ? ' soon' : ''), title: opts.title || null,
      'aria-current': opts.sel ? 'page' : null, 'data-gid': opts.gid || null, style: opts.accent ? '--ac:' + opts.accent : null, onclick: opts.onClick,
    }, opts.icon, h('span', { class: 'gtxt' }, h('b', { text: opts.name }), opts.sub ? h('small', { class: 'gsub ' + (opts.kind || ''), text: opts.sub }) : null));

    const games = S.games.map((d) => {
      const b = badgeOf(d);
      return item({
        gid: d.id, sel: view.page === 'game' && view.gameId === d.id, soon: d.status !== 'available', accent: rgb(d.colors.accent),
        icon: h('span', { class: 'gicon' }, d.art.icon ? h('img', { src: d.art.icon, alt: '' }) : h('span', { text: d.name.slice(0, 1) })),
        name: d.name, sub: b.text, kind: b.kind, title: d.name, onClick: () => go('game', d.id),
      });
    });
    $('#side').replaceChildren(
      item({ sel: view.page === 'home', icon: h('span', { class: 'gicon sm' }, h('img', { class: 'pix', src: 'assets/icons/crown.png', alt: '' })), name: t('nav_home'), onClick: () => go('home') }),
      h('div', { class: 'cap sidecap', text: t('nav_games') }),
      h('div', { class: 'glist' }, games),
      h('div', { class: 'grow' }),
      item({ sel: view.page === 'artists', icon: h('span', { class: 'gicon sm' }, h('img', { class: 'pix', src: 'assets/icons/star.png', alt: '' })), name: t('nav_artists'), onClick: () => go('artists') }),
      item({ sel: view.page === 'settings', icon: h('span', { class: 'gicon sm' }, svgIcon('sliders', 20)), name: t('nav_settings'), onClick: () => go('settings') }),
      h('div', { class: 'sidever', text: 'Launcher v' + S.launcherVersion }));
  }

  // ------------------------------------------------------------ barra de titulo, descargas y avisos
  function renderTools() {
    const active = queue.filter((j) => j.status === 'active' || j.status === 'queued');
    const a = queue.find((j) => j.status === 'active');
    const pct = a && a.phase === 'download' && a.total > 0 ? Math.round(100 * a.received / a.total) : null;
    const b = h('button', { type: 'button', class: 'tbtn' + (active.length ? ' busy' : '') + (dlOpen ? ' on' : ''), id: 'dlBtn', title: t('dl_title') + ' (Ctrl+J)', 'aria-label': t('dl_title'), onclick: () => toggleDownloads() },
      svgIcon('download', 18),
      active.length ? h('span', { class: 'tbadge', text: pct !== null ? pct + '%' : String(active.length) }) : null);
    $('#dlSlot').replaceChildren(b);
  }

  function renderUpdBar() {
    const bar = $('#updbar');
    let content = null;
    const u = upd;
    if (u.phase === 'ready') {
      content = [
        h('span', { class: 'utxt' }, h('b', { text: t('upd_ready', { v: u.version }) }), ' ', t(IS_ANDROID ? 'upd_ready2_a' : 'upd_ready2'), IS_ANDROID && u.error === 'perm' ? ' ' + t('e_perm') : null),
        btn(t(IS_ANDROID ? 'upd_install' : 'upd_restart'), { style: 'green', size: 'xs', onClick: restartToUpdate })];
    } else if (u.phase === 'downloading') {
      content = [
        h('span', { class: 'utxt' }, t('upd_downloading', { v: u.version || '', p: u.percent || 0 })),
        h('div', { class: 'bar mini' + (u.percent ? '' : ' ind'), style: '--p:' + ((u.percent || 0) / 100) }, h('i'))];
    } else if (u.phase === 'manual' && updDismissed !== u.version) {
      content = [
        h('span', { class: 'utxt' }, h('b', { text: t('upd_manual', { v: u.version }) }), ' ', t(whyKey(u))),
        btn(t('upd_download'), { style: 'green', size: 'xs', onClick: () => L.updater.openDownload() }),
        btn('', { style: 'ghost', size: 'xs', icon: 'x', title: t('close'), onClick: () => { updDismissed = u.version; renderUpdBar(); requestAnimationFrame(syncEditor); } })];
    }
    bar.hidden = !content;
    bar.classList.toggle('on', !!content);
    bar.replaceChildren(...(content || []));
    requestAnimationFrame(syncEditor);
  }

  const whyKey = (u) => (u.reason === 'android' ? 'upd_why_android' : u.reason === 'portable' ? 'upd_why_portable' : u.reason === 'mac-unsigned' ? 'upd_why_mac' : 'upd_why_other');

  async function restartToUpdate() {
    if (queue.some((j) => j.status === 'active' || j.status === 'queued')) {
      if (!(await confirmDialog(t('upd_busy_t'), t('upd_busy_p'), t('upd_restart'), false))) return;
    }
    const ok = await L.updater.install();
    if (!ok) toast(t('upd_fail'), 'err');
  }

  function toggleDownloads(force) {
    dlOpen = typeof force === 'boolean' ? force : !dlOpen;
    if (dlOpen && window.Online) window.Online.closePanels(); // el panel de amigos y el menu de cuenta ocupan el mismo sitio
    renderTools();
    renderDownloads();
    syncEditor();
  }

  function jobRow(j) {
    const d = def(j.gameId);
    const live = j.status === 'active' || j.status === 'queued';
    const pctKnown = j.phase === 'download' && j.total > 0;
    const row = h('div', { class: 'jrow ' + j.status, 'data-job': j.id },
      h('span', { class: 'gicon sm' }, d && d.art.icon ? h('img', { src: d.art.icon, alt: '' }) : null),
      h('div', { class: 'jbody' },
        h('div', { class: 'jtop' }, h('b', { text: d ? d.name : j.gameId }), h('span', { class: 'jst', text: jobStatusText(j) })),
        live ? h('div', { class: 'bar mini' + (pctKnown ? '' : ' ind'), style: '--p:' + (pctKnown ? Math.min(1, j.received / j.total) : 0) }, h('i')) : null,
        live ? h('div', { class: 'jmeta', text: jobMeta(j) }) : null,
        j.status === 'error' ? h('div', { class: 'jerr', text: errText(j.code) }) : null),
      h('div', { class: 'jact' },
        live ? btn(t('cancel'), { size: 'xs', style: 'ghost', disabled: !!cancelling[j.id], onClick: () => { cancelling[j.id] = true; L.queue.cancel(j.id); renderDownloads(); } }) : null,
        (j.status === 'error' || j.status === 'cancelled') ? btn(t('retry'), { size: 'xs', style: 'ghost', svg: 'retry', onClick: () => L.queue.retry(j.id) }) : null));
    return row;
  }

  function renderDownloads() {
    const pop = $('#dlpop');
    pop.hidden = !dlOpen;
    if (!dlOpen) { pop.replaceChildren(); return; }
    const finished = queue.some((j) => j.status !== 'active' && j.status !== 'queued');
    pop.replaceChildren(h('div', { class: 'panel gold sm flat dlpanel' },
      h('div', { class: 'dlhead' }, h('h3', { class: 'outline', text: t('dl_title') }), h('div', { class: 'grow' }),
        finished ? btn(t('dl_clear'), { size: 'xs', style: 'ghost', onClick: () => L.queue.clear() }) : null),
      queue.length ? h('div', { class: 'jlist' }, queue.slice().reverse().map(jobRow)) : h('div', { class: 'jempty' }, h('p', { class: 'muted', text: t('dl_empty') }), h('p', { class: 'faint', text: t('dl_empty2') }))));
  }

  function jobStatusText(j) {
    if (j.status === 'queued') return t('queued');
    if (j.status === 'done') return t('dl_done') + (j.version ? ' v' + j.version : '');
    if (j.status === 'error') return t('dl_failed');
    if (j.status === 'cancelled') return t('e_cancelled');
    if (cancelling[j.id]) return t('cancelling');
    return phaseLabel(j);
  }
  function phaseLabel(j) {
    switch (j.phase) {
      case 'check': return t('ph_check');
      case 'download': return t('ph_download');
      case 'extract': return t('ph_extract');
      case 'install': return t('ph_install');
      case 'verify': return t('ph_verify');
      default: return '...';
    }
  }
  function jobMeta(j) {
    if (j.phase !== 'download') return '';
    const parts = [];
    if (j.total > 0) parts.push(fmtMB(j.received) + ' / ' + fmtMB(j.total));
    else parts.push(fmtMB(j.received));
    if (j.speed > 0) parts.push(fmtSpeed(j.speed));
    if (j.eta !== null && j.eta !== undefined) parts.push(t('eta', { t: fmtDur(j.eta) }));
    return parts.join('  |  ');
  }

  // Actualiza barras y textos de progreso sin repintar la pagina.
  function updateProgressUI() {
    for (const el of document.querySelectorAll('[data-prog]')) {
      const j = queue.find((x) => x.id === el.getAttribute('data-prog'));
      if (!j) continue;
      const known = j.phase === 'download' && j.total > 0;
      const bar = el.querySelector('.bar');
      if (bar) { bar.classList.toggle('ind', !known); bar.style.setProperty('--p', String(known ? Math.min(1, j.received / j.total) : 0)); }
      const lab = el.querySelector('.plabel'); if (lab) lab.textContent = jobStatusText(j);
      const pct = el.querySelector('.ppct'); if (pct) pct.textContent = known ? Math.round(100 * j.received / j.total) + '%' : '';
      const meta = el.querySelector('.pmeta'); if (meta) meta.textContent = jobMeta(j);
    }
    for (const el of document.querySelectorAll('.jrow[data-job]')) {
      const j = queue.find((x) => x.id === el.getAttribute('data-job'));
      if (!j) continue;
      const known = j.phase === 'download' && j.total > 0;
      const bar = el.querySelector('.bar');
      if (bar) { bar.classList.toggle('ind', !known); bar.style.setProperty('--p', String(known ? Math.min(1, j.received / j.total) : 0)); }
      const st = el.querySelector('.jst'); if (st) st.textContent = jobStatusText(j);
      const meta = el.querySelector('.jmeta'); if (meta) meta.textContent = jobMeta(j);
    }
    for (const d of S ? S.games : []) {
      const el = document.querySelector('.gitem[data-gid="' + d.id + '"] .gsub');
      if (el) { const b = badgeOf(d); el.textContent = b.text; el.className = 'gsub ' + b.kind; }
    }
    renderTools();
  }

  function onQueueUpdate(snap) {
    const sig = (q) => q.map((j) => j.id + ':' + j.status + ':' + (j.phase || '')).join('|');
    const prev = queue;
    const structural = sig(prev) !== sig(snap);
    queue = snap;
    if (!structural) { updateProgressUI(); return; }
    // avisos al terminar un trabajo
    for (const j of snap) {
      const before = prev.find((p) => p.id === j.id);
      if (before && before.status !== j.status) {
        const d = def(j.gameId);
        if (j.status === 'done') toast(t('installed_game_ok', { n: d ? d.name : '', v: j.version || '' }), 'ok');
        else if (j.status === 'error') toast((d ? d.name + ': ' : '') + errText(j.code), 'err');
        delete cancelling[j.id];
      }
    }
    const finishedNow = snap.some((j) => { const b = prev.find((p) => p.id === j.id); return b && b.status !== j.status && j.status !== 'active'; });
    (finishedNow ? refreshState() : Promise.resolve()).then(() => { renderAll(); });
  }

  // ------------------------------------------------------------ novedades (releases)
  // Comprueba las versiones de UN juego. Cada juego va por separado: un error en uno no toca a los demas.
  // force: ignora la cache del proceso principal. quiet: en segundo plano, sin pasar a "Buscando...".
  function loadReleases(id, force, quiet) {
    const d = def(id);
    if (!d || !d.repo) return Promise.resolve();
    id = d.id;
    const prev = relBusy[id];
    if (prev) {
      // ya hay una en marcha: si se pide forzar y la que corre no lo era, se repite al acabar
      if (!force || prev.force) { if (!quiet && rel[id] && rel[id].status !== 'loading') { rel[id].status = 'loading'; renderPage(); } return prev; }
      return prev.then(() => loadReleases(id, true, quiet));
    }
    const p = runLoadReleases(d, !!force, !!quiet).catch(() => { /* runLoadReleases ya deja el estado de error */ }).finally(() => { if (relBusy[id] === p) delete relBusy[id]; });
    p.force = !!force;
    relBusy[id] = p;
    return p;
  }
  async function runLoadReleases(d, force, quiet) {
    const id = d.id;
    try {
      if (!rel[id]) {
        let c = null;
        try { c = await L.releasesCached(id); } catch (e) { c = null; }
        rel[id] = c && c.ok ? { status: 'loading', releases: c.releases, latest: c.latest, at: c.at, checkedAt: 0 } : { status: 'loading', releases: [], latest: null, at: 0, checkedAt: 0 };
        renderAll();
      } else if (!quiet) { rel[id].status = 'loading'; renderPage(); }
      let r;
      try { r = await L.releases(id, force); } catch (e) { r = null; }
      if (!r) r = { ok: false, code: 'network' };
      const now = Date.now();
      if (r.ok) { rel[id] = { status: 'ok', releases: r.releases, latest: r.latest, at: r.at, checkedAt: r.cached ? (rel[id].checkedAt || r.at) : now }; autoBetaUpdate(id); }
      else {
        const o = rel[id] || {};
        // si falla se conserva lo ultimo que se sabia (de la cache) para no perder el boton de actualizar
        rel[id] = { status: 'error', code: r.code, releases: r.cached ? r.cached.releases : (o.releases || []), latest: r.cached ? r.cached.latest : (o.latest || null), at: r.cached ? r.cached.at : (o.at || 0), checkedAt: now };
      }
    } catch (e) {
      const o = rel[id] || {};
      rel[id] = { status: 'error', code: 'unknown', releases: o.releases || [], latest: o.latest || null, at: o.at || 0, checkedAt: Date.now() };
    }
    renderAll();
  }
  // Canal Beta (Ajustes > Canal de actualizaciones): en cuanto sale una version mas nueva (beta o estable) de un juego que
  // instalo el launcher, se descarga sola, sin pulsar Actualizar. Una vez por version (si falla, queda el boton de siempre).
  // En el canal Estable no cambia nada: las betas (prereleases) ni se ven.
  const autoTried = {};
  function autoBetaUpdate(id) {
    try {
      if (IS_ANDROID || !S || !S.prefs || S.prefs.channel !== 'beta') return;
      const g = def(id);
      if (!g || !g.state) return;
      const i = info(g);
      if (!i.managed || !i.newer || i.busy || !i.latestV || autoTried[id] === i.latestV) return;
      autoTried[id] = i.latestV;
      toast(t('beta_auto', { n: g.name, v: i.latestV }), 'info');
      enqueue(g);
    } catch (e) { /* no esencial: queda el boton de actualizar */ }
  }
  // Comprobacion al arrancar: cada juego por su cuenta (allSettled: uno que falle no para a los otros).
  function reloadAllReleases(force) {
    if (!S) return Promise.resolve();
    return Promise.allSettled(S.games.filter((d) => d.repo && d.status === 'available').map((d) => loadReleases(d.id, force)));
  }
  // Repite en segundo plano la comprobacion de un juego si la ultima tiene mas de unos minutos.
  function refreshIfStale(id) {
    const d = def(id);
    if (!d || !d.repo || d.status !== 'available' || relBusy[d.id]) return;
    const r = rel[d.id];
    const last = r ? Math.max(r.checkedAt || 0, r.at || 0) : 0;
    if (Date.now() - last > REL_STALE_MS) loadReleases(d.id, true, !!(r && (r.latest || r.status === 'ok')));
  }
  function refreshStaleOnFocus() {
    if (!S) return;
    const d = curGame();
    if (d) refreshIfStale(d.id);
    else for (const g of S.games) refreshIfStale(g.id);
  }
  const fmtTime = (ts) => new Date(ts).toLocaleTimeString(window.I18N.lang === 'en' ? 'en-GB' : 'es-ES', { hour: '2-digit', minute: '2-digit' });

  // Bloque "Actualizaciones" de la ficha de un juego: estado de la comprobacion y boton para buscar solo este juego.
  function updCheckBlock(d) {
    const i = info(d);
    const r = i.r;
    const loading = !r || r.status === 'loading';
    let line, kind = '', action = null;
    if (loading) { line = t('gu_checking'); kind = 'busy'; }
    else if (r.status === 'error' && !i.latestV) { line = t('gu_error', { e: errText(r.code || 'network') }); kind = 'red'; }
    else if (i.has && i.canUpdate) {
      line = t('gu_new', { v: 'v' + i.latestV });
      kind = 'warn';
      if (!i.busy && !i.s.running) action = btn(t('update_btn'), { size: 'xs', style: 'green', onClick: () => enqueue(d) });
    } else if (i.has && i.s.version && i.latestV) { line = t('gu_latest', { v: 'v' + i.s.version }); kind = 'ok'; }
    else if (i.latestV) line = t('gu_available', { v: 'v' + i.latestV });
    else { line = t('gu_error', { e: errText((r && r.code) || 'network') }); kind = 'red'; }
    // si fallo pero habia datos guardados, se avisa debajo
    const stale = r && r.status === 'error' && i.latestV ? h('div', { class: 'hint red', text: t('gu_error', { e: errText(r.code || 'network') }) }) : null;
    const last = r && (r.checkedAt || r.at) ? t('gu_last', { d: fmtTime(r.checkedAt || r.at) }) : t('gu_never');
    const failed = r && r.status === 'error';
    return h('div', { class: 'updcheck' },
      h('div', { class: 'cap', text: t('gu_title') }),
      h('div', { class: 'uc-line ' + kind, role: 'status', 'aria-live': 'polite' }, loading ? h('i', { class: 'uc-spin', 'aria-hidden': 'true' }) : null, h('span', { text: line })),
      stale,
      h('div', { class: 'uc-meta', text: last }),
      h('div', { class: 'row uc-actions' },
        btn(failed ? t('retry') : t('gu_check'), { size: 'xs', style: 'ghost', svg: 'retry', disabled: loading, onClick: () => loadReleases(d.id, true) }),
        action));
  }

  // ------------------------------------------------------------ bloques comunes
  function newsBody(r, opts) {
    const onLink = (u) => L.openExternal(u);
    if (r && r.latest) return r.latest.body && r.latest.body.trim() ? window.renderMarkdown(r.latest.body, onLink) : h('p', { class: 'muted', text: t('news_empty') });
    if (r && r.status === 'loading') return h('div', { class: 'skel' }, h('i'), h('i'), h('i'));
    return emptyState(t('news_error_t'), t(r && r.code === 'norelease' ? 'e_norelease' : 'news_error'), btn(t('retry'), { size: 'sm', style: 'ghost', svg: 'retry', onClick: () => loadReleases(opts.id, true) }));
  }

  function emptyState(title, text, action) {
    return h('div', { class: 'estate' }, h('h3', { class: 'outline', text: title }), h('p', { text: text }), action || null);
  }

  function chip(text, kind) { return h('span', { class: 'chip ' + (kind || ''), text: text }); }

  function statusChip(i) {
    if (i.has && i.s.version && i.latestV) return i.newer ? chip(t('update_available'), 'warn') : chip(t('up_to_date'), 'ok');
    return null;
  }

  function progressBlock(j) {
    const known = j.phase === 'download' && j.total > 0;
    return h('div', { class: 'prog', 'data-prog': j.id },
      h('div', { class: 'bar' + (known ? '' : ' ind'), style: '--p:' + (known ? Math.min(1, j.received / j.total) : 0) }, h('i')),
      h('div', { class: 'prog-text' }, h('span', { class: 'plabel', text: jobStatusText(j) }), h('span', { class: 'ppct', text: known ? Math.round(100 * j.received / j.total) + '%' : '' })),
      h('div', { class: 'pmeta', text: jobMeta(j) }));
  }

  // ------------------------------------------------------------ pagina de inicio
  function renderHome() {
    const order = S.games.slice().sort((a, b) => (b.id === S.prefs.lastGame ? 1 : 0) - (a.id === S.prefs.lastGame ? 1 : 0));
    const cards = order.map((d) => {
      const i = info(d);
      const b = badgeOf(d);
      const p = primary(d);
      const card = h('div', { class: 'panel sm gcard' + (d.status !== 'available' ? ' soon' : '') },
        h('div', { class: 'gc-top', onclick: () => go('game', d.id), role: 'button', tabindex: '0', onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go('game', d.id); } } },
          h('span', { class: 'gicon' }, d.art.icon ? h('img', { src: d.art.icon, alt: '' }) : null),
          h('div', { class: 'gc-txt' }, h('b', { class: 'outline', style: '--o:1px', text: d.name }), h('small', { text: loc(d.subtitle) }))),
        h('div', { class: 'gc-bot' },
          h('span', { class: 'chip ' + (b.kind === 'ok' ? 'ok' : b.kind === 'warn' || b.kind === 'gold' ? 'warn' : ''), text: b.text }),
          d.status === 'available' ? btn(p.label, { size: 'sm', style: p.style === 'green' ? 'green' : 'accent', disabled: p.disabled, fs: 14, w: 150, onClick: p.onClick || (() => go('game', d.id)) })
            : btn(t('soon_btn'), { size: 'sm', style: 'ghost', disabled: true, fs: 14, w: 150 })));
      setGameVars(card, d);
      return card;
    });

    // novedades: ultima release de cada juego con repositorio, de la mas nueva a la mas antigua
    const feed = S.games.filter((d) => d.repo).map((d) => ({ d, r: rel[d.id] })).filter((x) => x.r && x.r.latest);
    feed.sort((a, b) => String(b.r.latest.published || '').localeCompare(String(a.r.latest.published || '')));
    const loading = S.games.some((d) => d.repo && (!rel[d.id] || (rel[d.id].status === 'loading' && !rel[d.id].latest)));
    const failed = !feed.length && !loading;
    const news = feed.map(({ d, r }) => h('div', { class: 'panel sm newsitem', style: '--ac:' + rgb(d.colors.accent) },
      h('div', { class: 'ni-head' },
        h('span', { class: 'gicon sm' }, d.art.icon ? h('img', { src: d.art.icon, alt: '' }) : null),
        h('div', { class: 'ni-t' }, h('b', { text: d.name + '  v' + r.latest.version }), h('small', { text: fmtDate(r.latest.published) })),
        btn(t('see_more'), { size: 'xs', style: 'ghost', onClick: () => go('game', d.id, 'news') })),
      h('div', { class: 'ni-body' }, newsBody(r, { id: d.id }))));

    const homeHero = h('div', { class: 'hero-home' },
        h('div', { class: 'hh-logo' }, h('img', { src: 'assets/logo.webp', alt: 'Vesperial' })),
        h('div', { class: 'hh-txt' }, h('h1', { class: 'outline', text: t('home_title') }), h('p', { text: t('home_sub') })));
    phaseVars(homeHero);
    $('#page-home').replaceChildren(
      homeHero,
      h('div', { class: 'cap', text: t('your_games') }),
      h('div', { class: 'gcards' }, cards),
      h('div', { class: 'cap', style: 'margin-top:6px', text: t('news') }),
      h('div', { class: 'newsfeed' },
        news,
        loading && !feed.length ? h('div', { class: 'panel sm' }, h('div', { class: 'skel' }, h('i'), h('i'), h('i'))) : null,
        failed ? h('div', { class: 'panel gold' }, emptyState(t('news_error_t'), t('news_error'), btn(t('retry'), { size: 'sm', style: 'ghost', svg: 'retry', onClick: () => reloadAllReleases(true) }))) : null));
  }

  // ------------------------------------------------------------ pagina de un juego
  function setGameVars(el, d) {
    const b = d.colors.button.map(rgb);
    el.style.setProperty('--ac', rgb(d.colors.accent));
    el.style.setProperty('--abase', b[0]); el.style.setProperty('--alight', b[1]); el.style.setProperty('--adark', b[2]);
  }

  // Fondo animado propio de cada juego en su cabecera (un lienzo por juego que se reutiliza al repintar)
  const heroSwirls = {};
  function heroSwirl(d) {
    let e = heroSwirls[d.id];
    if (!e) {
      const c = h('canvas', { class: 'hero-swirl', 'aria-hidden': 'true' });
      const sw = window.createSwirl ? window.createSwirl(c, { palette: d.colors.palette, snap: true }) : null;
      if (sw && !d.colors.palette) sw.setScene((d.colors.scenes && d.colors.scenes.play) || 'hub');
      e = heroSwirls[d.id] = { c, sw };
    }
    return e.sw ? e.c : null;
  }

  function heroEl(d) {
    const i = info(d);
    const compact = view.sub !== 'play';
    const p = primary(d);
    const mainBtn = btn(p.label, { style: p.style || 'accent', size: 'lg', disp: true, pulse: p.pulse, fs: p.fs, disabled: p.disabled, onClick: p.onClick, title: d.status === 'available' && !p.disabled ? 'Ctrl+Enter' : null });

    // zona izquierda de la barra: estado o progreso
    let left;
    if (d.status !== 'available') left = h('div', { class: 'hb-left' }, h('b', { class: 'accent hb-title', text: d.name }), h('span', { class: 'hb-line', text: loc(d.subtitle) }));
    else if (i.job) left = h('div', { class: 'hb-left' }, progressBlock(i.job), btn(t('cancel'), { size: 'xs', style: 'ghost', disabled: !!cancelling[i.job.id], onClick: () => { cancelling[i.job.id] = true; L.queue.cancel(i.job.id); updateProgressUI(); } }));
    else if (i.fail) left = h('div', { class: 'hb-left' }, h('div', { class: 'hb-err' }, h('b', { text: t('dl_failed') }), h('span', { text: errText(i.fail.code) })), btn(t('retry'), { size: 'xs', style: 'ghost', svg: 'retry', onClick: () => L.queue.retry(i.fail.id) }));
    else {
      const instV = i.s.version ? 'v' + i.s.version : i.has ? t('unknown_version') : t('not_installed');
      left = h('div', { class: 'hb-left' },
        h('div', { class: 'hb-ver' }, i.has ? h('span', { class: 'k', text: t('installed_version') }) : null, h('b', { class: 'accent', text: instV }), statusChip(i)),
        i.latestV ? h('div', { class: 'hb-line', text: t('latest_version') + ': v' + i.latestV }) : (rel[i.b.id] && rel[i.b.id].status === 'loading' ? h('div', { class: 'hb-line', text: t('checking') }) : h('div', { class: 'hb-line' }, h('span', { class: 'red', text: t('offline') + '  ' }), btn(t('retry'), { size: 'xs', style: 'ghost', onClick: () => loadReleases(i.b.id, true) }))));
    }
    // jugar igualmente aunque haya actualizacion
    const extra = i.has && i.canUpdate && !i.busy && !i.s.running && !starting[d.id] ? btn(playLabel(d), { size: 'sm', style: 'ghost', onClick: () => doPlay(d) }) : null;

    const art = d.art.hero ? h('img', { class: 'hero-img', src: d.art.hero, alt: '' }) : null;
    const el = h('div', { class: 'hero panel gold flat' + (compact ? ' compact' : '') + (d.art.hero ? ' has-img' : '') },
      h('div', { class: 'hero-bg' }, heroSwirl(d), art),
      h('div', { class: 'hero-logo' },
        h('img', { src: d.art.logo || 'assets/logo.webp', alt: d.name }),
        d.art.badge ? h('span', { class: 'ribbon outline', style: '--o:1px', text: d.art.badge }) : null,
        d.status !== 'available' ? h('span', { class: 'soon-tag outline', style: '--o:1px', text: t('in_dev').toUpperCase() }) : null),
      h('div', { class: 'hero-bar' }, left, h('div', { class: 'grow' }), extra, h('div', { class: 'hb-main' }, mainBtn)));
    phaseVars(el);
    return el;
  }

  function renderGame() {
    const d = curGame();
    if (!d) { go('home'); return; }
    const page = $('#page-game');
    setGameVars(page, d);
    const subs = visibleSubs(d);
    const tabs = subs.length ? h('div', { class: 'subtabs' }, subs.map((s) => btn(t('sub_' + s), { size: 'sm', sel: view.sub === s, style: 'ghost', onClick: () => goSub(s) }))) : null;

    let body;
    if (d.status !== 'available') body = soonBody(d);
    else if (view.sub === 'news') body = newsList(d);
    else if (view.sub === 'mods') body = modsBody(d);
    else if (view.sub === 'design') body = designBody(d);
    else if (view.sub === 'settings') body = gameSettings(d);
    else body = playBody(d);

    const old = page.querySelector('.gbody .scrollbox');
    const scroll = old ? old.scrollTop : 0;
    const hero = heroEl(d);
    const prevHero = page.querySelector('.hero');
    const prevCompact = prevHero ? prevHero.classList.contains('compact') : false;
    const gbody = h('div', { class: 'gbody' + (animNext ? ' enter' : '') }, body);
    animNext = false;
    page.replaceChildren(...[hero, tabs, gbody].filter(Boolean));
    // la barra de heroe se encoge/crece con suavidad al cambiar de pestana
    if (prevHero && prevCompact !== hero.classList.contains('compact')) {
      hero.style.height = prevHero.getBoundingClientRect().height + 'px';
      requestAnimationFrame(() => requestAnimationFrame(() => { hero.style.height = ''; }));
    }
    const nb = page.querySelector('.gbody .scrollbox');
    if (nb && scroll) nb.scrollTop = scroll;
    if (view.sub === 'design') setupEditorObserver();
  }

  function shotsStrip(d) {
    const shots = d.art.screenshots || [];
    return shots.length ? h('div', { class: 'panel sm shots' },
      h('div', { class: 'shots-head' }, h('div', { class: 'cap', text: t('shots') }), h('span', { class: 'hint', text: t('shots_hint') })),
      h('div', { class: 'shots-row' }, shots.map((src, k) => h('button', { type: 'button', class: 'shot', 'aria-label': t('shots') + ' ' + (k + 1), onclick: () => openShots(d, shots, k) }, h('img', { src, alt: '', loading: 'lazy' }))))) : null;
  }

  function soonBody(d) {
    const strip = shotsStrip(d);
    return h('div', { class: 'soonbox' },
      h('div', { class: 'panel gold soon-card' },
        h('div', { class: 'cap gold', text: t('in_dev') }),
        h('h3', { class: 'outline', text: d.name }),
        h('div', { class: 'rule' }, h('i')),
        h('p', { text: loc(d.description) }),
        h('p', { class: 'faint', text: t('soon_note') })),
      strip);
  }

  function playBody(d) {
    const i = info(d);
    const r = i.r;
    const s = i.s;
    const srcKey = { managed: 'src_managed', custom: 'src_custom', detected: 'src_detected' }[s.source] || 'src_none';
    const pathText = s.exe || '';

    let action = null;
    if (i.has && !i.managed && s.supported && !i.busy) {
      action = h('div', {},
        h('div', { class: 'hint', text: t('not_managed') }),
        h('div', { style: 'margin-top:10px' }, btn(t('install_copy'), { size: 'sm', style: 'ghost', onClick: () => enqueue(d) })));
    }
    const status = h('div', { class: 'panel sm status' },
      updCheckBlock(d),
      h('div', { class: 'rule' }, h('i')),
      h('div', { class: 'cap', text: t('about_game') }),
      h('p', { class: 'gdesc', text: loc(d.description) }),
      IS_ANDROID ? null : h('div', { class: 'rule' }, h('i')),
      IS_ANDROID ? null : h('div', { class: 'cap', text: t('location') }),
      IS_ANDROID ? null : h('div', { class: 'path', title: pathText, text: t(srcKey) + (pathText ? ': ' + pathText : '') }),
      s.customMissing ? h('div', { class: 'hint red', text: t('custom_missing') }) : null,
      !i.has && !s.supported ? h('div', { class: 'hint', text: t('unsupported_hint') }) : null,
      action,
      IS_ANDROID && d.mods ? h('div', { class: 'hint androidnote', text: t('android_mods') }) : null,
      h('div', { class: 'row', style: 'margin-top:10px' },
        IS_ANDROID ? null : btn(t('open_folder'), { size: 'xs', style: 'ghost', disabled: !i.has, onClick: () => L.game.openFolder(d.id) }),
        btn(t('tab_settings'), { size: 'xs', style: 'ghost', onClick: () => goSub('settings') })));

    const news = h('div', { class: 'panel gold notes' },
      h('div', { class: 'head' },
        h('h2', { class: 'outline', text: t('news') + (i.latestV ? '  v' + i.latestV : '') }),
        h('span', { class: 'date', text: i.latest ? fmtDate(i.latest.published) : '' })),
      h('div', { class: 'rule' }, h('i')),
      h('div', { class: 'body scrollbox' }, newsBody(r, { id: d.id })),
      i.latest ? h('div', { class: 'foot' }, btn(t('all_releases'), { size: 'sm', style: 'ghost', onClick: () => goSub('news') }), btn(t('view_github'), { size: 'sm', style: 'ghost', onClick: () => L.openExternal(i.latest.url) })) : null);
    const strip = shotsStrip(d);
    return h('div', { class: 'playwrap' }, h('div', { class: 'two' }, status, news), strip);
  }

  // Visor de capturas del juego a pantalla grande (flechas y teclado).
  function openShots(d, items, start) {
    let idx = start || 0;
    let api;
    const main = h('div', { class: 'gal-main big' });
    const count = h('span', { class: 'gal-count' });
    const render = () => {
      main.replaceChildren(h('img', { src: items[idx], alt: '' }));
      if (items.length > 1) {
        main.appendChild(h('button', { type: 'button', class: 'gal-nav l', 'aria-label': t('prev'), onclick: () => step(-1) }, svgIcon('left', 20)));
        main.appendChild(h('button', { type: 'button', class: 'gal-nav r', 'aria-label': t('next'), onclick: () => step(1) }, svgIcon('right', 20)));
      }
      count.textContent = (idx + 1) + ' / ' + items.length;
    };
    const step = (dlt) => { idx = (idx + dlt + items.length) % items.length; render(); };
    const panel = h('div', { class: 'panel gold modal shotview', role: 'dialog', 'aria-modal': 'true', 'aria-label': d.name + ' · ' + t('shots') },
      h('div', { class: 'md-head' },
        h('div', { class: 'md-t' }, h('h3', { class: 'outline', text: d.name + ' · ' + t('shots') })),
        count,
        btn('', { size: 'xs', style: 'ghost', icon: 'x', title: t('close'), onClick: () => api.close(false) })),
      main);
    api = openModal(panel, { onKey: (e) => { if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1); } });
    render();
  }

  function newsList(d) {
    const b = d;
    const r = rel[b.id];
    const list = r && r.releases ? r.releases : [];
    const channel = S.prefs.channel;
    const shown = list.filter((x) => channel === 'beta' || !x.prerelease);
    const onLink = (u) => L.openExternal(u);
    let content;
    if (shown.length) {
      content = shown.map((x, idx) => {
        const key = b.id + ':' + x.tag;
        const open = relOpen[key] !== undefined ? relOpen[key] : idx === 0;
        const isLatest = r.latest && r.latest.tag === x.tag;
        return h('div', { class: 'panel sm relitem' + (open ? ' open' : '') },
          h('button', { type: 'button', class: 'relhead', 'aria-expanded': open ? 'true' : 'false', onclick: () => { relOpen[key] = !open; renderPage(); } },
            h('b', { class: 'rn', text: x.name }),
            isLatest ? chip(t('latest_tag'), 'ok') : null,
            x.prerelease ? chip('beta', 'warn') : null,
            h('span', { class: 'grow' }),
            h('span', { class: 'rd', text: fmtDate(x.published) }),
            h('span', { class: 'rcaret', text: open ? '-' : '+' })),
          open ? h('div', { class: 'relbody' }, x.body && x.body.trim() ? window.renderMarkdown(x.body, onLink) : h('p', { class: 'muted', text: t('news_empty') }),
            h('div', { class: 'foot' }, btn(t('view_github'), { size: 'xs', style: 'ghost', onClick: () => L.openExternal(x.url) }))) : null);
      });
    } else if (r && r.status === 'loading') content = h('div', { class: 'panel sm' }, h('div', { class: 'skel' }, h('i'), h('i'), h('i')));
    else content = h('div', { class: 'panel gold' }, emptyState(t('news_error_t'), t(r && r.code === 'norelease' ? 'e_norelease' : 'news_error'), btn(t('retry'), { size: 'sm', style: 'ghost', svg: 'retry', onClick: () => loadReleases(b.id, true) })));
    return h('div', { class: 'scrollbox relist' },
      h('div', { class: 'toolbar' }, h('h2', { class: 'outline', text: t('sub_news') }), h('span', { class: 'count', text: r && (r.checkedAt || r.at) ? t('checked_at', { d: fmtTime(r.checkedAt || r.at) }) : '' }),
        btn(t('gu_check'), { size: 'sm', style: 'ghost', svg: 'retry', disabled: !!(r && r.status === 'loading'), onClick: () => loadReleases(b.id, true) })),
      content);
  }

  // ------------------------------------------------------------ ajustes de un juego
  function gameSettings(d) {
    const i = info(d);
    const s = i.s;
    const vr = verifyRes[d.id];
    const resultEl = verifyBusy[d.id] ? h('div', { class: 'vres' }, h('div', { class: 'spin' }), t('verify_running'))
      : vr ? (vr.ok ? h('div', { class: 'vres ok' }, svgIcon('check', 16), vr.baseline ? t('verify_baseline', { n: vr.checked }) : t('verify_ok', { n: vr.checked }))
        : vr.code ? h('div', { class: 'vres bad' }, svgIcon('warn', 16), errText(vr.code))
          : h('div', { class: 'vres bad' }, svgIcon('warn', 16), t('verify_bad', { n: vr.missing.length + vr.changed.length }), h('div', { class: 'vfiles', text: vr.missing.concat(vr.changed).slice(0, 6).join(', ') }),
            btn(t('verify_repair'), { size: 'xs', style: 'green', onClick: () => enqueue(d) }))) : null;
    const srcKey = { managed: 'src_managed', custom: 'src_custom', detected: 'src_detected' }[s.source] || 'src_none';

    const dirBlock = h('div', { class: 'sblock' },
      h('div', { class: 'cap', text: t('install_dir') }),
      h('div', { class: 'path', title: s.installDir || '', text: s.installDir || '' }),
      i.managed ? h('div', { class: 'hint', text: t('dir_locked') }) : h('div', { class: 'hint', text: t('dir_hint') }),
      h('div', { class: 'row' },
        btn(t('change'), { size: 'xs', style: 'ghost', disabled: i.managed || i.busy, onClick: async () => {
          const r = await L.game.chooseInstallDir(d.id);
          if (r && !r.ok && r.code !== 'cancelled') toast(errText(r.code), 'err');
          await refreshState(); renderAll();
        } }),
        s.customDir ? btn(t('restore_default'), { size: 'xs', style: 'ghost', disabled: i.managed || i.busy, onClick: async () => { await L.game.resetInstallDir(d.id); await refreshState(); renderAll(); } }) : null));

    const pathBlock = h('div', { class: 'sblock' },
      h('div', { class: 'cap', text: t('location') }),
      h('div', { class: 'path', title: s.exe || '', text: t(srcKey) + (s.exe ? ': ' + s.exe : '') }),
      s.customMissing ? h('div', { class: 'hint red', text: t('custom_missing') }) : null,
      h('div', { class: 'row' },
        btn(t('choose_path'), { size: 'xs', style: 'ghost', disabled: i.busy, onClick: async () => {
          const r = await L.game.choosePath(d.id);
          if (r && !r.ok && r.code !== 'cancelled') toast(errText(r.code), 'err');
          await refreshState(); renderAll();
        } }),
        i.has ? btn(t('open_folder'), { size: 'xs', style: 'ghost', onClick: () => L.game.openFolder(d.id) }) : null,
        s.customPath ? btn(t('clear_path'), { size: 'xs', style: 'ghost', disabled: i.busy, onClick: async () => { await L.game.clearPath(d.id); await refreshState(); renderAll(); toast(t('game_removed_path'), 'info'); } }) : null));

    const filesBlock = h('div', { class: 'sblock' },
      h('div', { class: 'cap', text: t('files') }),
      IS_ANDROID ? null : h('div', { class: 'hint', text: i.managed ? t('verify_hint') : t('verify_only_managed') }),
      h('div', { class: 'row' },
        IS_ANDROID ? null : btn(t('verify'), { size: 'xs', style: 'ghost', disabled: !i.managed || i.busy || !!verifyBusy[d.id], onClick: async () => {
          verifyBusy[d.id] = true; delete verifyRes[d.id]; renderPage();
          let r; try { r = await L.game.verify(d.id); } catch (e) { r = { ok: false, code: 'unknown' }; }
          verifyBusy[d.id] = false; verifyRes[d.id] = r; renderPage();
        } }),
        btn(t('uninstall'), { size: 'xs', style: 'danger', disabled: !i.managed || i.busy || i.s.running, onClick: async () => {
          if (!(await confirmDialog(t('uninstall_t', { n: d.name }), t('uninstall_p'), t('yes_uninstall')))) return;
          const r = await L.game.uninstall(d.id);
          if (r && r.ok) { delete verifyRes[d.id]; toast(t('uninstalled_ok', { n: d.name }), 'info'); } else toast(errText(r ? r.code : 'unknown'), 'err');
          await refreshState(); renderAll();
        } })),
      resultEl);

    const aboutBlock = h('div', { class: 'sblock' },
      h('div', { class: 'cap', text: t('source') }),
      h('div', { class: 'path', text: d.repo ? 'github.com/' + d.repo : '' }),
      d.repo ? h('div', { class: 'row' }, btn(t('view_github'), { size: 'xs', style: 'ghost', onClick: () => L.openExternal('https://github.com/' + d.repo) })) : null);

    return h('div', { class: 'scrollbox sgrid' },
      IS_ANDROID ? null : h('div', { class: 'panel sm' }, pathBlock),
      IS_ANDROID ? null : h('div', { class: 'panel sm' }, dirBlock),
      h('div', { class: 'panel sm' }, filesBlock),
      h('div', { class: 'panel sm' }, aboutBlock));
  }

  // ------------------------------------------------------------ mods
  async function loadMods(id) {
    const d = def(id);
    if (!d || !d.mods) return;
    let list;
    try { list = await L.mods.list(id); } catch (e) { list = []; }
    modsSt[id] = { list: Array.isArray(list) ? list : [], loaded: true };
    if (view.page === 'game' && view.gameId === id && view.sub === 'mods') renderPage();
  }

  async function installFiles(d, files, goToMods) {
    let any = false;
    for (const f of files) {
      if (!/\.vesmod$/i.test(f.name)) { toast(t('only_vesmod') + ' (' + f.name + ')', 'err'); continue; }
      if (f.size > 100 * 1024 * 1024) { toast(f.name + ': ' + t('too_big'), 'err'); continue; }
      let r;
      try { r = await L.mods.install(d.id, f.name, new Uint8Array(await f.arrayBuffer())); } catch (e) { r = { ok: false, code: 'io' }; }
      if (r.ok) {
        any = true;
        toast(t('installed_ok', { n: r.name || r.file }), 'ok');
        if (r.warning === 'format') toast(t('warn_format'), 'info');
        if (r.duplicates && r.duplicates.length) toast(t('warn_dup', { f: r.duplicates.join(', ') }), 'info');
      } else toast(f.name + ': ' + errText(r.code), 'err');
    }
    if (any && goToMods && !(view.page === 'game' && view.gameId === d.id && view.sub === 'mods')) go('game', d.id, 'mods');
    else if (any) loadMods(d.id);
  }

  const plural = (key, n) => t(key + (n === 1 ? '_1' : '_n'), { n });
  function countChips(c) {
    const out = [];
    if (c.cards) out.push(chip(plural('n_cards', c.cards), 'blue'));
    if (c.packs) out.push(chip(plural('n_packs', c.packs), 'violet'));
    if (c.bosses) out.push(chip(plural('n_bosses', c.bosses), 'red'));
    if (c.runs) out.push(chip(plural('n_runs', c.runs), 'ok'));
    return out;
  }

  function modCard(d, m) {
    const meta = [];
    if (m.version) meta.push('v' + m.version);
    if (m.author) meta.push(t('mod_by', { a: m.author }));
    if (m.kind === 'folder') meta.push(t('mod_folder_kind'));
    const chips = m.valid ? countChips(m.counts || {}) : [];
    const open = () => { if (m.valid) openModDetail(d, m); };
    return h('div', { class: 'panel sm mod' + (m.valid ? '' : ' invalid') },
      h('div', { class: 'mbanner' + (m.banner ? '' : ' none'), onclick: open },
        m.banner ? h('img', { src: m.banner, alt: '' }) : h('span', { class: 'mph' }, m.icon ? h('img', { src: m.icon, alt: '' }) : h('span', { text: m.valid ? '?' : '!' })),
        m.screenshotCount ? h('span', { class: 'mshots', text: plural('n_shots', m.screenshotCount) }) : null),
      h('div', { class: 'mmain' },
        h('div', { class: 'micon' }, m.icon ? h('img', { src: m.icon, alt: '' }) : h('span', { text: m.valid ? '?' : '!' })),
        h('div', { class: 'info' },
          h('div', { class: 'nm', title: m.name, text: m.name }),
          h('div', { class: 'meta', text: meta.join('  |  ') }))),
      m.valid ? h('div', { class: 'chips' }, chips.length ? chips : chip(t('adds_nothing'), 'faint')) : h('div', { class: 'bad', text: t('mod_invalid') + ': ' + errText(m.code) }),
      m.valid && m.description ? h('div', { class: 'desc', text: m.description }) : null,
      h('div', { class: 'act' },
        m.valid ? btn(t('mod_details'), { size: 'xs', style: 'ghost', onClick: open }) : null,
        btn(t('mod_remove'), { style: 'danger', size: 'xs', onClick: async () => {
          if (!(await confirmDialog(t('confirm_remove_t'), t('confirm_remove_p', { n: m.name }), t('yes_remove')))) return;
          const r = await L.mods.remove(d.id, m.file);
          if (r.ok) toast(t('removed_ok'), 'info'); else toast(errText(r.code), 'err');
          loadMods(d.id);
        } })));
  }

  function modsBody(d) {
    const ms = modsSt[d.id] || { list: [], loaded: false };
    const n = ms.list.length;
    let content;
    if (!ms.loaded) content = h('div', { class: 'modlist' }, [1, 2].map(() => h('div', { class: 'panel sm mod skelcard' }, h('div', { class: 'skel' }, h('i'), h('i'), h('i')))));
    else if (!n) content = h('div', { class: 'panel gold', style: 'margin:0 8px 8px 0' }, emptyState(t('mods_empty_t'), t('mods_empty_p'), d.editor && S.editorAvailable ? btn(t('sub_design'), { size: 'sm', style: 'green', icon: 'yunque', onClick: () => goSub('design') }) : null));
    else content = h('div', { class: 'modlist' }, ms.list.map((m) => modCard(d, m)));
    return h('div', { class: 'modsview' },
      h('div', { class: 'toolbar' },
        h('h2', { class: 'outline', text: t('mods_title') }),
        h('span', { class: 'count', text: t('mods_count', { n }) }),
        btn(t('mods_add'), { style: 'green', size: 'sm', icon: 'chest', onClick: () => $('#fileInput').click() }),
        btn(t('mods_open'), { size: 'sm', icon: 'book', onClick: () => L.mods.openFolder(d.id) }),
        btn(t('mods_refresh'), { size: 'sm', style: 'ghost', svg: 'retry', onClick: () => loadMods(d.id) })),
      h('div', { class: 'scrollbox modscroll' }, content),
      h('div', { class: 'dropnote' }, h('span', { class: 'p', title: d.state.modsDir || '', text: t('mods_folder') + ': ' + (d.state.modsDir || '') })));
  }

  // Ficha de un mod: banner, lo que anade y galeria de capturas (se cargan al abrir).
  function openModDetail(d, m) {
    let items = [];
    let idx = 0;
    let loaded = false;
    const main = h('div', { class: 'gal-main' });
    const thumbs = h('div', { class: 'gal-thumbs' });
    const count = h('span', { class: 'gal-count' });
    const render = () => {
      main.replaceChildren();
      thumbs.replaceChildren();
      if (!loaded) { main.appendChild(h('div', { class: 'gal-empty' }, h('div', { class: 'spin' }), t('gal_loading'))); count.textContent = ''; return; }
      if (!items.length) { main.appendChild(h('div', { class: 'gal-empty', text: t('gal_none') })); count.textContent = ''; return; }
      main.appendChild(h('img', { src: items[idx], alt: '' }));
      if (items.length > 1) {
        main.appendChild(h('button', { type: 'button', class: 'gal-nav l', 'aria-label': t('prev'), onclick: () => step(-1) }, svgIcon('left', 20)));
        main.appendChild(h('button', { type: 'button', class: 'gal-nav r', 'aria-label': t('next'), onclick: () => step(1) }, svgIcon('right', 20)));
        items.forEach((src, k) => thumbs.appendChild(h('button', { type: 'button', class: 'gal-th' + (k === idx ? ' on' : ''), 'aria-label': (k + 1) + '/' + items.length, onclick: () => { idx = k; render(); } }, h('img', { src: src, alt: '' }))));
      }
      count.textContent = (idx + 1) + ' / ' + items.length;
    };
    const step = (dlt) => { if (items.length > 1) { idx = (idx + dlt + items.length) % items.length; render(); } };
    const meta = [];
    if (m.version) meta.push('v' + m.version);
    if (m.author) meta.push(t('mod_by', { a: m.author }));
    let api;
    const chips = countChips(m.counts || {});
    const panel = h('div', { class: 'panel gold modal moddetail', role: 'dialog', 'aria-modal': 'true', 'aria-label': m.name },
      h('div', { class: 'md-head' },
        h('span', { class: 'micon big' }, m.icon ? h('img', { src: m.icon, alt: '' }) : h('span', { text: '?' })),
        h('div', { class: 'md-t' }, h('h3', { class: 'outline', text: m.name }), h('div', { class: 'meta', text: meta.join('  |  ') })),
        btn('', { size: 'xs', style: 'ghost', icon: 'x', title: t('close'), onClick: () => api.close(false) })),
      h('div', { class: 'chips' }, chips.length ? chips : chip(t('adds_nothing'), 'faint'), (m.tags || []).map((x) => chip(x, 'tag'))),
      m.description ? h('p', { class: 'md-desc', text: m.description }) : null,
      main, h('div', { class: 'gal-bar' }, thumbs, count),
      m.website ? h('div', { class: 'md-foot' }, btn(t('mod_website'), { size: 'xs', style: 'ghost', onClick: () => L.openExternal(m.website) })) : null);
    api = openModal(panel, { onKey: (e) => { if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1); } });
    render();
    L.mods.media(d.id, m.file).then((r) => {
      items = [];
      if (r && r.ok) { if (r.banner) items.push(r.banner); for (const s of r.screenshots || []) items.push(s); }
      else if (m.banner) items.push(m.banner);
      loaded = true;
      render();
    }).catch(() => { loaded = true; if (m.banner) items.push(m.banner); render(); });
  }

  // ------------------------------------------------------------ editor de mods
  function designBody(d) {
    if (IS_ANDROID) {
      return h('div', { class: 'designview' },
        h('div', { class: 'toolbar' }, h('h2', { class: 'outline', text: t('design_title') })),
        h('div', { class: 'panel gold' },
          h('p', { text: t('design_info') }),
          h('div', { class: 'row' }, btn(t('design_open'), { size: 'lg', style: 'green', icon: 'yunque', fs: 22, onClick: () => L.editor.show() }))));
    }
    return h('div', { class: 'designview' },
      h('div', { class: 'toolbar' },
        h('h2', { class: 'outline', text: t('design_title') }),
        h('span', { class: 'count', id: 'designStatus', text: designStatus || t('design_info') }),
        S.editorAvailable ? btn(t('design_reload'), { size: 'xs', style: 'ghost', onClick: () => L.editor.reload() }) : null),
      h('div', { class: 'panel gold flat', id: 'editorFrame' },
        h('div', { id: 'editorHost', text: S.editorAvailable ? t('editor_loading') : t('design_missing') })));
  }
  function setupEditorObserver() {
    if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
    const host = $('#editorHost');
    if (S.editorAvailable && host && window.ResizeObserver) { resizeObs = new ResizeObserver(() => syncEditor()); resizeObs.observe(host); }
    requestAnimationFrame(syncEditor);
  }
  function syncEditor() {
    if (IS_ANDROID || !S || !S.editorAvailable) return;
    const showing = view.page === 'game' && view.sub === 'design' && UI.modalOpen === 0 && !dlOpen && !(window.Online && window.Online.blocksEditor());
    if (!showing) { L.editor.hide(); return; }
    const host = $('#editorHost');
    if (!host) return;
    const r = host.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    L.editor.show({ x: r.left, y: r.top, width: r.width, height: r.height });
  }
  UI.onModalChange = () => syncEditor();

  // ------------------------------------------------------------ ajustes generales
  function seg(options, value, onPick) {
    return h('div', { class: 'segc' }, options.map(([val, label]) => btn(label, { size: 'xs', style: 'ghost', sel: val === value, onClick: () => onPick(val) })));
  }

  function updStatusLine() {
    const u = upd;
    if (u.mode === 'off') return t('upd_dev');
    switch (u.phase) {
      case 'checking': return t('upd_checking');
      case 'downloading': return t('upd_downloading', { v: u.version || '', p: u.percent || 0 });
      case 'ready': return t('upd_ready', { v: u.version }) + ' ' + t(IS_ANDROID ? 'upd_ready2_a' : 'upd_ready2');
      case 'manual': return t('upd_manual', { v: u.version });
      case 'error': return t('upd_error', { e: errText(u.error || 'network') });
      case 'uptodate': return t('upd_uptodate');
      default: return u.lastCheck ? t('upd_uptodate') : t('upd_idle');
    }
  }
  function updModeLine() {
    if (upd.mode === 'auto') return t('upd_mode_auto');
    if (upd.mode === 'manual') return t(whyKey(upd));
    return '';
  }

  // Contacto oficial para artistas: aun no existe. Si se rellena con una URL https o un mailto,
  // aparece el boton de contacto; mientras sea null solo se muestra el aviso.
  // Ojo: openExternalSafe (main.js) solo abre https; un mailto: exigiria ampliarlo.
  const ARTIST_CONTACT = null;
  const ARTIST_CATALOG = 'https://luckicla.github.io/Vesperal-Launcher/artistas.html';

  function renderArtists() {
    $('#page-artists').replaceChildren(h('div', { class: 'scrollbox setpage', id: 'artistsPage' },
      h('div', { class: 'toolbar' }, h('h2', { class: 'outline', text: t('ar_title') })),
      h('div', { class: 'panel gold' },
        h('p', { text: t('ar_intro') }),
        h('div', { class: 'rule' }, h('i')),
        h('div', { class: 'cap gold', text: t('ar_first') }),
        h('ol', {}, h('li', { text: t('ar_n1') }), h('li', { text: t('ar_n2') }), h('li', { text: t('ar_n3') })),
        h('div', { class: 'rule' }, h('i')),
        h('p', { text: t('ar_invite') }),
        h('div', { class: 'row' },
          btn(t('ar_catalog'), { size: 'sm', style: 'green', onClick: () => L.openExternal(ARTIST_CATALOG) }),
          ARTIST_CONTACT ? btn(t('ar_contact'), { size: 'sm', style: 'ghost', onClick: () => L.openExternal(ARTIST_CONTACT) }) : null),
        ARTIST_CONTACT ? null : h('small', { class: 'faint', text: t('ar_nocontact') }))));
  }

  function renderSettings() {
    const p = S.prefs;
    const libShown = p.libraryDir || p.defaultLibraryDir;
    const row = (title, hint, control) => h('div', { class: 'setrow' }, h('div', { class: 'st' }, h('b', { text: title }), hint ? h('small', { text: hint }) : null), control);
    const shortcuts = [
      ['Ctrl+1 ... 9', t('sc_nav')], ['Ctrl+Enter', t('sc_primary')], ['Ctrl+J', t('sc_downloads')], ['Ctrl+,', t('sc_settings')], ['Ctrl+Tab', t('sc_tabs')], ['Esc', t('sc_close')],
    ];
    const checking = upd.phase === 'checking';
    $('#page-settings').replaceChildren(h('div', { class: 'scrollbox setpage' },
      h('div', { class: 'toolbar' }, h('h2', { class: 'outline', text: t('settings_title') })),
      h('div', { class: 'panel gold' },
        row(t('set_lang'), (IS_ANDROID ? '' : t('set_lang_h')), seg([['es', 'Español'], ['en', 'English']], window.I18N.lang, (v) => setLang(v))),
        h('div', { class: 'rule' }, h('i')),
        IS_ANDROID ? null : row(t('set_onplay'), t('set_onplay_h'), seg([['keep', t('onplay_keep')], ['minimize', t('onplay_min')], ['close', t('onplay_close')]], p.closeOnPlay, async (v) => { await L.setPref('closeOnPlay', v); await refreshState(); renderSettings(); })),
        IS_ANDROID ? null : h('div', { class: 'rule' }, h('i')),
        IS_ANDROID ? null : row(t('set_dir'), t('set_dir_h'), h('div', { class: 'dirctl' },
          h('div', { class: 'path', title: libShown, text: libShown }),
          h('div', { class: 'row' },
            btn(t('change'), { size: 'xs', style: 'ghost', onClick: async () => { const r = await L.chooseLibraryDir(); if (r && !r.ok && r.code !== 'cancelled') toast(errText(r.code), 'err'); await refreshState(); renderAll(); } }),
            p.libraryDir ? btn(t('restore_default'), { size: 'xs', style: 'ghost', onClick: async () => { await L.resetLibraryDir(); await refreshState(); renderAll(); } }) : null))),
        IS_ANDROID ? null : h('div', { class: 'rule' }, h('i')),
        row(t('set_channel'), t('set_channel_h'), seg([['stable', t('ch_stable')], ['beta', t('ch_beta')]], p.channel, async (v) => { await L.setPref('channel', v); await refreshState(); reloadAllReleases(true); renderAll(); }))),
      h('div', { class: 'panel gold' },
        h('div', { class: 'cap gold', text: t('launcher') }),
        h('div', { class: 'setrow' },
          h('div', { class: 'st' }, h('b', { text: 'Vesperial Launcher v' + S.launcherVersion }), h('small', { id: 'updLine', text: updStatusLine() }), h('small', { class: 'faint', text: updModeLine() })),
          h('div', { class: 'row' },
            btn(t('upd_check'), { size: 'xs', style: 'ghost', disabled: checking || upd.phase === 'downloading' || upd.phase === 'ready', onClick: async () => { upd = await L.updater.check(); renderUpdBar(); renderSettings(); if (upd.phase === 'uptodate') toast(t('upd_uptodate'), 'ok'); else if (upd.phase === 'error') toast(t('upd_error', { e: errText(upd.error || 'network') }), 'err'); } }),
            upd.phase === 'ready' ? btn(t(IS_ANDROID ? 'upd_install' : 'upd_restart'), { size: 'xs', style: 'green', onClick: restartToUpdate }) : null,
            upd.phase === 'manual' ? btn(t('upd_download'), { size: 'xs', style: 'green', onClick: () => L.updater.openDownload() }) : null))),
      IS_ANDROID ? null : h('div', { class: 'panel sm' },
        h('div', { class: 'cap', text: t('shortcuts') }),
        h('div', { class: 'shortcuts' }, shortcuts.map(([k, v]) => h('div', { class: 'sc' }, h('kbd', { text: k }), h('span', { text: v })))))));
  }

  // ------------------------------------------------------------ pintado
  function showPage() {
    for (const [n, id] of [['home', '#page-home'], ['game', '#page-game'], ['artists', '#page-artists'], ['settings', '#page-settings']]) $(id).hidden = view.page !== n;
  }
  function renderPage() {
    if (!S) return;
    showPage();
    if (view.page === 'home') renderHome();
    else if (view.page === 'game') renderGame();
    else if (view.page === 'artists') renderArtists();
    else renderSettings();
    updateProgressUI();
  }
  function renderAll(animate) {
    if (!S) return;
    renderSide();
    renderTools();
    renderUpdBar();
    renderDownloads();
    renderPage();
    applyScene();
    if (animate) {
      const el = view.page === 'home' ? $('#page-home') : view.page === 'game' ? $('#page-game') : view.page === 'artists' ? $('#page-artists') : $('#page-settings');
      el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
    }
    requestAnimationFrame(syncEditor);
  }

  // ------------------------------------------------------------ ventana
  function setLang(lang) {
    window.I18N.setLang(lang);
    L.setLang(lang);
    applyStatic();
    renderAll();
    if (window.Online) window.Online.relabel();
  }

  function applyStatic() {
    for (const b of document.querySelectorAll('#langSeg button')) b.classList.toggle('on', b.dataset.lang === window.I18N.lang);
    $('#tbSub').textContent = t('launcher');
    $('#wMin').title = t('min');
    $('#wMax').title = t('max');
    $('#wClose').title = t('close');
    $('#dropText').textContent = t('mods_drop');
  }

  function dropTarget() {
    const cur = curGame();
    if (cur && cur.mods) return cur;
    return S.games.find((g) => g.mods && g.status === 'available') || null;
  }

  function onKey(e) {
    if (!S) return;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape' && dlOpen && UI.modalOpen === 0) { toggleDownloads(false); return; }
    if (!mod || e.altKey) return;
    if (e.key === ',') { e.preventDefault(); go('settings'); }
    else if (e.key.toLowerCase() === 'j') { e.preventDefault(); toggleDownloads(); }
    else if (e.key === 'Enter') {
      const d = curGame();
      if (d && d.status === 'available') { const p = primary(d); if (!p.disabled && p.onClick) { e.preventDefault(); p.onClick(); } }
    } else if (/^[1-9]$/.test(e.key)) {
      e.preventDefault();
      const n = parseInt(e.key, 10);
      if (n === 1) go('home'); else if (S.games[n - 2]) go('game', S.games[n - 2].id);
    } else if (e.key === 'Tab') {
      const d = curGame();
      if (!d) return;
      const subs = visibleSubs(d);
      if (!subs.length) return;
      e.preventDefault();
      const k = subs.indexOf(view.sub);
      goSub(subs[(k + (e.shiftKey ? subs.length - 1 : 1)) % subs.length]);
    }
  }

  function wire() {
    for (const b of document.querySelectorAll('#langSeg button')) b.addEventListener('click', () => setLang(b.dataset.lang));
    $('#wMin').addEventListener('click', () => L.win.minimize());
    $('#wMax').addEventListener('click', () => L.win.maximize());
    $('#wClose').addEventListener('click', () => L.win.close());
    L.win.onState((s) => { $('#wMaxGl').src = 'assets/icons/' + (s && s.maximized ? 'restaurar' : 'maximizar') + '.png'; setTimeout(syncEditor, 50); });
    window.addEventListener('resize', () => syncEditor());
    document.addEventListener('keydown', onKey);
    // al volver a la ventana se repite en segundo plano la comprobacion de versiones si ya es vieja
    window.addEventListener('focus', refreshStaleOnFocus);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshStaleOnFocus(); });
    // el panel de descargas se cierra al pulsar fuera
    document.addEventListener('mousedown', (e) => {
      if (dlOpen && !e.target.closest('#dlpop') && !e.target.closest('#dlBtn')) toggleDownloads(false);
    });

    L.queue.onUpdate(onQueueUpdate);
    if (IS_ANDROID) {
      // al volver de instalar/desinstalar o de los ajustes de Android se leen otra vez las versiones instaladas
      window.addEventListener('vesperal-refresh', async () => { await refreshState(); renderAll(); });
      // boton atras de Android: cierra lo que haya abierto y, si no hay nada, vuelve al inicio; false = salir de la app
      window.vesperalBack = () => {
        if (window.VesperalWeb && window.VesperalWeb.closeEditor()) return true;
        if (UI.modalOpen > 0) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; }
        if (window.Online && window.Online.closePanels && window.Online.closePanels()) return true;
        if (dlOpen) { toggleDownloads(false); return true; }
        if (view.page !== 'home') { go('home'); return true; }
        return false;
      };
    }
    L.updater.onState((u) => {
      const was = upd.phase;
      upd = u;
      // los avisos del comprobador automatico en segundo plano ("checking") no se muestran en la barra
      renderUpdBar();
      if (view.page === 'settings' && was !== u.phase) renderSettings();
    });
    L.mods.onChanged((i) => {
      if (i && i.gameId) loadMods(i.gameId);
      if (i && i.file) {
        designStatus = t('installed_ok', { n: i.file });
        const el = $('#designStatus');
        if (el) el.textContent = designStatus;
      }
    });

    $('#fileInput').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      const d = dropTarget();
      if (files.length && d) installFiles(d, files, false);
    });

    // arrastrar y soltar archivos .vesmod en cualquier parte de la ventana
    let depth = 0;
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0;
    const drop = $('#drop');
    window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { e.preventDefault(); depth++; drop.hidden = false; } });
    window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) drop.hidden = true; });
    window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      depth = 0;
      drop.hidden = true;
      const files = e.dataTransfer ? Array.from(e.dataTransfer.files || []) : [];
      const d = dropTarget();
      if (files.length && d) installFiles(d, files, true);
    });
  }

  async function init() {
    wire();
    await refreshState();
    if (!S) return;
    window.I18N.setLang(S.lang);
    applyStatic();
    renderAll(true);
    if (window.Online) window.Online.init(L, { closeDownloads: () => { if (dlOpen) toggleDownloads(false); } });
    // al arrancar se mira GitHub de verdad (sin la cache de 10 min), cada juego por separado
    reloadAllReleases(true);
  }

  init();
})();
