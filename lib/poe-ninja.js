// poe.ninja public economy API for Path of Exile 1 and 2. Docs: https://poe.ninja/docs/api
// Requests are cached 10 minutes; poe.ninja refreshes PoE 1 about every 15 minutes and PoE 2 about hourly.
// Each game's realm, categories and price units come from lib/games.js.
const { getJSON } = require('./http');
const { game: gameOf } = require('./games');

const IMG = 'https://web.poecdn.com';
const TTL = 10 * 60 * 1000;

const base = (realm) => `https://poe.ninja/${realm}/api/economy`;

function ua(config) {
  const contact = (config.contact || '').trim();
  return { 'User-Agent': `ARPG-Planner/1.1 (personal tool; GitHub Pages${contact ? '; contact: ' + contact : ''})` };
}

function ninjaOf(config, gameId) {
  const g = gameOf(gameId);
  if (!g.ninja) throw new Error(`${g.name} không có dữ liệu poe.ninja.`);
  const over = config[g.id] || {};
  return { ...g.ninja, categories: over.categories || g.ninja.categories, minValue: over.minValue ?? g.ninja.minValue };
}

async function leagues(config, gameId = 'poe') {
  const n = ninjaOf(config, gameId);
  const list = await getJSON(`${base(n.realm)}/leagues`, { ttl: TTL, headers: ua(config) });
  const arr = Array.isArray(list) ? list : list.leagues || [];
  // The first entry is the current challenge league; skip HC/SSF/Ruthless/permanent leagues just in case.
  const current = arr.find((l) => !/^(standard|hardcore)$/i.test(l.name) && !/hardcore|^hc\b|ssf|ruthless|early access/i.test(l.name)) || arr[0];
  return { all: arr, current };
}

const pct = (spark) => (spark && typeof spark.totalChange === 'number' ? spark.totalChange : null);

// Prices in every unit we know: the response quotes values in core.primary, and core.rates gives
// "how many <unit> per 1 primary" (e.g. PoE 2: primary divine, rates.exalted = 149).
function pricesFrom(value, core) {
  if (value == null) return {};
  const out = {};
  const primary = core.primary || 'chaos';
  out[primary] = value;
  for (const [unit, rate] of Object.entries(core.rates || {})) if (typeof rate === 'number') out[unit] = value * rate;
  return out;
}

async function category(config, gameId, league, type) {
  const n = ninjaOf(config, gameId);
  const q = `league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`;
  const icon = (img) => (!img ? '' : img.startsWith('http') ? img : IMG + img);
  if (n.exchange.includes(type)) {
    const d = await getJSON(`${base(n.realm)}/exchange/current/overview?${q}`, { ttl: TTL, headers: ua(config) });
    const core = d.core || {};
    const info = new Map();
    for (const it of [...(core.items || []), ...(d.items || [])]) info.set(it.id, it);
    return (d.lines || []).map((l) => {
      const it = info.get(l.id) || {};
      const prices = pricesFrom(l.primaryValue, core);
      return {
        id: String(l.id), name: it.name || l.id, icon: icon(it.image), category: type,
        prices, chaos: prices.chaos ?? null, divine: prices.divine ?? null,
        change: pct(l.sparkline), spark: l.sparkline?.data || [],
        volume: l.volumePrimaryValue != null ? pricesFrom(l.volumePrimaryValue, core)[n.units[0]] ?? null : null, listings: null,
      };
    });
  }
  const d = await getJSON(`${base(n.realm)}/stash/current/item/overview?${q}`, { ttl: TTL, headers: ua(config) });
  const core = d.core || {};
  return (d.lines || []).map((l) => {
    const spark = l.sparkLine || l.sparkline || l.lowConfidenceSparkLine;
    const extra = [l.variant, l.mapTier ? 'T' + l.mapTier : null, l.gemLevel ? 'Lv' + l.gemLevel : null, l.links ? l.links + 'L' : null].filter(Boolean).join(' · ');
    // PoE 1 lines carry chaosValue/divineValue; PoE 2 lines carry primaryValue plus the response's core rates.
    const prices = l.primaryValue != null ? pricesFrom(l.primaryValue, core)
      : { chaos: l.chaosValue ?? undefined, divine: l.divineValue ?? undefined, exalted: l.exaltedValue ?? undefined };
    return {
      id: l.detailsId || String(l.id), name: l.name + (extra ? ` (${extra})` : ''), icon: icon(l.icon), category: type,
      prices, chaos: prices.chaos ?? null, divine: prices.divine ?? null,
      change: pct(spark), spark: spark?.data || [], volume: null, listings: l.listingCount ?? null,
    };
  });
}

// Uniques of one stash category with the fields the gear suggestions need.
// PoE 1 lines have itemType ("Body Armour", "Ring"); PoE 2 lines have category ("Gloves", "[CrestShield|Crest Shield]").
async function uniques(config, gameId, league, type) {
  const n = ninjaOf(config, gameId);
  const d = await getJSON(`${base(n.realm)}/stash/current/item/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`, { ttl: TTL, headers: ua(config) });
  if (!Array.isArray(d.lines)) throw new Error('poe.ninja đổi cấu trúc (không có lines)');
  const core = d.core || {};
  const text = (m) => String(m?.text ?? m ?? '').replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1');
  return d.lines.map((l) => ({
    name: l.name, base: l.baseType || '', type: [l.itemType, l.category].filter(Boolean).join(' '), level: l.levelRequired || 0, corrupted: !!l.corrupted, links: l.links || 0,
    listings: l.listingCount ?? null, change: pct(l.sparkLine || l.sparkline || l.lowConfidenceSparkLine),
    prices: l.primaryValue != null ? pricesFrom(l.primaryValue, core) : { chaos: l.chaosValue ?? undefined, divine: l.divineValue ?? undefined },
    mods: [...(l.implicitModifiers || []), ...(l.mutatedModifiers || []), ...(l.explicitModifiers || [])].map(text).filter(Boolean),
  }));
}

async function trend(config, gameId = 'poe') {
  const n = ninjaOf(config, gameId);
  const { current, all } = await leagues(config, gameId);
  const league = current?.id || current?.name;
  const rows = [], errors = [], seen = new Set();
  for (const c of n.categories) {
    try {
      // Exchange responses repeat reference currencies (Chaos/Divine/Exalted) in every category: keep the first one only.
      for (const r of await category(config, gameId, league, c)) {
        if (seen.has(r.id)) continue;
        seen.add(r.id); rows.push(r);
      }
    } catch (e) { errors.push(`${c}: ${e.message}`); }
  }
  return { league: current, leagues: all, rows, errors, categories: n.categories, units: n.units, minValue: n.minValue, realm: n.realm };
}

module.exports = { leagues, category, uniques, trend };
