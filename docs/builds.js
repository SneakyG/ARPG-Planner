// "Build" tab: Tất cả | Starter | Trend | Budget, price-band chips, search, favourites and the build page.
// Data: docs/data/<game>-builds.json (Starter) and <game>-trend.json (Trend), both { current, seasons: [{ key, label, builds }] };
// each falls back to the same key in docs/data/seed/<game>.json. Rules and price bands are in builds-core.js.
// Browser storage, per gameId: arpg-build-cache:<id> (last good copy), arpg-build-fav:<id> (saved builds).
(function () {
  const B = window.BuildsCore, C = window.CraftCore;
  const VIEWS = { all: 'Tất cả', starter: 'Starter', trend: 'Trend', budget: 'Budget' };
  const MODE = { craft: ['Craft', ''], trade: ['Mua đồ', '/buy'], target: ['Tự farm', '/farm'] };
  let A = null; // helpers from app.js
  let cx = null; // what is on screen: { r, builds, trend, meta }
  const esc = (s) => A.esc(s);

  // ---------- Storage ----------
  const box = (kind, g) => `arpg-build-${kind}:${B.GAME_ID[g]}`;
  const read = (kind, g, def) => { try { const v = JSON.parse(localStorage.getItem(box(kind, g))); return v && Array.isArray(v) === Array.isArray(def) ? v : def; } catch { return def; } };
  const write = (kind, g, v) => { try { localStorage.setItem(box(kind, g), JSON.stringify(v)); return true; } catch { return false; } };
  const favs = (g) => read('fav', g, []).filter((x) => x && x.id && x.name);

  // ---------- Loading: live file → copy kept in this browser → sample data ----------
  const good = (d) => !!d && typeof d === 'object' && ((Array.isArray(d.seasons) && d.seasons.some((s) => (s.builds || []).length)) || (Array.isArray(d.builds) && d.builds.length > 0));
  async function one(g, kind) {
    let missing = false;
    try {
      const res = await fetch(`data/${g}-${kind}.json?t=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      missing = res.status === 404;
      const d = res.ok ? await res.json() : null;
      if (good(d)) { write('cache', g, { ...read('cache', g, {}), [kind]: d }); return { ...d, origin: 'live' }; }
    } catch { /* fall through to the kept copy */ }
    const kept = missing ? null : read('cache', g, {})[kind];
    if (good(kept)) return { ...kept, origin: 'cache' };
    const s = (await A.seed(g))[kind];
    return good(s) ? { ...s, origin: 'seed' } : {};
  }
  async function load(g) {
    const [builds, trend] = await Promise.all([one(g, 'builds'), one(g, 'trend')]);
    return { builds: A.archive(builds), trend: A.archive(trend), raw: { builds, trend } };
  }
  const seasonOf = (arc, key) => arc.seasons.find((s) => s.key === key);
  // Every build of the current season, once each. Also used by the Craft tab and the poe.ninja panels.
  function current(d) {
    const key = seasonOf(d.builds, d.builds.current)?.key || d.trend.current;
    return B.merge(seasonOf(d.builds, key)?.builds, seasonOf(d.trend, key)?.builds).map((e) => B.pick(e, 'all'));
  }

  // ---------- State per game ----------
  const UI = {};
  const ui = (g) => (UI[g] = UI[g] || { q: '', tier: '', play: '', season: '', fav: false });
  const viewOf = (r) => (VIEWS[r.id] ? r.id : 'all');

  function entries() {
    const { r, builds, trend } = cx, s = ui(r.game);
    const seasons = new Map();
    for (const x of [...builds.seasons, ...trend.seasons]) if (!seasons.has(x.key)) seasons.set(x.key, x.label);
    const now = builds.current && seasons.has(builds.current) ? builds.current : trend.current;
    const sel = s.season === 'all' || seasons.has(s.season) ? s.season : now;
    const rows = [...seasons.keys()].filter((k) => sel === 'all' || k === sel).flatMap((k) => B.merge(seasonOf(builds, k)?.builds, seasonOf(trend, k)?.builds)
      .map((e) => ({ ...e, season: seasons.get(k), now: k === now, at: { starter: seasonOf(builds, k)?.updatedAt, trend: seasonOf(trend, k)?.updatedAt } })));
    return { rows, seasons, now, sel };
  }
  const inView = (e, v) => (v === 'starter' ? !!e.starter : v === 'trend' ? !!e.trend : true);

  // ---------- Pieces of a card ----------
  const kinds = (e, b) => [e.starter && ['starter', 'Starter'], e.trend && ['trend', 'Trend'], ['endgame', 'both'].includes(b.stage) && ['endgame', 'Endgame']].filter(Boolean).map(([k, t]) => `<span class="bk k-${k}">${t}</span>`).join('');
  const MOVE = { up: '▲ đang được chơi nhiều hơn', down: '▼ đang giảm người chơi', steady: 'giữ nguyên', new: 'mới nổi' };
  const OF = { ascendancy: 'tính cả ascendancy', skill: 'tính cả skill', build: '' };
  function shareLine(b) {
    if (!b.share && !MOVE[b.move]) return '';
    return `<div class="b-share">${b.share ? `Chiếm <b>${esc(b.share)}</b> ladder${OF[b.shareOf] ? ` (${OF[b.shareOf]})` : ''}` : 'Độ phổ biến'}${MOVE[b.move] ? ` · ${MOVE[b.move]}` : ''}${b.shareAt ? ` <span class="muted">số liệu ${esc(b.shareAt)}</span>` : ''}</div>`;
  }
  const prices = (g, e) => (e.now ? window.Ninja.prices(g, e) : { items: [], at: '' });
  const one2 = (x) => (x.price.div >= 1 ? `${B.num(x.price.div)} div` : x.price.div >= 0.1 ? `${B.num(x.price.div)} div` : 'dưới 0,1 div');
  function priceBox(g, e, b, full) {
    const p = prices(g, e), tier = B.tierOf(g, b), span = B.itemSpan(p.items), vol = B.volatility(b, p.items), own = B.priceText(g, b.price);
    const at = !own && span ? p.at : vol?.from === 'poe.ninja' ? p.at : e.at?.[b.price && e.trend && !e.starter?.price ? 'trend' : e.starter ? 'starter' : 'trend'] || b.savedAt;
    const main = own ? `<b>${esc(own)}</b> <span class="muted">theo guide</span>` : tier ? `<span>${esc(B.range(g, tier))}</span> <span class="muted">mốc của nhóm, chưa có giá riêng</span>` : '<span class="muted">Chưa có dữ liệu giá</span>';
    return `<div class="b-price">
      <div class="b-pl"><span class="bt t-${tier || 'none'}">${tier ? esc(B.TIERS[tier]) : 'Chưa rõ giá'}</span>${main}</div>
      <div class="b-pl"><span class="bv v-${vol?.key || 'none'}">${vol ? B.VOL[vol.key] : 'Chưa rõ biến động'}</span>${vol?.why ? `<span class="muted">${esc(vol.why)}${vol.from === 'guide' ? ' (theo guide)' : ''}</span>` : ''}</div>
      ${span ? `<div class="muted small">Unique guide nhắc tới: ${span.n > 1 ? `${esc(span.min.name)} ${one2(span.min)} đến ${esc(span.max.name)} ${one2(span.max)}` : `${esc(span.max.name)} ${one2(span.max)}`}</div>` : ''}
      ${full && b.price?.quote ? `<div class="muted small">Nguồn viết: “${esc(b.price.quote)}”</div>` : ''}
      ${at ? `<div class="muted small">Snapshot ${esc(A.when(at))}</div>` : ''}</div>`;
  }
  function pointsBox(g, e, b) {
    const p = B.points(b), warn = [];
    if (e.trend) {
      if (B.volatility(b, prices(g, e).items)?.key === 'fomo') warn.push('Đồ của build đang bị đẩy giá, nên chờ hoặc mua món thay thế.');
      if (B.tierOf(g, b) === 'high') warn.push('Cần vốn lớn trước khi chuyển sang build này.');
      if (/kho/.test(B.fold(b.difficulty))) warn.push('Đòi hỏi tay nghề.');
    }
    const ul = (c, t, a) => (a.length ? `<div class="${c}"><b>${t}</b><ul>${a.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '');
    return `${p.pros.length || p.cons.length ? `<div class="b-pts">${ul('pro', 'Ưu', p.pros)}${ul('con', 'Nhược', p.cons)}</div>` : ''}${warn.length ? `<div class="b-warn">${esc(warn.join(' '))}</div>` : ''}`;
  }
  const star = (g, id, name) => { const on = favs(g).some((x) => x.id === id); return `<button type="button" class="cft-star" data-bl="fav" data-id="${esc(id)}" aria-pressed="${on}" aria-label="${on ? 'Bỏ lưu' : 'Lưu'} build ${esc(name)}" title="${on ? 'Bỏ lưu' : 'Lưu yêu thích'}">${on ? '★' : '☆'}</button>`; };
  const guideLinks = (b) => (b.guides || []).map((x) => `<a href="${A.safeUrl(x.url)}" target="_blank" rel="noopener">${esc(x.title || 'Guide')} ↗</a>`).join('');
  const searchLinks = (g, b) => A.searchLinks(g, b).map(([t, u]) => `<a href="${A.safeUrl(u)}" target="_blank" rel="noopener">Tìm trên ${t} ↗</a>`).join('');
  const chips = (b) => [b.playstyle, b.difficulty && 'Độ khó: ' + b.difficulty].filter(Boolean).map((c) => `<span class="chip">${esc(c)}</span>`).join('');

  function card(e, view) {
    const g = cx.r.game, b = B.pick(e, view), bars = ['clear', 'boss', 'tank'].some((k) => +b[k] > 0);
    const rankOf = view === 'trend' || !e.starter ? 'TREND' : 'STARTER';
    return `<article class="build">
      <div class="rank">${esc(b.rank || '–')}<small>${e.gone ? 'ĐÃ LƯU' : rankOf}</small></div>
      <div class="body">${star(g, e.id, b.name)}
        <div class="b-kinds">${kinds(e, b)}<span class="season-tag ${e.now ? 'now' : 'old'}">${esc(e.season || '')}${e.now ? '' : e.gone ? ' · không còn trong danh sách' : ' · mùa cũ'}</span></div>
        <h3>${b.tier ? `<span class="tier ${esc(b.tier)}">${esc(b.tier)}</span>` : ''}<span>${esc(b.name)}</span></h3>
        <div class="cls">${esc(b.class || 'Chưa rõ class')}${b.skill ? ` · Skill chính: <b>${esc(b.skill)}</b>` : ''}</div>
        ${shareLine(b)}${priceBox(g, e, b)}
        <div class="chips">${chips(b)}</div>
        ${bars ? `<div class="bars">${A.bar5('Clear', b.clear)}${A.bar5('Boss', b.boss)}${A.bar5('Tank', b.tank)}</div>` : ''}
        <div>${esc(b.why || '')}</div>
        ${pointsBox(g, e, b)}
        <div class="links"><a class="main" href="#/${g}/build/${encodeURIComponent(e.id)}">Xem chi tiết →</a>${guideLinks(b) || searchLinks(g, b)}</div>
        ${e.now ? window.Ninja.buildPanel(g, b) : ''}
      </div></article>`;
  }

  // ---------- List page ----------
  // Saved builds that later updates dropped from the lists are shown from the copy kept in the browser.
  function goneFavs(rows) { const have = new Set(rows.map((e) => e.id)); return favs(cx.r.game).filter((f) => !have.has(f.id)).map((f) => ({ id: f.id, starter: f.kind === 'trend' ? null : f, trend: f.kind === 'starter' ? null : f, season: f.season, now: false, gone: true, at: { starter: f.savedAt, trend: f.savedAt } })); }
  function filtered(view, rows) {
    const g = cx.r.game, s = ui(g), words = B.fold(s.q).split(/\s+/).filter(Boolean), saved = new Set(favs(g).map((f) => f.id));
    const pool = s.fav ? [...rows.filter((e) => saved.has(e.id)), ...goneFavs(rows)] : rows;
    return pool.filter((e) => {
      if (!inView(e, view)) return false;
      const b = B.pick(e, view);
      if (s.tier && B.tierOf(g, b) !== s.tier) return false;
      if (s.play && b.playstyle !== s.play) return false;
      const hay = B.fold([b.name, b.class, b.skill, b.search_en, b.playstyle, (b.tags || []).join(' '), e.season].join(' '));
      return words.every((w) => hay.includes(w)) && (!e.now || window.Ninja.keepBuild(g, b));
    }).sort((a, b) => (view === 'trend' ? (a.trend.rank || 99) - (b.trend.rank || 99) : 0));
  }
  function drawList() {
    const el = document.getElementById('bl-list');
    if (!el || !cx) return;
    const g = cx.r.game, s = ui(g), view = viewOf(cx.r), x = entries(), list = filtered(view, x.rows);
    const cards = (a) => `<div class="blist">${a.map((e) => card(e, view)).join('')}</div>`;
    let html = list.length ? cards(list) : '';
    if (list.length && view === 'budget') {
      html = [...Object.keys(B.TIERS), ''].map((t) => [t, list.filter((e) => B.tierOf(g, B.pick(e, view)) === t)]).filter(([, a]) => a.length)
        .map(([t, a]) => `<section class="b-band"><h2 class="sec">${t ? esc(B.TIERS[t]) : 'Chưa rõ giá'} <small>${t ? esc(B.range(g, t)) + ' · ' : ''}${a.length} build</small></h2>${cards(a)}</section>`).join('');
    }
    const trendEmpty = view === 'trend' && !x.rows.some((e) => e.trend);
    el.innerHTML = html || `<div class="empty">${s.fav ? 'Chưa lưu build nào khớp bộ lọc. Bấm ☆ trên một thẻ để lưu.' : trendEmpty ? 'Chưa có danh sách Trend cho mùa này. Bấm “Cập nhật ngay”, chọn scope <b>meta</b> để lấy.' : 'Không có build phù hợp. Thử bỏ bớt bộ lọc.'}</div>`;
    document.getElementById('bl-n').textContent = `${list.length} build${s.q ? ` khớp “${s.q}”` : ''}`;
    document.getElementById('bl-clear').hidden = !(s.q || s.tier || s.play || s.fav);
    document.querySelectorAll('.bl [data-bl=tier]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === s.tier)));
    document.querySelector('.bl [data-bl=saved]').setAttribute('aria-pressed', String(s.fav));
  }
  function notice(x) {
    const g = cx.r.game, st = cx.meta?.status || {}, out = [];
    const T = { builds: 'Starter', trend: 'Trend' };
    for (const k of ['builds', 'trend']) {
      if (cx.raw[k].origin === 'cache') out.push(`Không tải được danh sách ${T[k]} mới, đang dùng bản đã lưu trên trình duyệt.`);
      else if (st[`${g}:${k}`]?.ok === false) out.push(`Lần cập nhật ${T[k]} gần nhất bị lỗi nên trang giữ danh sách cũ.`);
    }
    if (cx.raw.trend.origin === 'seed') out.push('Danh sách Trend đang là dữ liệu mẫu, sẽ được thay ở lần cập nhật kế tiếp.');
    if (x.now && cx.trend.current && cx.trend.current !== x.now) out.push(`Trend mới có của ${seasonOf(cx.trend, cx.trend.current)?.label || 'mùa trước'}, chưa có của mùa hiện tại.`);
    return out.length ? `<p class="note">${esc(out.join(' '))}</p>` : '';
  }
  function page(r, d, meta) {
    cx = { r, ...d, meta };
    const g = r.game, s = ui(g), view = viewOf(r), x = entries();
    const src = view === 'trend' ? 'trend' : 'builds', shown = x.sel === 'all' ? null : seasonOf(cx[src], x.sel);
    const count = (v) => x.rows.filter((e) => inView(e, v)).length;
    const opt = (v, t, on) => `<option value="${esc(v)}"${on ? ' selected' : ''}>${esc(t)}</option>`;
    const plays = [...new Set(x.rows.map((e) => B.pick(e, view).playstyle).filter(Boolean))];
    if (s.play && !plays.includes(s.play)) s.play = '';
    const srcs = [...new Set((x.sel === 'all' ? [...cx.builds.seasons, ...cx.trend.seasons] : [view === 'trend' ? null : seasonOf(cx.builds, x.sel), view === 'starter' ? null : seasonOf(cx.trend, x.sel)]).flatMap((y) => y?.sources || []))];
    const label = x.seasons.get(x.now) || '';
    return A.head(r, `${A.name(g)} · ${label}`, { all: 'Build theo mùa', starter: 'Build Starter xếp hạng', trend: 'Build theo Trend', budget: 'Build theo giá' }[view], { origin: cx.raw[src].origin === 'seed' ? 'seed' : 'live', updatedAt: shown?.updatedAt || cx.raw[src].updatedAt, model: shown?.model }, 'builds') + `
      <div class="bl">
        <nav class="cf-mode" aria-label="Nhóm build">${Object.entries(VIEWS).map(([v, t]) => `<a href="#/${g}/builds${v === 'all' ? '' : '/' + v}"${v === view ? ' class="on" aria-current="page"' : ''}>${t}${v === 'starter' || v === 'trend' ? ` <small>${count(v)}</small>` : ''}</a>`).join('')}</nav>
        ${notice(x)}
        <div class="cf-tools">
          <div class="cf-row"><input id="bl-q" type="search" value="${esc(s.q)}" placeholder="Tìm skill, class, ascendancy, tên build…" aria-label="Tìm build" autocomplete="off">
            <select id="bl-season" aria-label="Chọn mùa">${[...x.seasons].map(([k, t]) => opt(k, t + (k === x.now ? ' (hiện tại)' : ''), k === x.sel)).join('')}${opt('all', 'Tất cả mùa', x.sel === 'all')}</select>
            <select id="bl-play" aria-label="Lọc playstyle">${opt('', 'Mọi playstyle', !s.play)}${plays.map((p) => opt(p, p, p === s.play)).join('')}</select></div>
          <div class="cf-chips" role="group" aria-label="Khoảng giá"><button type="button" class="cf-chip" data-bl="tier" data-v="">Mọi giá</button>${Object.entries(B.TIERS).map(([k, t]) => `<button type="button" class="cf-chip" data-bl="tier" data-v="${k}">${esc(t)} <small>${esc(B.range(g, k))}</small></button>`).join('')}<span class="cf-sep"></span><button type="button" class="cf-chip" data-bl="saved">★ Đã lưu</button></div>
          ${window.Ninja.toolbar(g, 'builds')}
          <div class="cf-info"><span id="bl-n" class="muted" aria-live="polite"></span><button type="button" id="bl-clear" class="cf-clear" data-bl="clear">Xóa bộ lọc</button></div>
        </div>
        <div id="bl-list"></div>
        ${view === 'trend' ? '<p class="note">Trend là độ phổ biến theo các trang thống kê và guide, không phải thước đo sức mạnh. Trang không đọc trực tiếp ladder của poe.ninja vì họ không cho phép.</p>' : ''}
        ${shown?.notes ? `<p class="note">${esc(shown.notes)}</p>` : ''}
        ${A.sources(srcs)}
      </div>`;
  }

  // ---------- Build page ----------
  async function upgradePath(g, e, b) {
    const items = prices(g, e).items, saved = b.upgrades || {}, rec = {};
    await Promise.all(Object.keys(MODE).map(async (m) => { rec[m] = ((await A.data(g, m).catch(() => ({}))).recipes || []).filter((r) => C.recipeFitsBuild(r, b)); }));
    const steps = Object.keys(B.TIERS).map((t) => {
      const uniq = items.filter((x) => x.price?.div != null && B.band(g, x.price.div) === t).slice(0, 5);
      const own = Object.keys(MODE).flatMap((m) => rec[m].filter((r) => B.STAGE_TIER[r.stage] === t).slice(0, 2).map((r) => `<li>${MODE[m][0]}: <a href="#/${g}/craft${MODE[m][1]}" data-bl="go" data-m="${m}" data-name="${esc(b.name)}">${esc(r.title)}</a></li>`));
      const li = [...(saved[t] || []).map((x) => `<li>${esc(x)}</li>`), ...uniq.map((x) => `<li>${esc(x.name)} <span class="muted">${one2(x)}</span></li>`), ...own];
      return `<li class="b-step"><span class="bt t-${t}">${esc(B.TIERS[t])}</span> <span class="muted small">${esc(B.range(g, t))}</span>${li.length ? `<ul>${li.join('')}</ul>` : '<p class="muted small">Chưa có gợi ý cho mốc này.</p>'}</li>`;
    });
    const quick = Object.keys(MODE).map((m) => [m, rec[m]]).filter(([, a]) => a.length).map(([m, a]) => `<a class="hb-btn" href="#/${g}/craft${MODE[m][1]}" data-bl="go" data-m="${m}" data-name="${esc(b.name)}">${MODE[m][0]} (${a.length})</a>`).join('');
    return `<h2 class="sec">Lộ trình nâng cấp theo mốc giá</h2><ol class="b-path">${steps.join('')}</ol>
      <div class="b-quick"><b>Đi nhanh tới</b>${quick}<a class="hb-btn" href="#/${g}/farm">Hướng farm</a></div>`;
  }
  async function detail(r, d, meta) {
    cx = { r, ...d, meta };
    const g = r.game, back = `<p><a href="#/${g}/builds">← Danh sách build</a></p>`, x = entries();
    let e = null;
    for (const k of x.seasons.keys()) {
      const m = B.merge(seasonOf(d.builds, k)?.builds, seasonOf(d.trend, k)?.builds).find((y) => y.id === r.id || y.trend?.id === r.id);
      if (m) { e = { ...m, season: x.seasons.get(k), now: k === x.now, at: { starter: seasonOf(d.builds, k)?.updatedAt, trend: seasonOf(d.trend, k)?.updatedAt } }; break; }
    }
    e = e || goneFavs([]).find((y) => y.id === r.id);
    if (!e) return `${back}<div class="empty">Không tìm thấy build này (danh sách có thể đã được cập nhật).</div>`;
    const b = B.pick(e, 'all'), [gd, path] = await Promise.all([A.guide(g, e.id), upgradePath(g, e, b)]);
    return `${back}
      <div class="phead b-head"><div class="grow"><div class="b-kinds">${kinds(e, b)}<span class="season-tag ${e.now ? 'now' : 'old'}">${esc(e.season || '')}${e.now ? ' · mùa hiện tại' : ' · mùa cũ'}</span></div>
        <div class="eyebrow">${[e.starter?.rank && `Hạng ${e.starter.rank} Starter`, e.trend?.rank && `Hạng ${e.trend.rank} Trend`, b.class].filter(Boolean).map(esc).join(' · ')}</div><h1>${esc(b.name)}</h1>
        <div class="meta">${b.tier ? `<span class="tier ${esc(b.tier)}">${esc(b.tier)}</span>` : ''}${b.skill ? `<span>Skill chính: ${esc(b.skill)}</span>` : ''}${gd.updatedAt ? `<span>· Hướng dẫn: ${A.when(gd.updatedAt)}</span>` : ''}${gd.model ? `<span>· AI: ${esc(gd.model)}</span>` : ''}</div></div>${star(g, e.id, b.name)}</div>
      ${!e.now ? `<p class="note">Build này thuộc ${esc(e.season || 'mùa cũ')}. Cơ chế, cân bằng và giá có thể đã thay đổi.</p>` : ''}
      ${shareLine(b)}${priceBox(g, e, b, true)}
      <p>${esc(b.why || '')}</p>${e.starter && e.trend?.why && e.trend.why !== b.why ? `<p><b>Vì sao đang trend:</b> ${esc(e.trend.why)}</p>` : ''}
      ${pointsBox(g, e, b)}
      <div class="links">${guideLinks(b)}${searchLinks(g, b)}</div>
      ${path}
      ${e.now ? window.Ninja.buildPanel(g, b, true) : ''}
      ${gd.markdown ? `<div class="md">${window.renderMarkdown(gd.markdown)}</div>${A.sources(gd.sources)}` : `<div class="empty">Chưa có hướng dẫn chi tiết cho build này. Mỗi lần cập nhật, AI viết hướng dẫn cho ${esc(meta?.guidesTopN || 5)} build Starter và ${esc(meta?.guidesTrendN ?? 3)} build Trend xếp đầu. Trong lúc chờ, dùng các link guide phía trên.</div>`}`;
  }

  // ---------- Events ----------
  function toggleFav(id) {
    const g = cx.r.game, cur = favs(g);
    let next;
    if (cur.some((f) => f.id === id)) next = cur.filter((f) => f.id !== id);
    else {
      const x = entries();
      for (const k of x.seasons.keys()) {
        const e = B.merge(seasonOf(cx.builds, k)?.builds, seasonOf(cx.trend, k)?.builds).find((y) => y.id === id);
        if (e) { next = [{ ...B.pick(e, 'all'), kind: e.starter && e.trend ? 'both' : e.starter ? 'starter' : 'trend', season: x.seasons.get(k), savedAt: new Date().toISOString() }, ...cur]; break; }
      }
    }
    return !!next && write('fav', g, next.slice(0, 100));
  }
  document.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-bl]');
    if (!t || !cx) return;
    const s = ui(cx.r.game), act = t.dataset.bl;
    if (act === 'tier') { s.tier = t.dataset.v; drawList(); }
    if (act === 'saved') { s.fav = !s.fav; drawList(); }
    if (act === 'clear') { Object.assign(s, { q: '', tier: '', play: '', fav: false }); document.getElementById('bl-q').value = ''; document.getElementById('bl-play').value = ''; drawList(); document.getElementById('bl-q').focus(); }
    if (act === 'go') window.Craft.focusBuild(cx.r.game, t.dataset.m, t.dataset.name); // the link itself opens the tab
    if (act === 'fav') {
      if (!toggleFav(t.dataset.id)) { t.title = 'Trình duyệt không cho lưu'; return; }
      const on = favs(cx.r.game).some((f) => f.id === t.dataset.id);
      t.setAttribute('aria-pressed', String(on)); t.textContent = on ? '★' : '☆'; t.title = on ? 'Bỏ lưu' : 'Lưu yêu thích';
      if (s.fav) drawList();
    }
  });
  let timer;
  document.addEventListener('input', (ev) => { if (ev.target.id === 'bl-q' && cx) { ui(cx.r.game).q = ev.target.value; clearTimeout(timer); timer = setTimeout(drawList, 150); } });
  document.addEventListener('change', (ev) => {
    if (!cx) return;
    if (ev.target.id === 'bl-season') { Object.assign(ui(cx.r.game), { season: ev.target.value, play: '' }); A.rerender(); }
    if (ev.target.id === 'bl-play') { ui(cx.r.game).play = ev.target.value; drawList(); }
  });

  window.Builds = { init: (a) => { A = a; }, load, current, page, mount: drawList, detail };
})();
