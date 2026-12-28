// Refresh jobs. Each one collects real web pages, then asks a free AI to turn them into
// structured data. Links the AI returns are checked against the pages it was given.
// Everything game-specific (names, queries, validation, poe.ninja realm…) comes from lib/games.js,
// and every file is written per game: docs/data/<game>-<kind>.json, so games never share data.
const fs = require('fs');
const path = require('path');
const { fetchPage } = require('./http');
const { search } = require('./search');
const { ask, hasAI } = require('./ai');
const ninja = require('./poe-ninja');
const tlidb = require('./tlidb');
const { game: gameOf, IDS } = require('./games');
const { isTrusted, isBlocked, lookupUrl, treeSearchUrl } = require('./trust');
const EnQ = require('../docs/en.js'); // English search keywords for outbound search links
const Builds = require('../docs/builds-core.js'); // budget bands, price checks, Starter/Trend merging (shared with the page)
const Craft = require('../docs/craft-core.js'); // crafting recipe schema, prompts and safe parsing (shared with the page)

const ROOT = path.join(__dirname, '..');
// Output goes straight into the static site so GitHub Pages serves it as-is.
const CACHE = process.env.ARPG_DATA_DIR || path.join(ROOT, 'docs', 'data');
const SEED = path.join(ROOT, 'docs', 'data', 'seed');

fs.mkdirSync(path.join(CACHE, 'guides'), { recursive: true });

const today = () => new Date().toISOString().slice(0, 10);
const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

function readJSON(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }
function writeJSON(file, v) { fs.writeFileSync(file, JSON.stringify(v, null, 2), 'utf8'); }

function load(game, kind) {
  const cached = readJSON(path.join(CACHE, `${game}-${kind}.json`));
  if (cached) return { ...cached, origin: 'cache' };
  const seed = readJSON(path.join(SEED, `${game}.json`));
  return seed && seed[kind] ? { ...seed[kind], origin: 'seed' } : null;
}
function save(game, kind, data) {
  const v = { ...data, game, updatedAt: new Date().toISOString() };
  writeJSON(path.join(CACHE, `${game}-${kind}.json`), v);
  return { ...v, origin: 'cache' };
}

async function gather(config, queries, fixed = [], maxPages = 5, game = null) {
  const g = game ? gameOf(game) : null;
  const found = [];
  for (const q of queries) {
    try { (await search(q, 4)).forEach((r) => found.push(r.url)); } catch {}
  }
  // Skip currency/boost shops and pages about another game; read trusted sites first.
  const clean = found.filter((u) => !isBlocked(config, u) && !(g && g.otherGameUrl(u)));
  if (game) clean.sort((a, b) => isTrusted(config, game, b) - isTrusted(config, game, a));
  const uniq = [...new Set([...fixed, ...clean])].slice(0, maxPages + fixed.length);
  const budget = config.ai?.maxContextChars || 40000;
  const per = Math.max(3000, Math.floor(budget / Math.max(1, Math.min(uniq.length, maxPages))));
  const pages = [];
  for (const u of uniq) {
    if (pages.length >= maxPages) break;
    try {
      const p = await fetchPage(u, per);
      // Free search engines sometimes return unrelated sites (path.org for "PoE"): a page must talk about the game.
      if (p.text.length > 400 && (!g || fixed.includes(u) || g.about.test(p.title + ' ' + p.text))) pages.push(p);
    } catch {}
  }
  if (!pages.length) throw new Error('Không tải được trang nguồn nào (kiểm tra mạng hoặc thêm URL nguồn trong config.json).');
  return pages;
}

const block = (pages) => pages.map((p, i) => `### NGUỒN ${i + 1}: ${p.title}\nURL: ${p.url}\n${p.text}`).join('\n\n');
const corpus = (pages) => pages.map((p) => p.url + '\n' + p.text).join('\n');
const okUrl = (u, pages) => typeof u === 'string' && /^https?:\/\//.test(u) && corpus(pages).includes(u.replace(/\/$/, ''));

function system(game) {
  const g = gameOf(game);
  return [
    `Bạn là chuyên gia phân tích meta ARPG cho ${g.name}. Hôm nay là ${today()}.`,
    ...(g.identity ? [g.identity] : []),
    'CHỈ dùng thông tin có trong các NGUỒN được cung cấp. Không bịa tên build, số liệu, ngày tháng hay đường link.',
    'Mọi URL bạn trả về phải xuất hiện nguyên văn trong NGUỒN. Không chắc thì để chuỗi rỗng.',
    'Viết tiếng Việt, giữ nguyên thuật ngữ tiếng Anh của game (DPS, Map, Divine Orb, Waystone, Netherrealm, Flame Elementium...).',
    'Trả về đúng một object JSON theo schema được yêu cầu, không thêm chữ nào ngoài JSON.',
  ].join('\n');
}

function needAI(config) {
  if (!hasAI(config)) throw new Error('Chưa cấu hình AI miễn phí (thêm secret GEMINI_API_KEY).');
}

