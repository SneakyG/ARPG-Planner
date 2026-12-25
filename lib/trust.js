// Which websites count as trustworthy for links shown to players.
// Community wikis/databases, the official sites and well-known guide sites are trusted (per game, see lib/games.js).
// Shops selling currency/boosting are blocked: their "guides" exist to sell things.
const { resolve } = require('./games');

const DEFAULT_BLOCKED = ['mmoexp.com', 'mmogah.com', 'u4gm.com', 'aoeah.com', 'pvpbank.com', 'timesaver.gg', 'playerauctions.com', 'poecurrency.com', 'akrpg.com', 'expcarry.com', 'iggm.com', 'boostmatch.gg', 'eldorado.gg', 'g2g.com', 'igvault.com', 'mmojugg.com', 'lootbar.gg', 'mmopixel.com', 'vhpg.com', 'xboosty.com', 'cfnboost.com', 'mmowow.com', 'z2u.com'];

function domainOf(u) {
  try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; }
}
const match = (host, list) => list.some((d) => host === d || host.endsWith('.' + d));

function trustedList(config, game) { return config.trust?.[game] || resolve(game)?.trusted || []; }
function blockedList(config) { return config.trust?.blocked || DEFAULT_BLOCKED; }
function isTrusted(config, game, u) { return match(domainOf(u), trustedList(config, game)); }
function isBlocked(config, u) { return match(domainOf(u), blockedList(config)); }

// A lookup link that always works: the game's wiki search (Maxroll via Google site search for TLI).
function lookupUrl(game, name) {
  const g = resolve(game);
  return g ? g.wikiSearch(name) : `https://www.google.com/search?q=${encodeURIComponent(name)}`;
}

// When no tree link was found: a YouTube search for that strategy's atlas tree / setup (always works, shows thumbnails).
function treeSearchUrl(game, strategy, season) {
  const g = resolve(game);
  const q = g ? g.treeSearch(strategy, season) : `${strategy} ${season}`;
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
}

module.exports = { domainOf, isTrusted, isBlocked, lookupUrl, treeSearchUrl, DEFAULT_BLOCKED };
