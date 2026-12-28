#!/usr/bin/env node
// Refresh the site's data. Used by GitHub Actions, and can be run locally.
//   node scripts/update.js                    -> every game, everything
//   node scripts/update.js --scope prices     -> poe.ninja prices only (PoE 1 + PoE 2, fast, no AI)
//   node scripts/update.js --scope meta       -> season, builds, farm, TLI items/pacts, guides
//   node scripts/update.js --scope craft      -> crafting, buying and target-farm guides only
//   node scripts/update.js --game poe2        -> one game only (poe | poe1 | poe2 | tli | torchlight | all)
// Each game writes only its own files (docs/data/<game>-*.json) and its own status lines in meta.json.
const fs = require('fs');
const path = require('path');
const { loadConfig, ROOT } = require('../lib/config');
const { hasAI } = require('../lib/ai');
const { IDS, game: gameOf } = require('../lib/games');
const tasks = require('../lib/tasks');

const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const scope = (arg('scope', process.env.SCOPE || 'all') || 'all').toLowerCase();
const gameArg = (arg('game', process.env.GAME || 'all') || 'all').toLowerCase();
const games = gameArg === 'all' ? IDS : gameArg.split(',').map((g) => gameOf(g.trim()).id);
const config = loadConfig();
const DATA = process.env.ARPG_DATA_DIR || path.join(ROOT, 'docs', 'data');
const META = path.join(DATA, 'meta.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const aiPause = () => sleep(+(config.ai?.pauseMs ?? 4000)); // stay under free-tier requests/minute

// Steps for one game, from what the game supports (see lib/games.js).
function planFor(id) {
  const g = gameOf(id);
  const steps = [];
  if ((scope === 'all' || scope === 'prices') && g.ninja) steps.push('items');
  if (scope === 'all' || scope === 'meta') {
    steps.push('season', 'builds', 'trend', 'farm');
    if (!g.ninja) steps.push('items');
    if (g.pacts) steps.push('pacts');
    steps.push('craft', 'trade', 'target', 'guides');
  }
  if (scope === 'craft') steps.push('craft', 'trade', 'target');
  if (g.ninja && scope !== 'live') steps.push('ninja'); // last: reads the builds and guides saved above
  return steps.map((k) => [id, k]);
}
// poe.ninja games get their league name and prices without AI.
const usesAI = (id, kind) => !((gameOf(id).ninja && (kind === 'items' || kind === 'season')) || kind === 'pacts' || kind === 'ninja');

async function main() {
  fs.mkdirSync(DATA, { recursive: true });
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(META, 'utf8')); } catch {}
  meta.repo = process.env.GITHUB_REPOSITORY || meta.repo || '';
  meta.ai = hasAI(config) ? (config.ai.provider === 'openai' ? 'openai-compatible' : 'gemini') : 'none';
  meta.status = meta.status || {};
  meta.games = meta.games || {};
  meta.guidesTopN = config.guidesTopN || 5;
  meta.guidesTrendN = config.guidesTrendN ?? 3;
  meta.aiModels = config.ai?.gemini?.models || []; // model list for the page's "Tạo guide riêng" form

  for (const g of games) {
    const fixed = [...tasks.cleanupWrongGame(g), ...tasks.repairSeasons(g)];
    if (fixed.length) {
      console.log(`Dọn dữ liệu ${g}: ${fixed.join(', ')}`);
      meta.status[`${g}:cleanup`] = { ok: true, at: new Date().toISOString(), info: fixed.join(', ') };
    }
  }

  const plan = games.flatMap(planFor);
  console.log(`Game: ${games.join(', ')} · Phạm vi: ${scope} · AI: ${meta.ai} · ${plan.length} bước`);
  for (const [g, kind] of plan) {
    const key = `${g}:${kind}`;
    const t0 = Date.now();
    if (usesAI(g, kind) && !hasAI(config)) {
      meta.status[key] = { ok: false, at: new Date().toISOString(), error: 'Bỏ qua: chưa có AI key (thêm secret GEMINI_API_KEY).' };
      console.log(`- ${key}: bỏ qua (chưa có AI key)`);
      continue;
    }
    try {
      let info = '';
      if (kind === 'guides') {
        const r = await tasks.refreshTopGuides(config, g, config.guidesTopN || 5, config.guidesMaxAgeDays || 7, aiPause);
        info = `tạo ${r.done.length}, lỗi ${r.failed.length}`;
        if (r.failed.length) info += ` (${r.failed.join('; ')})`;
      } else {
        const r = await tasks.refresh[kind](config, g);
        info = kind === 'builds' || kind === 'trend' ? `${r.builds.length} build` : kind === 'items' ? `${(r.rows || r.items || []).length} món` : ['craft', 'trade', 'target'].includes(kind) ? `${r.added} mục mới, tổng ${r.recipes.length}` : kind === 'ninja' ? `${Object.keys(r.index).length} Unique, ${Object.values(r.builds).filter((b) => b.items.length).length}/${Object.keys(r.builds).length} build có gợi ý` : kind === 'pacts' ? `${r.items.length} Pactspirit` : kind === 'season' ? [r.patch, r.name].filter(Boolean).join(' ') : '';
        if (r.errors?.length) info += ` · lỗi: ${r.errors.join('; ')}`;
      }
      meta.status[key] = { ok: true, at: new Date().toISOString(), info, ms: Date.now() - t0 };
      console.log(`✓ ${key} ${info}`);
    } catch (e) {
      meta.status[key] = { ok: false, at: new Date().toISOString(), error: e.message };
      console.log(`✗ ${key}: ${e.message}`);
    }
    if (usesAI(g, kind)) await aiPause();
  }
  // Per-game "last run" so the site can tell, for the selected game only, how fresh its data is.
  for (const g of games) meta.games[g] = { ...(meta.games[g] || {}), [scope === 'prices' ? 'pricesAt' : scope === 'craft' ? 'craftAt' : 'updatedAt']: new Date().toISOString() };
  meta.updatedAt = new Date().toISOString();
  fs.writeFileSync(META, JSON.stringify(meta, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
