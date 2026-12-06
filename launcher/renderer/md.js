'use strict';
// Markdown minimo para las notas de GitHub. Todo se construye con el DOM (nada de innerHTML).
(function () {
  const INLINE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s)<>]+)/g;

  function link(text, url, onLink) {
    const a = document.createElement('a');
    a.textContent = text;
    a.href = url;
    a.addEventListener('click', (e) => { e.preventDefault(); onLink(url); });
    return a;
  }

  function inline(parent, text, onLink) {
    let last = 0;
    text.replace(INLINE, (m, _g, idx) => {
      if (idx > last) parent.appendChild(document.createTextNode(text.slice(last, idx)));
      last = idx + m.length;
      if (m.startsWith('**')) {
        const b = document.createElement('strong'); b.textContent = m.slice(2, -2); parent.appendChild(b);
      } else if (m.startsWith('`')) {
        const c = document.createElement('code'); c.textContent = m.slice(1, -1); parent.appendChild(c);
      } else if (m.startsWith('[')) {
        const i = m.indexOf('](');
        parent.appendChild(link(m.slice(1, i), m.slice(i + 2, -1), onLink));
      } else {
        const pr = /\/pull\/(\d+)$/.exec(m);
        parent.appendChild(link(pr ? '#' + pr[1] : m, m, onLink));
      }
      return m;
    });
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }

  window.renderMarkdown = function (src, onLink) {
    const root = document.createElement('div');
    root.className = 'md';
    const text = String(src || '').replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>\n]+>/g, '');
    let para = [];
    let list = null;
    const flush = () => {
      if (para.length) { const p = document.createElement('p'); inline(p, para.join(' '), onLink); root.appendChild(p); para = []; }
    };
    for (const raw of text.split('\n')) {
      const line = raw.trimEnd();
      let m;
      if (!line.trim()) { flush(); list = null; continue; }
      if ((m = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line))) {
        flush(); list = null;
        const h = document.createElement('h3'); inline(h, m[2], onLink); root.appendChild(h);
      } else if ((m = /^\s*(?:[*+-]|\d+\.)\s+(.*)$/.exec(line))) {
        flush();
        if (!list) { list = document.createElement('ul'); root.appendChild(list); }
        const li = document.createElement('li'); inline(li, m[1], onLink); list.appendChild(li);
      } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
        flush(); list = null; root.appendChild(document.createElement('hr'));
      } else {
        list = null; para.push(line.trim());
      }
    }
    flush();
    return root;
  };
})();
