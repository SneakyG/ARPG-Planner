// "Đồ & Craft" tab: three modes (craft recipes, buying guides, target farm) that share search, filters, cards,
// favourites and self-made guides. Schemas, prompts and parsing are in craft-core.js. Data: docs/data/<game>-craft.json and
// <game>-trade.json, <game>-target.json (fall back to the same keys in docs/data/seed/<game>.json).
// Browser storage is keyed by mode and gameId: arpg-craft|arpg-trade|arpg-target:<poe1|poe2|torchlight>:<fav|custom>.
(function () {
  const C = window.CraftCore;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const url = (u) => (/^https?:\/\//.test(u || '') ? esc(u) : '#');
  const plain = (s) => String(s || '').replace(/\*\*/g, '');
  const DEFAULT_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
  const KEY = 'arpg-gemini-key'; // the visitor's own key; never sent anywhere except Google's API

  // ---------- Wording and behaviour that differ between the modes ----------
  // path: last part of the URL (#/<game>/craft/<path>); need: array a stored guide must have; tier: value for the third filter.
  const MODES = {
    craft: { tab: 'Craft đồ', path: '', need: 'steps', tier: () => '', money: 'Ngân sách', h1: 'Hướng dẫn craft đồ', unit: 'công thức', make: '+ Tạo guide riêng', go: 'Tạo guide', copy: 'Sao chép', search: 'Tìm đồ, build, currency, mod…', form: 'Tạo guide craft cho', noItem: 'Nhập món đồ muốn craft.',
      note: 'AI viết từ dữ liệu đang có trên trang, chưa đối chiếu nguồn. Kiểm tra mod trong game trước khi tốn currency.', prompt: C.customPrompt,
      sorts: [['stage', 'Theo giai đoạn'], ['new', 'Mới nhất'], ['easy', 'Dễ trước'], ['slot', 'Theo loại đồ'], ['name', 'Theo tên']],
      ph: { poe: 'Giày ES có Movement Speed và 3 kháng', poe2: 'Wand có + Level Spell Skills', tli: 'Vũ khí Priceless có Attack Speed' } },
    trade: { tab: 'Mua đồ', path: 'buy', need: 'channels', tier: (r) => r.budget.tier, money: 'Ngân sách', h1: 'Hướng dẫn mua đồ', unit: 'hướng dẫn', make: '+ Tạo hướng dẫn mua đồ', go: 'Tạo hướng dẫn', copy: 'Sao chép checklist trade', search: 'Tìm đồ, build, slot, mod, từ khóa…', form: 'Tạo hướng dẫn mua đồ cho', noItem: 'Nhập món đồ muốn mua.',
      note: 'AI viết từ dữ liệu đang có trên trang, chưa đối chiếu nguồn. Xem giá thật trước khi mua.', prompt: C.buyCustomPrompt,
      sorts: [['stage', 'Theo giai đoạn'], ['cheap', 'Rẻ trước'], ['new', 'Mới nhất'], ['slot', 'Theo loại đồ'], ['name', 'Theo tên']],
      ph: { poe: 'Nhẫn Life + 3 kháng', poe2: 'Áo ES có Spirit', tli: 'Vũ khí Priceless đúng hệ' } },
    target: { tab: 'Tự farm', path: 'farm', need: 'drops', tier: (r) => r.odds, money: 'Thời gian / sức mạnh', h1: 'Hướng dẫn tự farm đồ', unit: 'hướng dẫn', make: '+ Tạo guide riêng', go: 'Tạo hướng dẫn', copy: 'Sao chép checklist', search: 'Tìm đồ, boss, map, cơ chế, build…', form: 'Tạo hướng dẫn tự farm cho', noItem: 'Nhập món đồ muốn farm.',
      note: 'AI viết từ dữ liệu đang có trên trang, chưa đối chiếu nguồn. Kiểm tra nguồn drop trên wiki trước khi farm dài.', prompt: C.targetCustomPrompt,
      sorts: [['stage', 'Theo giai đoạn'], ['cheap', 'Dễ ra trước'], ['new', 'Mới nhất'], ['slot', 'Theo loại đồ'], ['name', 'Theo tên']],
      ph: { poe: 'Mageblood', poe2: 'Ingenuity', tli: 'Legendary từ Trial: God of War' } },
  };
  // Where the "open trade" button goes. Torchlight trades inside the game only.
  const TRADE = { poe: 'https://www.pathofexile.com/trade', poe2: 'https://www.pathofexile.com/trade2' };
  const M = () => MODES[cx.mode];

  // ---------- Browser storage (per game). Reads and writes never throw. ----------
  const box = (game, kind, mode = cx.mode) => `arpg-${mode}:${C.GAME_ID[game]}:${kind}`;
  function read(game, kind, mode = cx.mode) { try { const v = JSON.parse(localStorage.getItem(box(game, kind, mode))); return Array.isArray(v) ? v.filter((r) => r && r.id && Array.isArray(r[MODES[mode].need])) : []; } catch { return []; } }
  function write(game, kind, v, mode = cx.mode) { try { localStorage.setItem(box(game, kind, mode), JSON.stringify(v)); return true; } catch { return false; } }

  // ---------- State: one object per game and mode, so filters and open cards never leak ----------
  const NEW_UI = () => ({ q: '', stage: '', slot: '', build: '', tier: '', sort: 'stage', only: '', open: new Set() });
  const UI = {};
  const uk = (g, mode = cx.mode) => `${g}:${mode}`;
  const ui = (g) => (UI[uk(g)] = UI[uk(g)] || NEW_UI());
  let cx = null;    // context of the tab on screen (set by render)
  let busy = null;  // AbortController of the running AI call
  // Open a mode already filtered to one build (links on the build page).
  function focusBuild(game, mode, name) { UI[`${game}:${mode}`] = { ...NEW_UI(), build: 'b:' + name }; }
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
      && (!s.tier || M().tier(r) === s.tier) && window.Ninja.keepCard(cx.game, r) && (s.only !== 'fav' || fav.has(r.id)) && (s.only !== 'custom' || r.isCustom)
      && (!b || C.recipeFitsBuild(r, b)) && (!tag || r.builds.some((x) => C.fold(x) === tag)) && C.matches(r, s.q));
    const st = Object.keys(C.STAGES), sl = Object.keys(C.SLOTS), df = Object.keys(C.DIFFS), ti = Object.keys(cx.mode === 'target' ? C.ODDS : C.TIERS);
    const by = {
      stage: (x, y) => st.indexOf(x.stage) - st.indexOf(y.stage),
      new: (x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)),
      easy: (x, y) => df.indexOf(x.difficulty) - df.indexOf(y.difficulty),
      cheap: (x, y) => ti.indexOf(M().tier(x)) - ti.indexOf(M().tier(y)),
      slot: (x, y) => sl.indexOf(x.itemSlot) - sl.indexOf(y.itemSlot),
      name: (x, y) => x.title.localeCompare(y.title, 'vi'),
    }[s.sort];
    // With a season build selected, recipes made for that archetype come before the "any build" ones.
    return list.sort((x, y) => (s.build ? isAll(x) - isAll(y) : 0) || by(x, y));
  }

  // ---------- Card ----------
  const ul = (a) => (a && a.length ? `<ul>${a.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>` : '<p class="muted small">Chưa nêu</p>');
  const sec = (h, a, cls = '') => (a && a.length ? `<section${cls ? ` class="${cls}"` : ''}><h3>${h}</h3>${ul(a)}</section>` : '');
  function body(r) {
    const base = r.baseItem || {};
    return `<div class="cft-prep">
          <section><h3>Base</h3><p><b>${esc(base.name || 'Chưa nêu')}</b>${base.ilvl ? `<br><span class="cft-il">iLvl: ${esc(base.ilvl)}</span>` : ''}</p>${base.notes ? `<p class="muted small">${inline(base.notes)}</p>` : ''}</section>
          <section><h3>Nguyên liệu</h3>${ul(r.materials)}</section>
          <section><h3>Mod mục tiêu</h3>${ul(r.targetMods)}</section>
        </div>
        <h3>Các bước</h3>
        <ol class="cft-steps">${r.steps.map((s) => `<li><div>${inline(s.action)}${s.fallback ? `<div class="cft-pb"><b>Plan B</b> ${inline(s.fallback)}</div>` : ''}</div></li>`).join('')}</ol>
        ${r.risk ? `<p class="cft-risk"><b>Rủi ro:</b> ${inline(r.risk)}</p>` : ''}`;
  }
  function buyBody(r) {
    return `<h3>Mua ở đâu</h3>
        <dl class="buy-ch">${r.channels.map((c) => `<div><dt>${esc(c.name)}</dt><dd>${inline(c.how)}</dd></div>`).join('')}</dl>
        <h3>Bộ lọc tìm kiếm</h3>
        ${r.keywords ? `<p class="buy-kw">${r.keywords.split(',').map((k) => k.trim()).filter(Boolean).map((k) => `<code>${esc(k)}</code>`).join(' ')}</p>` : ''}
        <div class="cft-prep buy-f">${sec('Bắt buộc', r.mustMods, 'must')}${sec('Ưu tiên', r.niceMods)}${sec('Roll tối thiểu', r.minRolls)}${sec('Tránh', r.avoid, 'avoid')}</div>
        <div class="cft-prep buy-p">${sec('Định giá và săn deal', r.pricing)}${sec('Thời điểm mua', r.timing)}${sec('Tránh mua hớ', r.scams)}</div>
        ${r.alternatives.length ? `<h3>Phương án thay thế</h3><dl class="buy-alt">${r.alternatives.map((x) => `<div><dt>${inline(x.when)}</dt><dd>${inline(x.action)}</dd></div>`).join('')}</dl>` : ''}`;
  }
  function targetBody(r) {
    return `${r.targets.length ? `<h3>Món mục tiêu</h3><p class="buy-kw">${r.targets.map((k) => `<code>${esc(k)}</code>`).join(' ')}</p>` : ''}
        ${r.oddsNote ? `<p class="cft-odds"><b>Độ khả thi: ${esc(C.ODDS[r.odds])}.</b> ${inline(r.oddsNote)}</p>` : ''}
        <h3>Farm ở đâu</h3>
        <dl class="buy-ch">${r.drops.map((d) => `<div><dt>${esc(d.name)}</dt><dd>${inline(d.how)}</dd></div>`).join('')}</dl>
        <div class="cft-prep buy-p">${sec('Yêu cầu tối thiểu', r.requirements, 'must')}${sec('Tăng tỉ lệ rơi', r.tips)}${sec('Thời điểm farm', r.timing)}</div>
        ${r.fallbacks.length ? `<h3>Nếu farm mãi không ra</h3><dl class="buy-alt">${r.fallbacks.map((x) => `<div><dt>${inline(x.when)}</dt><dd>${inline(x.action)}</dd></div>`).join('')}</dl>` : ''}`;
  }
  function card(r, fav) {
    const old = cx.season && r.leagueVersion !== cx.season;
    const open = ui(cx.game).open.has(r.id);
    const buy = cx.mode === 'trade', tgt = cx.mode === 'target';
    return `<article class="cft" data-id="${esc(r.id)}">
      <button type="button" class="cft-star" data-cx="fav" aria-pressed="${fav}" aria-label="${fav ? 'Bỏ lưu' : 'Lưu yêu thích'}: ${esc(r.title)}" title="${fav ? 'Bỏ lưu' : 'Lưu yêu thích'}">${fav ? '★' : '☆'}</button>
      <details${open ? ' open' : ''}><summary>
        <span class="cft-badges"><span class="cft-g">${esc(cx.short)}</span><span class="cft-st s-${esc(r.stage)}">${esc(C.STAGES[r.stage])}</span>${tgt ? `<span class="cft-df o-${esc(r.odds)}">Độ khả thi: ${esc(C.ODDS[r.odds])}</span>` : buy ? `<span class="cft-df t-${esc(r.budget.tier)}">Ngân sách: ${esc(C.TIERS[r.budget.tier])}</span>` : `<span class="cft-df d-${esc(r.difficulty)}">${esc(C.DIFFS[r.difficulty])}</span>`}<span class="cft-g">${esc(C.SLOTS[r.itemSlot])}</span>${r.isCustom ? '<span class="cft-mine">Tự tạo</span>' : ''}${old ? `<span class="cft-old">${esc(r.leagueVersion || 'Mùa cũ')}</span>` : ''}${r.patchNote ? '<span class="cft-pn">Lưu ý bản mới</span>' : ''}${window.Ninja.cardBadge(cx.game, r)}</span>
        <span class="cft-t">${esc(r.title)}</span>
        <span class="cft-sub">${tgt ? (r.targets.length ? `<span class="cft-tg">${esc(r.targets.join(', '))}</span>` : '') : buy ? (r.budget.text ? `<span>${esc(r.budget.text)}</span>` : '') : r.estimatedCost ? `<span>Chi phí: ${esc(r.estimatedCost)}</span>` : ''}${r.builds.map((b) => `<span class="chip">${esc(b)}</span>`).join('')}</span>
      </summary>
      <div class="cft-b">
        ${r.patchNote ? `<div class="gpatch"><span class="gpatch-v">${esc((r.leagueVersion || '').split(' ')[0] || 'Patch')}</span><div>${inline(r.patchNote)}</div></div>` : ''}
        ${old ? `<p class="note">Nội dung viết cho ${esc(r.leagueVersion)}. Mod và giá có thể đã đổi ở ${esc(cx.season)}.</p>` : ''}
        ${r.isCustom ? `<p class="note">${esc(M().note)}</p>` : ''}
        ${tgt ? targetBody(r) : buy ? buyBody(r) : body(r)}
        ${window.Ninja.cardPanel(cx.game, r)}
        <div class="cft-act"><button type="button" class="hb-btn" data-cx="copy">${esc(M().copy)}</button>${buy && TRADE[cx.game] ? `<a class="hb-btn" href="${TRADE[cx.game]}" target="_blank" rel="noopener">Mở trade site ↗</a>` : ''}${r.isCustom ? '<button type="button" class="hb-btn cft-del" data-cx="del">Xóa</button>' : ''}
          ${r.sourceRef ? `<a href="${url(r.sourceRef)}" target="_blank" rel="noopener">Nguồn tham khảo ↗</a>` : ''}<span class="muted small">${esc(cx.when(r.updatedAt))}</span></div>
      </div></details></article>`;
  }
  function toText(r) {
    if (cx.mode === 'target') {
      const part = (h, a) => (a && a.length ? `\n${h}:\n${a.map((x) => '[ ] ' + x).join('\n')}` : '');
      return [`CHECKLIST TỰ FARM: ${r.title} (${cx.name}${r.leagueVersion ? ', ' + r.leagueVersion : ''})`,
        `${C.STAGES[r.stage]} · ${C.SLOTS[r.itemSlot]} · Độ khả thi: ${C.ODDS[r.odds]}${r.oddsNote ? ` (${r.oddsNote})` : ''}`,
        r.targets.length ? `Món mục tiêu: ${r.targets.join(', ')}` : '', r.builds.length ? `Build: ${r.builds.join(', ')}` : '', r.patchNote ? `Lưu ý bản mới: ${r.patchNote}` : '',
        part('Trước khi farm', r.requirements), part('Nguồn drop', r.drops.map((d) => `${d.name}: ${d.how}`)), part('Tăng tỉ lệ rơi', r.tips), part('Thời điểm', r.timing),
        r.fallbacks.length ? `\nNếu không ra:\n${r.fallbacks.map((x) => `- ${x.when}: ${x.action}`).join('\n')}` : ''].filter(Boolean).map(plain).join('\n');
    }
    if (cx.mode === 'trade') {
      const part = (h, a) => (a && a.length ? `\n${h}:\n${a.map((x) => '[ ] ' + x).join('\n')}` : '');
      return [`CHECKLIST TRADE: ${r.title} (${cx.name}${r.leagueVersion ? ', ' + r.leagueVersion : ''})`,
        `${C.STAGES[r.stage]} · ${C.SLOTS[r.itemSlot]} · Ngân sách: ${r.budget.text || C.TIERS[r.budget.tier]}`,
        r.builds.length ? `Build: ${r.builds.join(', ')}` : '', r.patchNote ? `Lưu ý bản mới: ${r.patchNote}` : '',
        `Mua ở: ${r.channels.map((c) => c.name).join('; ')}`, r.keywords ? `Từ khóa: ${r.keywords}` : '',
        part('Mod bắt buộc', r.mustMods), part('Mod ưu tiên', r.niceMods), part('Roll tối thiểu', r.minRolls), part('Tránh', r.avoid),
        part('Trước khi trả giá', [...r.pricing, ...r.timing]), part('Trước khi bấm mua', r.scams),
        r.alternatives.length ? `\nNếu không mua được:\n${r.alternatives.map((x) => `- ${x.when}: ${x.action}`).join('\n')}` : ''].filter(Boolean).map(plain).join('\n');
    }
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
    const st = cx.meta?.status?.[`${cx.game}:${cx.mode}`], m = M(), buy = cx.mode === 'trade';
    const behind = d.season && cx.season && d.season !== cx.season;
    const badge = d.origin === 'seed' ? '<span class="badge seed">Dữ liệu mẫu</span>' : d.updatedAt ? '<span class="badge live">Đã cập nhật</span>' : '';
    const sort = m.sorts, hint = C.TIER_HINT[cx.game];
    const tab = (id, t) => `<a href="#/${esc(cx.game)}/craft${MODES[id].path ? '/' + MODES[id].path : ''}"${cx.mode === id ? ' class="on" aria-current="page"' : ''}>${t}</a>`;
    return `<div class="cf" data-game="${esc(cx.game)}" data-mode="${esc(cx.mode)}">
      <nav class="cf-mode" aria-label="Craft, mua đồ hoặc tự farm">${Object.keys(MODES).map((id) => tab(id, MODES[id].tab)).join('')}</nav>
      <div class="phead"><div class="grow"><div class="eyebrow">${esc(cx.name)} · ${esc(cx.season || 'chưa rõ mùa')}</div><h1>${esc(m.h1)}</h1>
        <div class="meta">${badge}${d.updatedAt ? `<span>${esc(cx.when(d.updatedAt))}</span>` : ''}${d.model ? `<span>· AI: ${esc(d.model)}</span>` : ''}<span>· Tự cập nhật mỗi ngày</span></div></div>
        <button type="button" class="btn" data-cx="new">${esc(m.make)}</button>
        <button type="button" class="btn ghost" data-reload="1" title="Tải lại dữ liệu ${esc(cx.name)}">Tải lại</button>
        ${cx.actions ? `<a class="btn ghost" data-cx="update" href="${url(cx.actions)}" target="_blank" rel="noopener">Cập nhật meta mới nhất ↗</a>` : ''}</div>
      ${cx.actions ? `<p class="hint">Để chỉ làm mới Craft, Mua đồ và Tự farm của ${esc(cx.name)}: trong Run workflow chọn <b>scope</b> = <code>craft</code>, <b>game</b> = <code>${esc(cx.game)}</code>.</p>` : ''}
      <div id="cf-msg" class="cf-msg" role="status">${st && !st.ok ? `Lần cập nhật gần nhất bị lỗi nên trang giữ dữ liệu cũ. ${esc(st.error || '')}` : behind ? `Dữ liệu đang của ${esc(d.season)}, mùa hiện tại là ${esc(cx.season)}. Bấm Cập nhật meta mới nhất để lấy nội dung mới.` : ''}</div>
      <div class="cf-tools">
        <div class="cf-row"><input type="search" id="cf-q" value="${esc(s.q)}" placeholder="${esc(m.search)}" aria-label="${esc(m.h1)}: tìm kiếm" autocomplete="off">
          <select id="cf-build" aria-label="Lọc theo build">${buildOptions()}</select>
          <select id="cf-sort" aria-label="Sắp xếp">${sort.map(([v, t]) => `<option value="${v}"${s.sort === v ? ' selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="cf-chips" role="group" aria-label="Giai đoạn">${chips('stage', C.STAGES, 'Tất cả')}<span class="cf-sep"></span>
          <button type="button" class="cf-chip" data-cx="only" data-v="fav" aria-pressed="${s.only === 'fav'}">★ Yêu thích</button><button type="button" class="cf-chip" data-cx="only" data-v="custom" aria-pressed="${s.only === 'custom'}">Tự tạo</button></div>
        <div class="cf-chips" role="group" aria-label="Loại đồ">${chips('slot', { ...C.SLOTS, jewelry: 'Nhẫn / Dây chuyền / Đai' }, 'Mọi loại đồ')}</div>
        ${buy ? `<div class="cf-chips" role="group" aria-label="Ngân sách">${chips('tier', Object.fromEntries(Object.entries(C.TIERS).map(([k, t]) => [k, `${t} (${hint[k]})`])), 'Mọi ngân sách')}</div>` : cx.mode === 'target' ? `<div class="cf-chips" role="group" aria-label="Độ khả thi">${chips('tier', C.ODDS, 'Mọi độ khả thi')}</div>` : ''}
        ${window.Ninja.toolbar(cx.game, 'craft')}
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
      : `<div class="empty">${s.only === 'fav' ? 'Chưa có mục nào được lưu khớp bộ lọc. Bấm ☆ trên một thẻ để lưu.' : s.only === 'custom' ? `Chưa có guide tự tạo khớp bộ lọc. Bấm “${esc(M().make)}” để viết cho build của bạn.` : 'Không có kết quả khớp. Thử bỏ bớt bộ lọc hoặc tìm bằng tên tiếng Anh của mod.'}</div>`;
    document.getElementById('cf-n').textContent = `${list.length} / ${allRecipes().length} ${M().unit}`;
    document.querySelector('.cf-clear').hidden = !(s.q || s.stage || s.slot || s.build || s.tier || s.only);
    document.querySelectorAll('.cf-chip[data-cx]').forEach((b) => b.setAttribute('aria-pressed', String(s[b.dataset.cx] === b.dataset.v)));
  }
  let flash = null; // { game, mode, id, text }: message shown once the tab with a new guide is on screen
  function mount() {
    drawList();
    if (!flash || flash.game !== cx.game || flash.mode !== cx.mode) return;
    const f = flash; flash = null;
    msg(f.text);
    document.querySelector(`.cft[data-id="${CSS.escape(f.id)}"]`)?.scrollIntoView({ block: 'center' });
  }
  function msg(t) { const m = document.getElementById('cf-msg'); if (m) m.textContent = t; }

  // ---------- "Cập nhật meta mới nhất": the workflow runs on GitHub, so watch meta.json for the result ----------
  function startWatch() {
    clearInterval(watch);
    const game = cx.game, name = cx.name, key = `${game}:${cx.mode}`, before = cx.meta?.status?.[key]?.at || '', t0 = Date.now();
    msg(`Đang chờ kết quả từ GitHub Actions cho ${name}. Trang sẽ tự tải nội dung mới khi workflow chạy xong (thường 3–10 phút).`);
    watch = setInterval(async () => {
      const onTab = document.querySelector(`.cf[data-game="${game}"]`);
      if (Date.now() - t0 > 30 * 60000) { clearInterval(watch); if (onTab) msg('Chưa thấy kết quả sau 30 phút. Xem lại workflow trên GitHub, rồi bấm Tải lại.'); return; }
      let m = null;
      try { m = await cx.getJSON('data/meta.json'); } catch { return; }
      const st = m?.status?.[key];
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
    const fm = MODES[cx.mode];
    dlg.innerHTML = `<form id="cf-form" novalidate>
      <div class="cf-dh"><h2 id="cf-h">${esc(fm.form)} ${esc(cx.name)}</h2><button type="button" class="cf-x" data-cx="close" aria-label="Đóng">×</button></div>
      <fieldset class="cf-kind"><legend>Loại hướng dẫn</legend>${Object.entries(MODES).map(([id, x]) => `<label><input type="radio" name="kind" value="${id}"${id === cx.mode ? ' checked' : ''}><span>${esc(x.tab)}</span></label>`).join('')}</fieldset>
      <label>Build<input type="text" name="build" list="cf-builds" maxlength="80" placeholder="Tên build hoặc class" value="${esc(s.build.slice(2))}"></label>
      <datalist id="cf-builds">${cx.builds.map((b) => `<option value="${esc(b.name)}">`).join('')}</datalist>
      <label>Món đồ và mod muốn có<input type="text" name="item" maxlength="160" placeholder="${esc(fm.ph[cx.game])}"></label>
      <div class="cf-two"><label>Giai đoạn<select name="stage">${Object.entries(C.STAGES).map(([v, t]) => `<option value="${v}"${(s.stage || 'mid') === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label><span id="cf-money">${esc(fm.money)}</span><input type="text" name="budget" maxlength="60" placeholder="${esc(budgetPh(cx.mode))}"></label></div>
      <label>Ghi chú thêm (không bắt buộc)<input type="text" name="note" maxlength="200"></label>
      ${kept ? `<p class="muted small cf-key">Đang dùng Gemini key đã nhập. <button type="button" class="cf-clear" data-cx="dropkey">Đổi key</button></p>` : keyField()}
      <div id="cf-err" class="err" role="alert"></div>
      <div class="cf-df"><button type="button" class="btn ghost" data-cx="close">Hủy</button><button type="submit" class="btn" id="cf-go">${esc(fm.go)}</button></div></form>`;
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
    dlg.querySelector('[name=build]').focus();
  }
  const budgetPh = (mode) => (mode === 'target' ? '1 giờ mỗi ngày, map T10' : { poe: '50 chaos', poe2: '30 exalted', tli: '500 FE' }[cx.game]);
  function switchKind(form, mode) {
    const m = MODES[mode];
    document.getElementById('cf-h').textContent = `${m.form} ${cx.name}`;
    document.getElementById('cf-money').textContent = m.money;
    document.getElementById('cf-go').textContent = m.go;
    document.getElementById('cf-err').textContent = '';
    form.querySelector('[name=item]').placeholder = m.ph[cx.game];
    form.querySelector('[name=budget]').placeholder = budgetPh(mode);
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
    const mode = MODES[v('kind')] ? v('kind') : cx.mode, m = MODES[mode];
    err.textContent = '';
    if (!v('item')) { err.textContent = m.noItem; form.querySelector('[name=item]').focus(); return; }
    if (!key) { err.textContent = 'Nhập Gemini API key để tạo guide.'; form.querySelector('[name=key]')?.focus(); return; }
    const here = cx, game = cx.game; // the guide belongs to this game and mode even if the visitor switches meanwhile
    busy = new AbortController();
    const ctl = busy, timer = setTimeout(() => ctl.abort('timeout'), 120000);
    go.disabled = true; go.innerHTML = '<span class="spin"></span> Đang viết…';
    try {
      // Reference guides come from the chosen mode, which may not be the one on screen.
      const ref = mode === here.mode ? here.d : await here.load(game, mode).catch(() => ({}));
      const pool = (ref.recipes || []).filter((r) => r.stage === v('stage')).slice(0, 5);
      const brief = { craft: (r) => r.steps.map((s) => plain(s.action)).join(' → '), trade: (r) => `${r.mustMods.join(', ')}. ${r.pricing.map(plain).join(' ')}`, target: (r) => r.drops.map((d) => `${d.name}: ${plain(d.how)}`).join(' ') }[mode];
      const prompt = m.prompt(game, { league: here.season, changes: (here.changes || []).slice(0, 8).join('; '), prices: here.prices, build: v('build'), item: v('item'), stage: v('stage'), budget: v('budget'), note: v('note'),
        reference: pool.map((r) => `- ${r.title}: ${brief(r)}${r.patchNote ? ` (Lưu ý: ${r.patchNote})` : ''}`).join('\n') });
      const { text } = await callGemini(key, prompt, ctl.signal);
      const r = C.normalizeAll(C.parseJSON(text), { game, league: here.season, stage: v('stage'), isCustom: true, kind: mode })[0];
      if (!r) throw new Error('AI trả về sai định dạng hoặc lẫn game khác. Bấm nút tạo để thử lại.');
      r.stage = v('stage'); r.sourceRef = null;
      if (v('build') && !r.builds.some((b) => C.fold(b) === C.fold(v('build')))) r.builds.unshift(v('build'));
      if (!write(game, 'custom', [r, ...read(game, 'custom', mode)], mode)) throw new Error('Trình duyệt không cho lưu (đầy bộ nhớ hoặc chế độ riêng tư). Guide chưa được lưu.');
      if (v('key')) setKey(v('key'), !!f.get('keep'));
      busy = null;
      const keep = UI[uk(game, mode)]?.sort || 'stage';
      UI[uk(game, mode)] = { ...NEW_UI(), sort: keep, only: 'custom', open: new Set([r.id]) };
      document.getElementById('cf-dlg').close();
      if (cx.game === game && document.querySelector('.cf')) {
        flash = { game, mode, id: r.id, text: `Đã lưu “${r.title}” vào trình duyệt này.` };
        if (cx.mode === mode) await cx.rerender(); else location.hash = `#/${game}/craft${m.path ? '/' + m.path : ''}`;
      }
    } catch (e) {
      if (ctl.signal.aborted && ctl.signal.reason !== 'timeout') return; // closed by the visitor
      if (e.badKey) dropKey();
      if (e.badKey && !form.querySelector('[name=key]')) form.querySelector('.cf-key').outerHTML = keyField();
      err.textContent = ctl.signal.aborted ? 'AI trả lời quá lâu (hơn 2 phút). Thử lại sau.' : e.message;
    } finally {
      clearTimeout(timer); if (busy === ctl) busy = null;
      if (go.isConnected) { go.disabled = false; go.textContent = m.go; }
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
    setTimeout(() => { if (btn.isConnected) btn.textContent = M().copy; }, 1800);
  }
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-cx]');
    if (!t || !cx) return;
    const act = t.dataset.cx, s = ui(cx.game);
    if (act === 'new') { openForm(); return; }
    if (act === 'close') { document.getElementById('cf-dlg').close(); return; }
    if (act === 'dropkey') { dropKey(); t.closest('.cf-key').outerHTML = keyField(); return; }
    if (act === 'update') { startWatch(); return; } // the link itself opens GitHub
    if (act === 'stage' || act === 'slot' || act === 'tier') { s[act] = t.dataset.v; drawList(); return; }
    if (act === 'only') { s.only = s.only === t.dataset.v ? '' : t.dataset.v; drawList(); return; }
    if (act === 'clear') { UI[uk(cx.game)] = { ...NEW_UI(), sort: s.sort, open: s.open }; document.getElementById('cf-q').value = ''; document.getElementById('cf-build').value = ''; drawList(); document.getElementById('cf-q').focus(); return; }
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
    const c = e.target.parentElement?.matches?.('.cft') && e.target.parentElement; // not the details nested in a card
    if (c && cx) ui(cx.game).open[e.target.open ? 'add' : 'delete'](c.dataset.id);
  }, true);
  document.addEventListener('input', (e) => { if (e.target.id === 'cf-q' && cx) { ui(cx.game).q = e.target.value; drawList(); } });
  document.addEventListener('change', (e) => {
    if (!cx) return;
    if (e.target.name === 'kind' && e.target.form?.id === 'cf-form') { switchKind(e.target.form, e.target.value); return; }
    if (e.target.id === 'cf-build') { ui(cx.game).build = e.target.value; drawList(); }
    if (e.target.id === 'cf-sort') { ui(cx.game).sort = e.target.value; drawList(); }
  });
  document.addEventListener('submit', (e) => { if (e.target.id === 'cf-form') { e.preventDefault(); submit(e.target); } });

  window.Craft = { focusBuild, render, mount };
})();
