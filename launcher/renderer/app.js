'use strict';
// Logica de la ventana del launcher: inicio, mods y editor.
(function () {
  const L = window.launcher;
  const t = (k, v) => window.I18N.t(k, v);
  const $ = (s) => document.querySelector(s);

  // ------------------------------------------------------------ utilidades de DOM
  function h(tag, props) {
    const el = document.createElement(tag);
    if (props) {
      for (const k of Object.keys(props)) {
        const v = props[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (let i = 2; i < arguments.length; i++) {
      const kids = Array.isArray(arguments[i]) ? arguments[i] : [arguments[i]];
      for (const c of kids) {
        if (c === null || c === undefined || c === false) continue;
        el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      }
    }
    return el;
  }

  // Boton con el aspecto de T.button del juego.
  // o: {style: gold|green|danger|ghost, size: sm|xs|lg, icon, pulse, sel, disp, fs, disabled, title, onClick}
  function btn(label, o) {
    o = o || {};
    const cls = ['btn', o.style, o.size, o.pulse && 'pulse', o.sel && 'sel', o.disp && 'disp'].filter(Boolean).join(' ');
    const b = h('button', { class: cls, type: 'button', disabled: o.disabled, title: o.title, onclick: o.onClick },
      h('i', { class: 's' }), h('i', { class: 'e' }),
      h('span', { class: 'f' },
        o.icon ? h('img', { class: 'ic', src: 'assets/icons/' + o.icon + '.png', alt: '' }) : null,
        label ? h('span', { class: 't', text: label }) : null));
    if (o.fs) b.style.setProperty('--fs', o.fs + 'px');
    if (o.w) b.style.width = o.w + 'px';
    b.style.setProperty('--delay', '-' + (Math.random() * 3.2).toFixed(2) + 's');
    return b;
  }

  function errText(code) {
    const k = 'e_' + code;
    const a = t(k);
    if (a !== k) return a;
    const b = t(String(code));
    return b !== String(code) ? b : t('e_unknown');
  }

  function cmpVer(a, b) {
    const pa = String(a).replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b).replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const x = pa[i] || 0, y = pb[i] || 0;
      if (x !== y) return x > y ? 1 : -1;
    }
    return 0;
  }
  const fmtMB = (n) => (n / 1048576).toFixed(1) + ' MB';

  // ------------------------------------------------------------ estado
  let S = null;                       // estado que da el proceso principal
  let tab = 'home';
  let latest = { status: 'loading', release: null, code: null };
  let progress = null;                // { phase, received, total } mientras se instala
  let cancelling = false;
  let starting = false;
  let modsState = { list: [], loaded: false };
  let modalOpen = 0;
  let designStatus = '';
  let pollTimer = null;

  async function refreshState() {
    try { S = await L.getState(); } catch (e) { /* ventana cerrandose */ }
    if (S && S.game && S.game.running && !pollTimer) {
      pollTimer = setInterval(async () => {
        await refreshState();
        if (!S.game.running) { clearInterval(pollTimer); pollTimer = null; }
        renderHome();
      }, 3000);
    }
  }

  // ------------------------------------------------------------ avisos y dialogos
  function toast(msg, kind) {
    const root = $('#toasts');
    while (root.children.length >= 4) root.removeChild(root.firstChild);
    const el = h('div', { class: 'panel sm flat toast ' + (kind || 'info') }, msg);
    root.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 4500);
  }

  function confirmDialog(title, body, yes) {
    return new Promise((resolve) => {
      const root = $('#modal-root');
      modalOpen++;
      syncEditor();
      const onKey = (e) => { if (e.key === 'Escape') close(false); };
      const close = (v) => {
        document.removeEventListener('keydown', onKey);
        root.replaceChildren();
        modalOpen--;
        syncEditor();
        resolve(v);
      };
      const ov = h('div', { class: 'overlay', onmousedown: (e) => { if (e.target === ov) close(false); } },
        h('div', { class: 'panel gold modal' },
          h('h3', { class: 'outline', text: title }),
          h('p', { text: body }),
          h('div', { class: 'row' },
            btn(t('cancel'), { style: 'ghost', size: 'sm', onClick: () => close(false) }),
            btn(yes, { style: 'danger', size: 'sm', onClick: () => close(true) }))));
      root.appendChild(ov);
      document.addEventListener('keydown', onKey);
    });
  }

  // ------------------------------------------------------------ pestanas
  function renderTabs() {
    const items = [['home', 'crown', 'tab_home'], ['mods', 'deck', 'tab_mods'], ['design', 'yunque', 'tab_design']];
    $('#tabs').replaceChildren(
      ...items.map(([id, icon, key]) => btn(t(key), { icon, sel: tab === id, onClick: () => selectTab(id) })),
      h('div', { class: 'grow' }),
      h('span', { class: 'ver', text: 'v' + (S ? S.launcherVersion : '') }));
  }

  function selectTab(id) {
    tab = id;
    for (const n of ['home', 'mods', 'design']) $('#view-' + n).hidden = n !== id;
    renderTabs();
    if (window.Backdrop) window.Backdrop.setScene(id === 'mods' ? 'collection' : id === 'design' ? 'shop' : 'hub');
    if (id === 'mods') loadMods();
    requestAnimationFrame(syncEditor);
  }

  // ------------------------------------------------------------ inicio
  function phaseText() {
    if (!progress) return '';
    if (cancelling) return t('cancelling');
    switch (progress.phase) {
      case 'check': return t('ph_check');
      case 'download': return t('ph_download');
      case 'extract': return t('ph_extract');
      case 'install': return t('ph_install');
      default: return '...';
    }
  }

  function updateProgressUI() {
    const fill = $('#progBar'), txt = $('#progLabel'), pct = $('#progPct');
    if (!fill || !progress) return;
    const known = progress.phase === 'download' && progress.total > 0;
    const p = known ? Math.min(1, progress.received / progress.total) : 0;
    fill.classList.toggle('ind', !known);
    fill.style.setProperty('--p', String(p));
    if (txt) txt.textContent = phaseText();
    if (pct) pct.textContent = progress.phase === 'download' && known ? Math.round(p * 100) + '%  ' + fmtMB(progress.received) + ' / ' + fmtMB(progress.total) : '';
  }

  async function doPlay() {
    starting = true;
    renderHome();
    const r = await L.game.play();
    starting = false;
    if (r && r.ok) toast(t('game_started'), 'info'); else toast(errText(r ? r.code : 'unknown'), 'err');
    await refreshState();
    setTimeout(async () => { await refreshState(); renderHome(); }, 1500);
    renderHome();
  }

  async function doInstall() {
    if (progress) return;
    progress = { phase: 'check', received: 0, total: 0 };
    cancelling = false;
    renderHome();
    const r = await L.game.install();
    progress = null;
    cancelling = false;
    await refreshState();
    if (r.ok) toast(t('installed_game_ok', { v: r.version }), 'ok');
    else if (r.code !== 'cancelled') toast(errText(r.code), 'err');
    renderHome();
  }

  async function doCancel() {
    cancelling = true;
    updateProgressUI();
    await L.game.cancel();
  }

  async function refreshLatest() {
    latest = { status: 'loading', release: (S && S.release) || null };
    renderHome();
    let r;
    try { r = await L.checkLatest(); } catch (e) { r = { ok: false, code: 'network' }; }
    if (r.ok) latest = { status: 'ok', release: r.release };
    else latest = { status: 'error', code: r.code, release: r.cached || (S && S.release) || null };
    await refreshState();
    renderHome();
  }

  function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString(window.I18N.lang === 'en' ? 'en-GB' : 'es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  function renderHome() {
    if (!S) return;
    const g = S.game;
    const rel = latest.release;
    const latestV = rel ? rel.version : null;
    const hasGame = !!g.source;
    const managed = g.source === 'managed';
    const newer = !!(hasGame && latestV && g.version && cmpVer(latestV, g.version) > 0);
    const canUpdate = managed && latestV && (!g.version || newer);
    const busy = !!progress;

    // --- boton principal
    let main;
    if (busy) main = btn(t('installing_btn'), { style: 'gold', size: 'lg', disp: true, disabled: true });
    else if (!hasGame && !S.supported) main = btn(t('unsupported'), { style: 'gold', size: 'lg', disp: true, disabled: true, fs: 17 });
    else if (!hasGame) main = btn(t('install_game'), { style: 'gold', size: 'lg', disp: true, pulse: true, fs: 26, onClick: doInstall });
    else if (g.running) main = btn(t('playing'), { style: 'gold', size: 'lg', disp: true, disabled: true });
    else if (starting) main = btn(t('starting'), { style: 'gold', size: 'lg', disp: true, disabled: true });
    else main = btn(t('play'), { style: 'gold', size: 'lg', disp: true, pulse: true, onClick: doPlay });

    // --- estado de versiones
    const instV = g.version ? 'v' + g.version : hasGame ? t('unknown_version') : t('not_installed');
    let latestCell;
    if (latestV) latestCell = h('span', { class: latest.status === 'error' ? 'faint' : '', text: 'v' + latestV });
    else if (latest.status === 'loading') latestCell = h('span', { class: 'faint', text: t('checking') });
    else latestCell = h('span', {}, h('span', { class: 'red', text: t('offline') + ' ' }), btn(t('retry'), { size: 'xs', style: 'ghost', onClick: refreshLatest }));

    let chip = null;
    if (hasGame && g.version && latestV) chip = newer ? h('span', { class: 'chip warn', text: t('update_available') }) : h('span', { class: 'chip ok', text: t('up_to_date') });

    let action = null;
    if (busy) {
      action = h('div', { style: 'margin-top:12px' },
        h('div', { class: 'bar ind', id: 'progBar' }, h('i')),
        h('div', { class: 'prog-text' }, h('span', { id: 'progLabel' }), h('span', { id: 'progPct' })),
        h('div', { style: 'margin-top:10px' }, btn(t('cancel'), { size: 'sm', style: 'ghost', disabled: cancelling, onClick: doCancel })));
    } else if (canUpdate) {
      action = h('div', { class: 'upd' }, btn(t('update_to', { v: latestV }), { style: 'green', size: 'sm', onClick: doInstall }));
    } else if (hasGame && !managed && S.supported) {
      action = h('div', {},
        h('div', { class: 'hint', text: t('self_updating') }),
        h('div', { style: 'margin-top:10px' }, btn(t('install_copy'), { size: 'sm', style: 'ghost', onClick: doInstall })));
    }

    const status = h('div', { class: 'panel sm' },
      h('div', { class: 'stat' },
        h('span', { class: 'k', text: t('installed_version') }), h('span', { class: 'v gold', text: instV }),
        h('span', { class: 'k', text: t('latest_version') }), h('span', { class: 'v' }, latestCell)),
      chip ? h('div', { style: 'margin-top:10px' }, chip) : null,
      action);

    // --- ubicacion
    const srcKey = { managed: 'src_managed', custom: 'src_custom', detected: 'src_detected' }[g.source] || 'src_none';
    const pathText = g.exe || (S.assetName ? '' : '');
    const loc = h('div', { class: 'panel sm loc' },
      h('div', { class: 'cap', text: t('location') }),
      h('div', { class: 'path', title: pathText, text: (t(srcKey) + (pathText ? ': ' : '')) + pathText }),
      g.customMissing ? h('div', { class: 'hint red', text: t('custom_missing') }) : null,
      !hasGame && !S.supported ? h('div', { class: 'hint', text: t('unsupported_hint') }) : null,
      h('div', { class: 'row' },
        btn(t('choose_path'), { size: 'xs', style: 'ghost', disabled: busy, onClick: async () => {
          const r = await L.game.choosePath();
          if (r && !r.ok && r.code !== 'cancelled') toast(errText(r.code), 'err');
          await refreshState(); renderHome();
        } }),
        hasGame ? btn(t('open_folder'), { size: 'xs', style: 'ghost', onClick: () => L.game.openFolder() }) : null,
        g.customPath ? btn(t('clear_path'), { size: 'xs', style: 'ghost', disabled: busy, onClick: async () => {
          await L.game.clearPath(); await refreshState(); renderHome(); toast(t('game_removed_path'), 'info');
        } }) : null));

    const left = h('div', { class: 'left' },
      h('div', { class: 'logo-wrap' }, h('img', { src: 'assets/logo.webp', alt: 'Vesperal' })),
      h('div', { class: 'playrow' }, main),
      status, loc);

    // --- novedades
    const onLink = (u) => L.openExternal(u);
    let body;
    if (rel) {
      body = rel.body && rel.body.trim() ? window.renderMarkdown(rel.body, onLink) : h('p', { class: 'muted', text: t('news_empty') });
    } else if (latest.status === 'loading') {
      body = h('p', { class: 'muted', text: t('news_loading') });
    } else {
      body = h('div', {}, h('p', { class: 'muted', text: t('news_error') }), btn(t('retry'), { size: 'sm', style: 'ghost', onClick: refreshLatest }));
    }
    const right = h('div', { class: 'right' },
      h('div', { class: 'panel gold notes' },
        h('div', { class: 'head' },
          h('h2', { class: 'outline', text: t('news') + (latestV ? '  v' + latestV : '') }),
          h('span', { class: 'date', text: rel ? fmtDate(rel.published) : '' })),
        h('div', { class: 'rule' }, h('i')),
        h('div', { class: 'body' }, body),
        rel ? h('div', { class: 'foot' }, btn(t('view_github'), { size: 'sm', style: 'ghost', onClick: () => L.openExternal(rel.url) })) : null));
    right.firstChild.style.flex = '1';

    // se conserva el scroll de las notas al repintar
    const oldBody = document.querySelector('#view-home .notes .body');
    const scroll = oldBody ? oldBody.scrollTop : 0;
    $('#view-home').replaceChildren(left, right);
    const nb = document.querySelector('#view-home .notes .body');
    if (nb && scroll) nb.scrollTop = scroll;
    updateProgressUI();
  }

  // ------------------------------------------------------------ mods
  async function loadMods() {
    try { modsState.list = await L.mods.list(); } catch (e) { modsState.list = []; }
    modsState.loaded = true;
    renderMods();
  }

  async function installFiles(files, goToMods) {
    let any = false;
    for (const f of files) {
      if (!/\.vesmod$/i.test(f.name)) { toast(t('only_vesmod') + ' (' + f.name + ')', 'err'); continue; }
      if (f.size > 100 * 1024 * 1024) { toast(f.name + ': ' + t('too_big'), 'err'); continue; }
      let r;
      try { r = await L.mods.install(f.name, new Uint8Array(await f.arrayBuffer())); } catch (e) { r = { ok: false, code: 'io' }; }
      if (r.ok) {
        any = true;
        toast(t('installed_ok', { n: r.name || r.file }), 'ok');
        if (r.warning === 'format') toast(t('warn_format'), 'info');
        if (r.duplicates && r.duplicates.length) toast(t('warn_dup', { f: r.duplicates.join(', ') }), 'info');
      } else toast(f.name + ': ' + errText(r.code), 'err');
    }
    if (any && goToMods && tab !== 'mods') selectTab('mods'); else if (any) loadMods();
  }

  function modCard(m) {
    const meta = [];
    if (m.version) meta.push('v' + m.version);
    if (m.author) meta.push(t('mod_by', { a: m.author }));
    if (m.kind === 'folder') meta.push(t('mod_folder_kind'));
    return h('div', { class: 'panel sm mod' },
      h('div', { class: 'icon' }, m.icon ? h('img', { src: m.icon, alt: '' }) : h('span', { text: m.valid ? '?' : '!' })),
      h('div', { class: 'info' },
        h('div', { class: 'nm', title: m.name, text: m.name }),
        h('div', { class: 'meta', text: meta.join('  |  ') }),
        m.valid ? (m.description ? h('div', { class: 'desc', text: m.description }) : null) : h('div', { class: 'bad', text: t('mod_invalid') + ': ' + errText(m.code) }),
        h('div', { class: 'file', title: m.file, text: m.file })),
      h('div', { class: 'act' }, btn(t('mod_remove'), { style: 'danger', size: 'xs', onClick: async () => {
        if (!(await confirmDialog(t('confirm_remove_t'), t('confirm_remove_p', { n: m.name }), t('yes_remove')))) return;
        const r = await L.mods.remove(m.file);
        if (r.ok) toast(t('removed_ok'), 'info'); else toast(errText(r.code), 'err');
        loadMods();
      } })));
  }

  function renderMods() {
    const n = modsState.list.length;
    const list = h('div', { class: 'modlist' },
      n ? modsState.list.map(modCard) : modsState.loaded ? h('div', { class: 'panel gold empty' }, h('h3', { class: 'outline', text: t('mods_empty_t') }), h('p', { text: t('mods_empty_p') })) : null);
    $('#view-mods').replaceChildren(
      h('div', { class: 'toolbar' },
        h('h2', { class: 'outline', text: t('mods_title') }),
        h('span', { class: 'count', text: t('mods_count', { n }) }),
        btn(t('mods_add'), { style: 'green', size: 'sm', icon: 'chest', onClick: () => $('#fileInput').click() }),
        btn(t('mods_open'), { size: 'sm', icon: 'book', onClick: () => L.mods.openFolder() }),
        btn(t('mods_refresh'), { size: 'sm', style: 'ghost', onClick: loadMods })),
      list,
      h('div', { class: 'dropnote' }, h('span', { class: 'p', title: S ? S.modsDir : '', text: t('mods_folder') + ': ' + (S ? S.modsDir : '') })));
  }

  // ------------------------------------------------------------ editor de mods
  function renderDesign() {
    if (!S) return;
    $('#view-design').replaceChildren(
      h('div', { class: 'toolbar' },
        h('h2', { class: 'outline', text: t('design_title') }),
        h('span', { class: 'count', id: 'designStatus', text: designStatus || t('design_info') }),
        S.editorAvailable ? btn(t('design_reload'), { size: 'xs', style: 'ghost', onClick: () => L.editor.reload() }) : null),
      h('div', { class: 'panel gold flat', id: 'editorFrame' },
        h('div', { id: 'editorHost', text: S.editorAvailable ? t('editor_loading') : t('design_missing') })));
    if (S.editorAvailable && window.ResizeObserver) {
      new ResizeObserver(syncEditor).observe($('#editorHost'));
    }
  }

  function syncEditor() {
    if (!S || !S.editorAvailable) return;
    if (tab !== 'design' || modalOpen > 0) { L.editor.hide(); return; }
    const host = $('#editorHost');
    if (!host) return;
    const r = host.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return;
    L.editor.show({ x: r.left, y: r.top, width: r.width, height: r.height });
  }

  // ------------------------------------------------------------ ventana
  function setLang(lang) {
    window.I18N.setLang(lang);
    L.setLang(lang);
    applyStatic();
    renderAll();
  }

  function applyStatic() {
    for (const b of document.querySelectorAll('#langSeg button')) b.classList.toggle('on', b.dataset.lang === window.I18N.lang);
    $('#tbSub').textContent = t('launcher');
    $('#wMin').title = t('min');
    $('#wMax').title = t('max');
    $('#wClose').title = t('close');
    $('#dropText').textContent = t('mods_drop');
  }

  function renderAll() {
    renderTabs();
    renderHome();
    renderMods();
    renderDesign();
    requestAnimationFrame(syncEditor);
  }

  function wire() {
    for (const b of document.querySelectorAll('#langSeg button')) b.addEventListener('click', () => setLang(b.dataset.lang));
    $('#wMin').addEventListener('click', () => L.win.minimize());
    $('#wMax').addEventListener('click', () => L.win.maximize());
    $('#wClose').addEventListener('click', () => L.win.close());
    L.win.onState((s) => { $('#wMaxGl').className = s && s.maximized ? 'gl-rest' : 'gl-max'; setTimeout(syncEditor, 50); });
    window.addEventListener('resize', () => syncEditor());

    L.game.onProgress((p) => {
      if (!p) return;
      if (p.phase === 'done' || p.phase === 'error') return;
      if (!progress) progress = { phase: p.phase, received: 0, total: 0 };
      progress.phase = p.phase;
      if (typeof p.received === 'number') progress.received = p.received;
      if (typeof p.total === 'number') progress.total = p.total;
      updateProgressUI();
    });
    L.mods.onChanged((info) => {
      loadMods();
      if (info && info.file) {
        designStatus = t('installed_ok', { n: info.file });
        const el = $('#designStatus');
        if (el) el.textContent = designStatus;
      }
    });

    $('#fileInput').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (files.length) installFiles(files, false);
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
      if (files.length) installFiles(files, true);
    });
  }

  async function init() {
    wire();
    await refreshState();
    if (!S) return;
    window.I18N.setLang(S.lang);
    applyStatic();
    renderAll();
    refreshLatest();
    loadMods();
  }

  init();
})();
