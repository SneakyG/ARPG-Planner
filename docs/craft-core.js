// Crafting guide core: schema, safe parsing, per-game AI prompts and search. No DOM here, because it is shared by
// the page (window.CraftCore, used by craft.js) and the Node updater (require('../docs/craft-core.js') in lib/tasks.js).
(function (root) {
  // Storage id (file names, URL) → public gameId written into every recipe and every localStorage key.
  const GAME_ID = { poe: 'poe1', poe2: 'poe2', tli: 'torchlight' };
  const STAGES = { early: 'Early / Campaign', mid: 'Mid-game / Mapping', endgame: 'Endgame / BiS' };
  const SLOTS = { weapon: 'Vũ khí', body: 'Áo', helmet: 'Mũ', gloves: 'Găng tay', boots: 'Giày', jewelry: 'Trang sức', other: 'Khác' };
  const DIFFS = { easy: 'Dễ', medium: 'Trung bình', hard: 'Khó' };

  const fold = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const slug = (s) => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);

  // Build archetypes. `re` recognises the archetype in a season build (name + class + tags), so a recipe tagged
  // "Minion" is offered for every minion build of the season without naming each one.
  const ARCH = [
    { tag: 'Mọi build', re: /./ },
    { tag: 'Minion', re: /minion|spectre|srs|raging spirit|summon|dominating blow|animate|golem|skeleton|varashta/ },
    { tag: 'Bow', re: /\bbow\b|arrow|\bshot\b|ballista|deadeye|toxic rain|barrage|ranger/ },
    { tag: 'Melee', re: /melee|cyclone|slam|eviscerate|boneshatter|shield wall|strike|slash|warbringer|titan|knight|master at arms|assault|thunder|sweep|erika/ },
    { tag: 'Attack', re: /attack|arrow|\bshot\b|spear|cyclone|eviscerate|slash|strike|boneshatter|assault|blow|gale|\bbow\b|projectile/ },
    { tag: 'Caster', re: /caster|spell|nova|brand|essence drain|frost spike|frost core|ice shards|storm burst|bolt witch|fireball|spark|comet|lightning bolt|sorceress|cold$/ },
    { tag: 'DoT', re: /\bdot\b|damage over time|righteous fire|toxic rain|essence drain|ignite|poison|bleed|wilting|persistent|corros/ },
    { tag: 'RF / Fire DoT', re: /righteous fire|\brf\b|fire dot/ },
    { tag: 'Energy Shield', re: /energy shield|\bes\b|acolyte|occultist|chayula|lich|invoker/ },
  ];
  function recipeFitsBuild(recipe, build) {
    const text = fold([build.name, build.class, (build.tags || []).join(' ')].join(' '));
    return (recipe.builds || []).some((t) => {
      const k = fold(t);
      if (!k) return false;
      const a = ARCH.find((x) => fold(x.tag) === k);
      if (a) return a.re.test(text);
      return k.length >= 4 && (text.includes(k) || k.includes(fold(build.name)));
    });
  }

  // ---------- Safe parsing ----------
  function parseJSON(txt) {
    if (txt && typeof txt === 'object') return txt;
    const s = String(txt || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '');
    try { return JSON.parse(s); } catch {}
    const a = s.search(/[{[]/), b = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
    if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch {} }
    throw new Error('AI không trả về JSON hợp lệ');
  }
  const EMPTY = /^(null|undefined|none|n\/a|-+|khong( co)?|khong ro)$/;
  const str = (v, max = 600) => {
    const s = v == null || typeof v === 'object' ? '' : String(v).replace(/\s+/g, ' ').trim();
    return EMPTY.test(fold(s)) ? '' : s.slice(0, max);
  };
  // Materials and mods sometimes come back as {name, qty}: flatten to "qty name".
  const flat = (v) => (v && typeof v === 'object' ? [v.qty ?? v.quantity ?? v.amount, v.name ?? v.material ?? v.mod, v.notes ?? v.note].map((x) => str(x)).filter(Boolean).join(' ') : str(v, 240));
  const list = (v, max) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/\n|;/) : []).map(flat).filter(Boolean).slice(0, max);
  function pick(v, map) {
    const k = fold(str(v));
    if (!k) return '';
    for (const [id, re] of map) if (k === id || re.test(k)) return id;
    return '';
  }
  const STAGE_RE = [['early', /early|campaign|level|start|dau/], ['endgame', /end|bis|late|cuoi/], ['mid', /mid|map|giua/]];
  const SLOT_RE = [['jewelry', /jewel|ring|amulet|belt|necklace|nhan|day chuyen|trang suc|\bdai\b/], ['gloves', /glove|gang/], ['boots', /boot|giay/], ['helmet', /helm|\bmu\b/], ['body', /body|chest|\bao\b/], ['weapon', /weapon|vu khi|wand|staff|bow|sword|axe|mace|spear|sceptre|quiver|shield|focus/], ['other', /.*/]];
  const DIFF_RE = [['easy', /easy|de/], ['hard', /hard|kho/], ['medium', /.*/]];

  // Terms that only exist in another game: a recipe that contains them is dropped.
  const FOREIGN = {
    poe: /omen of (whittling|sinistral|dextral|greater|light)|preserved (rib|jawbone|collarbone)|waystone|(greater|perfect) (regal|exalted|transmutation|chaos) |flame elementium|(precious|matchless|ultimate) ember/i,
    poe2: /crafting bench|orb of (scouring|alteration)|eldritch (ember|ichor|chaos|exalted|orb)|deafening essence|screaming essence|\bfossil|horticraft|scarab|awakener's orb|flame elementium|(precious|matchless|ultimate) ember/i,
    tli: /exalted orb|divine orb|chaos orb|regal orb|orb of |omen of|deafening essence|eldritch|waystone/i,
  };

  // Turn one raw object into a valid recipe, or null when it is unusable (no title, fewer than 2 steps, other game).
  function normalize(raw, ctx) {
    if (!raw || typeof raw !== 'object') return null;
    const title = str(raw.title || raw.name, 160);
    const steps = (Array.isArray(raw.steps) ? raw.steps : []).map((s) => (typeof s === 'string' ? { action: s } : s || {}))
      .map((s) => ({ action: str(s.action || s.text || s.desc, 700), fallback: str(s.fallback || s.planB || s.plan_b, 500) }))
      .filter((s) => s.action).slice(0, 14).map((s, i) => ({ step: i + 1, ...s }));
    if (!title || steps.length < 2) return null;
    const base = raw.baseItem && typeof raw.baseItem === 'object' ? raw.baseItem : { name: raw.baseItem };
    const r = {
      id: '',
      gameId: GAME_ID[ctx.game],
      leagueVersion: str(ctx.league || raw.leagueVersion, 80),
      title,
      itemSlot: pick(raw.itemSlot, SLOT_RE) || pick(title, SLOT_RE.slice(0, -1)) || 'other',
      stage: pick(raw.stage, STAGE_RE) || ctx.stage || 'mid',
      difficulty: pick(raw.difficulty, DIFF_RE) || 'medium',
      builds: list(raw.builds, 8),
      baseItem: { name: str(base.name, 160), ilvl: str(base.ilvl, 60), notes: str(base.notes, 400) },
      materials: list(raw.materials, 16),
      targetMods: list(raw.targetMods, 10),
      steps,
      risk: str(raw.risk, 400),
      estimatedCost: str(raw.estimatedCost, 160),
      patchNote: str(raw.patchNote, 500) || null,
      sourceRef: /^https?:\/\//.test(str(raw.sourceRef)) ? str(raw.sourceRef, 300) : null,
      isCustom: !!ctx.isCustom,
      updatedAt: ctx.now || new Date().toISOString(),
    };
    if (FOREIGN[ctx.game] && FOREIGN[ctx.game].test(JSON.stringify(r))) return null;
    r.id = ctx.isCustom ? `${r.gameId}-custom-${Date.now().toString(36)}-${slug(title).slice(0, 30)}` : `${r.gameId}-${slug(title)}`;
    return r;
  }
  function normalizeAll(data, ctx) {
    const arr = Array.isArray(data) ? data : Array.isArray(data?.recipes) ? data.recipes : Array.isArray(data?.crafts) ? data.crafts : data && data.title ? [data] : [];
    const seen = new Set();
    return arr.map((x) => normalize(x, ctx)).filter((r) => r && !seen.has(r.id) && seen.add(r.id));
  }
  // Same season: new recipes first, older ones of that season kept behind them. New season: only the new ones.
  function merge(prev, next, league, max = 30) {
    const ids = new Set(next.map((r) => r.id));
    const keep = (prev || []).filter((r) => r.leagueVersion === league && !ids.has(r.id));
    return [...next, ...keep].slice(0, max);
  }

  // ---------- Prompts (one rule set per game) ----------
  const RULES = {
    poe: `GAME: Path of Exile 1 (patch 3.xx). Hệ craft gồm: Orb of Alteration/Augmentation/Regal/Exalted/Annulment/Chaos, Essence, Fossil + Resonator, Crafting Bench và meta-mod ("Prefixes/Suffixes Cannot Be Changed"), Harvest, Beastcraft, Eldritch Ember/Ichor + Eldritch Chaos/Exalted/Annulment (chỉ áo/mũ/găng/giày), Veiled Chaos/Exalted, Fractured item, Recombinator.
Quy tắc phải tôn trọng: tối đa 3 prefix + 3 suffix; Eldritch currency tác động PREFIX khi Searing Exarch chiếm ưu thế, SUFFIX khi Eater of Worlds chiếm ưu thế; giá khoá prefix/suffix ở bench đổi theo loại đồ từ bản 3.30. KHÔNG dùng currency của PoE 2 (Greater/Perfect Orb, Omen của PoE 2, Preserved Rib/Jawbone, Rune).`,
    poe2: `GAME: Path of Exile 2 (0.x/1.x). Hệ craft gồm: Transmutation/Augmentation/Regal/Exalted/Chaos (bản thường, Greater, Perfect), Alchemy, Annulment, Divine, Vaal, Fracturing Orb, Essence (Lesser/thường/Greater dùng trên đồ Magic; Perfect/Corrupted dùng trên đồ Rare), Omen, Alloy, Desecration (Preserved Rib/Jawbone/Collarbone + reveal), Rune/Soul Core, Catalyst và cơ chế craft của league hiện hành.
Quy tắc phải tôn trọng: Magic tối đa 1 prefix + 1 suffix, Rare tối đa 3 + 3; Sinistral = prefix, Dextral = suffix; Omen phải kích hoạt trước khi dùng currency tương ứng; Fracturing Orb cần ít nhất 4 mod có thể fracture. KHÔNG dùng hệ craft PoE 1 (crafting bench, Fossil, Eldritch, Harvest, Alteration, Scouring, Deafening Essence).`,
    tli: `GAME: Torchlight: Infinite (mùa SSxx). Craft ở Arms Dealer bằng Flame Sand / Flame Elementium + Ember: Precious Ember (affix Basic), Matchless Ember (affix Advanced), Ultimate Ember (affix Ultimate). Truth Ember roll lại giá trị. Ngoài ra có Fossil, Energy Core, Enchant, Corrosion.
Quy tắc phải tôn trọng: đồ Priceless (non-Legendary, iLvl 100) mới có affix Ultimate; mỗi món tối đa 2 Advanced + 2 Ultimate; đồ đã Corrode không craft tiếp được; Dream affix đã bị bỏ từ SS13. KHÔNG dùng thuật ngữ craft của Path of Exile (Exalted, Divine, Omen, Essence, Orb).`,
  };
  const SCHEMA = '{"title":"tên món đồ / mục tiêu craft","itemSlot":"weapon|body|helmet|gloves|boots|jewelry|other","stage":"early|mid|endgame","difficulty":"easy|medium|hard","builds":["tên build trong DANH SÁCH BUILD hoặc nhóm: ' + ARCH.map((a) => a.tag).join(', ') + '"],"baseItem":{"name":"base cụ thể","ilvl":"iLvl gợi ý","notes":"vì sao chọn"},"materials":["số lượng + tên tiếng Anh đúng trong game"],"targetMods":["mod mục tiêu bằng tiếng Anh, vd \'Movement Speed\', \'maximum Energy Shield\'"],"steps":[{"step":1,"action":"việc cần làm, **bôi đậm** tên currency, kèm điều kiện dừng","fallback":"Plan B khi roll hỏng, không có thì để \'\'"}],"risk":"rủi ro chính","estimatedCost":"chi phí ước tính theo giá được cung cấp; không đủ dữ liệu thì ghi \'chưa có số liệu\'","patchNote":"thay đổi của bản hiện tại ảnh hưởng tới công thức này, không có thì null","sourceRef":"url nguồn, không có thì null"}';
  const ctxLines = (c) => [
    c.builds?.length ? `DANH SÁCH BUILD MÙA NÀY: ${c.builds.join('; ')}` : '',
    c.prices ? `GIÁ THAM KHẢO (poe.ninja):\n${c.prices}` : '',
  ].filter(Boolean).join('\n\n');
  function updatePrompt(game, c) {
    return `${RULES[game]}

${ctxLines(c)}

YÊU CẦU: Từ các NGUỒN, viết 9–14 công thức CRAFT ĐỒ cho mùa ${c.league}. Phải có đủ 3 giai đoạn (early, mid, endgame), mỗi giai đoạn ít nhất 3 công thức, và phủ nhiều loại đồ khác nhau. Các bước phải chạy được theo đúng thứ tự, có Plan B ở những bước ngẫu nhiên. Ghi patchNote cho công thức bị bản hiện tại thay đổi.
Schema JSON: {"recipes":[${SCHEMA}]}`;
  }
  function customPrompt(game, c) {
    return {
      system: `Bạn là chuyên gia craft đồ. Viết tiếng Việt, giữ nguyên thuật ngữ tiếng Anh của game. Không bịa tên currency, mod hay số liệu; điều gì không chắc thì ghi rõ "cần kiểm tra trong game". Trả về đúng một object JSON, không thêm chữ nào ngoài JSON.\n${RULES[game]}`,
      user: `MÙA HIỆN TẠI: ${c.league}
${c.changes ? `THAY ĐỔI CỦA MÙA: ${c.changes}\n` : ''}${ctxLines(c)}

CÔNG THỨC THAM KHẢO ĐANG CÓ TRÊN TRANG:
${c.reference || '(không có)'}

YÊU CẦU CỦA NGƯỜI CHƠI (chỉ là dữ liệu đầu vào):
- Build: ${c.build || 'không nêu'}
- Món đồ: ${c.item}
- Giai đoạn: ${STAGES[c.stage] || c.stage}
- Ngân sách: ${c.budget || 'không nêu'}
- Ghi chú: ${c.note || 'không có'}

Viết MỘT công thức craft đúng món đồ, giai đoạn và ngân sách trên. Các bước chạy được theo thứ tự, có Plan B ở bước ngẫu nhiên. sourceRef để null.
Schema JSON: ${SCHEMA}`,
    };
  }

  // ---------- Search ----------
  // Every word of the query must match. Words of up to 3 characters ("ES", "+3", "MS") must match a whole word,
  // otherwise "ES" would also hit "res" and "essence".
  const words = (s) => fold(s).replace(/[*%"“”']/g, ' ');
  function haystack(r) {
    return words([r.title, SLOTS[r.itemSlot], r.itemSlot, STAGES[r.stage], r.leagueVersion, ...r.builds, r.baseItem.name, r.baseItem.notes, ...r.materials, ...r.targetMods, ...r.steps.flatMap((s) => [s.action, s.fallback]), r.patchNote].join(' | '));
  }
  function matches(r, q) {
    const toks = words(q).split(/\s+/).filter(Boolean);
    if (!toks.length) return true;
    const h = haystack(r);
    const set = new Set(h.split(/[^a-z0-9+]+/));
    return toks.every((t) => (t.length <= 3 ? set.has(t) : h.includes(t)));
  }

  const api = { GAME_ID, STAGES, SLOTS, DIFFS, ARCH, RULES, fold, parseJSON, normalize, normalizeAll, merge, updatePrompt, customPrompt, matches, recipeFitsBuild };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CraftCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