// ---------- Season names ----------
// AI sometimes writes "Không rõ trong nguồn" / "unknown" instead of leaving a field empty.
const BAD_VALUE = /kh[oô]ng\s*r[oõ]|khong ro|unknown|n\/a|ch[uư]a\s*(c[oó]|r[oõ]|c[oô]ng)|kh[oô]ng\s*c[oó]|^none$|^-+$|^\?+$/i;
// A patch must look like 3.30, 1.0, 0.5.5 or SS14. "3.xx" and free text are dropped. Trailing ".0" is removed
// so "3.30.0" and "3.30" are the same season ("1.0.0" → "1.0").
function cleanPatch(p) {
  let v = String(p || '').trim().replace(/^(v|patch|ver\.?)\s*/i, '');
  if (!v || BAD_VALUE.test(v) || v.length > 14) return '';
  if (/^ss\s?\d+$/i.test(v)) return v.toUpperCase().replace(/\s/, '');
  if (!/^\d+\.\d+(\.\d+)?$/.test(v)) return '';
  return v.replace(/^(\d+\.\d+)\.0$/, '$1');
}
function cleanName(n) {
  const v = String(n || '').trim();
  return !v || BAD_VALUE.test(v) ? '' : v;
}
// Every season name we already know for a game: current season file, sample data, build archive.
function knownSeasons(game) {
  const seed = readJSON(path.join(SEED, `${game}.json`)) || {};
  const arc = readJSON(path.join(CACHE, `${game}-builds.json`));
  return [readJSON(path.join(CACHE, `${game}-season.json`)), seed.season, ...((seed.builds && seed.builds.seasons) || []), ...((arc && arc.seasons) || [])]
    .filter(Boolean).map((x) => ({ name: cleanName(x.name), patch: cleanPatch(x.patch) })).filter((x) => x.name);
}
// Make "Covens", "Covens of Umbra" and "3.30.0 Covens of Umbra" the same season: prefer the longest known
// name that contains (or is contained in) this one, and take its patch when ours is missing.
function canonical(game, name, patch) {
  const g = gameOf(game);
  let n = cleanName(name), p = cleanPatch(patch);
  if (p && g.patchWrong(p)) p = '';
  const lower = n.toLowerCase();
  if (lower.length >= 4) {
    for (const k of knownSeasons(game)) {
      const kl = k.name.toLowerCase();
      if (!(kl.includes(lower) || lower.includes(kl))) continue;
      if (p && k.patch && p !== k.patch) continue; // same words, different patch: a different season
      if (k.name.length > n.length) n = k.name;
      if (!p && k.patch && !g.patchWrong(k.patch)) p = k.patch;
    }
  }
  const label = [p, n].filter(Boolean).join(' ') || 'Không rõ mùa';
  return { key: slug(label), label, patch: p, name: n };
}
function seasonInfo(game) {
  const s = load(game, 'season') || {};
  return canonical(game, s.name, s.patch);
}
function seasonLabel(game) {
  return `${gameOf(game).name} ${seasonInfo(game).label}`;
}

// ---------- 1. Season ----------
async function refreshSeason(config, game) {
  const g = gameOf(game);
  let league = null;
  if (g.ninja) { try { league = (await ninja.leagues(config, game)).current; } catch {} }
  if (!hasAI(config)) {
    if (league) {
      const c = canonical(game, league.name, '');
      return save(game, 'season', { name: c.name, patch: c.patch, start: '', end: '', mechanics: [], changes: [], next: '', sources: ['https://poe.ninja'], note: 'Chỉ lấy tên league từ poe.ninja. Thêm AI key để có chi tiết mùa giải.' });
    }
    needAI(config);
  }
  const fixed = (config.sources?.[game]?.season) || [];
  const pages = await gather(config, g.queries.season(league?.name), fixed, 5, game);
  const user = `${block(pages)}

YÊU CẦU: Xác định MÙA GIẢI / BẢN CẬP NHẬT HIỆN HÀNH (đang chạy vào ngày ${today()}) của ${g.name}.${league ? ` poe.ninja xác nhận league hiện tại tên là "${league.name}".` : ''}
Schema JSON:
{"name":"tên mùa/league","patch":"số phiên bản (vd 3.30, 1.0, SS14) — chỉ ghi số, không có thì để ''","start":"YYYY-MM-DD","end":"ngày kết thúc; nếu chưa công bố để ''","mechanics":[{"name":"","desc":"1-2 câu"}],"changes":["buff/nerf/thay đổi hệ thống quan trọng"],"next":"thông tin mùa kế tiếp nếu nguồn có nêu, không có thì để ''","sources":["url đã dùng"]}`;
  const { data, model } = await ask(config, { system: system(game), user });
  // Reject answers that drifted to another game or don't match the league poe.ninja reports.
  const raw = String(data.patch || '').trim();
  if (raw && g.patchWrong(cleanPatch(raw) || raw)) throw new Error(`AI trả về patch "${raw}" không thuộc ${g.name}. Giữ dữ liệu mùa cũ.`);
  if (league) {
    const words = String(league.name || '').replace(/^(hc|hardcore|ssf|ruthless)\s+/ig, '').trim().toLowerCase();
    const got = String(data.name || '').toLowerCase();
    if (words && !(got.includes(words) || words.includes(got))) throw new Error(`AI trả về mùa "${data.patch} ${data.name}" không khớp league "${league.name}" trên poe.ninja. Giữ dữ liệu mùa cũ.`);
  }
  const c = canonical(game, data.name, data.patch);
  if (!c.name) throw new Error('AI không xác định được tên mùa. Giữ dữ liệu mùa cũ.');
  for (const k of ['start', 'end', 'next']) if (BAD_VALUE.test(String(data[k] || ''))) data[k] = '';
  data.sources = (data.sources || []).filter((u) => okUrl(u, pages));
  if (!data.sources.length) data.sources = pages.map((p) => p.url);
  return save(game, 'season', { ...data, name: c.name, patch: c.patch, model });
}

