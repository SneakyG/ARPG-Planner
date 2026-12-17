#!/usr/bin/env node
// Checks docs/data/handbook/<game>.json before you upload it, and lists every version note to review
// when a new league or patch arrives.
//   node scripts/check-handbook.js            (all handbooks)
//   node scripts/check-handbook.js poe2       (one game)
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'docs', 'data', 'handbook');
const TYPES = {
  p: ['text'], heading: ['text'], list: ['items'], table: ['columns', 'rows'], callout: ['text'],
  'patch-note': ['version', 'text'], steps: ['steps'], checklist: ['id', 'items'], streamers: ['items'], accordion: ['title', 'blocks'],
};

function check(file) {
  const errors = [];
  const notes = [];
  let data;
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return { errors: [`JSON không hợp lệ: ${e.message}`], notes }; }
  const m = data.meta || {};
  for (const k of ['version', 'leagueName', 'lastUpdated', 'title']) if (!m[k]) errors.push(`meta.${k} đang trống`);
  if (m.lastUpdated && !/^\d{4}-\d{2}-\d{2}$/.test(m.lastUpdated)) errors.push('meta.lastUpdated phải có dạng YYYY-MM-DD');
  const ids = new Set();
  const lists = new Set();
  (data.sections || []).forEach((s, si) => {
    const where = `sections[${si}] (${s.id || '?'})`;
    if (!s.id || !/^[a-z0-9-]+$/.test(s.id)) errors.push(`${where}: id phải là chữ thường/số/gạch ngang`);
    if (ids.has(s.id)) errors.push(`${where}: id "${s.id}" bị trùng`);
    ids.add(s.id);
    if (!s.title) errors.push(`${where}: thiếu title`);
    const walk = (blocks, at) => (blocks || []).forEach((b, bi) => {
      const w = `${at}.blocks[${bi}]`;
      const need = TYPES[b.type];
      if (!need) { errors.push(`${w}: type "${b.type}" không có (dùng: ${Object.keys(TYPES).join(', ')})`); return; }
      for (const k of need) if (b[k] == null || b[k] === '' || (Array.isArray(b[k]) && !b[k].length && k !== 'blocks')) errors.push(`${w} (${b.type}): thiếu ${k}`);
      if (b.type === 'patch-note') notes.push({ section: s.id, version: b.version, text: b.text });
      if (b.type === 'checklist') {
        if (lists.has(b.id)) errors.push(`${w}: checklist id "${b.id}" bị trùng`);
        lists.add(b.id);
        const items = new Set();
        (b.items || []).forEach((i, ii) => { if (!i.id || !i.text) errors.push(`${w}.items[${ii}]: cần id và text`); if (items.has(i.id)) errors.push(`${w}: item id "${i.id}" bị trùng`); items.add(i.id); });
      }
      if (b.type === 'table') (b.rows || []).forEach((r, ri) => { if (!Array.isArray(r) || r.length !== b.columns.length) errors.push(`${w}.rows[${ri}]: số ô khác số cột`); });
      if (b.type === 'accordion') walk(b.blocks, w);
    });
    walk(s.blocks, where);
  });
  if (m.mapperStart && !ids.has(m.mapperStart)) errors.push(`meta.mapperStart "${m.mapperStart}" không trùng id phần nào`);
  return { errors, notes, meta: m, sections: data.sections || [] };
}

const only = process.argv[2];
const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.json') && (!only || f === only + '.json')) : [];
if (!files.length) { console.error(`Không thấy file cẩm nang${only ? ' cho ' + only : ''} trong ${DIR}`); process.exit(1); }
let bad = 0;
for (const f of files) {
  const r = check(path.join(DIR, f));
  console.log(`\n${f}: bản ${r.meta?.version || '?'} · ${r.meta?.leagueName || '?'} · cập nhật ${r.meta?.lastUpdated || '?'}`);
  const pending = (r.sections || []).filter((s) => s.status === 'pending' || !(s.blocks || []).length).map((s) => s.id);
  if (pending.length) console.log(`  Phần chưa có nội dung: ${pending.join(', ')}`);
  console.log(`  Lưu ý phiên bản (patch-note): ${r.notes.length}`);
  for (const n of r.notes) console.log(`   - [${n.section}] bản ${n.version}: ${String(n.text).slice(0, 90)}`);
  if (r.errors.length) { bad++; console.log('  LỖI:'); r.errors.forEach((e) => console.log('   ✗ ' + e)); } else console.log('  ✓ Hợp lệ');
}
process.exit(bad ? 1 : 0);
