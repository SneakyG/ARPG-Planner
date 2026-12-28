// Builds docs/data/<game>-ninja.json: price snapshot of every unique (poe.ninja public economy API) plus, for each
// build on the site, the uniques its guides mention. No AI. poe.ninja's builds/ladder API is closed to third parties
// (https://poe.ninja/docs/api) and must not be called here.
const { getText, htmlToText } = require('./http');
const poeNinja = require('./poe-ninja');
const { game: gameOf } = require('./games');
const { isBlocked } = require('./trust');
const N = require('../docs/ninja-core.js');

const RESCAN_H = 20; // guide pages change rarely; prices are refreshed on every run
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function retry(fn, tries = 3) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) { if (i >= tries || /HTTP 4(?!29)/.test(e.message)) throw e; await sleep(i * 3000); }
  }
}
const site = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

// Text to search for item names: the visible text plus the page's embedded data (guide sites draw their gear tables from
// it). When embedded data names an implausible number of uniques it is an item database, so only the visible text counts.
function namesOnPage(html, url, names) {
  const seen = N.mentions(htmlToText(html, url, 400000).text, names);
  const raw = N.mentions(html.replace(/<(style|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/\\u0027|&#x27;|&#39;|&apos;|\\u2019/gi, "'").replace(/\\[nrt]/g, ' '), names);
  return raw.length <= 60 ? [...new Set([...seen, ...raw])] : seen;
}

// One entry per unique name: the uncorrupted, unlinked variant with the most listings.
function toIndex(rows, type, unit, index) {
  for (const r of rows) {
    const slot = N.slotOf(type, r.type);
    if (!slot || !r.name) continue;
    const it = { slot, base: r.base, level: r.level || 0, price: r.prices[unit] ?? null, div: r.prices.divine ?? null, listings: r.listings, change: typeof r.change === 'number' ? Math.round(r.change) : null, mods: r.mods.slice(0, 8) };
    const score = (r.corrupted ? 0 : 1e6) + (r.links ? 0 : 5e5) + (r.listings || 0);
    if (!index[r.name] || score > index[r.name]._s) index[r.name] = { ...it, _s: score };
  }
}

async function build(config, game, builds, guideText, prev) {
  const A = N.ADAPTERS[game];
  if (!A?.ok) throw new Error(A?.reason || 'Game này chưa hỗ trợ đồng bộ.');
  const { current } = await retry(() => poeNinja.leagues(config, game));
  const league = current?.id || current?.name;
  const index = {}, errors = [];
  for (const t of A.types) {
    try { toIndex(await retry(() => poeNinja.uniques(config, game, league, t)), t, A.unit, index); } catch (e) { errors.push(`${t}: ${e.message}`); }
  }
  for (const k of Object.keys(index)) delete index[k]._s;
  if (!Object.keys(index).length) throw new Error(`Không đọc được giá Unique từ poe.ninja (${errors[0] || 'không có dữ liệu'}). Giữ snapshot cũ.`);
  // A category that failed this time keeps its previous prices.
  if (errors.length && prev?.league === league) for (const [k, v] of Object.entries(prev.index || {})) if (!index[k]) index[k] = v;

  const names = Object.keys(index), out = {}, g = gameOf(game);
  for (const b of builds) {
    const old = prev?.league === league ? prev?.builds?.[b.id] : null;
    if (old && Date.now() - Date.parse(old.scannedAt) < RESCAN_H * 3600e3) { out[b.id] = old; continue; }
    const from = new Map(); let read = 0;
    const add = (found, label) => { read++; for (const n of found) from.set(n, [...new Set([...(from.get(n) || []), label])]); };
    const md = guideText(b.id);
    if (md) add(N.mentions(md, names), 'hướng dẫn AI trên trang');
    add(N.mentions(JSON.stringify([b.why, b.pros, b.cons, b.upgrades, b.priceTrendNote]), names), 'mô tả build trên trang');
    for (const x of (b.guides || []).slice(0, 3)) {
      if (!/^https?:/.test(x.url || '') || /youtube|youtu\.be/.test(x.url) || isBlocked(config, x.url) || g.otherGameUrl(x.url)) continue;
      try { add(namesOnPage(await getText(x.url, { ttl: 30 * 60e3, timeout: 20000 }), x.url, names), site(x.url)); } catch (e) { 
        errors.push(`${site(x.url)}: ${e.message.slice(0, 60)}`);
        const kept = (old?.items || []).filter((i) => i.from.includes(site(x.url))).map((i) => i.name); // page down: keep its last result
        if (kept.length) add(kept, site(x.url));
      }
    }
    if (!read && old) { out[b.id] = old; continue; }
    out[b.id] = { name: b.name, scannedAt: new Date().toISOString(), items: [...from].map(([name, f]) => ({ name, from: f })).slice(0, 40) };
  }
  // Modifiers are only needed for items a build uses; dropping the rest keeps the file small.
  const used = new Set(Object.values(out).flatMap((b) => b.items.map((i) => i.name)));
  for (const [k, v] of Object.entries(index)) if (!used.has(k)) delete v.mods;
  return { gameId: N.GAME_ID[game], league, unit: A.unit, source: `https://poe.ninja/${A.realm}/economy`, snapshotAt: new Date().toISOString(), index, builds: out, errors: errors.slice(0, 8) };
}

module.exports = { build, namesOnPage };