// ---------- Build archive (per season) ----------
// { current, seasons: [{ key, label, patch, name, updatedAt, builds, notes, sources }] }
function buildArchive(game) {
  const d = load(game, 'builds');
  if (!d) return { current: '', seasons: [] };
  if (Array.isArray(d.seasons)) return d;
  const label = (d.season || '').replace(gameOf(game).name, '').trim() || 'Không rõ mùa';
  return { current: slug(label), seasons: [{ key: slug(label), label, updatedAt: d.updatedAt, builds: d.builds || [], notes: d.notes || '', sources: d.sources || [] }] };
}
function findBuild(game, id) {
  for (const s of buildArchive(game).seasons) {
    const b = (s.builds || []).find((x) => x.id === id);
    if (b) return { build: b, season: s };
  }
  if (game) for (const s of load(game, 'trend')?.seasons || []) {
    const b = (s.builds || []).find((x) => x.id === id);
    if (b) return { build: b, season: s, trend: true };
  }
  return null;
}
// Builds of the current season from both lists, each build once.
function currentBuilds(game) {
  const arc = buildArchive(game), t = load(game, 'trend');
  const cur = arc.seasons.find((s) => s.key === arc.current) || arc.seasons[0] || {};
  const tr = (t?.seasons || []).find((s) => s.key === cur.key);
  return Builds.merge(cur.builds, tr?.builds).map((e) => Builds.pick(e, 'all'));
}
// The AI sometimes answers with a bare array or another key than "builds".
const buildList = (d) => (Array.isArray(d) ? d : Array.isArray(d?.builds) ? d.builds : Object.values(d || {}).find((v) => Array.isArray(v) && v.some((x) => x && x.name && x.class)) || []).filter((b) => b && b.name);
// Value of one chaos / exalted in divine, from the prices already saved. Empty for games without a market API.
function rates(game) {
  const out = {};
  for (const r of load(game, 'items')?.rows || []) if ((r.id === 'chaos' || r.id === 'exalted') && r.prices?.divine) out[r.id] = r.prices.divine;
  const div = (load(game, 'items')?.rows || []).find((r) => r.id === 'divine');
  for (const u of ['chaos', 'exalted']) if (!out[u] && div?.prices?.[u]) out[u] = 1 / div.prices[u];
  return out;
}
function assertRightGame(game) {
  const g = gameOf(game);
  const p = cleanPatch((load(game, 'season') || {}).patch);
  if (p && g.patchWrong(p)) throw new Error(`Dữ liệu mùa đang thuộc game khác (patch ${p}). Cần cập nhật lại Mùa giải của ${g.name} trước.`);
}

// ---------- 2. Starter builds ----------
async function refreshBuilds(config, game) {
  const g = gameOf(game);
  needAI(config);
  assertRightGame(game);
  const label = seasonLabel(game);
  const si = seasonInfo(game);
  const fixed = (config.sources?.[game]?.builds) || [];
  const pages = await gather(config, g.queries.builds(label), fixed, 5, game);
  const user = `${block(pages)}

YÊU CẦU: Từ các nguồn trên, lập danh sách 8–15 build LEAGUE STARTER của mùa hiện hành (${label}), sắp xếp theo độ ưu tiên cho người chơi bắt đầu từ 0 vốn (rank 1 = nên chơi nhất). Ưu tiên: rẻ, an toàn, clear tốt, có thể đánh boss, dễ chơi.
Schema JSON:
{"builds":[{"rank":1,"name":"tên build","search_en":"tên build bằng TIẾNG ANH đúng như cộng đồng gọi (vd 'Lightning Spear Amazon'), dùng làm từ khoá tìm kiếm","class":"Class/Ascendancy hoặc Hero + Trait","tier":"S|A|B|C","playstyle":"Speed Mapper|Boss Killer|All-Rounder|Tanker","budget":"Thấp|Trung bình|Cao","difficulty":"Dễ|Trung bình|Khó","clear":1-5,"boss":1-5,"tank":1-5,"why":"1-2 câu vì sao xếp hạng này",${Builds.schema(game)},${g.pacts ? '"tags":["các loại sát thương chính của build, chọn trong: attack, spell, persistent, summon, fire, cold, lightning, erosion"],"pactspirits":["tên Battle Pactspirit mà NGUỒN khuyên dùng cho build này, nếu nguồn không nêu thì để mảng rỗng"],' : ''}"guides":[{"title":"","url":"link hướng dẫn build xuất hiện trong NGUỒN"}]}],"notes":"lưu ý chung về meta mùa này","sources":["url"]}`;
  const { data, model } = await ask(config, { system: system(game), user });
  const used = new Set();
  const TAGS = ['attack', 'spell', 'persistent', 'summon', 'fire', 'cold', 'lightning', 'erosion'];
  const text = corpus(pages), fx = rates(game);
  const builds = buildList(data).map((b, i) => {
    let id = `${si.key}-${slug(b.name || 'build-' + i)}`.slice(0, 90);
    while (used.has(id)) id += '-x';
    used.add(id);
    if (g.pacts) {
      b.tags = [...new Set((b.tags || []).map((t) => String(t).toLowerCase().trim()).filter((t) => TAGS.includes(t)))];
      b.pactspirits = (b.pactspirits || []).filter((n) => typeof n === 'string' && n.trim() && corpus(pages).toLowerCase().includes(n.trim().toLowerCase()));
    }
    b.search_en = EnQ.isEnglish(b.search_en) && String(b.search_en).trim() ? String(b.search_en).trim() : EnQ.q(b.name, b.class);
    return { ...b, ...Builds.cleanExtra(game, b, text, fx), id, season: si.label, rank: b.rank || i + 1, guides: (b.guides || []).filter((x) => okUrl(x.url, pages) && !isBlocked(config, x.url) && !g.otherGameUrl(x.url)) };
  }).sort((a, b) => a.rank - b.rank);
  // An empty or near-empty answer must not replace a good list.
  if (builds.length < 3) throw new Error(`AI chỉ trả về ${builds.length} build. Giữ danh sách build cũ.`);
  const archive = buildArchive(game);
  const entry = { key: si.key, label: si.label, patch: si.patch, name: si.name, updatedAt: new Date().toISOString(), builds, notes: data.notes || '', sources: pages.map((p) => p.url), model };
  const seasons = [entry, ...archive.seasons.filter((s) => s.key !== si.key)];
  const saved = save(game, 'builds', { current: si.key, seasons });
  return { ...saved, builds };
}

