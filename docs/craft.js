// "Craft" tab: search, filters, recipe cards, favourites and self-made guides. Schema, prompts and parsing are in
// craft-core.js; recipes are in docs/data/<game>-craft.json (falls back to `craft` in docs/data/seed/<game>.json).
// Everything stored in the browser is keyed by gameId: arpg-craft:<poe1|poe2|torchlight>:<fav|custom>.
(function () {
  const C = window.CraftCore;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const url = (u) => (/^https?:\/\//.test(u || '') ? esc(u) : '#');
  const plain = (s) => String(s || '').replace(/\*\*/g, '');
  const DEFAULT_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
  const KEY = 'arpg-gemini-key'; // the visitor's own key; never sent anywhere except Google's API

  // ---------- Browser storage (per game). Reads and writes never throw. ----------
  const box = (game, kind) => `arpg-craft:${C.GAME_ID[game]}:${kind}`;
  function read(game, kind) { try { const v = JSON.parse(localStorage.getItem(box(game, kind))); return Array.isArray(v) ? v.filter((r) => r && r.id && Array.isArray(r.steps)) : []; } catch { return []; } }
  function write(game, kind, v) { try { localStorage.setItem(box(game, kind), JSON.stringify(v)); return true; } catch { return false; } }

  // ---------- State: one object per game, so filters and open cards never leak to another game ----------
  const NEW_UI = () => ({ q: '', stage: '', slot: '', build: '', sort: 'stage', only: '', open: new Set() });
  const UI = {};
  const ui = (g) => (UI[g] = UI[g] || NEW_UI());
  let cx = null;    // context of the tab on screen (set by render)
  let busy = null;  // AbortController of the running AI call
  let watch = null; // polling for a workflow run started from this tab

  const isAll = (r) => (r.builds || []).some((b) => C.fold(b) === 'moi build');
  function allRecipes() {
    const custom = read(cx.game, 'custom');
    const site = cx.d.recipes || [];
    const have = new Set([...custom, ...site].map((r) => r.id));
    // A favourite keeps its own copy, so it survives the next season's update.
    const saved = read(cx.game, 'fav').filter((r) => !have.has(r.id));
    return [...custom, ...site, ...saved];
  }
  function filtered() {
    const s = ui(cx.game), fav = new Set(read(cx.game, 'fav').map((r) => r.id));
    const b = s.build.startsWith('b:') ? cx.builds.find((x) => x.name === s.build.slice(2)) : null;
    const tag = s.build.startsWith('t:') ? C.fold(s.build.slice(2)) : '';
    const list = allRecipes().filter((r) => (!s.stage || r.stage === s.stage) && (!s.slot || r.itemSlot === s.slot)
      && (s.only !== 'fav' || fav.has(r.id)) && (s.only !== 'custom' || r.isCustom)
      && (!b || C.recipeFitsBuild(r, b)) && (!tag || r.builds.some((x) => C.fold(x) === tag)) && C.matches(r, s.q));
    const st = Object.keys(C.STAGES), sl = Object.keys(C.SLOTS), df = Object.keys(C.DIFFS);
    const by = {
      stage: (x, y) => st.indexOf(x.stage) - st.indexOf(y.stage),
      new: (x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)),
      easy: (x, y) => df.indexOf(x.difficulty) - df.indexOf(y.difficulty),
      slot: (x, y) => sl.indexOf(x.itemSlot) - sl.indexOf(y.itemSlot),
      name: (x, y) => x.title.localeCompare(y.title, 'vi'),
    }[s.sort];
    // With a season build selected, recipes made for that archetype come before the "any build" ones.
    return list.sort((x, y) => (s.build ? isAll(x) - isAll(y) : 0) || by(x, y));
  }

  // ---------- Card ----------
  function card(r, fav) {
    const old = cx.season && r.leagueVersion !== cx.season;
    const open = ui(cx.game).open.has(r.id);
    const base = r.baseItem || {};
    return `<article class="cft" data-id="${esc(r.id)}">
      <button type="button" class="cft-star" data-cx="fav" aria-pressed="${fav}" aria-label="${fav ? 'Bỏ lưu' : 'Lưu yêu thích'}: ${esc(r.title)}" title="${fav ? 'Bỏ lưu' : 'Lưu yêu thích'}">${fav ? '★' : '☆'}</button>
      <details${open ? ' open' : ''}><summary>
        <span class="cft-badges"><span class="cft-g">${esc(cx.short)}</span><span class="cft-st s-${esc(r.stage)}">${esc(C.STAGES[r.stage])}</span><span class="cft-df d-${esc(r.difficulty)}">${esc(C.DIFFS[r.difficulty])}</span><span class="cft-g">${esc(C.SLOTS[r.itemSlot])}</span>${r.isCustom ? '<span class="cft-mine">Tự tạo</span>' : ''}${old ? `<span class="cft-old">${esc(r.leagueVersion || 'Mùa cũ')}</span>` : ''}${r.patchNote ? '<span class="cft-pn">Lưu ý bản mới</span>' : ''}</span>
        <span class="cft-t">${esc(r.title)}</span>
        <span class="cft-sub">${r.estimatedCost ? `<span>Chi phí: ${esc(r.estimatedCost)}</span>` : ''}${r.builds.map((b) => `<span class="chip">${esc(b)}</span>`).join('')}</span>
      </summary>
      <div class="cft-b">
        ${r.patchNote ? `<div class="gpatch"><span class="gpatch-v">${esc((r.leagueVersion || '').split(' ')[0] || 'Patch')}</span><div>${inline(r.patchNote)}</div></div>` : ''}
        ${old ? `<p class="note">Công thức viết cho ${esc(r.leagueVersion)}. Mod và giá có thể đã đổi ở ${esc(cx.season)}.</p>` : ''}
        ${r.isCustom ? '<p class="note">AI viết từ dữ liệu đang có trên trang, chưa đối chiếu nguồn. Kiểm tra mod trong game trước khi tốn currency.</p>' : ''}
        <div class="cft-prep">
          <section><h3>Base</h3><p><b>${esc(base.name || 'Chưa nêu')}</b>${base.ilvl ? `<br><span class="cft-il">iLvl: ${esc(base.ilvl)}</span>` : ''}</p>${base.notes ? `<p class="muted small">${inline(base.notes)}</p>` : ''}</section>
          <section><h3>Nguyên liệu</h3>${r.materials.length ? `<ul>${r.materials.map((m) => `<li>${inline(m)}</li>`).join('')}</ul>` : '<p class="muted small">Chưa nêu</p>'}</section>
          <section><h3>Mod mục tiêu</h3>${r.targetMods.length ? `<ul>${r.targetMods.map((m) => `<li>${inline(m)}</li>`).join('')}</ul>` : '<p class="muted small">Chưa nêu</p>'}</section>
        </div>
        <h3>Các bước</h3>
        <ol class="cft-steps">${r.steps.map((s) => `<li><div>${inline(s.action)}${s.fallback ? `<div class="cft-pb"><b>Plan B</b> ${inline(s.fallback)}</div>` : ''}</div></li>`).join('')}</ol>
        ${r.risk ? `<p class="cft-risk"><b>Rủi ro:</b> ${inline(r.risk)}</p>` : ''}
        <div class="cft-act"><button type="button" class="hb-btn" data-cx="copy">Sao chép</button>${r.isCustom ? '<button type="button" class="hb-btn cft-del" data-cx="del">Xóa</button>' : ''}
          ${r.sourceRef ? `<a href="${url(r.sourceRef)}" target="_blank" rel="noopener">Nguồn tham khảo ↗</a>` : ''}<span class="muted small">${esc(cx.when(r.updatedAt))}</span></div>
      </div></details></article>`;
  }
  function toText(r) {
    return [`${r.title} (${cx.name}${r.leagueVersion ? ', ' + r.leagueVersion : ''})`,
      `${C.STAGES[r.stage]} · ${C.SLOTS[r.itemSlot]} · Độ khó: ${C.DIFFS[r.difficulty]}`,
      r.builds.length ? `Build: ${r.builds.join(', ')}` : '', r.estimatedCost ? `Chi phí: ${r.estimatedCost}` : '', r.patchNote ? `Lưu ý bản mới: ${r.patchNote}` : '',
      `\nBase: ${r.baseItem.name}${r.baseItem.ilvl ? ` (iLvl ${r.baseItem.ilvl})` : ''}${r.baseItem.notes ? `. ${r.baseItem.notes}` : ''}`,
      r.materials.length ? `Nguyên liệu:\n${r.materials.map((m) => '- ' + m).join('\n')}` : '', r.targetMods.length ? `Mod mục tiêu: ${r.targetMods.join(', ')}` : '',
      `\nCác bước:\n${r.steps.map((s) => `${s.step}. ${s.action}${s.fallback ? `\n   Plan B: ${s.fallback}` : ''}`).join('\n')}`,
      r.risk ? `\nRủi ro: ${r.risk}` : ''].filter(Boolean).map(plain).join('\n');
  }

  // ---------- Page ----------
  const chips = (key, map, all) => [['', all], ...Object.entries(map)].map(([v, t]) => `<button type="button" class="cf-chip" data-cx="${key}" data-v="${v}" aria-pressed="${ui(cx.game)[key] === v}">${esc(t)}</button>`).join('');
  function buildOptions() {
    const s = ui(cx.game), all = allRecipes();
    const season = cx.builds.map((b) => ({ b, n: all.filter((r) => C.recipeFitsBuild(r, b)).length })).filter((x) => x.n);
    const tags = [...new Set(all.flatMap((r) => r.builds))].sort((a, b) => a.localeCompare(b, 'vi'));
    const opt = (v, t) => `<option value="${esc(v)}"${s.build === v ? ' selected' : ''}>${esc(t)}</option>`;
    return `<option value="">Mọi build</option>${season.length ? `<optgroup label="Build mùa này">${season.map((x) => opt('b:' + x.b.name, `${x.b.name} (${x.n})`)).join('')}</optgroup>` : ''}<optgroup label="Nhóm build">${tags.map((t) => opt('t:' + t, t)).join('')}</optgroup>`;
  }
  function render(ctx) {
    cx = ctx;
    const s = ui(cx.game), d = cx.d;
    const st = cx.meta?.status?.[`${cx.game}:craft`];
    const behind = d.season && cx.season && d.season !== cx.season;
    const badge = d.origin === 'seed' ? '<span class="badge seed">Dữ liệu mẫu</span>' : d.updatedAt ? '<span class="badge live">Đã cập nhật</span>' : '';
    const sort = [['stage', 'Theo giai đoạn'], ['new', 'Mới nhất'], ['easy', 'Dễ trước'], ['slot', 'Theo loại đồ'], ['name', 'Theo tên']];
    return `<div class="cf" data-game="${esc(cx.game)}">
      <div class="phead"><div class="grow"><div class="eyebrow">${esc(cx.name)} · ${esc(cx.season || 'chưa rõ mùa')}</div><h1>Hướng dẫn craft đồ</h1>
        <div class="meta">${badge}${d.updatedAt ? `<span>${esc(cx.when(d.updatedAt))}</span>` : ''}${d.model ? `<span>· AI: ${esc(d.model)}</span>` : ''}<span>· Tự cập nhật mỗi ngày</span></div></div>
        <button type="button" class="btn" data-cx="new">+ Tạo guide riêng</button>
        <button type="button" class="btn ghost" data-reload="1" title="Tải lại dữ liệu ${esc(cx.name)}">Tải lại</button>
        ${cx.actions ? `<a class="btn ghost" data-cx="update" href="${url(cx.actions)}" target="_blank" rel="noopener">Cập nhật meta mới nhất ↗</a>` : ''}</div>
      ${cx.actions ? `<p class="hint">Để chỉ làm mới Craft của ${esc(cx.name)}: trong Run workflow chọn <b>scope</b> = <code>craft</code>, <b>game</b> = <code>${esc(cx.game)}</code>.</p>` : ''}
      <div id="cf-msg" class="cf-msg" role="status">${st && !st.ok ? `Lần cập nhật Craft gần nhất bị lỗi nên trang giữ dữ liệu cũ. ${esc(st.error || '')}` : behind ? `Dữ liệu craft đang của ${esc(d.season)}, mùa hiện tại là ${esc(cx.season)}. Bấm Cập nhật meta mới nhất để lấy công thức mới.` : ''}</div>
      <div class="cf-tools">
        <div class="cf-row"><input type="search" id="cf-q" value="${esc(s.q)}" placeholder="Tìm đồ, build, currency, mod…" aria-label="Tìm công thức craft" autocomplete="off">
          <select id="cf-build" aria-label="Lọc theo build">${buildOptions()}</select>
          <select id="cf-sort" aria-label="Sắp xếp">${sort.map(([v, t]) => `<option value="${v}"${s.sort === v ? ' selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="cf-chips" role="group" aria-label="Giai đoạn">${chips('stage', C.STAGES, 'Tất cả')}<span class="cf-sep"></span>
          <button type="button" class="cf-chip" data-cx="only" data-v="fav" aria-pressed="${s.only === 'fav'}">★ Yêu thích</button><button type="button" class="cf-chip" data-cx="only" data-v="custom" aria-pressed="${s.only === 'custom'}">Tự tạo</button></div>
        <div class="cf-chips" role="group" aria-label="Loại đồ">${chips('slot', { ...C.SLOTS, jewelry: 'Nhẫn / Dây chuyền / Đai' }, 'Mọi loại đồ')}</div>
        <div class="cf-info"><span id="cf-n" class="muted" aria-live="polite"></span><button type="button" class="cf-clear" data-cx="clear">Xóa bộ lọc</button></div>
      </div>
      <div id="cf-list" class="cf-list"></div>
      ${(d.sources || []).length ? `<div class="sources">Nguồn: ${d.sources.map((u) => `<a href="${url(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 70))}</a>`).join(' · ')}</div>` : ''}
    </div>`;
  }
  // Only the list is redrawn while typing or filtering: the search box keeps its focus and the page keeps its place.
  function drawList() {
    const el = document.getElementById('cf-list');
    if (!el || !cx) return;
    const s = ui(cx.game), list = filtered(), fav = new Set(read(cx.game, 'fav').map((r) => r.id));
    el.innerHTML = list.length ? list.map((r) => card(r, fav.has(r.id))).join('')
      : `<div class="empty">${s.only === 'fav' ? 'Chưa có công thức nào được lưu khớp bộ lọc. Bấm ☆ trên một công thức để lưu.' : s.only === 'custom' ? 'Chưa có guide tự tạo khớp bộ lọc. Bấm “+ Tạo guide riêng” để viết công thức cho build của bạn.' : 'Không có công thức khớp. Thử bỏ bớt bộ lọc hoặc tìm bằng tên tiếng Anh của mod.'}</div>`;
    document.getElementById('cf-n').textContent = `${list.length} / ${allRecipes().length} công thức`;
    document.querySelector('.cf-clear').hidden = !(s.q || s.stage || s.slot || s.build || s.only);
    document.querySelectorAll('.cf-chip').forEach((b) => b.setAttribute('aria-pressed', String(s[b.dataset.cx] === b.dataset.v)));
  }
  function mount() { drawList(); }
  function msg(t) { const m = document.getElementById('cf-msg'); if (m) m.textContent = t; }

  // ---------- "Cập nhật meta mới nhất": the workflow runs on GitHub, so watch meta.json for the result ----------
  function startWatch() {
    clearInterval(watch);
    const game = cx.game, name = cx.name, before = cx.meta?.status?.[`${game}:craft`]?.at || '', t0 = Date.now();
    msg(`Đang chờ kết quả từ GitHub Actions cho ${name}. Trang sẽ tự tải công thức mới khi workflow chạy xong (thường 3–10 phút).`);
    watch = setInterval(async () => {
      const onTab = document.querySelector(`.cf[data-game="${game}"]`);
      if (Date.now() - t0 > 30 * 60000) { clearInterval(watch); if (onTab) msg('Chưa thấy kết quả sau 30 phút. Xem lại workflow trên GitHub, rồi bấm Tải lại.'); return; }
      let m = null;
      try { m = await cx.getJSON('data/meta.json'); } catch { return; }
      const st = m?.status?.[`${game}:craft`];
      if (!st || st.at === before) return;
      clearInterval(watch);
      if (onTab && !document.getElementById('cf-dlg')?.open) cx.reload(game);
    }, 45000);
  }

  // ---------- Create a guide with the visitor's own Gemini key ----------
  const getKey = () => { try { return sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || ''; } catch { return ''; } };
  function setKey(k, keep) { try { sessionStorage.setItem(KEY, k); if (keep) localStorage.setItem(KEY, k); else localStorage.removeItem(KEY); } catch {} }
  function dropKey() { try { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); } catch {} }
  function openForm() {
    let dlg = document.getElementById('cf-dlg');
    if (!dlg) { dlg = document.createElement('dialog'); dlg.id = 'cf-dlg'; dlg.setAttribute('aria-labelledby', 'cf-h'); document.body.appendChild(dlg); dlg.addEventListener('close', () => { if (busy) busy.abort(); }); }
    const s = ui(cx.game), kept = !!getKey();
    dlg.dataset.game = cx.game;
    dlg.innerHTML = `<form id="cf-form" novalidate>
      <div class="cf-dh"><h2 id="cf-h">Tạo guide craft cho ${esc(cx.name)}</h2><button type="button" class="cf-x" data-cx="close" aria-label="Đóng">×</button></div>
      <label>Build<input type="text" name="build" list="cf-builds" maxlength="80" placeholder="Tên build hoặc class" value="${esc(s.build.slice(2))}"></label>
      <datalist id="cf-builds">${cx.builds.map((b) => `<option value="${esc(b.name)}">`).join('')}</datalist>
      <label>Món đồ và mod muốn có<input type="text" name="item" maxlength="160" placeholder="${esc({ poe: 'Giày ES có Movement Speed và 3 kháng', poe2: 'Wand có + Level Spell Skills', tli: 'Vũ khí Priceless có Attack Speed' }[cx.game])}"></label>
      <div class="cf-two"><label>Giai đoạn<select name="stage">${Object.entries(C.STAGES).map(([v, t]) => `<option value="${v}"${(s.stage || 'mid') === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label>Ngân sách<input type="text" name="budget" maxlength="60" placeholder="${esc({ poe: '50 chaos', poe2: '30 exalted', tli: '500 FE' }[cx.game])}"></label></div>
      <label>Ghi chú thêm (không bắt buộc)<input type="text" name="note" maxlength="200"></label>
      ${kept ? `<p class="muted small cf-key">Đang dùng Gemini key đã nhập. <button type="button" class="cf-clear" data-cx="dropkey">Đổi key</button></p>` : keyField()}
      <div id="cf-err" class="err" role="alert"></div>
      <div class="cf-df"><button type="button" class="btn ghost" data-cx="close">Hủy</button><button type="submit" class="btn" id="cf-go">Tạo guide</button></div></form>`;
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    dlg.querySelector('[name=build]').focus();
  }
  const keyField = () => `<fieldset class="cf-key"><legend>Gemini API key của bạn</legend>
      <label>Key<input type="password" name="key" autocomplete="off" spellcheck="false" maxlength="200"></label>
      <label class="chk"><input type="checkbox" name="keep"> Nhớ key trên trình duyệt này</label>
      <p class="muted small">Lấy key miễn phí tại <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">Google AI Studio ↗</a>. Key chỉ được gửi thẳng tới Google, không lưu vào trang. Đừng bật nhớ key trên máy dùng chung.</p></fieldset>`;

  async function callGemini(key, p, signal) {
    const models = [...new Set([...(cx.meta?.aiModels || []), ...DEFAULT_MODELS])];
    let last = '';
    for (const m of models) {
      let res;
      try {
        res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
          method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({ systemInstruction: { parts: [{ text: p.system }] }, contents: [{ role: 'user', parts: [{ text: p.user }] }], generationConfig: { temperature: 0.3, responseMimeType: 'application/json' } }),
        });
      } catch (e) { if (signal.aborted) throw e; throw new Error('Không kết nối được tới Gemini. Kiểm tra mạng rồi thử lại.'); }
      const j = await res.json().catch(() => ({}));
      if (res.ok) {
        const text = (j.candidates?.[0]?.content?.parts || []).filter((x) => !x.thought).map((x) => x.text || '').join('');
        if (text) return { text, model: m };
        last = 'AI trả về nội dung rỗng.'; continue;
      }
      const why = j.error?.message || '';
      if (res.status === 401 || res.status === 403 || (res.status === 400 && /api key/i.test(why))) { const e = new Error('Gemini không nhận key này. Kiểm tra lại key.'); e.badKey = true; throw e; }
      last = res.status === 429 ? 'Key đã hết lượt miễn phí lúc này. Thử lại sau ít phút.' : `Gemini báo lỗi ${res.status}.`;
    }
    throw new Error(last || 'Không model Gemini nào trả lời được.');
  }
  async function submit(form) {
    if (busy) return;
    const f = new FormData(form), v = (k) => String(f.get(k) || '').trim();
    const err = document.getElementById('cf-err'), go = document.getElementById('cf-go');
    const key = v('key') || getKey();
    err.textContent = '';
    if (!v('item')) { err.textContent = 'Nhập món đồ muốn craft.'; form.querySelector('[name=item]').focus(); return; }
    if (!key) { err.textContent = 'Nhập Gemini API key để tạo guide.'; form.querySelector('[name=key]')?.focus(); return; }
    const here = cx, game = cx.game; // the guide belongs to this game even if the visitor switches meanwhile
    const pool = (here.d.recipes || []).filter((r) => r.stage === v('stage')).slice(0, 5);
    const prompt = C.customPrompt(game, { league: here.season, changes: (here.changes || []).slice(0, 8).join('; '), prices: here.prices, build: v('build'), item: v('item'), stage: v('stage'), budget: v('budget'), note: v('note'),
      reference: pool.map((r) => `- ${r.title}: ${r.steps.map((s) => plain(s.action)).join(' → ')}${r.patchNote ? ` (Lưu ý: ${r.patchNote})` : ''}`).join('\n') });
    busy = new AbortController();
    const ctl = busy, timer = setTimeout(() => ctl.abort('timeout'), 120000);
    go.disabled = true; go.innerHTML = '<span class="spin"></span> Đang viết…';
    try {
      const { text } = await callGemini(key, prompt, ctl.signal);
      const r = C.normalizeAll(C.parseJSON(text), { game, league: here.season, stage: v('stage'), isCustom: true })[0];
      if (!r) throw new Error('AI trả về sai định dạng hoặc lẫn game khác. Bấm Tạo guide để thử lại.');
      r.stage = v('stage'); r.sourceRef = null;
      if (v('build') && !r.builds.some((b) => C.fold(b) === C.fold(v('build')))) r.builds.unshift(v('build'));
      if (!write(game, 'custom', [r, ...read(game, 'custom')])) throw new Error('Trình duyệt không cho lưu (đầy bộ nhớ hoặc chế độ riêng tư). Guide chưa được lưu.');
      if (v('key')) setKey(v('key'), !!f.get('keep'));
      busy = null;
      const keep = UI[game]?.sort || 'stage';
      UI[game] = { ...NEW_UI(), sort: keep, only: 'custom', open: new Set([r.id]) };
      document.getElementById('cf-dlg').close();
      if (cx.game === game && document.querySelector('.cf')) { await cx.rerender(); msg(`Đã lưu “${r.title}” vào trình duyệt này.`); document.querySelector(`.cft[data-id="${CSS.escape(r.id)}"]`)?.scrollIntoView({ block: 'center' }); }
    } catch (e) {
      if (ctl.signal.aborted && ctl.signal.reason !== 'timeout') return; // closed by the visitor
      if (e.badKey) dropKey();
      if (e.badKey && !form.querySelector('[name=key]')) form.querySelector('.cf-key').outerHTML = keyField();
      err.textContent = ctl.signal.aborted ? 'AI trả lời quá lâu (hơn 2 phút). Thử lại sau.' : e.message;
    } finally {
      clearTimeout(timer); if (busy === ctl) busy = null;
      if (go.isConnected) { go.disabled = false; go.textContent = 'Tạo guide'; }
    }
  }

  // ---------- Events ----------
  async function copy(btn, r) {
    const text = toText(r);
    let ok = true;
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; } ta.remove();
    }
    btn.textContent = ok ? 'Đã sao chép' : 'Không sao chép được';
    setTimeout(() => { if (btn.isConnected) btn.textContent = 'Sao chép'; }, 1800);
  }
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-cx]');
    if (!t || !cx) return;
    const act = t.dataset.cx, s = ui(cx.game);
    if (act === 'new') { openForm(); return; }
    if (act === 'close') { document.getElementById('cf-dlg').close(); return; }
    if (act === 'dropkey') { dropKey(); t.closest('.cf-key').outerHTML = keyField(); return; }
    if (act === 'update') { startWatch(); return; } // the link itself opens GitHub
    if (act === 'stage' || act === 'slot') { s[act] = t.dataset.v; drawList(); return; }
    if (act === 'only') { s.only = s.only === t.dataset.v ? '' : t.dataset.v; drawList(); return; }
    if (act === 'clear') { UI[cx.game] = { ...NEW_UI(), sort: s.sort, open: s.open }; document.getElementById('cf-q').value = ''; document.getElementById('cf-build').value = ''; drawList(); document.getElementById('cf-q').focus(); return; }
    const id = t.closest('.cft')?.dataset.id, r = allRecipes().find((x) => x.id === id);
    if (!r) return;
    if (act === 'copy') { copy(t, r); return; }
    if (act === 'fav') {
      const fav = read(cx.game, 'fav'), on = fav.some((x) => x.id === id);
      if (!write(cx.game, 'fav', on ? fav.filter((x) => x.id !== id) : [r, ...fav])) { msg('Trình duyệt không cho lưu yêu thích.'); return; }
      drawList(); document.querySelector(`.cft[data-id="${CSS.escape(id)}"] .cft-star`)?.focus(); return;
    }
    if (act === 'del') {
      if (t.dataset.arm) { write(cx.game, 'custom', read(cx.game, 'custom').filter((x) => x.id !== id)); write(cx.game, 'fav', read(cx.game, 'fav').filter((x) => x.id !== id)); drawList(); msg(`Đã xóa “${r.title}”.`); return; }
      t.dataset.arm = '1'; t.textContent = 'Bấm lần nữa để xóa';
      setTimeout(() => { if (t.isConnected) { delete t.dataset.arm; t.textContent = 'Xóa'; } }, 4000);
    }
  });
  document.addEventListener('toggle', (e) => {
    const c = e.target.closest && e.target.closest('.cft');
    if (c && cx) ui(cx.game).open[e.target.open ? 'add' : 'delete'](c.dataset.id);
  }, true);
  document.addEventListener('input', (e) => { if (e.target.id === 'cf-q' && cx) { ui(cx.game).q = e.target.value; drawList(); } });
  document.addEventListener('change', (e) => {
    if (!cx) return;
    if (e.target.id === 'cf-build') { ui(cx.game).build = e.target.value; drawList(); }
    if (e.target.id === 'cf-sort') { ui(cx.game).sort = e.target.value; drawList(); }
  });
  document.addEventListener('submit', (e) => { if (e.target.id === 'cf-form') { e.preventDefault(); submit(e.target); } });

  window.Craft = { render, mount };
})();
