// Craft, buying and target-farm guide core (tab "Đồ & Craft"): schemas, safe parsing, per-game AI prompts and search. No DOM here, because it is shared by
// the page (window.CraftCore, used by craft.js) and the Node updater (require('../docs/craft-core.js') in lib/tasks.js).
(function (root) {
  // Storage id (file names, URL) → public gameId written into every recipe and every localStorage key.
  const GAME_ID = { poe: 'poe1', poe2: 'poe2', tli: 'torchlight' };
  const STAGES = { early: 'Early / Campaign', mid: 'Mid-game / Mapping', endgame: 'Endgame / BiS' };
  const SLOTS = { weapon: 'Vũ khí', body: 'Áo', helmet: 'Mũ', gloves: 'Găng tay', boots: 'Giày', jewelry: 'Trang sức', other: 'Khác' };
  // Buying guides: price band used by the budget filter. The label shows what the band means in each game's currency.
  const TIERS = { low: 'Rẻ', mid: 'Vừa', high: 'Cao' };
  const TIER_HINT = {
    poe: { low: 'dưới 50 chaos', mid: '50 chaos – 3 div', high: 'trên 3 div' },
    poe2: { low: 'dưới 20 ex', mid: '20 ex – 1 div', high: 'trên 1 div' },
    tli: { low: 'dưới 50 FE', mid: '50 – 500 FE', high: 'trên 500 FE' },
  };
  // Target farm: how realistic the drop is.
  const ODDS = { easy: 'Dễ', lucky: 'Hên xui', brutal: 'Cực khó' };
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

  // Trading systems of the other game, and real-money shops (never recommended).
  const FOREIGN_BUY = {
    poe: /trade2|\bange\b|waystone|exiled exchange 2/i,
    poe2: /faustus|awakened poe trade|kingsmarch/i,
    tli: /pathofexile|faustus|\bange\b|merchant'?s? tab|poe\.ninja/i,
  };
  const RMT = /\b(g2g|iggm|aoeah|funpay|mmoga|u4gm|eldorado\.gg|playerauctions|mmojugg|rpgstash|z2u)\b/i;
  const TIER_RE = [['low', /low|cheap|\bre\b|thap/], ['high', /high|expens|cao|dat/], ['mid', /mid|medium|vua|trung/]];

  // Same contract as normalize(), for a buying guide. Unusable = no title, no required mods or no place to buy.
  function normalizeBuy(raw, ctx) {
    if (!raw || typeof raw !== 'object') return null;
    const title = str(raw.title || raw.name, 160);
    const pairs = (v, a, b, max) => (Array.isArray(v) ? v : []).map((x) => (typeof x === 'string' ? { [a]: str(x, 160), [b]: '' } : { [a]: str(x?.[a], 200), [b]: str(x?.[b], 500) })).filter((x) => x[a]).slice(0, max);
    const channels = pairs(raw.channels, 'name', 'how', 6);
    const mustMods = list(raw.mustMods, 10);
    if (!title || !channels.length || !mustMods.length) return null;
    const b = raw.budget && typeof raw.budget === 'object' ? raw.budget : { text: raw.budget };
    const r = {
      id: '',
      gameId: GAME_ID[ctx.game],
      leagueVersion: str(ctx.league || raw.leagueVersion, 80),
      title,
      itemSlot: pick(raw.itemSlot, SLOT_RE) || pick(title, SLOT_RE.slice(0, -1)) || 'other',
      stage: pick(raw.stage, STAGE_RE) || ctx.stage || 'mid',
      builds: list(raw.builds, 8),
      budget: { tier: pick(b.tier || raw.budgetTier, TIER_RE) || 'mid', text: str(b.text || b.amount, 160) },
      channels,
      keywords: str(raw.keywords, 240),
      mustMods,
      niceMods: list(raw.niceMods, 10),
      minRolls: list(raw.minRolls, 8),
      avoid: list(raw.avoid, 8),
      pricing: list(raw.pricing, 8),
      timing: list(raw.timing, 6),
      scams: list(raw.scams, 6),
      alternatives: pairs(raw.alternatives, 'when', 'action', 6),
      patchNote: str(raw.patchNote, 500) || null,
      sourceRef: /^https?:\/\//.test(str(raw.sourceRef)) ? str(raw.sourceRef, 300) : null,
      isCustom: !!ctx.isCustom,
      updatedAt: ctx.now || new Date().toISOString(),
    };
    const all = JSON.stringify(r);
    if (FOREIGN[ctx.game]?.test(all) || FOREIGN_BUY[ctx.game]?.test(all) || RMT.test(all)) return null;
    r.id = ctx.isCustom ? `${r.gameId}-buy-custom-${Date.now().toString(36)}-${slug(title).slice(0, 30)}` : `${r.gameId}-buy-${slug(title)}`;
    return r;
  }

  const ODDS_RE = [['brutal', /brutal|very|extreme|cuc|rat hiem/], ['easy', /easy|common|\bde\b|cao/], ['lucky', /.*/]];
  // Same contract, for a target-farm guide. Unusable = no title, no drop source or no way to get there.
  function normalizeTarget(raw, ctx) {
    if (!raw || typeof raw !== 'object') return null;
    const title = str(raw.title || raw.name, 160);
    const pairs = (v, a, b, max) => (Array.isArray(v) ? v : []).map((x) => (typeof x === 'string' ? { [a]: str(x, 200), [b]: '' } : { [a]: str(x?.[a], 200), [b]: str(x?.[b], 600) })).filter((x) => x[a]).slice(0, max);
    const drops = pairs(raw.drops, 'name', 'how', 6);
    const requirements = list(raw.requirements, 8);
    if (!title || !drops.length || !requirements.length) return null;
    const r = {
      id: '',
      gameId: GAME_ID[ctx.game],
      leagueVersion: str(ctx.league || raw.leagueVersion, 80),
      title,
      targets: list(raw.targets, 10),
      itemSlot: pick(raw.itemSlot, SLOT_RE) || pick(title, SLOT_RE.slice(0, -1)) || 'other',
      stage: pick(raw.stage, STAGE_RE) || ctx.stage || 'mid',
      odds: pick(raw.odds, ODDS_RE) || 'lucky',
      oddsNote: str(raw.oddsNote, 200),
      builds: list(raw.builds, 8),
      drops,
      requirements,
      tips: list(raw.tips, 8),
      timing: list(raw.timing, 5),
      fallbacks: pairs(raw.fallbacks || raw.alternatives, 'when', 'action', 6),
      patchNote: str(raw.patchNote, 500) || null,
      sourceRef: /^https?:\/\//.test(str(raw.sourceRef)) ? str(raw.sourceRef, 300) : null,
      isCustom: !!ctx.isCustom,
      updatedAt: ctx.now || new Date().toISOString(),
    };
    const all = JSON.stringify(r);
    if (FOREIGN[ctx.game]?.test(all) || RMT.test(all)) return null;
    r.id = ctx.isCustom ? `${r.gameId}-target-custom-${Date.now().toString(36)}-${slug(title).slice(0, 30)}` : `${r.gameId}-target-${slug(title)}`;
    return r;
  }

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
  const NORMALIZE = { craft: normalize, trade: normalizeBuy, target: normalizeTarget };
  function normalizeAll(data, ctx) {
    const arr = Array.isArray(data) ? data : Array.isArray(data?.recipes) ? data.recipes : Array.isArray(data?.guides) ? data.guides : data && data.title ? [data] : [];
    const seen = new Set();
    return arr.map((x) => (NORMALIZE[ctx.kind] || normalize)(x, ctx)).filter((r) => r && !seen.has(r.id) && seen.add(r.id));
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

  // ---------- Buying guide prompts ----------
  const BUY_RULES = {
    poe: `GAME: Path of Exile 1 (patch 3.xx). Kênh mua: trade site pathofexile.com/trade (lọc "Instant Buyout" để mua từ Merchant's Tab của Faustus kể cả khi người bán offline, trả thêm phí Gold), whisper người bán, Currency Exchange của Faustus cho đồ xếp chồng (currency, essence, fossil, map, divination card), Live Search, NPC/gamble lúc leveling, TFT Discord cho dịch vụ craft. Công cụ giá: poe.ninja.
Giá tính bằng Chaos Orb và Divine Orb. Trên trade site có nhóm And / Count / Weighted Sum và mod Pseudo (vd "+#% total Elemental Resistance"). KHÔNG dùng hệ của PoE 2 (trade2, Ange, Waystone).`,
    poe2: `GAME: Path of Exile 2 (0.x/1.x). Kênh mua: trade site pathofexile.com/trade2 hoặc Market trong game (phím /), nút Secure Item cho hàng Instant Buyout trong Merchant's Tab của Ange (người bán offline vẫn mua được, trả thêm phí Gold), whisper cho hàng In Person, Currency Exchange cho đồ xếp chồng, NPC vendor/gamble lúc leveling, TFT Discord cho dịch vụ. Công cụ giá: poe.ninja, price check trong game.
Giá tính bằng Exalted Orb và Divine Orb. KHÔNG dùng hệ của PoE 1 (Faustus, Crafting Bench, Eldritch, Fossil).`,
    tli: `GAME: Torchlight: Infinite (mùa SSxx). Kênh mua: Trade House trong game (Basic Search cho nguyên liệu, Advanced Search cho đồ, có Price Filter và nút Check Price), Pactspirit và nguyên liệu cũng mua ở đây; NPC lúc leveling. Mua xong nhận đồ ở mục History, thuế trừ khi nhận.
Giá tính bằng Flame Elementium (FE). Giá Legendary hiển thị khác nhau giữa bản đã Corrode và chưa Corrode. KHÔNG dùng trade site hay currency của Path of Exile.`,
  };
  const BUY_SCHEMA = '{"title":"mục tiêu mua","itemSlot":"weapon|body|helmet|gloves|boots|jewelry|other","stage":"early|mid|endgame","builds":["tên build trong DANH SÁCH BUILD hoặc nhóm: ' + ARCH.map((a) => a.tag).join(', ') + '"],"budget":{"tier":"low|mid|high","text":"khoảng giá theo dữ liệu được cung cấp; không đủ dữ liệu thì nêu cách tự ước lượng, KHÔNG bịa số"},"channels":[{"name":"nơi mua","how":"cách dùng cho món này"}],"keywords":"từ khoá tiếng Anh để gõ vào ô tìm mod/base, ngăn cách bằng dấu phẩy","mustMods":["mod bắt buộc bằng tiếng Anh"],"niceMods":["mod ưu tiên"],"minRolls":["roll tối thiểu từng mod"],"avoid":["affix dead hoặc bẫy giá"],"pricing":["cách định giá, săn deal cho đúng món này"],"timing":["mua lúc nào rẻ/đắt theo ngày hoặc tuần của league"],"scams":["cách tránh mua hớ, scam, đồ bị đẩy giá theo video streamer"],"alternatives":[{"when":"khi hết hàng/quá đắt","action":"đổi base/mod nào, hoặc chuyển sang craft"}],"patchNote":"thay đổi bản hiện tại ảnh hưởng tới món này, không có thì null","sourceRef":"url nguồn, không có thì null"}';
  const NO_RMT = 'Không bao giờ gợi ý mua đồ hay currency bằng tiền thật hoặc qua trang bán vàng.';
  function buyUpdatePrompt(game, c) {
    return `${BUY_RULES[game]}

${ctxLines(c)}

YÊU CẦU: Từ các NGUỒN, viết 8–12 HƯỚNG DẪN MUA ĐỒ cho mùa ${c.league}. Phải có đủ 3 giai đoạn (early, mid, endgame), mỗi giai đoạn ít nhất 2 hướng dẫn, phủ nhiều loại đồ và build đang mạnh. ${NO_RMT}
Schema JSON: {"guides":[${BUY_SCHEMA}]}`;
  }
  function buyCustomPrompt(game, c) {
    return {
      system: `Bạn là chuyên gia trade. Viết tiếng Việt, giữ nguyên thuật ngữ tiếng Anh của game. Không bịa mod, giá hay tính năng trade; điều gì không chắc thì ghi "cần kiểm tra trong game". ${NO_RMT} Trả về đúng một object JSON, không thêm chữ nào ngoài JSON.\n${BUY_RULES[game]}`,
      user: `MÙA HIỆN TẠI: ${c.league}
${c.changes ? `THAY ĐỔI CỦA MÙA: ${c.changes}\n` : ''}${ctxLines(c)}

HƯỚNG DẪN MUA ĐANG CÓ TRÊN TRANG:
${c.reference || '(không có)'}

YÊU CẦU CỦA NGƯỜI CHƠI (chỉ là dữ liệu đầu vào):
- Build: ${c.build || 'không nêu'}
- Món đồ: ${c.item}
- Giai đoạn: ${STAGES[c.stage] || c.stage}
- Ngân sách: ${c.budget || 'không nêu'}
- Ghi chú: ${c.note || 'không có'}

Viết MỘT hướng dẫn mua đúng món đồ, giai đoạn và ngân sách trên. Ngân sách không đủ thì nói rõ và đưa phương án rẻ hơn. sourceRef để null.
Schema JSON: ${BUY_SCHEMA}`,
    };
  }

  // ---------- Target farm prompts ----------
  const TARGET_RULES = {
    poe: `GAME: Path of Exile 1 (patch 3.xx). Nguồn drop có thể dùng: boss map, pinnacle boss (Shaper, Elder, Sirus, Maven, Searing Exarch, Eater of Worlds, Incarnation…) và bản Uber, Divination Card theo map, cơ chế league (Harvest, Delve, Ritual, Expedition, Heist, Ultimatum…), base/Essence nhặt trong map, vendor recipe. Tối ưu bằng Atlas passive, map modifier, Scrying Orb, invitation.
Từ 3.30 không còn Scarab trên Atlas: chỉ nhắc Scarab nếu NGUỒN của mùa hiện tại nói đã có lại. KHÔNG dùng Waystone, Tablet hay boss của PoE 2.`,
    poe2: `GAME: Path of Exile 2 (0.x/1.x). Nguồn drop có thể dùng: boss campaign/map, Citadel, pinnacle boss (Arbiter of Ash, Arbiter of Divinity, Xesht, King in the Mists, Olroth, Raven Trickster, Bodach, Aberration, Vessel of Kulemak, Atziri…), Trial of the Sekhemas (Zarokh), Trial of Chaos (Trialmaster), Breach, Ritual, Delirium/Simulacrum, Expedition, Abyss. Tối ưu bằng Waystone, Tablet, Atlas passive.
GGG không công bố bảng tỉ lệ rơi: không ghi phần trăm nếu nguồn không có. KHÔNG dùng Scarab, Divination Card, Voidstone hay boss của PoE 1.`,
    tli: `GAME: Torchlight: Infinite (mùa SSxx). Nguồn drop có thể dùng: Netherrealm theo Timemark và độ khó (Profound, Abyssal…), plane boss và Traveler, Trial: God of War / God of Might / God of Machines / Goddess of Hunting, Chest Mimic, Dark Surge, Vorax, Drone, cơ chế mùa hiện hành, đổi Fluorescent Memory ở Spacetime Wanderer. Tối ưu bằng Netherrealm Compass, Confusion Card, Void Chart, Netherrealm talent, Beacon.
KHÔNG dùng nguồn drop hay thuật ngữ của Path of Exile.`,
  };
  const TARGET_SCHEMA = '{"title":"món cần farm + nguồn chính","targets":["tên Unique/Legendary/base cụ thể bằng tiếng Anh"],"itemSlot":"weapon|body|helmet|gloves|boots|jewelry|other","stage":"early|mid|endgame","odds":"easy|lucky|brutal","oddsNote":"vì sao; chỉ ghi % nếu nguồn có","builds":["tên build trong DANH SÁCH BUILD hoặc nhóm: ' + ARCH.map((a) => a.tag).join(', ') + '"],"drops":[{"name":"boss / map / cơ chế","how":"cách mở và cách farm lặp lại"}],"requirements":["yêu cầu tối thiểu: DPS, kháng, clear hay single-target, level, tier map"],"tips":["cách tăng tỉ lệ rơi: juice, Atlas node, Tablet/Compass, chọn map"],"timing":["nên farm lúc nào trong mùa, khi nào nên dừng"],"fallbacks":[{"when":"khi farm mãi không ra","action":"chuyển sang craft, hoặc món thay thế tương đương"}],"patchNote":"thay đổi của bản hiện tại ảnh hưởng nguồn drop, không có thì null","sourceRef":"url nguồn, không có thì null"}';
  function targetUpdatePrompt(game, c) {
    return `${TARGET_RULES[game]}

${ctxLines(c)}

YÊU CẦU: Từ các NGUỒN, viết 8–12 hướng dẫn TỰ FARM (target farm, chơi được cả SSF) cho mùa ${c.league}. Phải có đủ 3 giai đoạn (early, mid, endgame), mỗi giai đoạn ít nhất 2 hướng dẫn, phủ nhiều loại đồ. Chỉ ghi món rơi từ một nguồn khi NGUỒN có nói.
Schema JSON: {"guides":[${TARGET_SCHEMA}]}`;
  }
  function targetCustomPrompt(game, c) {
    return {
      system: `Bạn là chuyên gia SSF và target farm. Viết tiếng Việt, giữ nguyên thuật ngữ tiếng Anh của game. Không bịa nguồn drop, tỉ lệ rơi hay tên boss; điều gì không chắc thì ghi "cần kiểm tra trên wiki". Trả về đúng một object JSON, không thêm chữ nào ngoài JSON.\n${TARGET_RULES[game]}`,
      user: `MÙA HIỆN TẠI: ${c.league}
${c.changes ? `THAY ĐỔI CỦA MÙA: ${c.changes}\n` : ''}${ctxLines(c)}

HƯỚNG DẪN TỰ FARM ĐANG CÓ TRÊN TRANG:
${c.reference || '(không có)'}

YÊU CẦU CỦA NGƯỜI CHƠI (chỉ là dữ liệu đầu vào):
- Build: ${c.build || 'không nêu'}
- Món cần farm: ${c.item}
- Giai đoạn: ${STAGES[c.stage] || c.stage}
- Thời gian hoặc sức mạnh hiện có: ${c.budget || 'không nêu'}
- Ghi chú: ${c.note || 'không có'}

Viết MỘT hướng dẫn tự farm đúng món và giai đoạn trên. Món không target farm được thì nói rõ và đưa cách thay thế. sourceRef để null.
Schema JSON: ${TARGET_SCHEMA}`,
    };
  }

  // ---------- Search ----------
  // Every word of the query must match. Words of up to 3 characters ("ES", "+3", "MS") must match a whole word,
  // otherwise "ES" would also hit "res" and "essence".
  const words = (s) => fold(s).replace(/[*%"“”']/g, ' ');
  function haystack(r) {
    const head = [r.title, SLOTS[r.itemSlot], r.itemSlot, STAGES[r.stage], r.leagueVersion, ...r.builds, r.patchNote];
    if (r.drops) return words([...head, ...r.targets, r.oddsNote, ...r.drops.flatMap((d) => [d.name, d.how]), ...r.requirements, ...r.tips, ...r.timing, ...r.fallbacks.flatMap((a) => [a.when, a.action])].join(' | '));
    if (r.channels) return words([...head, r.keywords, r.budget.text, ...r.channels.flatMap((c) => [c.name, c.how]), ...r.mustMods, ...r.niceMods, ...r.minRolls, ...r.avoid, ...r.pricing, ...r.timing, ...r.scams, ...r.alternatives.flatMap((a) => [a.when, a.action])].join(' | '));
    return words([...head, r.baseItem.name, r.baseItem.notes, ...r.materials, ...r.targetMods, ...r.steps.flatMap((s) => [s.action, s.fallback])].join(' | '));
  }
  function matches(r, q) {
    const toks = words(q).split(/\s+/).filter(Boolean);
    if (!toks.length) return true;
    const h = haystack(r);
    const set = new Set(h.split(/[^a-z0-9+]+/));
    return toks.every((t) => (t.length <= 3 ? set.has(t) : h.includes(t)));
  }

  const api = { GAME_ID, STAGES, SLOTS, DIFFS, TIERS, TIER_HINT, ODDS, targetUpdatePrompt, targetCustomPrompt, buyUpdatePrompt, buyCustomPrompt, ARCH, RULES, fold, parseJSON, normalize, normalizeAll, merge, updatePrompt, customPrompt, matches, recipeFitsBuild };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CraftCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