// ---------- 2b. Trend builds (most played / meta) ----------
// Popularity comes from public articles and statistics pages; poe.ninja's own ladder API is closed to third parties.
async function refreshTrend(config, game) {
  const g = gameOf(game);
  needAI(config);
  assertRightGame(game);
  const label = seasonLabel(game), si = seasonInfo(game);
  const fixed = (config.sources?.[game]?.trend) || [];
  const found = await gather(config, g.queries.trend(label, si.label), fixed, 6, game);
  // An article about an earlier season must not describe this one.
  const words = [si.name, si.patch].filter(Boolean).map((x) => new RegExp(`(?<![\\w.])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d\\w])`, 'i'));
  const pages = found.filter((p) => words.some((w) => w.test(`${p.title} ${p.text}`)));
  if (!pages.length) throw new Error(`Không có trang nào nói về meta của ${si.label}. Giữ danh sách Trend cũ.`);
  const user = `${block(pages)}

YÊU CẦU: Lập danh sách 8–12 build ĐANG THỊNH HÀNH (nhiều người chơi hoặc được coi là meta) ở mùa ${label}. Xếp theo độ phổ biến mà NGUỒN nêu (rank 1 = phổ biến nhất). Ưu tiên số liệu mới nhất. Gồm cả build endgame cần nhiều vốn, không chỉ build khởi đầu.
Schema JSON:
{"builds":[{"rank":1,"name":"tên build","search_en":"tên tiếng Anh để tìm kiếm","class":"Ascendancy hoặc Hero + Trait","stage":"starter|endgame|both","tier":"S|A|B|C hoặc ''","playstyle":"Speed Mapper|Boss Killer|All-Rounder|Tanker","budget":"Thấp|Trung bình|Cao, hoặc '' nếu NGUỒN không cho biết","difficulty":"Dễ|Trung bình|Khó hoặc ''","share":"tỷ lệ người chơi NGUỒN nêu, vd '5.2%', không có thì ''","shareOf":"build|skill|ascendancy: tỷ lệ đó tính cho cái gì","shareAt":"ngày của số liệu đó, dạng DD/MM/YYYY hoặc ''","move":"up|down|steady|new hoặc '': người chơi đang tăng hay giảm theo NGUỒN","why":"1-2 câu vì sao đang thịnh hành",${Builds.schema(game)},"guides":[{"title":"","url":"link hướng dẫn build xuất hiện trong NGUỒN"}]}],"notes":"lưu ý về meta: món đang bị đẩy giá, build dễ bị nerf"}`;
  const { data, model } = await ask(config, { system: system(game), user });
  const text = corpus(pages), fx = rates(game), low = Builds.fold(text), used = new Set();
  const arc = buildArchive(game);
  const starters = new Map(((arc.seasons.find((s) => s.key === si.key) || {}).builds || []).map((b) => [Builds.keyOf(b), b.id]));
  const builds = buildList(data)
    // Some word of the name must be in the sources: drops invented builds.
    .filter((b) => Builds.fold(b.name).split(/[^a-z0-9]+/).some((w) => w.length > 3 && low.includes(w)))
    .map((b, i) => {
      // A build that is also a Starter keeps the Starter id, so it has one guide and one favourite.
      let id = starters.get(Builds.keyOf(b)) || `${si.key}-t-${slug(b.name)}`.slice(0, 90);
      if (used.has(id)) return null;
      used.add(id);
      const x = Builds.cleanExtra(game, b, text, fx);
      return { id, season: si.label, rank: +b.rank || i + 1, name: String(b.name), class: String(b.class || ''), tier: /^[SABC]$/.test(b.tier) ? b.tier : '', playstyle: String(b.playstyle || ''), budget: String(b.budget || ''), difficulty: String(b.difficulty || ''), why: String(b.why || ''),
        search_en: EnQ.isEnglish(b.search_en) && String(b.search_en).trim() ? String(b.search_en).trim() : EnQ.q(b.name, b.class), ...x, shareAt: x.share && /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(b.shareAt) ? b.shareAt : '',
        guides: (b.guides || []).filter((y) => y && okUrl(y.url, pages) && !isBlocked(config, y.url) && !g.otherGameUrl(y.url)) };
    }).filter(Boolean).sort((a, b) => a.rank - b.rank);
  if (builds.length < 3) throw new Error(`AI chỉ trả về ${builds.length} build Trend hợp lệ. Giữ danh sách Trend cũ.`);
  const entry = { key: si.key, label: si.label, patch: si.patch, name: si.name, updatedAt: new Date().toISOString(), builds, notes: String(data.notes || ''), sources: pages.map((p) => p.url), model };
  const seasons = [entry, ...(load(game, 'trend')?.seasons || []).filter((s) => s.key !== si.key)].slice(0, 4);
  return { ...save(game, 'trend', { current: si.key, seasons }), builds };
}

