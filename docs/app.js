// ARPG Planner static front-end (GitHub Pages). Reads JSON written by scripts/update.js.
// Hash routes: #/<game>/<page>[/<id>] and #/status
(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const view = $('#view');
  // Front-end game registry (mirror of lib/games.js). Every file, cache and UI state is keyed by these ids.
  // URL aliases: #/poe1/... → poe, #/torchlight/... → tli.
  const GAMES = {
    poe: { name: 'Path of Exile', short: 'PoE 1', alias: 'poe1', currency: 'Divine Orb', yt: 'Path of Exile', market: true, units: ['chaos', 'divine'], minValue: 5, ninjaEvery: '15 phút', wiki: 'poewiki.net', tree: 'atlas', wikiSearch: (q) => `https://www.poewiki.net/index.php?search=${encodeURIComponent(q)}`,
      guideSearch: (q) => [['Maxroll', `https://maxroll.gg/poe/build-guides?search=${encodeURIComponent(q)}`], ['Mobalytics', `https://mobalytics.gg/poe/builds?search=${encodeURIComponent(q)}`]] },
    poe2: { name: 'Path of Exile 2', short: 'PoE 2', alias: 'poe2', currency: 'Divine Orb / Exalted Orb', yt: 'Path of Exile 2', market: true, units: ['exalted', 'divine'], minValue: 2, ninjaEvery: '1 giờ', wiki: 'poe2wiki.net', tree: 'atlas', handbook: 'data/handbook/poe2.json', wikiSearch: (q) => `https://www.poe2wiki.net/index.php?search=${encodeURIComponent(q)}`,
      guideSearch: (q) => [['Maxroll', `https://www.google.com/search?q=${encodeURIComponent('site:maxroll.gg/poe2/build-guides ' + q)}`], ['Mobalytics', `https://www.google.com/search?q=${encodeURIComponent('site:mobalytics.gg/poe-2 ' + q)}`]] },
    tli: { name: 'Torchlight: Infinite', short: 'TLI', alias: 'torchlight', currency: 'Flame Elementium', yt: 'Torchlight Infinite', market: false, units: [], minValue: 0, wiki: 'Maxroll', tree: 'setup', pets: true, wikiSearch: (q) => `https://www.google.com/search?q=${encodeURIComponent('site:maxroll.gg/torchlight-infinite ' + q)}`,
      guideSearch: (q) => [['Google', `https://www.google.com/search?q=${encodeURIComponent('Torchlight Infinite ' + q + ' build')}`]] },
  };
  const GAME = Object.fromEntries(Object.entries(GAMES).map(([k, v]) => [k, v.name]));
  const CUR = Object.fromEntries(Object.entries(GAMES).map(([k, v]) => [k, v.currency]));
  const UNIT_VI = { chaos: 'Chaos', divine: 'Divine', exalted: 'Exalted' };
  const gameId = (x) => { const k = String(x || '').toLowerCase(); return GAMES[k] ? k : Object.keys(GAMES).find((id) => GAMES[id].alias === k) || null; };
  const PAGES = ['season', 'builds', 'farm', 'items', 'pets', 'handbook', 'craft'];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeSrc = (u) => (/^(https?:\/\/|data\/img\/)/.test(u || '') ? esc(u) : '');
  // Search links always use English keywords (guides and videos for these games are in English); see en.js.
  const enq = (a, ...b) => (window.EnQ ? window.EnQ.q(a, ...b) : String(a || ''));
  const enOnly = (t) => (window.EnQ && !window.EnQ.isEnglish(t) ? '' : String(t || ''));
  const ytSearch = (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q.replace(/\s+/g, ' ').trim())}`;
  const gSearch = (q) => `https://www.google.com/search?q=${encodeURIComponent(q.replace(/\s+/g, ' ').trim())}`;
  const safeUrl = (u) => (/^https?:\/\//.test(u || '') ? esc(u) : '#');
  let meta = null;
  let imgIndex = {};
  let live = null;
  const liveUI = { channel: {} }; // selected Twitch channel, per game
  let itemsUI = { mode: 'hot', cat: '', q: '' };
  let buildsUI = { play: '', budget: '', season: '', q: '' };

  // ---------- Static data ----------
  const seeds = {};
  async function getJSON(path) {
    const r = await fetch(path + (path.includes('?') ? '&' : '?') + 't=' + Math.floor(Date.now() / 60000), { cache: 'no-store' });
    if (!r.ok) return null;
    try { return await r.json(); } catch { return null; }
  }
  async function seed(game) {
    if (!seeds[game]) seeds[game] = (await getJSON(`data/seed/${game}.json`)) || {};
    return seeds[game];
  }
  async function data(game, kind) {
    const d = await getJSON(`data/${game}-${kind}.json`);
    if (d) return { ...d, origin: 'live' };
    const s = (await seed(game))[kind];
    return s ? { ...s, origin: 'seed' } : {};
  }
  async function guide(game, id) {
    const g = await getJSON(`data/guides/${game}-${id}.json`);
    return g || (await seed(game)).guides?.[id] || {};
  }
  function repoInfo() {
    let repo = meta?.repo || '';
    if (!repo && location.hostname.endsWith('.github.io')) {
      const owner = location.hostname.split('.')[0];
      const first = location.pathname.split('/').filter(Boolean)[0];
      repo = `${owner}/${first || owner + '.github.io'}`;
    }
    return repo ? { repo, actions: `https://github.com/${repo}/actions/workflows/update.yml` } : null;
  }

  function route() {
    const p = location.hash.replace(/^#\/?/, '').split('/');
    if (p[0] === 'status') return { page: 'status', game: localGame() };
    const game = gameId(p[0]) || localGame();
    let page = p[1] === 'build' ? 'build' : PAGES.includes(p[1]) ? p[1] : 'builds';
    if (page === 'pets' && !GAMES[game].pets) page = 'builds';
    if (page === 'handbook' && !GAMES[game].handbook) page = 'builds';
    return { game, page, id: p[2] ? decodeURIComponent(p[2]) : '' };
  }
  function localGame() { try { return gameId(localStorage.getItem('arpg-game')) || 'poe'; } catch { return 'poe'; } }

  function chrome(r) {
    document.body.dataset.game = r.game;
    try { localStorage.setItem('arpg-game', r.game); } catch {}
    document.querySelectorAll('.switch button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.g === r.game)));
    document.querySelectorAll('.tabs a[data-p]').forEach((a) => {
      if (a.dataset.p !== 'status') a.href = `#/${r.game}/${a.dataset.p}`;
      a.hidden = a.dataset.p === 'handbook' ? !GAMES[r.game].handbook : !!a.dataset.only && a.dataset.only !== r.game;
      const on = a.dataset.p === r.page || (r.page === 'build' && a.dataset.p === 'builds');
      a.classList.toggle('on', on);
    });
    // Keep the active tab visible when the tab row scrolls sideways (narrow screens).
    const tabs = $('.tabs'), onTab = $('.tabs a.on');
    if (tabs && onTab && tabs.scrollWidth > tabs.clientWidth) tabs.scrollLeft = Math.max(0, onTab.offsetLeft - tabs.offsetLeft - (tabs.clientWidth - onTab.offsetWidth) / 2);
    document.title = `ARPG Planner · ${GAME[r.game]}`;
    const banner = $('#banner');
    const msg = gameBanner(r);
    banner.hidden = !msg;
    banner.innerHTML = msg ? `<div class="banner">${msg}</div>` : '';
  }
  // Banner for the selected game only: never mention another game's errors or freshness.
  function gameBanner(r) {
    if (r.page === 'status') return '';
    const g = GAMES[r.game];
    const mine = meta ? Object.entries(meta.status || {}).filter(([k]) => k.startsWith(r.game + ':') && !k.endsWith(':cleanup')) : [];
    const failed = mine.filter(([, v]) => !v.ok);
    const hint = `bấm <b>Cập nhật ngay</b> rồi chọn game <code>${r.game}</code> trong mục Run workflow`;
    if (!meta) return `Chưa chạy cập nhật lần nào, trang đang hiển thị dữ liệu mẫu của ${esc(g.name)}. Để lấy dữ liệu mới, ${hint}. <a href="#/status">Xem trạng thái</a>`;
    if (!mine.length) return `${esc(g.name)} chưa được cập nhật lần nào, trang đang hiển thị dữ liệu mẫu. Lịch tự động hằng ngày sẽ cập nhật; muốn có ngay thì ${hint}.`;
    if (meta.ai === 'none') return `Repo chưa có AI key, nên với ${esc(g.name)} chỉ ${g.market ? 'giá item (poe.ninja)' : 'danh sách Pactspirit'} được cập nhật. Thêm secret <code>GEMINI_API_KEY</code> để cập nhật Mùa giải, Build và Farm. <a href="#/status">Xem trạng thái</a>`;
    const last = meta.games?.[r.game]?.updatedAt;
    if (last && Date.now() - Date.parse(last) > 48 * 3600e3) return `Dữ liệu ${esc(g.name)} đã ${Math.round((Date.now() - Date.parse(last)) / 3600e3)} giờ chưa được làm mới. Muốn có ngay thì ${hint}.`;
    if (failed.length) return `Lần cập nhật gần nhất của ${esc(g.name)} có ${failed.length} mục lỗi. <a href="#/status">Xem chi tiết</a>`;
    return '';
  }

  const when = (iso) => (iso ? new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '');
  function updateLink(label = 'Cập nhật ngay', game = '') {
    const info = repoInfo();
    const tip = game ? `Mở GitHub Actions → Run workflow → chọn game = ${game}` : 'Mở GitHub Actions, bấm Run workflow';
    return info ? `<a class="btn" href="${safeUrl(info.actions)}" target="_blank" rel="noopener" title="${esc(tip)}">${label} ↗</a>` : '';
  }
  function head(r, eyebrow, title, data, kind, extra = '') {
    const origin = data?.origin === 'seed' ? '<span class="badge seed">Dữ liệu mẫu</span>' : data?.updatedAt ? '<span class="badge live">Đã cập nhật</span>' : '';
    const cadence = kind === 'items' && GAMES[r.game].market ? 'Tự cập nhật mỗi 3 giờ' : 'Tự cập nhật mỗi ngày';
    return `<div class="phead"><div class="grow"><div class="eyebrow">${esc(eyebrow)}</div><h1>${esc(title)}</h1>
      <div class="meta">${origin}${data?.updatedAt ? `<span>${when(data.updatedAt)}</span>` : ''}${data?.model ? `<span>· AI: ${esc(data.model)}</span>` : ''}<span>· ${cadence}</span></div></div>
      ${extra}<button class="btn ghost" data-reload="1" title="Tải lại dữ liệu ${esc(GAMES[r.game].name)}">Tải lại</button>${updateLink('Cập nhật ngay', r.game)}</div>${repoInfo() ? `<p class="hint">Cập nhật ngay chỉ làm mới game đang chọn: trong Run workflow chọn <b>game</b> = <code>${r.game}</code>.</p>` : ''}<div id="msg"></div>`;
  }
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  const sources = (list) => (list && list.length ? `<div class="sources">Nguồn: ${list.map((u) => `<a href="${safeUrl(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 70))}</a>`).join(' · ')}</div>` : '');
  const bar5 = (label, v) => `<div>${label}<div class="bar5">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= (+v || 0) ? 'on' : ''}"></i>`).join('')}</div></div>`;

  // ---------- Season ----------
  function season(r, d) {
    if (!d || !d.name) return head(r, GAME[r.game], 'Mùa giải', d, 'season') + `<div class="empty">Chưa có dữ liệu mùa giải.</div>` + liveSection(r);
    return head(r, `${GAME[r.game]} · mùa hiện hành`, `${d.patch ? d.patch + ' · ' : ''}${d.name}`, d, 'season') + `
      <div class="season-hero">
        <div class="stat"><small>Bắt đầu</small><b>${esc(d.start || '—')}</b></div>
        <div class="stat"><small>Kết thúc</small><b>${esc(d.end || '—')}</b></div>
        <div class="stat"><small>Mùa kế tiếp</small><b>${esc(d.next || '—')}</b></div>
      </div>
      ${liveSection(r)}
      ${d.note ? `<p class="note">${esc(d.note)}</p>` : ''}
      ${(d.mechanics || []).length ? `<h2 class="sec">Cơ chế mùa</h2><div class="mech">${d.mechanics.map((m) => `<div><h3>${esc(m.name)}</h3><div class="muted">${esc(m.desc)}</div></div>`).join('')}</div>` : ''}
      ${(d.changes || []).length ? `<h2 class="sec">Thay đổi đáng chú ý</h2><ul>${d.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
      ${sources(d.sources)}`;
  }


  // ---------- Live streams (Twitch) ----------
  // Rules followed: video only through Twitch's official player (min 400×300, not covered, HTTPS, parent=domain);
  // API data shown only while it is less than 24 hours old; thumbnails load from Twitch's CDN.
  const LIVE_MAX_AGE = 24 * 3600 * 1000;
  const YT_LIVE = Object.fromEntries(Object.entries(GAMES).map(([k, v]) => [k, v.yt]));
  const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ ${m % 60} phút`; };
  const fmtView = (n) => (n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.', ',') + 'K' : String(n));
  function liveSection(r) {
    const yt = `https://www.youtube.com/results?search_query=${encodeURIComponent(YT_LIVE[r.game])}&sp=EgJAAQ%253D%253D`;
    const ytLink = `<a href="${yt}" target="_blank" rel="noopener">Tìm live trên YouTube ↗</a>`;
    const wrap = (inner) => `<section class="live" aria-label="Livestream"><div class="live-h"><h2 class="sec">Đang live trên Twitch${live && (live.languages || ['en']).length ? ` <small class="muted small">(${(live.languages || ['en']).map((l) => ({ en: 'kênh tiếng Anh', vi: 'kênh tiếng Việt' }[l] || l.toUpperCase())).join(', ')})</small>` : ''}</h2><span class="muted small">${ytLink}</span></div>${inner}</section>`;
    if (!live) return wrap(`<div class="empty">Chưa có dữ liệu livestream. Thêm 2 secret <code>TWITCH_CLIENT_ID</code> và <code>TWITCH_CLIENT_SECRET</code> vào repo (xem README) rồi chạy workflow.</div>`);
    if (live.error) return wrap(`<div class="empty">Không lấy được danh sách live: ${esc(live.error)}</div>`);
    if (!live.updatedAt || Date.now() - Date.parse(live.updatedAt) > LIVE_MAX_AGE) return wrap(`<div class="empty">Dữ liệu livestream đã quá 24 giờ nên không hiển thị. Chạy lại workflow để cập nhật.</div>`);
    const g = live.games?.[r.game] || {};
    const langs = live.languages || ['en'];
    const LANG_VI = { en: 'tiếng Anh', vi: 'tiếng Việt' };
    const langLabel = langs.length ? langs.map((l) => LANG_VI[l] || l.toUpperCase()).join(', ') : '';
    const streams = (g.streams || []).filter((x) => !langs.length || langs.includes(String(x.language || '').toLowerCase()));
    if (!streams.length) return wrap(`<div class="empty">Hiện không có kênh ${esc(langLabel)} nào live ${esc(g.game?.name || GAME[r.game])} trên Twitch (lúc ${when(live.updatedAt)}).</div>`);
    const sel = streams.find((x) => x.login === liveUI.channel[r.game]) || streams[0];
    const host = location.hostname || 'localhost';
    // Twitch requires at least 400×300: only embed when the screen is wide enough, otherwise link out.
    const canEmbed = window.innerWidth >= 432;
    const player = canEmbed
      ? `<div class="player"><iframe src="https://player.twitch.tv/?channel=${encodeURIComponent(sel.login)}&parent=${encodeURIComponent(host)}&autoplay=false" title="Twitch: ${esc(sel.name)}" allowfullscreen></iframe></div>`
      : `<a class="player-fallback" href="https://www.twitch.tv/${encodeURIComponent(sel.login)}" target="_blank" rel="noopener"><img src="${safeUrl(sel.thumb)}" alt="" loading="lazy"><span>Xem ${esc(sel.name)} trên Twitch ↗</span></a><p class="muted small">Màn hình hẹp hơn kích thước tối thiểu Twitch cho phép nhúng (400×300), nên mở trực tiếp trên Twitch.</p>`;
    const row = (x) => `<button class="lrow ${x.login === sel.login ? 'on' : ''}" data-live="${esc(x.login)}" title="${esc(x.title)}">
        <span class="lthumb"><img src="${safeUrl(x.thumb)}" alt="" loading="lazy"></span>
        <span class="lmeta"><span class="lname">${esc(x.name)}</span><span class="lview">● ${fmtView(x.viewers)}${x.language ? ` · ${esc(x.language.toUpperCase())}` : ''}</span><span class="ltitle">${esc(x.title)}</span></span></button>`;
    return wrap(`
      <div class="livebox">
        <div class="stage">
          ${player}
          <div class="now"><div><b>${esc(sel.name)}</b> <span class="lbadge inline">● ${fmtView(sel.viewers)} người xem</span>${sel.startedAt ? ` <span class="muted small">· live ${ago(sel.startedAt)}</span>` : ''}</div>
            <div class="ltitle big">${esc(sel.title)}</div>
            <a href="https://www.twitch.tv/${encodeURIComponent(sel.login)}" target="_blank" rel="noopener">Mở kênh trên Twitch ↗</a></div>
        </div>
        <aside class="lside" aria-label="Kênh đang live">
          <div class="lside-h">${streams.length} kênh đang live</div>
          <div class="lrows">${streams.map(row).join('')}</div>
        </aside>
      </div>
      <p class="muted small">Danh sách từ Twitch, xếp theo số người xem, cập nhật lúc ${when(live.updatedAt)} (khoảng 30 phút/lần). Video phát qua player chính thức của Twitch. Bấm một kênh trong danh sách để xem.</p>`);
  }

  // ---------- Builds ----------
  function searchLinks(game, b) {
    const ss = enOnly(b._season || b.season || '');
    const name = b.search_en || enq(b.name, b.class);
    const yt = ytSearch(`${GAME[game]} ${ss} ${name} build guide`);
    return [['YouTube', yt], ...GAMES[game].guideSearch(game === 'tli' ? `${ss} ${name}` : name)];
  }
  // Builds are stored per season: { current, seasons: [{ key, label, builds, notes, sources, updatedAt }] }
  function archive(d) {
    if (Array.isArray(d?.seasons)) return d;
    const label = (d?.season || '').replace(/^(Path of Exile 2|Path of Exile|Torchlight: Infinite)\s*/, '') || 'Mùa hiện tại';
    return { current: 'cur', origin: d?.origin, seasons: [{ key: 'cur', label, builds: d?.builds || [], notes: d?.notes, sources: d?.sources, updatedAt: d?.updatedAt }] };
  }
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
  function builds(r, d) {
    const arc = archive(d);
    const cur = arc.seasons.find((s) => s.key === arc.current) || arc.seasons[0] || { label: '', builds: [] };
    const sel = buildsUI.season || cur.key;
    const chosen = sel === 'all' ? arc.seasons : arc.seasons.filter((s) => s.key === sel);
    const all = chosen.flatMap((s) => (s.builds || []).map((b) => ({ ...b, _season: s.label, _current: s.key === arc.current })));
    const q = norm(buildsUI.q);
    const list = all.filter((b) => (!buildsUI.play || b.playstyle === buildsUI.play) && (!buildsUI.budget || b.budget === buildsUI.budget)
      && (!q || norm([b.name, b.class, b.why, b._season, b.tier, b.playstyle].join(' ')).includes(q)));
    const opts = (arr, curV, label) => `<option value="">${label}</option>` + [...new Set(arr.filter(Boolean))].map((v) => `<option ${v === curV ? 'selected' : ''}>${esc(v)}</option>`).join('');
    const seasonOpts = arc.seasons.map((s) => `<option value="${esc(s.key)}" ${s.key === sel ? 'selected' : ''}>${esc(s.label)}${s.key === arc.current ? ' (hiện tại)' : ''} · ${(s.builds || []).length} build</option>`).join('')
      + `<option value="all" ${sel === 'all' ? 'selected' : ''}>Tất cả mùa</option>`;
    const shownSeason = chosen.length === 1 ? chosen[0] : null;
    const meta0 = { origin: d?.origin, updatedAt: shownSeason?.updatedAt || d?.updatedAt, model: shownSeason?.model };
    const hasBars = (b) => [b.clear, b.boss, b.tank].some((v) => +v > 0);
    return head(r, `${GAME[r.game]} · League Starter`, 'Build Starter xếp hạng', meta0, 'builds') + `
      <div class="filters">
        <input id="f-bq" type="search" placeholder="Tìm build, class, hero, skill…" value="${esc(buildsUI.q)}" aria-label="Tìm build">
        <select id="f-season" aria-label="Chọn mùa">${seasonOpts}</select>
        <select id="f-play" aria-label="Lọc playstyle">${opts(all.map((b) => b.playstyle), buildsUI.play, 'Mọi playstyle')}</select>
        <select id="f-budget" aria-label="Lọc ngân sách">${opts(all.map((b) => b.budget), buildsUI.budget, 'Mọi ngân sách')}</select>
      </div>
      <p class="muted count">${list.length} build${q ? ` khớp “${esc(buildsUI.q)}”` : ''} · ${sel === 'all' ? `${arc.seasons.length} mùa` : esc(shownSeason?.label || '')}</p>
      ${list.length ? `<div class="blist">${list.map((b) => `
        <article class="build">
          <div class="rank">${esc(b.rank)}<small>HẠNG</small></div>
          <div class="body">
            <div class="season-tag ${b._current ? 'now' : 'old'}">${esc(b._season)}${b._current ? ' · mùa hiện tại' : ' · mùa cũ'}</div>
            <h3><span class="tier ${esc(b.tier)}">${esc(b.tier || '?')}</span>${esc(b.name)}</h3>
            <div class="cls">${esc(b.class || '')}</div>
            <div class="chips">${[b.playstyle, b.budget && 'Vốn ' + b.budget.toLowerCase(), b.difficulty && 'Độ khó: ' + b.difficulty].filter(Boolean).map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div>
            ${hasBars(b) ? `<div class="bars">${bar5('Clear', b.clear)}${bar5('Boss', b.boss)}${bar5('Tank', b.tank)}</div>` : ''}
            <div>${esc(b.why || '')}</div>
            <div class="links">
              <a class="main" href="#/${r.game}/build/${encodeURIComponent(b.id)}">Xem hướng dẫn build →</a>
              ${(b.guides || []).map((g) => `<a href="${safeUrl(g.url)}" target="_blank" rel="noopener">${esc(g.title || 'Guide')} ↗</a>`).join('')}
              ${!(b.guides || []).length ? searchLinks(r.game, b).map(([t, u]) => `<a href="${safeUrl(u)}" target="_blank" rel="noopener">Tìm trên ${t} ↗</a>`).join('') : ''}
            </div>
          </div>
        </article>`).join('')}</div>` : `<div class="empty">Không có build phù hợp. Thử bỏ bớt bộ lọc hoặc chọn “Tất cả mùa”.</div>`}
      ${shownSeason?.notes ? `<p class="note">${esc(shownSeason.notes)}</p>` : ''}
      ${sources(shownSeason ? shownSeason.sources : [...new Set(chosen.flatMap((s) => s.sources || []))])}`;
  }

  // ---------- Build detail ----------
  async function buildDetail(r) {
    const [list, g] = await Promise.all([data(r.game, 'builds'), guide(r.game, r.id)]);
    const arc = archive(list);
    let b = null, season = null;
    for (const s of arc.seasons) { const x = (s.builds || []).find((y) => y.id === r.id); if (x) { b = x; season = s; break; } }
    if (!b) return `<p><a href="#/${r.game}/builds">← Danh sách build</a></p><div class="empty">Không tìm thấy build này (danh sách có thể đã được cập nhật).</div>`;
    const isCur = season.key === arc.current;
    return `<p><a href="#/${r.game}/builds">← Danh sách build</a></p>
      <div class="phead"><div class="grow"><div class="season-tag ${isCur ? 'now' : 'old'}">${esc(season.label)}${isCur ? ' · mùa hiện tại' : ' · mùa cũ'}</div>
      <div class="eyebrow">Hạng ${esc(b.rank)} · ${esc(b.class || '')}</div><h1>${esc(b.name)}</h1>
      <div class="meta"><span class="tier ${esc(b.tier)}">${esc(b.tier)}</span>${g.updatedAt ? `<span>Hướng dẫn: ${when(g.updatedAt)}</span>` : ''}${g.model ? `<span>· AI: ${esc(g.model)}</span>` : ''}</div></div>
      </div>
      ${!isCur ? `<p class="note">Build này thuộc mùa cũ (${esc(season.label)}). Cơ chế và cân bằng có thể đã thay đổi ở mùa hiện tại.</p>` : ''}
      <div class="links">${(b.guides || []).map((x) => `<a href="${safeUrl(x.url)}" target="_blank" rel="noopener">${esc(x.title || 'Guide')} ↗</a>`).join('')}
      ${searchLinks(r.game, b).map(([t, u]) => `<a href="${safeUrl(u)}" target="_blank" rel="noopener">Tìm trên ${t} ↗</a>`).join('')}</div>
      <p>${esc(b.why || '')}</p>
      ${g.markdown ? `<div class="md">${window.renderMarkdown(g.markdown)}</div>${sources(g.sources)}` : `<div class="empty">Chưa có hướng dẫn chi tiết cho build này. Hướng dẫn được AI viết tự động cho ${esc(meta?.guidesTopN || 5)} build xếp hạng cao nhất mỗi lần cập nhật. Trong lúc chờ, dùng các link guide phía trên.</div>`}`;
  }

  // ---------- Farm ----------
  // Preview image for a setup link: local screenshot, remote thumbnail, or none.
  function preview(u) {
    const v = imgIndex[u];
    if (!v) return '';
    if (v.file && /^img\/[\w.-]+$/.test(v.file)) return 'data/' + v.file;
    if (v.remote && /^https?:\/\//.test(v.remote)) return v.remote;
    return '';
  }
  // English query for one farm strategy: the AI's own English keywords if present, else derived from its label.
  const stratEn = (x) => x.search_en || enq(x.name, x.where, x.setup);
  function treeCards(game, x, season) {
    const atlas = GAMES[game].tree === 'atlas';
    const treeYt = ytSearch(`${GAME[game]} ${stratEn(x)} ${atlas ? 'atlas tree' : 'farming setup'} ${enOnly(season)}`);
    const label = atlas ? 'Cây Atlas Passive cho kiểu farm này' : 'Setup cho kiểu farm này';
    const trees = x.trees || [];
    const cards = trees.map((t) => {
      const img = preview(t.url);
      return `<a class="tree" href="${safeUrl(t.url)}" target="_blank" rel="noopener">
        ${img ? `<img onerror="this.style.display='none'" src="${safeSrc(img)}" alt="Ảnh xem trước: ${esc(t.title || 'cây atlas')}" loading="lazy">` : `<span class="noimg">${atlas ? 'Mở cây Atlas' : 'Mở setup'}<small>Ảnh xem trước có sau lần cập nhật kế tiếp</small></span>`}
        <span class="cap"><span class="dom">${esc(host(t.url))}</span>${esc(t.title || 'Atlas tree')} ↗</span></a>`;
    }).join('');
    return `<div class="trees"><b>${label}</b>${trees.length ? `<div class="tgrid">${cards}</div>` : `<p class="muted small">Nguồn chưa có cây riêng cho kiểu farm này.</p>`}
      ${`<a class="lk small" href="${safeUrl(treeYt)}" target="_blank" rel="noopener">Xem thêm video ${atlas ? 'atlas tree' : 'setup'} trên YouTube ↗</a>`}</div>`;
  }
  const riskCls = (r) => (/thấp|low/i.test(r) ? 'low' : /cao|high/i.test(r) ? 'high' : 'mid');
  function farm(r, d) {
    const st = d?.stages || [];
    const label = { starter: 'Starter', mid: 'Mid-Game', end: 'End-Game' };
    return head(r, `${d?.season || GAME[r.game]} · farm ${CUR[r.game]}`, 'Hướng farm từ Starter đến Endgame', d, 'farm') + (st.length ? `<div class="stages">${st.map((s, i) => `
      <section>
        <div class="stage-h"><span class="step">${esc(label[s.key] || 'Giai đoạn ' + (i + 1))}</span><h2>${esc(s.title || '')}</h2><span class="muted">${esc([s.budget && 'Vốn: ' + s.budget, s.content].filter(Boolean).join(' · '))}</span></div>
        <div class="strats">${(s.strategies || []).map((x) => `
          <div class="strat"><h3>${esc(x.name)} ${x.risk ? `<span class="risk ${riskCls(x.risk)}">Rủi ro ${esc(x.risk)}</span>` : ''}</h3>
            ${x.where ? `<div class="kv"><b>Nội dung:</b> ${esc(x.where)}</div>` : ''}
            ${x.setup ? `<div class="kv"><b>Setup:</b> ${esc(x.setup)}</div>` : ''}
            ${(x.steps || []).length ? `<ol>${x.steps.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}
            ${treeCards(r.game, x, d?.season)}
            ${(x.maps || []).length ? `<div class="spots"><b>Điểm farm</b><ul>${x.maps.map((m) => `<li><a href="${safeUrl(m.url || GAMES[r.game].wikiSearch(m.search_en || enq(m.name)))}" target="_blank" rel="noopener">${esc(m.name)} ↗</a>${m.url ? '<span class="src ok">nguồn</span>' : '<span class="src">tra wiki</span>'}${m.note ? `<span class="muted"> · ${esc(m.note)}</span>` : ''}</li>`).join('')}</ul></div>` : ''}
            ${x.requires ? `<div class="kv"><b>Yêu cầu build:</b> ${esc(x.requires)}</div>` : ''}
            ${x.profit ? `<div class="kv"><b>Lợi nhuận:</b> ${esc(x.profit)}</div>` : ''}
            <div class="reflinks">${(x.links || []).map((l) => { const im = preview(l.url); return `<a href="${safeUrl(l.url)}" target="_blank" rel="noopener" title="${esc(l.url)}" class="${im ? 'withimg' : ''}">${im ? `<img onerror="this.style.display='none'" src="${safeSrc(im)}" alt="" loading="lazy">` : ''}<span><span class="dom">${esc(host(l.url))}</span>${esc(l.title || 'Guide')} ↗</span></a>`; }).join('')}
              <a class="lk" href="${safeUrl(gSearch(`${GAME[r.game]} ${stratEn(x)} guide ${enOnly(d?.season)}`))}" target="_blank" rel="noopener">Tra cứu “${esc(x.name)}” ↗</a></div>
          </div>`).join('')}</div>
      </section>`).join('')}</div>` : `<div class="empty">Chưa có dữ liệu farm.</div>`) +
      ((d?.tips || []).length ? `<h2 class="sec">Mẹo</h2><ul>${d.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '') +
      ((d?.trustedSources || []).length ? `<h2 class="sec">Nguồn uy tín đã dùng</h2><ul class="trusted">${d.trustedSources.map((u) => `<li><a href="${safeUrl(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https?:\/\/(www\.)?/, ''))}</a></li>`).join('')}</ul>` : '') +
      `<p class="muted small">Link "nguồn" lấy từ trang uy tín (wiki, trang chính thức, Maxroll, Mobalytics, PoE Vault…). Link "tra wiki" mở trang tra cứu ${esc(GAMES[r.game].wiki)} cho điểm farm đó. Trang bán currency/boost bị loại.</p>` + sources(d?.sources);
  }

  // ---------- Items ----------
  function spark(data) {
    const v = (data || []).filter((x) => typeof x === 'number');
    if (v.length < 2) return '';
    const min = Math.min(...v), max = Math.max(...v), span = max - min || 1;
    const pts = v.map((y, i) => `${(i / (v.length - 1)) * 68 + 1},${19 - ((y - min) / span) * 18}`).join(' ');
    const cls = v[v.length - 1] >= v[0] ? 'up' : 'down';
    return `<svg class="spark ${cls}" viewBox="0 0 70 20" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`;
  }
  const fmt = (n, d = 1) => (n == null || isNaN(n) ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: n < 10 ? d + 1 : d }));
  function items(r, d) {
    const G = GAMES[r.game];
    if (!G.market || d?.kind === 'ai') {
      const it = d?.items || [];
      const tr = { up: '<span class="up">▲ Tăng</span>', down: '<span class="down">▼ Giảm</span>', flat: 'Ổn định' };
      return head(r, `${d?.season || G.name} · tổng hợp từ web bằng AI`, 'Item farm đang hot', d, 'items') +
        `<p class="note">${esc(G.name)} không có API giá công khai. Danh sách này do AI tổng hợp từ các trang web; giá chỉ để tham khảo, hãy kiểm tra lại trên Trade Market trong game.</p>` +
        (it.length ? `<div class="tbl"><table><thead><tr><th>Vật phẩm</th><th>Loại</th><th class="n">Giá (FE)</th><th>Xu hướng</th><th>Farm ở đâu</th><th>Vì sao</th></tr></thead><tbody>${it.map((x) => `
          <tr><td><b>${esc(x.name)}</b>${x.source ? ` <a href="${safeUrl(x.source)}" target="_blank" rel="noopener">↗</a>` : ''}</td><td>${esc(x.category)}</td><td class="n">${esc(x.price || '—')}</td><td>${tr[x.trend] || 'Chưa rõ'}</td><td>${esc(x.where || '')}</td><td>${esc(x.why || '')}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty">${esc(d?.notes || 'Chưa có dữ liệu.')}</div>`) + sources(d?.sources);
    }
    // poe.ninja market (PoE 1: Chaos/Divine, PoE 2: Exalted/Divine). Units come from the data file, then the game config.
    const units = (d?.units && d.units.length ? d.units : G.units);
    const base = units[0];
    const val = (x, u) => x.prices?.[u] ?? (u === 'chaos' ? x.chaos : u === 'divine' ? x.divine : null);
    const min = d?.minValue ?? G.minValue;
    const rows = d?.rows || [];
    let list = rows.filter((x) => (!itemsUI.cat || x.category === itemsUI.cat) && (!itemsUI.q || x.name.toLowerCase().includes(itemsUI.q.toLowerCase())));
    if (itemsUI.mode === 'hot') list = list.filter((x) => (val(x, base) ?? 0) >= min && x.change != null && (x.volume == null || x.volume > 50) && (x.listings == null || x.listings >= 10)).sort((a, b) => b.change - a.change);
    if (itemsUI.mode === 'drop') list = list.filter((x) => (val(x, base) ?? 0) >= min && x.change != null).sort((a, b) => a.change - b.change);
    if (itemsUI.mode === 'volume') list = list.filter((x) => x.volume != null || x.listings != null).sort((a, b) => (b.volume ?? b.listings * (val(b, base) || 0)) - (a.volume ?? a.listings * (val(a, base) || 0)));
    if (itemsUI.mode === 'value') list = list.slice().sort((a, b) => (val(b, base) || 0) - (val(a, base) || 0));
    list = list.slice(0, 100);
    const cats = [...new Set(rows.map((x) => x.category))];
    if (itemsUI.cat && !cats.includes(itemsUI.cat)) itemsUI.cat = '';
    const seg = [['hot', 'Đang tăng giá'], ['volume', 'Giao dịch nhiều'], ['value', 'Giá trị cao'], ['drop', 'Đang giảm']];
    return head(r, `poe.ninja · ${G.short} · league ${d?.league?.name || '?'}`, 'Item farm trend', d, 'items') + `
      <div class="filters">
        <div class="seg" role="group" aria-label="Sắp xếp">${seg.map(([k, t]) => `<button data-mode="${k}" class="${itemsUI.mode === k ? 'on' : ''}">${t}</button>`).join('')}</div>
        <select id="f-cat" aria-label="Loại vật phẩm"><option value="">Mọi loại</option>${cats.map((c) => `<option ${c === itemsUI.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <input id="f-q" type="search" placeholder="Tìm vật phẩm…" value="${esc(itemsUI.q)}" aria-label="Tìm vật phẩm">
      </div>
      ${(d?.errors || []).length ? `<p class="err">Không tải được: ${esc(d.errors.join('; '))}</p>` : ''}
      ${rows.length ? `<div class="tbl"><table><thead><tr><th>Vật phẩm</th><th>Loại</th>${units.map((u) => `<th class="n">${UNIT_VI[u] || u}</th>`).join('')}<th class="n">7 ngày</th><th></th><th class="n">${itemsUI.mode === 'volume' ? `Khối lượng (${UNIT_VI[base] || base})` : 'Volume / Listing'}</th></tr></thead><tbody>${list.map((x) => `
        <tr><td><div class="it">${x.icon ? `<img src="${safeUrl(x.icon)}" alt="" loading="lazy">` : ''}<b>${esc(x.name)}</b></div></td><td>${esc(x.category)}</td>
        ${units.map((u, i) => `<td class="n">${fmt(val(x, u), i ? 2 : 1)}</td>`).join('')}
        <td class="n ${x.change > 0 ? 'up' : x.change < 0 ? 'down' : ''}">${x.change == null ? '—' : (x.change > 0 ? '+' : '') + fmt(x.change) + '%'}</td><td>${spark(x.spark)}</td>
        <td class="n">${x.volume != null ? fmt(x.volume, 0) : x.listings != null ? fmt(x.listings, 0) + ' listing' : '—'}</td></tr>`).join('')}</tbody></table></div>
        <p class="muted" style="font-size:13px">"Đang tăng giá" chỉ tính món ≥ ${min} ${UNIT_VI[base] || base} và có đủ giao dịch, để lọc nhiễu. poe.ninja làm mới giá ${G.short} khoảng ${G.ninjaEvery}/lần; trang lấy lại mỗi 3 giờ.</p>`
      : `<div class="empty">${esc(d?.note || 'Chưa có dữ liệu giá.')} </div>`}
      ${sources(d?.sources)}`;
  }

  // ---------- Pet → Build (TLI): pick 3 Battle Pactspirits, rank builds that fit ----------
  const PET_CATS = ['Attack', 'Spell', 'Persistent', 'Summon', 'Survival', 'Fire', 'Cold', 'Lightning', 'Erosion', 'Elixir'];
  const CAT_VI = { Attack: 'Attack', Spell: 'Spell', Persistent: 'Persistent (DoT)', Summon: 'Summon', Survival: 'Survival', Fire: 'Fire', Cold: 'Cold', Lightning: 'Lightning', Erosion: 'Erosion', Elixir: 'Elixir' };
  const CAT2TAG = { Attack: 'attack', Spell: 'spell', Persistent: 'persistent', Summon: 'summon', Fire: 'fire', Cold: 'cold', Lightning: 'lightning', Erosion: 'erosion' };
  const TAG_VI = { attack: 'Attack', spell: 'Spell', persistent: 'Persistent/DoT', summon: 'Summon', fire: 'Fire', cold: 'Cold', lightning: 'Lightning', erosion: 'Erosion' };
  const NEUTRAL = ['Survival', 'Elixir'];
  let petsUI = { cat: '', q: '', rar: '', allSeasons: false, sort: 'rarity' };
  let petList = [];

  function petSlotsFromHash(r) { return (r.id || '').split('~').map((s) => s.trim()).filter(Boolean).slice(0, 3); }
  function setPetSlots(names) {
    location.hash = `#/tli/pets/${names.map(encodeURIComponent).join('~')}`;
  }
  function petIcon(p, size = 'm') {
    if (p?.image && /^https?:\/\//.test(p.image)) return `<img class="pico ${size}" src="${esc(p.image)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'pico ${size} ph c-${esc(p.category)}',textContent:'${esc((p.name || '?').slice(0, 1))}'}))">`;
    return `<span class="pico ${size} ph c-${esc(p?.category || '')}">${esc((p?.name || '?').slice(0, 1))}</span>`;
  }

  // Fit of one pet for one build: recommended by the guide > matches damage type > neutral (defense) > unknown > mismatch.
  function petFit(p, b) {
    const tags = b.tags || [];
    if ((b.pactspirits || []).some((n) => norm(n) === norm(p.name))) return { k: 'rec', s: 5, t: 'Guide khuyên dùng' };
    const tag = CAT2TAG[p.category];
    if (tag && tags.includes(tag)) return { k: 'ok', s: 3, t: `Hợp ${TAG_VI[tag]}` };
    if (NEUTRAL.includes(p.category)) return { k: 'mid', s: 1, t: 'Phòng thủ, hợp mọi build' };
    if (!tags.length) return { k: 'unk', s: 0, t: 'Chưa rõ loại sát thương' };
    return { k: 'bad', s: -1, t: `Build không dùng ${CAT_VI[p.category] || p.category}` };
  }

  // Detail panel shown above the grid. It is docked (not a floating tooltip) so it never covers the next pet.
  function petCard(p) {
    if (!p) return '<p class="muted small">Rê chuột (hoặc chạm) vào một Pactspirit để xem hiệu ứng.</p>';
    const mods = (p.mods || []).slice(0, 6);
    return `<div class="pi-head">${petIcon(p, 'l')}<div class="pi-t"><b>${esc(p.name)}</b>
        <span><i class="cdot c-${esc(p.category)}"></i>${esc(CAT_VI[p.category] || p.category)} · <span class="rtxt r-${esc(p.rarity)}">${esc(p.rarity || '')}</span></span></div>
        ${p.url ? `<a class="pi-link" href="${safeUrl(p.url)}" target="_blank" rel="noopener">tlidb ↗</a>` : ''}</div>
      ${p.desc ? `<div class="pi-desc">${esc(p.desc)}</div>` : ''}
      ${mods.length ? `<ul class="pi-mods">${mods.map((m) => `<li>${m.map(esc).join('<br>')}</li>`).join('')}</ul>` : '<p class="muted small">Chưa có dữ liệu hiệu ứng (cập nhật ở lần lấy dữ liệu tlidb kế tiếp).</p>'}`;
  }

  async function pets(r) {
    const [pd, bd] = await Promise.all([data('tli', 'pacts'), data('tli', 'builds')]);
    petList = (pd.items || []).filter((p) => p.category && p.category !== 'Drop');
    const byName = new Map(petList.map((p) => [norm(p.name), p]));
    const chosen = petSlotsFromHash(r).map((n) => byName.get(norm(n)) || { name: n, category: '' });
    const chosenSet = new Set(chosen.map((p) => norm(p.name)));

    // Slots
    const slots = [0, 1, 2].map((i) => {
      const p = chosen[i];
      return p ? `<div class="slot full">${petIcon(p, 'l')}<div class="sl-t"><b>${esc(p.name)}</b><span class="muted">${esc(CAT_VI[p.category] || 'Không rõ')} · ${esc(p.rarity || '')}</span></div><button class="x" data-unpet="${i}" aria-label="Bỏ ${esc(p.name)}">×</button></div>`
        : `<div class="slot empty"><span class="pico l ph">${i + 1}</span><div class="sl-t"><b>Ô ${i + 1}</b><span class="muted">Chọn Pactspirit bên dưới</span></div></div>`;
    }).join('');

    // Picker
    const q = norm(petsUI.q);
    const RAR_ORDER = { Legendary: 0, Rare: 1, Magic: 2 };
    const catIdx = (c) => { const i = PET_CATS.indexOf(c); return i < 0 ? 99 : i; };
    const shown = petList.filter((p) => (!petsUI.cat || p.category === petsUI.cat) && (!petsUI.rar || p.rarity === petsUI.rar) && (!q || norm(p.name + ' ' + p.category).includes(q)))
      .map((p, i) => ({ p, i }))
      .sort((a, b) => {
        if (petsUI.sort === 'name') return a.p.name.localeCompare(b.p.name);
        if (petsUI.sort === 'category') return catIdx(a.p.category) - catIdx(b.p.category) || (RAR_ORDER[a.p.rarity] ?? 9) - (RAR_ORDER[b.p.rarity] ?? 9) || a.i - b.i;
        // Default: by rarity colour (Legendary → Rare → Magic), then group, then tlidb order.
        return (RAR_ORDER[a.p.rarity] ?? 9) - (RAR_ORDER[b.p.rarity] ?? 9) || catIdx(a.p.category) - catIdx(b.p.category) || a.i - b.i;
      })
      .map((x) => x.p);
    const chips = ['', ...PET_CATS].map((c) => `<button class="pchip ${petsUI.cat === c ? 'on' : ''} ${c ? 'c-' + c : ''}" data-pcat="${c}">${c ? CAT_VI[c] : 'Tất cả'}</button>`).join('');
    // Group headers when sorted by rarity, so each colour band is labelled.
    let lastBand = '';
    const RAR_VI = { Legendary: 'Legendary', Rare: 'Rare', Magic: 'Magic' };
    const grid = shown.map((p) => {
      const band = petsUI.sort === 'rarity' ? p.rarity : petsUI.sort === 'category' ? p.category : '';
      const hdr = band && band !== lastBand ? `<div class="pband ${petsUI.sort === 'rarity' ? 'r-' + esc(band) : 'c-' + esc(band)}">${esc(petsUI.sort === 'rarity' ? RAR_VI[band] || band : CAT_VI[band] || band)}</div>` : '';
      lastBand = band;
      return `${hdr}<button class="pet ${chosenSet.has(norm(p.name)) ? 'sel' : ''} r-${esc(p.rarity)}" data-pet="${esc(p.name)}">${petIcon(p)}<span class="pn">${esc(p.name)}</span><span class="pm"><i class="cdot c-${esc(p.category)}"></i>${esc(CAT_VI[p.category] || p.category)}</span></button>`;
    }).join('');

    // Results
    const arc = archive(bd);
    const seasonsUsed = petsUI.allSeasons ? arc.seasons : arc.seasons.filter((s) => s.key === arc.current).slice(0, 1);
    const all = seasonsUsed.flatMap((s) => (s.builds || []).map((b) => ({ ...b, _season: s.label, _current: s.key === arc.current })));
    let results = '';
    if (chosen.length) {
      const scored = all.map((b) => {
        const fits = chosen.map((p) => ({ p, ...petFit(p, b) }));
        const score = fits.reduce((a, f) => a + f.s, 0);
        return { b, fits, score, pct: Math.max(0, Math.min(100, Math.round((score / (3 * chosen.length)) * 100))) };
      }).filter((x) => x.score > 0 && x.fits.some((f) => f.k === 'ok' || f.k === 'rec'))
        .sort((a, b) => b.score - a.score || a.b.rank - b.b.rank);
      const unknown = all.filter((b) => !(b.tags || []).length).length;
      const profile = {};
      chosen.forEach((p) => { profile[CAT_VI[p.category] || 'Không rõ'] = (profile[CAT_VI[p.category] || 'Không rõ'] || 0) + 1; });
      const ss = seasonsUsed.map((s) => s.label).join(', ');
      const qy = encodeURIComponent(`Torchlight Infinite ${enOnly(arc.seasons.find((s) => s.key === arc.current)?.label || '')} ${chosen.map((p) => p.name).join(' ')} build`);
      results = `<div class="pres">
        <div class="phint">Bộ pet thiên về: ${Object.entries(profile).map(([k, v]) => `<b>${esc(k)} ×${v}</b>`).join(', ')} · tìm trong ${esc(ss || 'mùa hiện tại')}</div>
        ${scored.length ? scored.map((x, i) => `
          <article class="pbuild">
            <div class="pscore"><b>${x.pct}%</b><small>hợp</small></div>
            <div class="pbody">
              <div class="season-tag ${x.b._current ? 'now' : 'old'}">${esc(x.b._season)}</div>
              <h3><span class="tier ${esc(x.b.tier)}">${esc(x.b.tier || '?')}</span>${esc(x.b.name)}</h3>
              <div class="cls">${esc(x.b.class || '')}${(x.b.tags || []).length ? ` · ${x.b.tags.map((t) => TAG_VI[t] || t).join(', ')}` : ''}</div>
              <ul class="fits">${x.fits.map((f) => `<li class="f-${f.k}">${petIcon(f.p, 's')}<span>${esc(f.p.name)}</span><em>${esc(f.t)}</em></li>`).join('')}</ul>
              <div class="links"><a class="main" href="#/tli/build/${encodeURIComponent(x.b.id)}">Xem hướng dẫn build →</a>${(x.b.guides || []).slice(0, 2).map((g) => `<a href="${safeUrl(g.url)}" target="_blank" rel="noopener">${esc(g.title || 'Guide')} ↗</a>`).join('')}</div>
            </div>
          </article>`).join('')
          : `<div class="empty">Chưa có build nào trong dữ liệu hợp với bộ pet này. Thử đổi pet, bật "Tìm cả mùa cũ", hoặc tìm trên web bằng các nút bên dưới.</div>`}
        ${unknown ? `<p class="muted small">${unknown} build chưa có dữ liệu loại sát thương nên không được chấm điểm.</p>` : ''}
        <div class="links"><a href="https://www.youtube.com/results?search_query=${qy}" target="_blank" rel="noopener">Tìm build với 3 pet này trên YouTube ↗</a><a href="https://www.google.com/search?q=${qy}" target="_blank" rel="noopener">Tìm trên Google ↗</a></div>
      </div>`;
    } else {
      results = `<div class="empty">Chọn ít nhất 1 Pactspirit để xem build phù hợp. Chọn đủ 3 để có kết quả chính xác nhất.</div>`;
    }

    return `<div class="phead"><div class="grow"><div class="eyebrow">Torchlight: Infinite · Battle Pactspirit</div><h1>Pet → Build</h1>
        <div class="meta">${pd.origin === 'seed' ? '<span class="badge seed">Danh sách mẫu</span>' : pd.updatedAt ? `<span class="badge live">tlidb.com</span><span>${when(pd.updatedAt)}</span>` : ''}<span>· ${petList.length} Pactspirit</span></div></div>
        ${chosen.length ? `<button class="btn ghost" data-petclear="1">Chọn lại</button>` : ''}</div>
      <p class="muted lead">Chọn 3 Pactspirit chiến đấu bạn đang có. Hệ thống so nhóm của từng pet (Attack, Spell, Persistent, Summon, nguyên tố…) với loại sát thương của từng build. Pet được guide nêu tên sẽ được cộng thêm điểm.</p>
      <div class="pgrid">
        <div class="pleft">
          <div class="slots">${slots}</div>
          ${chosen.length ? `<a class="btn ghost jump" href="#pres" data-jump="1">Xem build phù hợp ↓</a>` : ''}
          <div class="pfilter">
            <div class="pchips" role="group" aria-label="Nhóm Pactspirit">${chips}</div>
            <div class="filters">
              <input id="f-pq" type="search" placeholder="Tìm tên Pactspirit…" value="${esc(petsUI.q)}" aria-label="Tìm Pactspirit">
              <select id="f-prar" aria-label="Độ hiếm"><option value="">Mọi độ hiếm</option>${['Legendary', 'Rare', 'Magic'].map((x) => `<option ${petsUI.rar === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
              <select id="f-psort" aria-label="Sắp xếp Pactspirit">${[['rarity', 'Sắp theo màu độ hiếm'], ['category', 'Sắp theo nhóm'], ['name', 'Sắp theo tên']].map(([v, t]) => `<option value="${v}" ${petsUI.sort === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
              <label class="chk"><input id="f-pall" type="checkbox" ${petsUI.allSeasons ? 'checked' : ''}> Tìm cả mùa cũ</label>
            </div>
          </div>
          <div id="pinspect" class="pinspect" aria-live="polite">${petCard(chosen[chosen.length - 1] && chosen[chosen.length - 1].category ? chosen[chosen.length - 1] : shown[0])}</div>
          <div class="petgrid">${grid || '<p class="muted">Không có Pactspirit khớp.</p>'}</div>
        </div>
        <div class="pright" id="pres"><h2 class="sec">Build phù hợp</h2>${results}</div>
      </div>
      <p class="note">Cách chấm: pet được guide khuyên dùng +5 · cùng nhóm với loại sát thương của build +3 · Survival/Elixir +1 · khác loại −1. Chỉ hiện build có ít nhất 1 pet hợp. Đây là gợi ý theo nhóm pet, không thay thế việc thử trong game.</p>
      ${sources([...(pd.sources || [])])}`;
  }

  // ---------- Craft (rendered by craft.js) ----------
  async function craftContext(r) {
    const mode = { buy: 'trade', farm: 'target' }[r.id] || 'craft'; // #/<game>/craft, /craft/buy, /craft/farm
    const [d, s, bd, it] = await Promise.all([data(r.game, mode), data(r.game, 'season'), data(r.game, 'builds'), GAMES[r.game].market ? data(r.game, 'items') : {}]);
    const arc = archive(bd);
    const cur = arc.seasons.find((x) => x.key === arc.current) || arc.seasons[0] || {};
    const u = it.units || GAMES[r.game].units;
    const prices = (it.rows || []).filter((x) => /currency|essence|omen|fossil|abyss|ritual/i.test(x.category || '')).sort((a, b) => (b.volume || 0) - (a.volume || 0)).slice(0, 30)
      .map((x) => `- ${x.name}: ${u.filter((k) => x.prices?.[k] != null).map((k) => `${(+x.prices[k]).toFixed(2)} ${k}`).join(' = ')}`).join('\n');
    return { game: r.game, mode, name: GAME[r.game], short: GAMES[r.game].short, d, season: [s.patch, s.name].filter(Boolean).join(' ') || d.season || '', changes: s.changes, builds: cur.builds || [], prices, meta, when, getJSON, load: data,
      actions: repoInfo()?.actions || '', rerender: render, reload: reloadGame };
  }

  // ---------- Status ----------
  function status() {
    const info = repoInfo();
    const LABEL = { cleanup: 'Dọn dữ liệu', season: 'Mùa giải', builds: 'Build Starter', farm: 'Farm', items: 'Item Trend', craft: 'Craft', trade: 'Mua đồ', target: 'Tự farm', pacts: 'Pactspirit', guides: 'Hướng dẫn build' };
    const rows = Object.entries(meta?.status || {}).sort();
    return `<div class="phead"><div class="grow"><div class="eyebrow">GitHub Actions</div><h1>Trạng thái cập nhật</h1>
      <div class="meta">${meta?.updatedAt ? `<span>Lần chạy gần nhất: ${when(meta.updatedAt)}</span>` : '<span>Chưa chạy lần nào</span>'}${meta ? `<span>· AI: ${esc(meta.ai)}</span>` : ''}</div></div>
      <button class="btn ghost" data-reload="1">Tải lại</button>${updateLink('Chạy cập nhật')}</div>
      ${rows.length ? `<div class="tbl"><table><thead><tr><th>Game</th><th>Mục</th><th>Kết quả</th><th>Lúc</th><th>Chi tiết</th></tr></thead><tbody>${rows.map(([k, v]) => {
        const [g, kind] = k.split(':');
        return `<tr><td>${esc(GAMES[g]?.short || g)}</td><td>${esc(LABEL[kind] || kind)}</td><td class="${v.ok ? 'up' : 'down'}">${v.ok ? 'Thành công' : 'Lỗi'}</td><td>${when(v.at)}</td><td>${esc(v.ok ? v.info || '' : v.error || '')}</td></tr>`;
      }).join('')}</tbody></table></div>` : `<div class="empty">Chưa có lịch sử cập nhật.</div>`}
      <h2 class="sec">Lịch tự động</h2>
      <ul>
        <li>Giá item PoE 1 và PoE 2 (poe.ninja): mỗi 3 giờ.</li>
        <li>Mùa giải, Build, Farm, Craft, Mua đồ, Tự farm, item TLI và hướng dẫn top build của cả 3 game: mỗi ngày lúc khoảng 05:40 sáng (giờ Việt Nam).</li>
        <li>Livestream Twitch: mỗi 30 phút.</li>
        <li>Muốn cập nhật ngay: ${info ? `mở <a href="${safeUrl(info.actions)}" target="_blank" rel="noopener">workflow Update data</a>` : 'mở tab Actions của repo, chọn workflow Update data'}, bấm <b>Run workflow</b>, chọn <b>game</b> (<code>poe</code>, <code>poe2</code>, <code>tli</code> hoặc <code>all</code>). Chỉ game được chọn bị làm mới. Trang có dữ liệu mới sau khoảng 3–15 phút.</li>
      </ul>`;
  }

  // ---------- Render & actions ----------
  async function render() {
    const r = route();
    chrome(r);
    view.innerHTML = '<p class="muted">Đang tải…</p>';
    try {
      if (r.page === 'status') { view.innerHTML = status(); return; }
      if (r.page === 'build') { view.innerHTML = await buildDetail(r); return; }
      if (r.page === 'pets') { view.innerHTML = await pets(r); return; }
      if (r.page === 'handbook') {
        const hb = await getJSON(GAMES[r.game].handbook);
        if (!hb || !window.Handbook) { view.innerHTML = '<div class="empty">Chưa tải được cẩm nang.</div>'; return; }
        view.innerHTML = window.Handbook.render(r.game, hb);
        window.Handbook.mount(r.id);
        return;
      }
      if (r.page === 'craft') {
        const ctx = await craftContext(r);
        const now = route();
        if (now.page !== 'craft' || now.game !== r.game || now.id !== r.id) return; // switched away while loading
        view.innerHTML = window.Craft.render(ctx);
        window.Craft.mount();
        return;
      }
      const d = await data(r.game, r.page);
      view.innerHTML = { season, builds, farm, items }[r.page](r, d);
    } catch (e) {
      view.innerHTML = `<p class="err">Không tải được dữ liệu: ${esc(e.message)}</p>`;
    }
  }
  // "Tải lại" refreshes the selected game only: its sample-data cache is dropped and its files are re-read.
  // Shared files (meta, live list, image index) are re-read too, but other games' caches and UI state are kept.
  async function reloadGame(game) {
    meta = await getJSON('data/meta.json');
    imgIndex = (await getJSON('data/img/index.json')) || {};
    live = await getJSON('data/live.json');
    if (game) delete seeds[game];
    await render();
  }
  const reloadAll = () => reloadGame(null);

  document.addEventListener('click', async (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.dataset.g) {
      const r = route();
      if (t.dataset.g !== r.game) { buildsUI.season = ''; buildsUI.play = ''; buildsUI.budget = ''; itemsUI.cat = ''; }
      const page = r.page === 'status' || r.page === 'build' || (r.page === 'pets' && !GAMES[t.dataset.g].pets) || (r.page === 'handbook' && !GAMES[t.dataset.g].handbook) ? 'builds' : r.page;
      location.hash = `#/${t.dataset.g}/${page}${page === 'craft' && r.id ? '/' + r.id : ''}`; return;
    }
    if (t.dataset.reload) { t.disabled = true; const r0 = route(); await reloadGame(r0.page === 'status' ? null : r0.game); return; }
    if (t.dataset.live) { const r0 = route(); liveUI.channel[r0.game] = t.dataset.live; const y = window.scrollY; await render(); window.scrollTo(0, y); document.querySelector('.stage')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (t.dataset.mode) { itemsUI.mode = t.dataset.mode; render(); return; }
    if (t.dataset.jump) { e.preventDefault(); document.getElementById('pres')?.scrollIntoView({ behavior: 'smooth' }); return; }
    if (t.dataset.pet !== undefined) {
      const cur = petSlotsFromHash(route());
      const i = cur.findIndex((n) => norm(n) === norm(t.dataset.pet));
      if (i >= 0) cur.splice(i, 1); else { if (cur.length >= 3) cur.pop(); cur.push(t.dataset.pet); }
      petScroll = window.scrollY; setPetSlots(cur); return;
    }
    if (t.dataset.unpet !== undefined) { const cur = petSlotsFromHash(route()); cur.splice(+t.dataset.unpet, 1); petScroll = window.scrollY; setPetSlots(cur); return; }
    if (t.dataset.petclear) { setPetSlots([]); return; }
    if (t.dataset.pcat !== undefined) { petsUI.cat = t.dataset.pcat; petScroll = window.scrollY; await render(); window.scrollTo(0, petScroll); return; }
    if (t.classList.contains('copy')) {
      const el = document.getElementById(t.dataset.copy);
      try { await navigator.clipboard.writeText(el.textContent); t.textContent = 'Đã copy'; }
      catch { const rg = document.createRange(); rg.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(rg); t.textContent = 'Đã chọn'; }
      setTimeout(() => (t.textContent = 'Copy'), 1500);
    }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'f-season') { buildsUI.season = e.target.value; buildsUI.play = ''; buildsUI.budget = ''; render(); }
    if (e.target.id === 'f-play') { buildsUI.play = e.target.value; render(); }
    if (e.target.id === 'f-budget') { buildsUI.budget = e.target.value; render(); }
    if (e.target.id === 'f-cat') { itemsUI.cat = e.target.value; render(); }
    if (e.target.id === 'f-prar') { petsUI.rar = e.target.value; render(); }
    if (e.target.id === 'f-psort') { petsUI.sort = e.target.value; render(); }
    if (e.target.id === 'f-pall') { petsUI.allSeasons = e.target.checked; render(); }
  });
  let qTimer;
  document.addEventListener('input', (e) => {
    const id = e.target.id;
    if (id !== 'f-q' && id !== 'f-bq' && id !== 'f-pq') return;
    clearTimeout(qTimer);
    qTimer = setTimeout(async () => {
      if (id === 'f-q') itemsUI.q = e.target.value; else if (id === 'f-pq') petsUI.q = e.target.value; else buildsUI.q = e.target.value;
      await render();
      const f = $('#' + id); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
    }, 300);
  });

  let petScroll = null;
  const inspectPet = (e) => {
    const t = e.target.closest && e.target.closest('.pet');
    const box = document.getElementById('pinspect');
    if (!t || !box || box.dataset.cur === t.dataset.pet) return;
    const p = petList.find((x) => x.name === t.dataset.pet);
    if (p) { box.innerHTML = petCard(p); box.dataset.cur = p.name; }
  };
  document.addEventListener('mouseover', inspectPet);
  document.addEventListener('focusin', inspectPet);

  window.addEventListener('hashchange', async () => {
    const keep = petScroll; petScroll = null;
    await render();
    if (keep != null && route().page === 'pets') window.scrollTo(0, keep);
  });
  reloadAll();
})();
