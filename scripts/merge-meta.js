#!/usr/bin/env node
// Git merge driver for docs/data/meta.json: two update runs can finish at the same time, each with its own status
// lines. Keep every line from both sides, the newer one when both changed it.
//   node scripts/merge-meta.js <base> <current> <other>   -> writes the result into <current>
const fs = require('fs');

function mergeMeta(a, b) {
  const newer = String(b.updatedAt || '') > String(a.updatedAt || '') ? b : a;
  const out = { ...a, ...b, ...newer, status: { ...a.status }, games: { ...a.games } };
  for (const [k, v] of Object.entries(b.status || {})) if (!out.status[k] || String(v.at || '') > String(out.status[k].at || '')) out.status[k] = v;
  for (const [g, v] of Object.entries(b.games || {})) {
    out.games[g] = { ...(out.games[g] || {}) };
    for (const [k, t] of Object.entries(v)) if (String(t) > String(out.games[g][k] || '')) out.games[g][k] = t;
  }
  return out;
}

if (require.main === module) {
  const [, , , current, other] = process.argv;
  const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(current, JSON.stringify(mergeMeta(read(current), read(other)), null, 2));
}
module.exports = { mergeMeta };