// ---------- 3. Farming strategies ----------
async function refreshFarm(config, game) {
  const g = gameOf(game);
  needAI(config);
  assertRightGame(game);
  const label = seasonLabel(game);
  const short = seasonInfo(game).label;
  const fixed = (config.sources?.[game]?.farm) || [];
  const pages = await gather(config, g.queries.farm(label, short), fixed, 6, game);
  let market = '';
  if (g.ninja) {
    try {
      const t = await ninja.trend(config, game);
      const u = t.units[0];
      const top = t.rows.filter((r) => (r.prices?.[u] ?? 0) >= t.minValue).sort((a, b) => (b.volume || 0) - (a.volume || 0)).slice(0, 20);
      market = `\n\nDỮ LIỆU GIÁ THẬT TỪ poe.ninja (league ${t.league?.name}, đơn vị ${u}, % thay đổi 7 ngày):\n` + top.map((r) => `- ${r.name} [${r.category}]: ${(r.prices?.[u] ?? 0).toFixed(1)} ${u}, ${r.change ?? '?'}%`).join('\n');
    } catch {}
  }
  const f = g.farm;
  const user = `${block(pages)}${market}

YÊU CẦU: Lập lộ trình FARM ${g.currency} cho mùa ${label}, từ lúc bắt đầu (0 vốn) tới endgame. Mỗi giai đoạn 2–4 chiến lược, hành động cụ thể.
Schema JSON:
{"stages":[{"key":"starter|mid|end","title":"tên giai đoạn","budget":"vốn cần","content":"${f.content} phù hợp","strategies":[{"name":"","search_en":"2–5 từ khoá TIẾNG ANH mà cộng đồng dùng để tìm kiểu farm này trên YouTube/Google (vd 'Breach farming', 'Ritual Omen farming'), không dùng tiếng Việt","where":"nội dung/cơ chế farm","setup":"${f.setup} cần dùng","steps":["bước làm"],"maps":[{"name":"${f.spots} — ghi đúng TÊN TIẾNG ANH trong game","note":"vì sao chọn điểm này","url":"link mô tả điểm này xuất hiện trong NGUỒN, nếu không có để ''"}],"trees":[{"title":"tên cây Atlas/setup","url":"link ${f.tree} (${f.treeHint}) xuất hiện trong NGUỒN"}],"links":[{"title":"tên guide/video","url":"link xuất hiện trong NGUỒN"}],"profit":"lợi nhuận/giờ nếu nguồn có nêu, nếu không ghi 'chưa có số liệu'","requires":"yêu cầu sức mạnh build","risk":"Thấp|Trung bình|Cao"}]}],"tips":["mẹo chung"],"sources":["url"]}
Với mỗi chiến lược: liệt kê các ĐIỂM FARM cụ thể mà nguồn nhắc tới. Trong "trees", đưa LINK CÂY ${f.tree} dành cho đúng kiểu farm đó, ghép theo tên chiến lược trong nguồn. Trong "links", đưa guide/video liên quan. Chỉ dùng link có trong NGUỒN.`;
  const { data, model } = await ask(config, { system: system(game), user });
  // Keep only links that really appear in the sources, come from trusted sites and belong to this game.
  // Every farm spot also gets a lookup link (wiki search) so it is always clickable.
  const good = (u) => okUrl(u, pages) && isTrusted(config, game, u) && !g.otherGameUrl(u);
  const stages = (data.stages || []).map((s) => ({
    ...s,
    strategies: (s.strategies || []).map((x) => {
      const en = EnQ.isEnglish(x.search_en) && String(x.search_en).trim() ? String(x.search_en).trim() : EnQ.q(x.name, x.where, x.setup);
      return {
      ...x,
      search_en: en,
      maps: (x.maps || []).filter((m) => m && m.name).map((m) => ({ name: m.name, note: m.note || '', url: good(m.url) ? m.url : '', lookup: lookupUrl(game, EnQ.q(m.name)) })),
      trees: (x.trees || []).filter((l) => l && good(l.url)),
      links: (x.links || []).filter((l) => l && good(l.url)),
      lookup: lookupUrl(game, en),
      treeSearch: treeSearchUrl(game, en, EnQ.isEnglish(short) ? short : ''),
      };
    }),
  }));
  if (!stages.some((s) => (s.strategies || []).length)) throw new Error('AI không trả về chiến lược farm nào. Giữ dữ liệu cũ.');
  const trustedSources = pages.map((p) => p.url).filter((u) => isTrusted(config, game, u));
  return save(game, 'farm', { season: label, stages, tips: data.tips || [], sources: pages.map((p) => p.url), trustedSources, model });
}

