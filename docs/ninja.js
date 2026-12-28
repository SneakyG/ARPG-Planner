// "Gợi ý từ poe.ninja" (Ninja Gear Sync): panels on build cards and on Craft / Mua đồ / Tự farm cards, the sync button,
// the review dialog and Path of Building import. Rules and parsing are in ninja-core.js.
//
// Nothing here changes a build, a guide or a recipe. A suggestion becomes part of the visitor's own gear list only
// after "Áp dụng" in the review dialog, and every apply can be undone. Browser storage, per gameId:
//   ninja_cache_<id>            last good snapshot
//   ninja_dismissed_<id>        { key: {at, price} }
//   ninja_applied_history_<id>  [{ id, at, buildId, stage, slot, item, prev, undone }]
//   ninja_pob_<id>              { buildId: [sample] } from pasted Path of Building codes
(function () {
  const N = window.NinjaCore;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = (t) => (t && !isNaN(Date.parse(t)) ? new Date(t).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: '2-digit' }) : 'chưa rõ');
  const STALE_H = 12;
  let app = null; // { getJSON, repo(), rerender(), games } from app.js

  // ---------- Storage ----------
  const key = (kind, g) => `ninja_${kind}_${N.GAME_ID[g]}`;
  function read(kind, g, def) { try { const v = JSON.parse(localStorage.getItem(key(kind, g))); return v && typeof v === 'object' && Array.isArray(v) === Array.isArray(def) ? v : def; } catch { return def; } }
  function write(kind, g, v) { try { localStorage.setItem(key(kind, g), JSON.stringify(v)); return true; } catch { return false; } }

  // ---------- State per game ----------
  const G = {};
  const st = (g) => (G[g] = G[g] || { snap: null, from: '', msg: '', tone: '', busy: false, onlyNew: false, builds: [], loaded: false });
  let hideWarn = false;
  const recipes = new Map(); // recipe id → recipe, for the card panels on screen

  // ---------- Fetch: own site file written by GitHub Actions. Timeout, 2 light retries, schema check, cached copy. ----------
  async function fetchSnap(g, fresh) {
    let last = '';
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((r) => setTimeout(r, i * 1200));
      try {
        const res = await fetch(`data/${g}-ninja.json${fresh ? '?t=' + Date.now() : ''}`, { cache: fresh ? 'no-store' : 'no-cache', signal: AbortSignal.timeout(12000) });
        if (res.status === 404) return { missing: true };
        if (!res.ok) { last = `máy chủ báo lỗi ${res.status}`; continue; }
        const d = await res.json();
        const bad = N.valid(d, g);
        if (bad) return { error: `snapshot không hợp lệ (${bad})` };
        return { d };
      } catch (e) { last = e.name === 'TimeoutError' ? 'quá thời gian chờ' : e instanceof SyntaxError ? 'dữ liệu không đọc được' : 'lỗi mạng'; }
    }
    return { error: last };
  }
  async function load(g, builds) {
    const s = st(g);
    s.builds = builds || [];
    if (s.loaded || !N.ADAPTERS[g].ok) return;
    s.loaded = true;
    await pull(g, false);
  }
  async function pull(g, fresh) {
    const s = st(g), before = s.snap?.snapshotAt || '';
    const r = await fetchSnap(g, fresh);
    if (r.d) {
      s.snap = r.d; s.from = 'live'; write('cache', g, r.d);
      const h = (Date.now() - Date.parse(r.d.snapshotAt)) / 3600e3;
      s.tone = h > STALE_H ? 'warn' : '';
      s.msg = h > STALE_H ? `Snapshot đã ${Math.round(h)} giờ tuổi, giá có thể đã đổi.` : fresh ? (r.d.snapshotAt === before ? 'Đang là snapshot mới nhất.' : 'Đã đồng bộ snapshot mới.') : '';
      return;
    }
    const c = read('cache', g, {});
    if (!N.valid(c, g)) { s.snap = c; s.from = 'cache'; }
    s.tone = 'warn';
    s.msg = r.missing ? 'Trang chưa có snapshot poe.ninja cho game này.' : `Không lấy được snapshot mới: ${r.error}.`;
    if (s.snap) s.msg += ` Đang dùng bản đã lưu lúc ${when(s.snap.snapshotAt)}.`;
  }

  // ---------- Suggestions and review state ----------
  const all = (g, b) => N.suggestions(st(g).snap, read('pob', g, {})[b.id], b);
  const history = (g) => read('applied_history', g, []).filter((h) => h && h.item && h.buildId);
  const active = (g) => history(g).filter((h) => !h.undone);
  function current(g, buildId, stage, slot) { return active(g).filter((h) => h.buildId === buildId && h.stage === stage && h.slot === slot).pop() || null; }
  // What the visitor has approved for a build, one item per slot (several for rings, flasks and jewels).
  function loadout(g, buildId) {
    const m = new Map();
    for (const h of active(g)) if (h.buildId === buildId) m.set([h.stage, h.slot, N.MULTI.has(h.slot) ? h.item.name : ''].join('|'), h);
    return [...m.values()];
  }
  const isApplied = (g, x) => loadout(g, x.buildId).some((h) => h.item.key === x.key);
  const fresh = (g, list) => { const dis = read('dismissed', g, {}); return list.filter((x) => !dis[x.key] && !isApplied(g, x)); };
  const keepBuild = (g, b) => !st(g).onlyNew || !N.ADAPTERS[g].ok || fresh(g, all(g, b)).length > 0;

  const price = (g, x) => (x.price?.price != null ? `${N.fmt(x.price.price)} ${st(g).snap?.unit || ''}${x.price.div >= 1 ? ` (${N.fmt(x.price.div)} div)` : ''}` : '');
  const share = (x) => (x.share ? `${Math.round((x.share.n / x.share.of) * 100)}% (${x.share.n}/${x.share.of} nhân vật bạn nhập)` : '');

  // One suggestion row. `builds` is set on recipe cards, where one item can suit several builds.
  function row(g, x, builds) {
    const pr = price(g, x);
    return `<li class="nj-row">
      <div class="nj-main"><span class="nj-slot">${esc(N.SLOTS[x.slot])}</span><b>${esc(x.name)}</b>${x.base && !x.name.includes(x.base) ? ` <span class="muted">${esc(x.base)}</span>` : ''}
        <span class="nj-conf c-${x.conf}">${esc(N.CONF[x.conf])}</span></div>
      <div class="nj-facts">${[share(x) && `Tỷ lệ dùng: ${share(x)}`, pr && `Giá: ${pr}`, x.price?.listings != null && `${x.price.listings} món đang rao`].filter(Boolean).map((t) => `<span>${esc(t)}</span>`).join('')}</div>
      ${x.mods.length ? `<div class="nj-mods">${x.mods.slice(0, 2).map(esc).join(' · ')}</div>` : ''}
      <div class="nj-why">${esc(builds ? `${builds.length}/${st(g).builds.length} build trên trang có nhắc: ${builds.map((b) => b.name).slice(0, 3).join(', ')}${builds.length > 3 ? '…' : ''}.` : x.reason)}</div>
      ${x.warnings.length ? `<div class="nj-warn">${x.warnings.map(esc).join(' ')}</div>` : ''}
      <div class="nj-act"><button type="button" class="hb-btn" data-nj="diff" data-k="${esc(x.key)}"${builds ? ` data-builds="${esc(builds.map((b) => b.id).join('~'))}"` : ''}>Xem diff</button><button type="button" class="hb-btn nj-go" data-nj="diff" data-k="${esc(x.key)}" data-focus="apply"${builds ? ` data-builds="${esc(builds.map((b) => b.id).join('~'))}"` : ''}>Áp dụng vào build</button><button type="button" class="cf-clear" data-nj="skip" data-k="${esc(x.key)}"${builds ? ` data-builds="${esc(builds.map((b) => b.id).join('~'))}"` : ''}>Bỏ qua</button></div>
    </li>`;
  }
  const lock = '<div class="nj-lock"><b>Leveling: giữ cố định theo guide/patch note.</b> Người chơi trên poe.ninja phần lớn đã qua cày cấp, nên gear ở đó không dùng làm gợi ý leveling.</div>';
  function unsupported(g) {
    return `<div class="nj-lock"><b>Chưa hỗ trợ auto-sync.</b> ${esc(N.ADAPTERS[g].reason)} Dùng <a href="#/${g}/craft/buy">Mua đồ</a> hoặc <a href="#/${g}/craft/farm">Tự farm</a>, hai phần này cập nhật bằng AI theo mùa.</div>`;
  }
  const stamp = (g) => { const s = st(g).snap; return s ? `Nguồn giá: <a href="${esc(s.source)}" target="_blank" rel="noopener">poe.ninja ↗</a>, league ${esc(s.league)}, snapshot ${esc(when(s.snapshotAt))}. poe.ninja không cho trang khác dùng số liệu ladder, nên tỷ lệ dùng chỉ có khi bạn nhập mã PoB.` : 'Chưa có snapshot giá từ poe.ninja.'; };

  // ---------- Panel on a build card / build page ----------
  function buildPanel(g, b, open) {
    const attr = `data-njp="build" data-g="${g}" data-id="${esc(b.id)}"`;
    if (!N.ADAPTERS[g].ok) return `<details class="nj" ${attr}${open ? ' open' : ''}><summary>Gợi ý từ poe.ninja <span class="nj-n off">Chưa hỗ trợ</span></summary><div class="nj-b">${unsupported(g)}</div></details>`;
    const list = all(g, b), news = fresh(g, list), mine = loadout(g, b.id), dis = read('dismissed', g, {}), hidden = list.filter((x) => dis[x.key]).length;
    const pob = (read('pob', g, {})[b.id] || []).length, noisy = news.filter((x) => x.conf === 'low').length;
    const part = (stage) => {
      const own = mine.filter((h) => h.stage === stage), nw = news.filter((x) => x.stage === stage);
      return `<section><h4>${N.STAGES[stage]}</h4>
        ${own.length ? `<div class="nj-own"><h5>Bạn đã áp dụng</h5><ul>${own.map((h) => `<li><span class="nj-slot">${esc(N.SLOTS[h.slot])}</span><b>${esc(h.item.name)}</b> <span class="muted small">${esc(when(h.at))}</span> <button type="button" class="cf-clear" data-nj="undo" data-h="${esc(h.id)}">Hoàn tác</button></li>`).join('')}</ul></div>` : ''}
        ${nw.length ? `<h5>Đề xuất mới</h5><ul class="nj-list">${nw.slice(0, 8).map((x) => row(g, x)).join('')}</ul>${nw.length > 8 ? `<p class="muted small">Còn ${nw.length - 8} gợi ý nữa. Áp dụng hoặc bỏ qua để xem tiếp.</p>` : ''}` : own.length ? '' : '<p class="muted small">Chưa có gợi ý mới.</p>'}</section>`;
    };
    return `<details class="nj" ${attr}${open ? ' open' : ''}><summary>Gợi ý từ poe.ninja ${news.length ? `<span class="nj-n">${news.length} mới</span>` : '<span class="nj-n off">0 mới</span>'}${mine.length ? `<span class="nj-n own">${mine.length} đã áp dụng</span>` : ''}${st(g).snap ? `<span class="muted small">${esc(when(st(g).snap.snapshotAt))}</span>` : ''}${noisy ? `<span class="nj-noise">${noisy} gợi ý độ tin cậy thấp</span>` : ''}</summary>
      <div class="nj-b">${lock}${part('mid')}${part('endgame')}
        <div class="nj-foot"><button type="button" class="hb-btn" data-nj="pob" data-id="${esc(b.id)}">Nhập mã PoB${pob ? ` (đang có ${pob})` : ''}</button>${hidden ? `<button type="button" class="cf-clear" data-nj="unskip" data-id="${esc(b.id)}">Hiện lại ${hidden} mục đã bỏ qua</button>` : ''}</div>
        <p class="muted small">Giai đoạn được suy theo giá: từ 1 divine trở lên là Endgame. ${stamp(g)}</p></div></details>`;
  }

  // ---------- Panel on a Craft / Mua đồ / Tự farm card ----------
  function forCard(g, r) {
    if (r.stage === 'early' || !N.ADAPTERS[g].ok) return [];
    const m = new Map();
    for (const b of st(g).builds) {
      if (!window.CraftCore.recipeFitsBuild(r, b)) continue;
      for (const x of fresh(g, all(g, b))) {
        if (x.stage !== r.stage || !N.slotFits(x.slot, r)) continue;
        const k = x.slot + '|' + x.name, e = m.get(k);
        if (e) e.builds.push(b); else m.set(k, { x, builds: [b] });
      }
    }
    return [...m.values()].sort((a, b) => b.builds.length - a.builds.length).slice(0, 5);
  }
  function cardPanel(g, r, open) {
    recipes.set(r.id, r);
    const attr = `data-njp="card" data-g="${g}" data-id="${esc(r.id)}"`;
    if (r.stage === 'early') return `<div class="nj" ${attr}>${lock}</div>`;
    if (!N.ADAPTERS[g].ok) return `<details class="nj" ${attr}${open ? ' open' : ''}><summary>Gợi ý từ poe.ninja <span class="nj-n off">Chưa hỗ trợ</span></summary><div class="nj-b">${unsupported(g)}</div></details>`;
    const list = forCard(g, r);
    return `<details class="nj" ${attr}${open ? ' open' : ''}><summary>Gợi ý từ poe.ninja <span class="nj-n${list.length ? '' : ' off'}">${list.length} mới</span>${st(g).snap ? `<span class="muted small">${esc(when(st(g).snap.snapshotAt))}</span>` : ''}</summary>
      <div class="nj-b">${list.length ? `<ul class="nj-list">${list.map((e) => row(g, e.x, e.builds)).join('')}</ul>` : '<p class="muted small">Chưa có gợi ý mới cho loại đồ và giai đoạn này.</p>'}<p class="muted small">${stamp(g)}</p></div></details>`;
  }
  function cardBadge(g, r) { const n = forCard(g, r).length; return `<span class="cft-nj" data-njp="badge" data-g="${g}" data-id="${esc(r.id)}"${n ? '' : ' hidden'}>${n} gợi ý poe.ninja</span>`; }
  const keepCard = (g, r) => !st(g).onlyNew || !N.ADAPTERS[g].ok || forCard(g, r).length > 0;

  // ---------- Toolbar ----------
  function toolbar(g, what) {
    const s = st(g), A = N.ADAPTERS[g], repo = app?.repo();
    if (!A.ok) return `<div class="nj-bar" data-njp="bar" data-g="${g}" data-id="${what}"><span class="nj-msg"><b>poe.ninja: chưa hỗ trợ auto-sync.</b> ${esc(A.reason)}</span></div>`;
    return `<div class="nj-bar" data-njp="bar" data-g="${g}" data-id="${what}">
      <button type="button" class="hb-btn" data-nj="sync"${s.busy ? ' disabled' : ''}>${s.busy ? '<span class="spin"></span> Đang đồng bộ…' : 'Đồng bộ poe.ninja'}</button>
      <button type="button" class="cf-chip" data-nj="only" aria-pressed="${s.onlyNew}">${what === 'builds' ? 'Chỉ xem build có gợi ý mới' : 'Chỉ xem thẻ có gợi ý mới'}</button>
      <button type="button" class="cf-chip" data-nj="warn" aria-pressed="${!hideWarn}">Cảnh báo độ tin cậy</button>
      <span class="nj-msg${s.tone ? ' ' + s.tone : ''}" role="status">${s.msg ? esc(s.msg) + ' ' : ''}${s.snap && !s.msg.includes('đã lưu') ? `Snapshot ${esc(when(s.snap.snapshotAt))}.` : ''}${s.tone === 'warn' && repo ? ` <a href="${esc(repo)}" target="_blank" rel="noopener">Chạy workflow ↗</a> với scope <code>prices</code>, game <code>${g}</code>.` : ''}</span></div>`;
  }
  const findBuild = (g, id) => st(g).builds.find((b) => b.id === id);
  // Redraw only the panels, so the page keeps its place and its open cards.
  function refresh() {
    document.querySelectorAll('[data-njp]').forEach((el) => {
      const { njp, g, id } = el.dataset, open = !!el.open;
      let html = '';
      if (njp === 'bar') html = toolbar(g, id);
      if (njp === 'build') { const b = findBuild(g, id); if (b) html = buildPanel(g, b, open); }
      if (njp === 'card' && recipes.has(id)) html = cardPanel(g, recipes.get(id), open);
      if (njp === 'badge' && recipes.has(id)) html = cardBadge(g, recipes.get(id));
      if (html) el.outerHTML = html;
    });
    document.body.classList.toggle('nj-nowarn', hideWarn);
  }

  // ---------- Review dialog ----------
  let review = null; // { g, options: [suggestion per build], i, card, guides, done }
  function dialog(id) {
    let d = document.getElementById(id);
    if (!d) { d = document.createElement('dialog'); d.id = id; d.className = 'nj-dlg'; d.setAttribute('aria-labelledby', id + '-h'); document.body.appendChild(d); }
    return d;
  }
  async function siteGuides(g, x) {
    const b = findBuild(g, x.buildId), out = [];
    await Promise.all([['craft', 'Craft', ''], ['trade', 'Mua', '/buy'], ['target', 'Farm', '/farm']].map(async ([kind, label, path]) => {
      const d = await app.load(g, kind).catch(() => ({}));
      for (const r of d.recipes || []) if (r.stage === x.stage && N.slotFits(x.slot, r, true) && b && window.CraftCore.recipeFitsBuild(r, b)) out.push({ kind, label, path, title: r.title });
    }));
    return out;
  }
  async function openDiff(g, k, buildIds, cardId, focus) {
    const base = k.split('|'), ids = buildIds || [base[0]];
    const options = ids.map((id) => { const b = findBuild(g, id); return b && all(g, b).find((x) => x.key === [id, ...base.slice(1)].join('|')); }).filter(Boolean);
    if (!options.length) return;
    review = { g, options, i: 0, card: cardId ? recipes.get(cardId) : null, guides: [], done: null };
    const d = dialog('nj-diff');
    drawDiff();
    if (d.showModal) d.showModal(); else d.setAttribute('open', '');
    d.querySelector(focus === 'apply' ? '[data-nj=apply]' : '[data-nj=close]')?.focus();
    const mine = review;
    mine.guides = await siteGuides(g, options[0]);
    if (review === mine && d.open) drawDiff();
  }
  function drawDiff() {
    const { g, options, i, card, guides, done } = review, x = options[i], unit = st(g).snap?.unit || '';
    const cur = N.MULTI.has(x.slot) ? null : current(g, x.buildId, x.stage, x.slot), c = done ? done.prev : cur?.item;
    const g3 = guides.filter((r) => r.title !== card?.title).slice(0, 4);
    const imp = N.impact(c, x, unit, [card?.steps && N.slotFits(x.slot, card, true) ? card?.title : null, ...guides.filter((r) => r.kind === 'craft').map((r) => r.title)].filter(Boolean));
    dialog('nj-diff').innerHTML = `<div class="cf-dh"><h2 id="nj-diff-h">So sánh và duyệt nâng cấp</h2><button type="button" class="cf-x" data-nj="close" aria-label="Đóng">×</button></div>
      ${options.length > 1 ? `<label class="nj-pick">Áp dụng cho build<select id="nj-build">${options.map((o, n) => `<option value="${n}"${n === i ? ' selected' : ''}>${esc(o.buildName)}</option>`).join('')}</select></label>` : `<p class="muted nj-for">${esc(x.buildName)}</p>`}
      <p class="muted small nj-for">${esc(N.STAGES[x.stage])} · ${esc(N.SLOTS[x.slot])}</p>
      <div class="nj-cols">
        <section><h3>Hiện tại</h3>
          ${c ? `<p><b>${esc(c.name)}</b>${c.base && !c.name.includes(c.base) ? `<br><span class="muted">${esc(c.base)}</span>` : ''}</p>${c.mods?.length ? `<ul>${c.mods.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}<p class="muted small">Món bạn đã áp dụng trước đó.</p>` : '<p>Chưa chốt món nào cho ô này, build đang theo hướng dẫn gốc.</p>'}
          ${card ? `<p><b>Thẻ đang xem:</b> ${esc(card.title)}</p>` : ''}
          ${g3.length ? `<p class="small"><b>Hướng dẫn hiện có cho ô này</b></p><ul>${g3.map((r) => `<li>${esc(r.label)}: <a href="#/${g}/craft${r.path}" data-nj="close">${esc(r.title)}</a></li>`).join('')}</ul>` : ''}</section>
        <section class="nj-new"><h3>Đề xuất</h3>
          <p><b>${esc(x.name)}</b>${x.base && !x.name.includes(x.base) ? `<br><span class="muted">${esc(x.base)}</span>` : ''} <span class="nj-conf c-${x.conf}">${esc(N.CONF[x.conf])}</span></p>
          ${x.mods.length ? `<ul>${x.mods.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}
          <p class="small">${[share(x) && `Tỷ lệ dùng: ${share(x)}`, price(g, x) && `Giá tham khảo: ${price(g, x)}`, x.price?.change != null && `7 ngày: ${x.price.change > 0 ? '+' : ''}${x.price.change}%`].filter(Boolean).map(esc).join('<br>')}</p>
          <p class="small">${esc(x.reason)}</p>
          ${x.warnings.length ? `<p class="nj-warnbox small">${x.warnings.map(esc).join(' ')}</p>` : ''}
          <p class="muted small">Nguồn: ${x.kind === 'pob' ? 'mã PoB bạn nhập' : 'guide của build + giá poe.ninja'}, ${esc(when(x.at))}</p></section>
      </div>
      ${imp.length ? `<h3>Tác động dự kiến</h3><ul class="nj-imp">${imp.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      <div id="nj-err" class="err" role="alert"></div>
      <div class="nj-end">${done ? `<span class="nj-ok" role="status">Đã áp dụng vào danh sách gear của bạn.</span><button type="button" class="btn ghost" data-nj="undo" data-h="${esc(done.id)}">Hoàn tác</button><button type="button" class="btn" data-nj="close">Xong</button>`
        : `<button type="button" class="btn ghost" data-nj="keep">Giữ nguyên</button><button type="button" class="btn" data-nj="apply">Áp dụng</button>`}</div>
      <p class="muted small">Chỉ lưu trên trình duyệt này. Build, guide và công thức gốc trên trang không bị sửa.</p>`;
  }
  function apply() {
    const { g, options, i } = review, x = options[i];
    const prev = N.MULTI.has(x.slot) ? null : current(g, x.buildId, x.stage, x.slot);
    const h = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: new Date().toISOString(), buildId: x.buildId, buildName: x.buildName, stage: x.stage, slot: x.slot, item: x, prev: prev ? prev.item : null };
    if (!write('applied_history', g, [...history(g), h].slice(-200))) { document.getElementById('nj-err').textContent = 'Trình duyệt không cho lưu (đầy bộ nhớ hoặc chế độ riêng tư). Chưa áp dụng.'; return; }
    review.done = h; drawDiff(); refresh();
    document.querySelector('#nj-diff [data-nj=undo]')?.focus();
  }
  // Undo marks the entry instead of deleting it; the previously applied item of that slot becomes current again.
  function undo(g, id) {
    write('applied_history', g, history(g).map((h) => (h.id === id ? { ...h, undone: new Date().toISOString() } : h)));
    if (review?.done?.id === id) { review.done = null; drawDiff(); }
    refresh();
  }

  // ---------- Path of Building import ----------
  async function decodePob(code, g) {
    const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const rd = new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    const parts = []; let size = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; size += value.length; if (size > 8e6) { rd.cancel(); throw new Error('mã quá lớn'); } parts.push(value); }
    const doc = new DOMParser().parseFromString(await new Blob(parts).text(), 'text/xml'), root = doc.documentElement;
    if (!/^PathOfBuilding2?$/.test(root?.nodeName || '')) throw new Error('không phải mã Path of Building');
    if (root.nodeName !== N.ADAPTERS[g].pobRoot) throw new Error(`mã này của ${root.nodeName === 'PathOfBuilding2' ? 'PoE 2' : 'PoE 1'}, không phải game đang chọn`);
    const b = root.querySelector('Build'), level = +(b?.getAttribute('level') || 0), items = root.querySelector('Items');
    if (level < 68) throw new Error(`nhân vật level ${level || '?'} còn đang leveling nên không dùng làm gợi ý`);
    const byId = new Map([...(items?.querySelectorAll('Item') || [])].map((e) => [e.getAttribute('id'), N.parseItem(e.textContent)]));
    const setId = items?.getAttribute('activeItemSet'), set = [...(items?.querySelectorAll('ItemSet') || [])].find((e) => e.getAttribute('id') === setId) || items;
    const gear = [...(set?.querySelectorAll('Slot') || [])].map((e) => ({ slot: N.pobSlot(e.getAttribute('name') || ''), it: byId.get(e.getAttribute('itemId')) }))
      .filter((e) => e.slot && e.it && ['UNIQUE', 'RARE'].includes(e.it.rarity)).map((e) => ({ slot: e.slot, ...e.it }));
    if (!gear.length) throw new Error('không thấy trang bị trong mã');
    return { cls: b.getAttribute('ascendClassName') || b.getAttribute('className') || '', level, stage: level >= 90 ? 'endgame' : 'mid', at: new Date().toISOString(), sig: code.slice(0, 24) + code.length + code.slice(-24), items: gear };
  }
  function openPob(g, id) {
    const b = findBuild(g, id), n = (read('pob', g, {})[id] || []).length, d = dialog('nj-pob');
    d.dataset.g = g; d.dataset.id = id;
    d.innerHTML = `<form id="nj-pobf"><div class="cf-dh"><h2 id="nj-pob-h">Nhập gear từ mã PoB</h2><button type="button" class="cf-x" data-nj="close" aria-label="Đóng">×</button></div>
      <p class="muted nj-for">${esc(b?.name || '')}</p>
      <p class="small">Mở nhân vật cùng build trên poe.ninja, bấm sao chép mã import cho Path of Building rồi dán vào đây, mỗi mã một dòng. Dán từ 5 nhân vật trở lên thì tỷ lệ dùng mới đáng tham khảo.</p>
      <label>Mã Path of Building<textarea name="codes" rows="6" spellcheck="false" placeholder="eNrtPWtz2ziS…"></textarea></label>
      <p class="muted small">Mã được đọc ngay trên trình duyệt, không gửi đi đâu. Level 90 trở lên tính là Endgame, 68–89 là Mid-game, dưới 68 bị bỏ qua.</p>
      <div id="nj-pobm" role="status"></div>
      <div class="nj-end">${n ? `<button type="button" class="cf-clear" data-nj="clearpob">Xóa ${n} mẫu đã nhập</button>` : ''}<button type="submit" class="btn">Đọc mã</button></div></form>`;
    if (!d.open) { if (d.showModal) d.showModal(); else d.setAttribute('open', ''); }
    d.querySelector('textarea').focus();
  }
  async function submitPob(form) {
    const d = form.closest('dialog'), { g, id } = d.dataset, out = d.querySelector('#nj-pobm'), b = findBuild(g, id);
    const codes = form.elements.codes.value.split(/\s+/).filter(Boolean).slice(0, 20);
    if (!codes.length) { out.innerHTML = '<p class="err">Dán ít nhất một mã.</p>'; return; }
    const pob = read('pob', g, {}), list = [...(pob[id] || [])], bad = [], odd = new Set(); let ok = 0;
    for (const [i, c] of codes.entries()) {
      try {
        if (/^https?:/i.test(c)) throw new Error('đây là đường link, hãy dán mã import');
        const s = await decodePob(c, g);
        if (list.some((x) => x.sig === s.sig)) throw new Error('mã này đã nhập rồi');
        if (s.cls && !window.CraftCore.fold(b.class + ' ' + b.name).includes(window.CraftCore.fold(s.cls))) odd.add(s.cls);
        list.push(s); ok++;
      } catch (e) { bad.push(`Mã ${i + 1}: ${/atob|decode|incorrect|invalid|corrupt/i.test(e.message) || e instanceof TypeError || e.name === 'InvalidCharacterError' ? 'không đọc được, có thể chép thiếu' : e.message}.`); }
    }
    if (ok) { pob[id] = list.slice(-20); if (!write('pob', g, pob)) { out.innerHTML = '<p class="err">Trình duyệt không cho lưu. Chưa nhập được mã nào.</p>'; return; } refresh(); form.elements.codes.value = ''; }
    out.innerHTML = `<p>${ok ? `Đã nhập ${ok} nhân vật. Tổng cộng ${pob[id].length} mẫu.` : 'Chưa nhập được mã nào.'}</p>${odd.size ? `<p class="nj-warnbox small">Có nhân vật class ${esc([...odd].join(', '))}, khác class của build này. Kiểm tra lại để tránh nhiễu.</p>` : ''}${bad.length ? `<ul class="small">${bad.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}`;
  }

  // ---------- Events ----------
  document.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-nj]');
    if (!t || !app) return;
    const act = t.dataset.nj, box = t.closest('[data-njp]'), g = box?.dataset.g || t.closest('dialog')?.dataset.g || review?.g;
    if (act === 'close') { t.closest('dialog').close(); return; }
    if (!g) return;
    const s = st(g), ids = t.dataset.builds ? t.dataset.builds.split('~') : null;
    if (act === 'sync') { if (s.busy) return; s.busy = true; refresh(); await pull(g, true); s.busy = false; if (s.onlyNew) app.rerender(); else refresh(); }
    if (act === 'only') { s.onlyNew = !s.onlyNew; app.rerender(); }
    if (act === 'warn') { hideWarn = !hideWarn; refresh(); }
    if (act === 'diff') openDiff(g, t.dataset.k, ids, box.dataset.njp === 'card' ? box.dataset.id : null, t.dataset.focus);
    if (act === 'apply') apply();
    if (act === 'keep') { t.closest('dialog').close(); }
    if (act === 'undo') undo(g, t.dataset.h);
    if (act === 'skip') {
      const dis = read('dismissed', g, {}), rest = t.dataset.k.split('|').slice(1);
      for (const id of ids || [t.dataset.k.split('|')[0]]) dis[[id, ...rest].join('|')] = { at: new Date().toISOString() };
      write('dismissed', g, dis); refresh();
    }
    if (act === 'unskip') { const dis = read('dismissed', g, {}); for (const k of Object.keys(dis)) if (k.startsWith(t.dataset.id + '|')) delete dis[k]; write('dismissed', g, dis); refresh(); }
    if (act === 'pob') openPob(g, t.dataset.id);
    if (act === 'clearpob') { const d = t.closest('dialog'), p = read('pob', g, {}); delete p[d.dataset.id]; write('pob', g, p); refresh(); openPob(g, d.dataset.id); }
  });
  document.addEventListener('change', (e) => { if (e.target.id === 'nj-build' && review) { review.i = +e.target.value; review.done = null; drawDiff(); } });
  document.addEventListener('submit', (e) => { if (e.target.id === 'nj-pobf') { e.preventDefault(); submitPob(e.target); } });

  // Uniques a build's guides mention, with poe.ninja prices (price range and volatility on build cards).
  const prices = (g, b) => ({ items: st(g).snap ? N.fromSnapshot(st(g).snap, { id: b.id, name: b.name || '' }) : [], at: st(g).snap?.snapshotAt || '' });
  window.Ninja = { prices, init: (a) => { app = a; }, load, toolbar, buildPanel, cardPanel, cardBadge, keepBuild, keepCard };
})();
