// One place for everything that differs between games.
// Storage keys (file names, URL hash) stay `poe` / `poe2` / `tli`; the aliases poe1 / torchlight also work in the URL.
// To add a game: add an entry here, a matching entry in docs/app.js (GAMES), and docs/data/seed/<id>.json.

// URLs that clearly belong to one game or the other (used to keep research pages from mixing games).
const POE2_URL = /(poe-?2|path-?of-?exile-?2|pathofexile2|poe2db|poe2wiki|\/poe2\/|\/poe-2\/)/i;
const POE1_URL = /(maxroll\.gg\/poe\/|mobalytics\.gg\/poe\/|poedb\.tw|(?<!2)poewiki\.net|poe-vault\.com|poe\.ninja\/poe1|poeplanner\.com|pathofexile\.com\/forum)/i;

const GAMES = {
  poe: {
    id: 'poe',
    aliases: ['poe1'],
    name: 'Path of Exile',
    short: 'PoE 1',
    currency: 'Divine Orb',
    // poe.ninja economy API (no AI needed for prices or the league name).
    ninja: {
      realm: 'poe1',
      exchange: ['Currency', 'Fragment', 'Runegraft', 'AllflameEmber', 'Tattoo', 'Omen', 'DjinnCoin', 'Ducat', 'EnshroudingCrystal', 'DivinationCard', 'Artifact', 'Oil', 'DeliriumOrb', 'Scarab', 'Astrolabe', 'Thread', 'Fossil', 'Resonator', 'Essence'],
      categories: ['Currency', 'Fragment', 'Scarab', 'Essence', 'DivinationCard', 'Omen', 'Fossil', 'Oil', 'DeliriumOrb', 'Invitation', 'Beast'],
      units: ['chaos', 'divine'], // shown in the Item Trend table; the first one is used for thresholds and sorting
      minValue: 5,                // "rising" list ignores items cheaper than this (in units[0])
    },
    // A valid season patch for this game, and patches that mean the AI drifted to another game.
    patchOk: (p) => /^3\.\d+/.test(p),
    patchWrong: (p) => /^[0-2]\.\d/.test(p),
    otherGameUrl: (u) => POE2_URL.test(u),
    about: /path of exile|\bpoe\b/i, // a research page must match this
    identity: 'QUAN TRỌNG: Game là Path of Exile 1 (patch dạng 3.xx, league như "Curse of the Allflame", "Covens of Umbra"). TUYỆT ĐỐI bỏ qua mọi thông tin về Path of Exile 2 (PoE2, patch 0.x hoặc 1.x, class/ascendancy chỉ có ở PoE2 như Monk, Mercenary, Huntress, Invoker, Duelist mới...).',
    queries: {
      season: (league) => [`Path of Exile 1 ${league || ''} league 3. patch notes mechanics -"Path of Exile 2"`, `"Path of Exile" ${league || 'current'} league start date end date -poe2`],
      trend: (label, short) => [`Path of Exile ${short} meta builds most played ladder`, `Path of Exile ${short} endgame build tier list popular`],
      builds: (label) => [`${label} league starter tier list -"Path of Exile 2"`, `${label} best starter builds budget -poe2`],
      farm: (label, short) => [`${label} league start farming strategy -poe2`, `${label} best currency farming strategy atlas endgame -poe2`, `site:mobalytics.gg/poe ${short} farming strategy`, `site:poe-vault.com farming strategy ${short}`],
      target: (label, short) => [`PoE ${short} SSF target farm uniques boss drops -poe2`, `PoE ${short} divination card farming maps -poe2`, `${label} pinnacle boss unique drops -poe2`],
      trade: (label, short) => [`PoE ${short} trade guide price check buy gear budget -poe2`, 'Path of Exile Faustus instant buyout trade site filter guide -poe2', `${label} best gear to buy league start budget -poe2`],
      craft: (label, short) => [`${label} crafting guide step by step -"Path of Exile 2"`, `PoE ${short} cheap craft essence eldritch boots gloves -poe2`, `PoE ${short} endgame crafting weapon body armour recombinator -poe2`],
    },
    farm: { content: 'tier map', setup: 'Atlas Passive/Scarab', spots: 'tên map/khu vực cụ thể (vd Strand, City Square, Lost Charts zone...)', tree: 'ATLAS PASSIVE (cách cộng điểm atlas)', treeHint: 'poeplanner.com, pathofexile.com atlas tree…' },
    trusted: ['pathofexile.com', 'poewiki.net', 'poedb.tw', 'poe.ninja', 'maxroll.gg', 'mobalytics.gg', 'poe-vault.com', 'pobb.in', 'poeplanner.com', 'youtube.com', 'youtu.be', 'reddit.com'],
    wikiSearch: (q) => `https://www.poewiki.net/index.php?search=${encodeURIComponent(q)}`,
    treeSearch: (strategy, season) => `Path of Exile ${strategy} atlas tree ${season}`,
    twitch: ['Path of Exile'],
  },

  poe2: {
    id: 'poe2',
    aliases: [],
    name: 'Path of Exile 2',
    short: 'PoE 2',
    currency: 'Divine Orb / Exalted Orb',
    ninja: {
      realm: 'poe2',
      exchange: ['Currency', 'Fragments', 'Abyss', 'UncutGems', 'LineageSupportGems', 'Essences', 'SoulCores', 'Idols', 'Runes', 'Ritual', 'Expedition', 'Delirium', 'Breach', 'Verisium', 'Forgemarks'],
      categories: ['Currency', 'Fragments', 'Abyss', 'Essences', 'SoulCores', 'Runes', 'Ritual', 'Expedition', 'Delirium', 'Breach', 'Verisium', 'Forgemarks', 'UncutGems', 'UniqueTablets', 'PrecursorTablets'],
      units: ['exalted', 'divine'],
      minValue: 2,
    },
    // PoE 2 versions: 0.x during Early Access, 1.x from the full release (11/12/2026).
    patchOk: (p) => /^[0-2]\.\d/.test(p),
    patchWrong: (p) => /^3\.\d/.test(p),
    otherGameUrl: (u) => POE1_URL.test(u) && !POE2_URL.test(u),
    about: /path of exile|\bpoe ?2?\b/i,
    identity: 'QUAN TRỌNG: Game là Path of Exile 2 (PoE2; Early Access 0.x, bản chính thức 1.x từ 11/12/2026, league hiện hành ví dụ "Conquerors of Wraeclast"). TUYỆT ĐỐI bỏ qua thông tin về Path of Exile 1 (patch 3.xx, Scarab, Atlas cũ của PoE1, ascendancy của PoE1 như Juggernaut, Chieftain, Occultist...).',
    queries: {
      season: (league) => [`"Path of Exile 2" ${league || ''} patch notes new mechanics`, `"Path of Exile 2" ${league || 'current league'} start date end date`],
      trend: (label, short) => [`Path of Exile 2 ${short} most played builds ladder meta`, `Path of Exile 2 ${short} endgame build tier list`],
      builds: (label) => [`${label} league starter build tier list`, `${label} best starter builds ascendancy`],
      farm: (label, short) => [`${label} farming strategy atlas tree tablets`, `${label} best currency farming endgame divine`, `site:mobalytics.gg/poe-2 atlas tree farming`, `site:maxroll.gg/poe2 farming`],
      target: (label, short) => [`PoE 2 ${short} pinnacle boss unique drops keys`, `PoE 2 ${short} target farm uniques SSF`, `${label} boss loot table`],
      trade: (label, short) => [`PoE 2 ${short} trading guide price check Merchant Tab`, `PoE 2 ${short} budget gear upgrade what to buy`, `${label} unique items worth buying price`],
      craft: (label, short) => [`${label} crafting guide step by step`, `PoE 2 ${short} craft essence omen weapon armour recipe`, `PoE 2 ${short} endgame crafting desecration fracturing`],
    },
    farm: { content: 'Waystone tier', setup: 'Atlas Passive/Tablet', spots: 'nội dung/khu vực cụ thể của PoE2 (vd Precursor Tower, Breach, Grand Expedition, Ritual Altar, Abyss)', tree: 'ATLAS PASSIVE (cách cộng điểm atlas PoE2)', treeHint: 'mobalytics.gg/poe-2/atlas-trees, maxroll.gg/poe2…' },
    trusted: ['pathofexile2.com', 'pathofexile.com', 'poe2wiki.net', 'poe2db.tw', 'poe.ninja', 'maxroll.gg', 'mobalytics.gg', 'youtube.com', 'youtu.be', 'reddit.com'],
    wikiSearch: (q) => `https://www.poe2wiki.net/index.php?search=${encodeURIComponent(q)}`,
    treeSearch: (strategy, season) => `Path of Exile 2 ${strategy} atlas tree ${season}`,
    twitch: ['Path of Exile 2'],
  },

  tli: {
    id: 'tli',
    aliases: ['torchlight'],
    name: 'Torchlight: Infinite',
    short: 'TLI',
    currency: 'Flame Elementium (FE)',
    ninja: null, // no public price API: Item Trend is compiled by AI from web pages
    patchOk: () => true,
    patchWrong: () => false,
    otherGameUrl: () => false,
    about: /torchlight/i,
    identity: '',
    queries: {
      season: () => ['Torchlight Infinite new season start date', 'Torchlight Infinite current season hero trait new mechanics'],
      trend: (label) => [`${label} meta builds tier list endgame`, `${label} most popular heroes builds`],
      builds: (label) => [`${label} league starter tier list`, `${label} best starter builds budget`],
      farm: (label) => [`${label} farming guide Flame Elementium`, `${label} best farming strategy endgame profit`, 'site:maxroll.gg torchlight infinite farming'],
      target: (label) => [`${label} exclusive legendary gear drop source`, 'Torchlight Infinite Netherrealm exclusive legendary drop trial boss', `${label} how to get new legendary gear`],
      trade: (label) => [`${label} Trade House buying guide gear`, 'Torchlight Infinite Trade House price filter advanced search guide', `${label} budget legendary gear to buy`],
      craft: (label) => [`${label} gear crafting guide`, 'Torchlight Infinite Priceless gear crafting Ultimate Ember guide', 'Torchlight Infinite corrosion craft guide'],
      items: (label) => [`${label} most profitable items to farm price`, `${label} market prices flame elementium farm`],
    },
    farm: { content: 'Netherrealm tier', setup: 'Compass/Probe/Memory', spots: 'tên khu vực/Timemark cụ thể (vd Timemark 7-0, Plaza of Everest, Deep Space 8-4)', tree: 'SETUP (Compass/Probe/Memory/Talent)', treeHint: 'trang setup Compass/Probe/Memory' },
    trusted: ['torchlight.xd.com', 'tlidb.com', 'maxroll.gg', 'mobalytics.gg', 'tlifaq.pages.dev', 'youtube.com', 'youtu.be', 'reddit.com'],
    wikiSearch: (q) => `https://www.google.com/search?q=${encodeURIComponent('site:maxroll.gg/torchlight-infinite ' + q)}`,
    treeSearch: (strategy, season) => `Torchlight Infinite ${season} ${strategy} farming setup`,
    twitch: ['Torchlight: Infinite', 'Torchlight Infinite'],
    pacts: true,
  },
};

const IDS = Object.keys(GAMES);

// Accepts an id or an alias (poe1 → poe, torchlight → tli). Returns null for an unknown game.
function resolve(idOrAlias) {
  const k = String(idOrAlias || '').toLowerCase();
  if (GAMES[k]) return GAMES[k];
  return Object.values(GAMES).find((g) => g.aliases.includes(k)) || null;
}

function game(id) {
  const g = resolve(id);
  if (!g) throw new Error(`Game không hợp lệ: ${id} (dùng ${IDS.join(', ')})`);
  return g;
}

module.exports = { GAMES, IDS, resolve, game, POE1_URL, POE2_URL };