// ---------- 4. Trending farm items ----------
async function refreshItems(config, game) {
  const g = gameOf(game);
  if (g.ninja) {
    const t = await ninja.trend(config, game);
    if (!t.rows.length) throw new Error(`poe.ninja không trả về giá nào (${t.errors.join('; ') || 'rỗng'}). Giữ dữ liệu cũ.`);
    return save(game, 'items', { kind: 'market', league: t.league, categories: t.categories, units: t.units, minValue: t.minValue, rows: t.rows, errors: t.errors, sources: [`https://poe.ninja/${t.realm}/economy`] });
  }
  needAI(config);
  const label = seasonLabel(game);
  const fixed = (config.sources?.[game]?.items) || [];
  const pages = await gather(config, g.queries.items(label), fixed, 5, game);
  const user = `${block(pages)}

YÊU CẦU: Liệt kê 10–25 vật phẩm đáng farm/bán nhất ở mùa ${label} theo các nguồn trên.
Schema JSON:
{"items":[{"name":"","category":"loại (Compass, Probe, Ember, Fuel, Legendary, ...)","price":"giá FE nếu nguồn có nêu, nếu không để ''","trend":"up|down|flat|unknown","source":"url nguồn nêu món này","where":"farm ở đâu","why":"vì sao đáng farm"}],"notes":"lưu ý"}`;
  const { data, model } = await ask(config, { system: system(game), user });
  const items = (data.items || []).map((it) => ({ ...it, source: okUrl(it.source, pages) ? it.source : '' }));
  return save(game, 'items', { kind: 'ai', season: label, items, notes: data.notes || '', sources: pages.map((p) => p.url), model });
}

// ---------- Crafting guide ----------
// Prices already fetched from poe.ninja (Item Trend file), so cost estimates use real numbers. Empty for TLI.
function craftPrices(game) {
  const d = load(game, 'items');
  const u = d?.units || [];
  return (d?.rows || []).filter((r) => /currency|essence|omen|fossil|abyss|ritual|breach|delirium/i.test(r.category || ''))
    .sort((a, b) => (b.volume || 0) - (a.volume || 0)).slice(0, 40)
    .map((r) => `- ${r.name}: ${u.map((x) => (r.prices?.[x] == null ? '' : `${(+r.prices[x]).toFixed(2)} ${x}`)).filter(Boolean).join(' = ')}`).join('\n');
}
// Craft recipes, buying guides and target-farm guides share one flow; only the prompt, the search queries and the wording differ.
const GEAR = {
  craft: { prompt: Craft.updatePrompt, noun: 'công thức craft', more: '3–4 công thức' },
  trade: { prompt: Craft.buyUpdatePrompt, noun: 'hướng dẫn mua đồ', more: '2–3 hướng dẫn' },
  target: { prompt: Craft.targetUpdatePrompt, noun: 'hướng dẫn tự farm', more: '2–3 hướng dẫn' },
};
async function refreshGear(config, game, kind) {
  const g = gameOf(game), K = GEAR[kind];
  needAI(config);
  assertRightGame(game);
  const si = seasonInfo(game);
  const fixed = (config.sources?.[game]?.[kind]) || [];
  const pages = await gather(config, g.queries[kind](seasonLabel(game), si.label), fixed, 6, game);
  const arc = buildArchive(game);
  const cur = arc.seasons.find((s) => s.key === arc.current) || arc.seasons[0] || {};
  const user = `${block(pages)}\n\n${K.prompt(game, { league: si.label, builds: (cur.builds || []).map((b) => b.name), prices: craftPrices(game) })}`;
  const parse = (d) => Craft.normalizeAll(d, { game, league: si.label, kind });
  const { data, model } = await ask(config, { system: system(game), user });
  const fresh = parse(data);
  const without = (rs) => Object.keys(Craft.STAGES).filter((s) => !rs.some((r) => r.stage === s));
  // The AI sometimes skips a stage: ask once more for the missing ones only.
  if (fresh.length && without(fresh).length) {
    const more = `${user}\n\nLẦN NÀY CHỈ viết ${K.more} cho mỗi giai đoạn còn thiếu: ${without(fresh).join(', ')}. Không lặp lại: ${fresh.map((r) => r.title).join('; ')}.`;
    try {
      const extra = parse((await ask(config, { system: system(game), user: more })).data);
      fresh.push(...extra.filter((r) => !fresh.some((x) => x.id === r.id)));
    } catch (e) { console.log(`  ${kind}: hỏi bổ sung không được (${e.message})`); }
  }
  for (const r of fresh) {
    const u = r.sourceRef;
    if (u && !(okUrl(u, pages) && !isBlocked(config, u) && !g.otherGameUrl(u) && (isTrusted(config, game, u) || fixed.includes(u)))) r.sourceRef = null;
  }
  // A thin or lopsided answer never replaces a good list. Guides already saved for this season count too.
  const prev = load(game, kind);
  const recipes = Craft.merge(prev?.recipes, fresh, si.label);
  const missing = without(recipes);
  if (fresh.length < 5 || missing.length) throw new Error(`AI chỉ trả về ${fresh.length} ${K.noun} hợp lệ${missing.length ? `, thiếu giai đoạn ${missing.join(', ')}` : ''}. Giữ dữ liệu cũ.`);
  return save(game, kind, { gameId: Craft.GAME_ID[game], season: si.label, recipes, added: fresh.length, sources: pages.map((p) => p.url), model });
}
const refreshCraft = (config, game) => refreshGear(config, game, 'craft');
const refreshTrade = (config, game) => refreshGear(config, game, 'trade');
const refreshTarget = (config, game) => refreshGear(config, game, 'target');

// ---------- Gear suggestions from poe.ninja prices + build guides, no AI ----------
async function refreshNinja(config, game) {
  const d = await require('./ninja-gear').build(config, game, currentBuilds(game), (id) => loadGuide(game, id)?.markdown || '', load(game, 'ninja'));
  return save(game, 'ninja', d);
}

