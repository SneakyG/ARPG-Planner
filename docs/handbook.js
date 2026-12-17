// Handbook ("Cẩm nang") renderer. Content lives in docs/data/handbook/<game>.json, never in this file.
// Schema (see README "Cẩm nang"):
//   meta: { game, version, leagueName, lastUpdated, title, intro, disclaimer, mapperStart, footer }
//   sections: [{ id, num, title, icon, audience: [..], status?: "partial"|"pending", blocks: [...] }]
//   block types: p, heading, list{items,ordered}, table{columns,rows}, callout{tone:info|tip|warn,title,text},
//     patch-note{version,text}, steps{title,steps}, checklist{id,title,items:[{id,text}]},
//     streamers{items:[{name,focus,classes,pros,cons}]}, accordion{title,summary,open,blocks}
// Inline text supports **bold** and `code`.
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  // Diacritic-insensitive text for search ("cam nang" finds "Cẩm nang").
  const fold1 = (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const fold = (s) => Array.from(String(s || '')).map(fold1).join('');

  let state = null; // { game, data, key }
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
  };
  // Checklist progress is keyed by game + version + league, so a new season starts with empty checklists.
  const ckKey = (list, item) => `arpg-handbook:${state.key}:${list}:${item}`;

  function block(b, sec, path) {
    const t = b.type;
    const wrap = (html, extra = '') => `<div class="gb gb-${esc(t)}" data-type="${esc(t)}"${extra}>${html}</div>`;
    if (t === 'p') return wrap(`<p>${inline(b.text)}</p>`);
    if (t === 'heading') return wrap(`<h3>${inline(b.text)}</h3>`);
    if (t === 'list') { const tag = b.ordered ? 'ol' : 'ul'; return wrap(`<${tag}>${(b.items || []).map((i) => `<li>${inline(i)}</li>`).join('')}</${tag}>`); }
    if (t === 'table') return wrap(`<div class="gtable"><table><thead><tr>${(b.columns || []).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${(b.rows || []).map((r) => `<tr>${r.map((c, i) => `<td data-col="${esc((b.columns || [])[i] || '')}">${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
    if (t === 'callout') {
      const tone = ['info', 'tip', 'warn'].includes(b.tone) ? b.tone : 'info';
      const label = b.title || { info: 'Lưu ý', tip: 'Mẹo', warn: 'Cảnh báo' }[tone];
      return wrap(`<div class="gcall ${tone}"><b class="gcall-t">${inline(label)}</b><div>${inline(b.text)}</div></div>`);
    }
    if (t === 'patch-note') return wrap(`<div class="gpatch"><span class="gpatch-v">Bản ${esc(b.version || state.data.meta.version)}</span><div>${inline(b.text)}</div></div>`, ` data-version="${esc(b.version || '')}"`);
    if (t === 'steps') return wrap(`<div class="gsteps">${b.title ? `<b class="gsteps-t">${inline(b.title)}</b>` : ''}<ol>${(b.steps || []).map((s) => `<li>${inline(s)}</li>`).join('')}</ol></div>`);
    if (t === 'checklist') {
      const items = b.items || [];
      const done = items.filter((i) => store.get(ckKey(b.id, i.id)) === '1').length;
      return wrap(`<div class="gcheck" data-list="${esc(b.id)}"><div class="gcheck-h"><b>${inline(b.title || 'Checklist')}</b><span class="gcheck-n" aria-live="polite">${done}/${items.length}</span><button type="button" class="gcheck-reset" data-ckreset="${esc(b.id)}">Đặt lại</button></div>
        <ul>${items.map((i) => { const id = `ck-${esc(sec.id)}-${esc(b.id)}-${esc(i.id)}`; return `<li><input type="checkbox" id="${id}" data-ck="${esc(b.id)}" data-item="${esc(i.id)}"${store.get(ckKey(b.id, i.id)) === '1' ? ' checked' : ''}><label for="${id}">${inline(i.text)}</label></li>`; }).join('')}</ul></div>`, ' data-checklist="1"');
    }
    if (t === 'streamers') return wrap(`<div class="gstreamers">${(b.items || []).map((s) => `<div class="gstreamer">
        <div class="gs-h"><b>${esc(s.name)}</b>${s.focus ? `<span class="gs-focus">${esc(s.focus)}</span>` : ''}</div>
        <div class="gs-cls">${(s.classes || []).map((c) => `<span>${esc(c)}</span>`).join('')}</div>
        <div class="gs-pro"><small>Điểm mạnh</small>${inline(s.pros)}</div>
        <div class="gs-con"><small>Nhược điểm</small>${inline(s.cons)}</div></div>`).join('')}</div>`);
    if (t === 'accordion') {
      const inner = (b.blocks || []).map((x, i) => block(x, sec, `${path}.${i}`)).join('');
      return wrap(`<details class="gacc"${b.open ? ' open' : ''} data-open="${b.open ? 1 : 0}"><summary><span class="gacc-t">${inline(b.title)}</span>${b.summary ? `<span class="gacc-s">${inline(b.summary)}</span>` : ''}</summary><div class="gacc-b">${inner}</div></details>`);
    }
    return '';
  }

  function section(s) {
    const pending = s.status === 'pending' || !(s.blocks || []).length;
    const label = s.num ? `Phần ${esc(s.num)}` : '';
    return `<section class="gsec" id="h-${esc(s.id)}" data-sec="${esc(s.id)}">
      <header class="gsec-h"><span class="gsec-i" aria-hidden="true">${esc(s.icon || '')}</span><div><div class="gsec-n">${label}${(s.audience || []).map((a) => `<span class="gaud">${esc(a)}</span>`).join('')}</div><h2>${inline(s.title)}</h2></div></header>
      ${pending ? `<div class="gpending">Đang cập nhật nội dung phần này.</div>` : (s.blocks || []).map((b, i) => block(b, s, String(i))).join('')}
      ${!pending && s.status === 'partial' ? `<div class="gpending">Phần này còn tiếp, đang cập nhật.</div>` : ''}
    </section>`;
  }

  function render(game, data) {
    const m = data.meta || {};
    state = { game, data, key: `${game}:${m.version || ''}:${m.leagueName || ''}`, q: '', patchOnly: false };
    const secs = data.sections || [];
    const date = m.lastUpdated ? new Date(m.lastUpdated + 'T00:00:00').toLocaleDateString('vi-VN') : '';
    const mapper = secs.find((s) => s.id === m.mapperStart);
    const toc = secs.map((s) => `<a href="#h-${esc(s.id)}" data-hjump="${esc(s.id)}" class="${s.status === 'pending' || !(s.blocks || []).length ? 'pend' : ''}"><span class="tn">${esc(s.num || '·')}</span><span class="tt">${inline(s.title)}</span></a>`).join('');
    return `<div class="hb" data-hb="${esc(game)}">
      <div class="phead"><div class="grow"><div class="eyebrow">Cẩm nang · bản ${esc(m.version || '')}</div><h1>${inline(m.title || 'Cẩm nang')}</h1>
        <div class="meta"><span class="badge">Bản ${esc(m.version || '?')}</span>${m.leagueName ? `<span>${esc(m.leagueName)}</span>` : ''}${date ? `<span>· cập nhật ${esc(date)}</span>` : ''}</div></div></div>
      ${m.intro ? `<p class="hb-intro">${inline(m.intro)}</p>` : ''}
      ${m.disclaimer ? `<div class="gpatch hb-disc"><span class="gpatch-v">Bản ${esc(m.version || '')}</span><div>${inline(m.disclaimer)}</div></div>` : ''}
      <div class="hb-tools" role="search">
        <select id="hb-toc" aria-label="Nhảy tới phần"><option value="">Mục lục…</option>${secs.map((s) => `<option value="${esc(s.id)}">${s.num ? 'Phần ' + esc(s.num) + ': ' : ''}${esc(s.title)}</option>`).join('')}</select>
        <input type="search" id="hb-q" placeholder="Tìm: tên orb, boss, act, strat…" aria-label="Tìm trong cẩm nang" autocomplete="off">
        <div class="hb-chips">
          <button type="button" class="hb-btn" id="hb-patch" aria-pressed="false">Chỉ xem lưu ý bản ${esc(m.version || '')}</button>
          <button type="button" class="hb-btn" data-hjump="@checklist">Checklist</button>
          ${mapper ? `<button type="button" class="hb-btn" data-hjump="${esc(mapper.id)}">Đã đi map → Phần ${esc(mapper.num)}</button>` : ''}
        </div>
        <span class="hb-count muted small" id="hb-count" aria-live="polite"></span>
      </div>
      <div class="hb-layout">
        <nav class="hb-toc" aria-label="Mục lục cẩm nang"><b>Mục lục</b>${toc}<button type="button" class="hb-resetall" data-ckresetall="1">Đặt lại mọi checklist</button></nav>
        <div class="hb-body" id="hb-body">${secs.map(section).join('')}<div class="empty" id="hb-none" hidden></div></div>
      </div>
      ${m.footer ? `<footer class="hb-foot muted small">${inline(m.footer)}</footer>` : ''}
    </div>`;
  }

  // ---------- Filtering (search + patch-only) works on the DOM, so scroll position and checkbox state stay put.
  function unmark(root) {
    root.querySelectorAll('mark.hl').forEach((mk) => { const p = mk.parentNode; p.replaceChild(document.createTextNode(mk.textContent), mk); p.normalize(); });
  }
  function mark(root, q) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('summary, .gb') && !n.parentElement.closest('button, select, option') && n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const n of nodes) {
      const chars = Array.from(n.nodeValue);
      let folded = '';
      const at = []; // folded index -> original char index
      chars.forEach((c, i) => { const f = fold1(c); for (let k = 0; k < f.length; k++) at.push(i); folded += f; });
      const hits = [];
      let i = folded.indexOf(q);
      while (i >= 0) { hits.push([at[i], at[i + q.length - 1] + 1]); i = folded.indexOf(q, i + q.length); }
      if (!hits.length) continue;
      const frag = document.createDocumentFragment();
      let last = 0;
      for (const [a, b] of hits) {
        if (a < last) continue;
        frag.appendChild(document.createTextNode(chars.slice(last, a).join('')));
        const mk = document.createElement('mark'); mk.className = 'hl'; mk.textContent = chars.slice(a, b).join(''); frag.appendChild(mk);
        last = b;
      }
      frag.appendChild(document.createTextNode(chars.slice(last).join('')));
      n.parentNode.replaceChild(frag, n);
    }
  }
  function apply() {
    const body = document.getElementById('hb-body');
    if (!body || !state) return;
    unmark(body);
    const q = fold(state.q.trim());
    const filtering = !!q || state.patchOnly;
    let shown = 0;
    // A block matches if (patch-only) it is a patch-note and (search) its text contains q.
    const match = (el) => (!state.patchOnly || el.dataset.type === 'patch-note') && (!q || fold(el.textContent).includes(q));
    body.querySelectorAll('.gsec').forEach((sec) => {
      let any = false;
      const titleHit = q && !state.patchOnly && fold(sec.querySelector('.gsec-h').textContent).includes(q);
      sec.querySelectorAll(':scope > .gb').forEach((b) => {
        let ok;
        if (b.dataset.type === 'accordion') {
          const det = b.querySelector('details');
          const kids = [...det.querySelectorAll(':scope > .gacc-b .gb')].filter((k) => k.dataset.type !== 'accordion');
          const headHit = q && !state.patchOnly && fold(det.querySelector('summary').textContent).includes(q);
          let kidHit = false;
          kids.forEach((k) => { const h = !filtering || headHit || titleHit || match(k); k.hidden = !h; kidHit = kidHit || (filtering && match(k)); });
          ok = !filtering || titleHit || headHit || kidHit;
          det.open = filtering ? ok : det.dataset.open === '1';
        } else ok = !filtering || titleHit || match(b);
        b.hidden = !ok;
        if (ok && filtering) { any = true; shown++; }
      });
      sec.querySelectorAll('.gpending').forEach((p) => (p.hidden = filtering));
      sec.hidden = filtering && !any;
      const tl = document.querySelector(`.hb-toc a[data-hjump="${sec.dataset.sec}"]`);
      if (tl) tl.classList.toggle('dim', filtering && !any);
    });
    // Keep the sub-heading above each visible block, so a hit still shows which topic it belongs to.
    if (filtering) body.querySelectorAll('.gb:not([hidden])').forEach((b) => {
      if (b.dataset.type === 'heading') return;
      let h = b.previousElementSibling;
      while (h && !(h.classList.contains('gb') && h.dataset.type === 'heading')) h = h.previousElementSibling;
      if (h) h.hidden = false;
    });
    if (q) mark(body, q);
    const none = document.getElementById('hb-none');
    none.hidden = !filtering || shown > 0;
    none.textContent = state.patchOnly && !q ? `Chưa có lưu ý bản ${state.data.meta.version || ''} nào trong các phần đã có nội dung.` : 'Không tìm thấy nội dung khớp.';
    const c = document.getElementById('hb-count');
    if (c) c.textContent = filtering ? `${shown} mục khớp` : '';
  }

  // ---------- TOC: jump without changing the route, highlight the section being read.
  let spy = null;
  let hold = 0; // time of the last TOC jump: the spy waits until the smooth scroll has finished
  const setOn = (id) => document.querySelectorAll('.hb-toc a[data-hjump]').forEach((a) => a.classList.toggle('on', a.dataset.hjump === id));
  function headerH() { return document.querySelector('header.bar')?.offsetHeight || 0; }
  function jump(id) {
    if (id === '@checklist') {
      if (state.q || state.patchOnly) { state.q = ''; state.patchOnly = false; const i = document.getElementById('hb-q'); if (i) i.value = ''; document.getElementById('hb-patch')?.setAttribute('aria-pressed', 'false'); apply(); }
      const el = document.querySelector('.hb-body .gb[data-checklist]');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const el = document.getElementById('h-' + id);
    if (!el) return;
    if (el.hidden) { state.q = ''; state.patchOnly = false; const i = document.getElementById('hb-q'); if (i) i.value = ''; document.getElementById('hb-patch')?.setAttribute('aria-pressed', 'false'); apply(); }
    setOn(id); hold = Date.now();
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    try { history.replaceState(null, '', `#/${state.game}/handbook/${id}`); } catch {}
  }
  function mount(initial) {
    document.documentElement.style.setProperty('--hdr', headerH() + 'px');
    if (spy) spy.disconnect();
        const seen = new Map();
    spy = new IntersectionObserver((ents) => {
      ents.forEach((e) => seen.set(e.target.dataset.sec, e.isIntersecting ? e.boundingClientRect.top : null));
      let cur = null, best = Infinity;
      seen.forEach((top, id) => { if (top != null && Math.abs(top) < best) { best = Math.abs(top); cur = id; } });
      if (cur && Date.now() - hold > 1200) setOn(cur);
    }, { rootMargin: `-${headerH() + 10}px 0px -55% 0px` });
    document.querySelectorAll('.gsec').forEach((s) => spy.observe(s));
    if (initial) requestAnimationFrame(() => { const el = document.getElementById('h-' + initial); if (el) { setOn(initial); hold = Date.now(); el.scrollIntoView({ block: 'start' }); } });
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-hjump], #hb-patch, [data-ckreset], [data-ckresetall]');
    if (!t || !state) return;
    if (t.dataset.hjump) { e.preventDefault(); jump(t.dataset.hjump); return; }
    if (t.id === 'hb-patch') { state.patchOnly = !state.patchOnly; t.setAttribute('aria-pressed', String(state.patchOnly)); apply(); return; }
    const lists = t.dataset.ckresetall ? [...document.querySelectorAll('.gcheck')] : [document.querySelector(`.gcheck[data-list="${CSS.escape(t.dataset.ckreset)}"]`)];
    if (t.dataset.ckresetall && !confirmReset()) return;
    lists.filter(Boolean).forEach((l) => l.querySelectorAll('input[data-ck]').forEach((c) => { c.checked = false; store.set(ckKey(c.dataset.ck, c.dataset.item), null); }));
    lists.filter(Boolean).forEach(count);
  });
  // Reset-all asks inline (no browser dialog): first click arms the button, second click within 4 s resets.
  let armed = 0;
  function confirmReset() {
    const b = document.querySelector('[data-ckresetall]');
    if (Date.now() - armed < 4000) { armed = 0; if (b) b.textContent = 'Đặt lại mọi checklist'; return true; }
    armed = Date.now();
    if (b) { b.textContent = 'Bấm lần nữa để xác nhận'; setTimeout(() => { if (Date.now() - armed >= 3900 && b.isConnected) b.textContent = 'Đặt lại mọi checklist'; }, 4000); }
    return false;
  }
  function count(list) {
    const all = list.querySelectorAll('input[data-ck]');
    list.querySelector('.gcheck-n').textContent = `${[...all].filter((c) => c.checked).length}/${all.length}`;
  }
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (!state) return;
    if (t.matches && t.matches('input[data-ck]')) { store.set(ckKey(t.dataset.ck, t.dataset.item), t.checked ? '1' : null); count(t.closest('.gcheck')); }
    if (t.id === 'hb-toc' && t.value) { jump(t.value); t.value = ''; }
  });
  let timer;
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'hb-q' || !state) return;
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = e.target.value; apply(); }, 150);
  });
  window.addEventListener('resize', () => document.documentElement.style.setProperty('--hdr', headerH() + 'px'));

  window.Handbook = { render, mount };
})();
