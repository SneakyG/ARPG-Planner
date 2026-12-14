#!/usr/bin/env node
// Writes docs/data/live.json with the current Twitch live streams for each game.
// Run inside the deploy job: the file goes into the published site but is NOT committed to git
// (it is listed in .gitignore), so no copy of Twitch data is kept beyond the next refresh.
const fs = require('fs');
const path = require('path');
const twitch = require('../lib/twitch');
const { loadConfig } = require('../lib/config');
const { GAMES: REGISTRY } = require('../lib/games');

const OUT = path.join(__dirname, '..', 'docs', 'data', 'live.json');
// Twitch category names per game come from lib/games.js (poe → "Path of Exile", poe2 → "Path of Exile 2"…).
// Each game is looked up separately and stored under its own key, so streams never mix between games.
const GAMES = Object.fromEntries(Object.values(REGISTRY).map((g) => [g.id, g.twitch]));

async function main() {
  const config = loadConfig();
  const id = process.env.TWITCH_CLIENT_ID || config.twitch?.clientId;
  const secret = process.env.TWITCH_CLIENT_SECRET || config.twitch?.clientSecret;
  const languages = config.twitch?.languages ?? ['en'];
  const out = { updatedAt: new Date().toISOString(), source: 'twitch', languages, games: {} };
  if (!id || !secret) {
    out.error = 'Chưa có Twitch Client ID/Secret (secrets TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET).';
  } else {
    try {
      const tok = await twitch.token(id, secret);
      for (const [g, names] of Object.entries({ ...GAMES, ...(config.twitch?.categories || {}) })) {
        try { out.games[g] = await twitch.liveFor(names, id, tok, 24, languages); }
        catch (e) { out.games[g] = { game: null, streams: [], error: e.message }; }
      }
    } catch (e) { out.error = e.message; }
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log(out.error ? `Live: ${out.error}` : `Live: ${Object.entries(out.games).map(([g, v]) => `${g} ${v.streams.length} stream`).join(', ')}`);
}

main().catch((e) => { console.error(e); process.exit(0); });