// ---------- Pactspirits (TLI) from tlidb.com, no AI ----------
async function refreshPacts(config, game) {
  if (!gameOf(game).pacts) throw new Error('Pactspirit chỉ có ở Torchlight: Infinite.');
  const list = await tlidb.pactspirits();
  if (list.length < 40) throw new Error(`Chỉ đọc được ${list.length} Pactspirit từ tlidb.com (trang có thể đã chặn máy chủ GitHub hoặc đổi cấu trúc). Giữ danh sách đã có.`);
  return save(game, 'pacts', { items: list, sources: [tlidb.PAGE] });
}

// ---------- 5. Detailed build guide (uses the user's own system prompt) ----------
function guideFile(game, id) { return path.join(CACHE, 'guides', `${game}-${slug(id)}.json`); }
function loadGuide(game, id) {
  const cached = readJSON(guideFile(game, id));
  if (cached) return cached;
  const seed = readJSON(path.join(SEED, `${game}.json`));
  return seed?.guides?.[id] || null;
}

async function refreshGuide(config, game, id) {
  const g = gameOf(game);
  needAI(config);
  const found = findBuild(game, id);
  if (!found) throw new Error('Không tìm thấy build này. Hãy cập nhật danh sách build trước.');
  const b = found.build;
  const label = `${g.name} ${found.season.label}`;
  const fixed = (b.guides || []).map((x) => x.url).slice(0, 3);
  const pages = await gather(config, [`${g.name} ${b.name} ${b.class || ''} build guide ${found.season.label}`], fixed, 4, game);
  let sys = '';
  try { sys = fs.readFileSync(path.join(ROOT, 'prompts', 'system-prompt.txt'), 'utf8'); } catch {}
  sys += `\n\nQUY TẮC BỔ SUNG: Hôm nay là ${today()}. ${g.identity} Chỉ dùng thông tin có trong NGUỒN. Chỉ đưa PoB Link/Build Code nếu nó xuất hiện nguyên văn trong NGUỒN; nếu không có, ghi rõ "Chưa có code công khai trong nguồn". Số liệu lợi nhuận phải ghi rõ là ước tính nếu nguồn không nêu. Kết thúc bằng mục "Nguồn" liệt kê URL đã dùng.`;
  const user = `${block(pages)}

TRUY VẤN NGƯỜI DÙNG: Game: ${g.name} (${label}). Build: ${b.name} — ${b.class || ''}. Ngân sách: ${found.trend ? `build đang thịnh hành${b.budget ? `, mức vốn ${b.budget}` : ''}; nêu rõ vốn cần có và cách đi từ build khởi đầu` : 'League Starter (0 vốn)'}. Playstyle mong muốn: ${b.playstyle || 'All-Rounder'}.
Trả lời bằng Markdown theo đúng cấu trúc trong hướng dẫn hệ thống.`;
  const { data, model } = await ask(config, { system: sys, user, json: false });
  const v = { id, game, name: b.name, markdown: data, sources: pages.map((p) => p.url), model, updatedAt: new Date().toISOString() };
  writeJSON(guideFile(game, id), v);
  return v;
}

// Pre-generate guides for the top N builds. A guide is rebuilt when missing or older than maxAgeDays.
async function refreshTopGuides(config, game, n = 5, maxAgeDays = 7, pause = async () => {}) {
  const arc = buildArchive(game);
  const cur0 = arc.seasons.find((s) => s.key === arc.current) || arc.seasons[0] || {};
  const trend = (load(game, 'trend')?.seasons || []).find((s) => s.key === cur0.key)?.builds || [];
  const top = (cur0.builds || []).slice(0, n);
  const builds = [...top, ...trend.slice(0, config.guidesTrendN ?? 3).filter((b) => !top.some((x) => x.id === b.id))];
  const done = [], failed = [];
  for (const b of builds) {
    const cur = readJSON(guideFile(game, b.id));
    if (cur?.updatedAt && Date.now() - Date.parse(cur.updatedAt) < maxAgeDays * 864e5) continue;
    try { await refreshGuide(config, game, b.id); done.push(b.id); }
    catch (e) { failed.push(`${b.id}: ${e.message}`); }
    await pause();
  }
  if (failed.length && !done.length) throw new Error(failed.join('; '));
  return { done, failed };
}

// ---------- Repairs run before every update ----------
// 1) Season saved with a junk or partial label ("Không rõ trong nguồn Tartarus", "Covens", "3.xx Covens",
//    "3.30.0 Covens of Umbra"): rename it to the canonical label and merge duplicate seasons in the
//    build archive, keeping the newest entry that actually has builds. Build ids and guide files follow.
function repairSeasons(game) {
  const fixed = [];
  const sf = path.join(CACHE, `${game}-season.json`);
  const season = readJSON(sf);
  if (season) {
    const c = canonical(game, season.name, season.patch);
    const junk = ['start', 'end', 'next'].filter((k) => BAD_VALUE.test(String(season[k] || '')));
    if (c.name && (c.name !== season.name || c.patch !== (season.patch || '') || junk.length)) {
      const v = { ...season, name: c.name, patch: c.patch };
      junk.forEach((k) => { v[k] = ''; });
      writeJSON(sf, v);
      fixed.push(`mùa → "${c.label}"`);
    }
  }
  const bf = path.join(CACHE, `${game}-builds.json`);
  const arc = readJSON(bf);
  if (arc && Array.isArray(arc.seasons)) {
    const gdir = path.join(CACHE, 'guides');
    let changed = false;
    for (const x of arc.seasons) {
      const rest = String(x.label || '').replace(BAD_VALUE, '').replace(/^\s*trong\s*ngu[oồ]n\s*/i, '').trim();
      const nm = cleanName(x.name) || rest.replace(/^\S*\d\S*\s+/, '');
      const c = canonical(game, nm, x.patch || (String(x.label || '').match(/^(\S+)\s/) || [])[1]);
      if (!c.name || c.key === x.key) continue;
      const oldKey = x.key;
      for (const b of x.builds || []) {
        const nid = b.id && b.id.startsWith(oldKey + '-') ? c.key + b.id.slice(oldKey.length) : b.id;
        const of = path.join(gdir, `${game}-${slug(b.id)}.json`), nf = path.join(gdir, `${game}-${slug(nid)}.json`);
        if (nid !== b.id && fs.existsSync(of)) { const g = readJSON(of) || {}; writeJSON(nf, { ...g, id: nid }); fs.unlinkSync(of); }
        b.id = nid; b.season = c.label;
      }
      if (arc.current === oldKey) arc.current = c.key;
      Object.assign(x, { key: c.key, label: c.label, patch: c.patch, name: c.name });
      changed = true;
      fixed.push(`build "${oldKey}" → "${c.label}"`);
    }
    // Merge duplicates: per key keep the newest entry that has builds (an empty list never wins).
    const byKey = new Map();
    for (const x of arc.seasons) {
      const prev = byKey.get(x.key);
      const score = (e) => [(e.builds || []).length > 0 ? 1 : 0, Date.parse(e.updatedAt || 0) || 0];
      if (!prev) { byKey.set(x.key, x); continue; }
      const [a1, a2] = score(x), [b1, b2] = score(prev);
      if (a1 > b1 || (a1 === b1 && a2 > b2)) byKey.set(x.key, x);
      changed = true;
    }
    if (changed) {
      const before = arc.seasons.length;
      arc.seasons = [...byKey.values()].filter((x) => (x.builds || []).length || x.key === arc.current)
        .sort((a, b) => (a.key === arc.current ? -1 : b.key === arc.current ? 1 : (Date.parse(b.updatedAt || 0) || 0) - (Date.parse(a.updatedAt || 0) || 0)));
      if (before !== arc.seasons.length) fixed.push(`gộp ${before - arc.seasons.length} mùa build trùng/rỗng`);
      writeJSON(bf, arc);
    }
  }
  const ff = path.join(CACHE, `${game}-farm.json`);
  const farm = readJSON(ff);
  if (farm) {
    const label = seasonLabel(game);
    if (farm.season !== label && (BAD_VALUE.test(farm.season || '') || /\s\d\.xx\s/i.test(farm.season || '') || canonical(game, String(farm.season || '').replace(gameOf(game).name, '').replace(/^\s*\S*\d\S*\s+/, ''), '').key === seasonInfo(game).key)) {
      farm.season = label; writeJSON(ff, farm); fixed.push('nhãn mùa trang Farm');
    }
  }
  return [...new Set(fixed)];
}

// 2) Data of another game saved by mistake (e.g. a PoE 2 season in the PoE 1 files): remove it so the
//    game falls back to its own older data or the sample data.
function cleanupWrongGame(game) {
  const g = gameOf(game);
  const removed = [];
  const file = (k) => path.join(CACHE, `${game}-${k}.json`);
  const wrongPatch = (p) => { const c = cleanPatch(p); return !!c && g.patchWrong(c); };
  const season = readJSON(file('season'));
  if (season && wrongPatch(season.patch)) { fs.unlinkSync(file('season')); removed.push(`mùa ${season.patch} ${season.name}`); }
  const builds = readJSON(file('builds'));
  const badKeys = new Set();
  if (builds && Array.isArray(builds.seasons)) {
    const bad = builds.seasons.filter((x) => wrongPatch(x.patch) || wrongPatch((String(x.key || '').match(/^(\d+)-(\d+)/) || []).slice(1, 3).join('.')));
    if (bad.length) {
      bad.forEach((x) => badKeys.add(x.key));
      builds.seasons = builds.seasons.filter((x) => !bad.includes(x));
      if (!builds.seasons.length) fs.unlinkSync(file('builds'));
      else {
        if (badKeys.has(builds.current)) builds.current = builds.seasons[0].key;
        writeJSON(file('builds'), builds);
      }
      removed.push(`${bad.length} mùa build của game khác`);
    }
  }
  const farm = readJSON(file('farm'));
  if (farm) {
    const m = String(farm.season || '').replace(g.name, '').trim().match(/^(\d+\.\d+)/);
    if (m && wrongPatch(m[1])) { fs.unlinkSync(file('farm')); removed.push('farm của game khác'); }
  }
  const gdir = path.join(CACHE, 'guides');
  let n = 0;
  for (const f of fs.existsSync(gdir) ? fs.readdirSync(gdir) : []) {
    if (!f.startsWith(`${game}-`)) continue;
    const key = [...badKeys].find((k) => f.startsWith(`${game}-${k}-`));
    if (key) { fs.unlinkSync(path.join(gdir, f)); n++; }
  }
  if (n) removed.push(`${n} hướng dẫn build của game khác`);
  return removed;
}

module.exports = {
  IDS, cleanupWrongGame, repairSeasons, canonical, cleanPatch,
  load, loadGuide, seasonInfo,
  refresh: { season: refreshSeason, builds: refreshBuilds, trend: refreshTrend, farm: refreshFarm, items: refreshItems, craft: refreshCraft, trade: refreshTrade, target: refreshTarget, ninja: refreshNinja, pacts: refreshPacts },
  refreshGuide, refreshTopGuides,
};
