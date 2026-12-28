// Build tab rules without any DOM: budget tiers, price and volatility labels, merging Starter with Trend.
// Shared by the page (window.BuildsCore, used by builds.js) and the updater (lib/tasks.js).
(function (root) {
  // ===== PRICE BANDS: edit here. `cheap` = highest total cost still called "Rẻ", `high` = above this is "Cao cấp". =====
  // Both the page's filter and the AI prompt read these numbers. `rateFrom` lists units converted with poe.ninja rates.
  const BUDGETS = {
    poe: { unit: 'divine', label: 'div', cheap: 10, high: 100, rateFrom: ['chaos'] },
    poe2: { unit: 'divine', label: 'div', cheap: 1, high: 20, rateFrom: ['exalted', 'chaos'] },
    tli: { unit: 'FE', label: 'FE', cheap: 500, high: 5000, rateFrom: [] },
  };
  const GAME_ID = { poe: 'poe1', poe2: 'poe2', tli: 'torchlight' };
  const TIERS = { cheap: 'Rẻ / Dễ tiếp cận', mid: 'Tầm trung', high: 'Cao cấp / Đầu tư' };
  const VOL = { stable: 'Ổn định', up: 'Đang tăng', fomo: 'Dễ FOMO', down: 'Đang giảm' };
  const STAGE_TIER = { early: 'cheap', mid: 'mid', endgame: 'high' }; // stage of a Craft / Mua / Farm guide → upgrade step

  const num = (n) => (n >= 100 ? Math.round(n) : Math.round(n * 100) / 100).toLocaleString('vi-VN');
  const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
  function range(game, tier) {
    const b = BUDGETS[game];
    return tier === 'cheap' ? `tới ${num(b.cheap)} ${b.label}` : tier === 'mid' ? `${num(b.cheap)}–${num(b.high)} ${b.label}` : `trên ${num(b.high)} ${b.label}`;
  }
  const band = (game, v) => (v <= BUDGETS[game].cheap ? 'cheap' : v <= BUDGETS[game].high ? 'mid' : 'high');

  // Tier of a build: a price stated by a source first, else the "budget" word (all older data has it), else ''.
  function tierOf(game, b) {
    const v = b.price?.min ?? b.price?.max;
    if (typeof v === 'number') return band(game, v);
    const w = fold(b.budget);
    return /thap|re\b|low|cheap/.test(w) ? 'cheap' : /trung|mid|medium/.test(w) ? 'mid' : /cao|high|dau tu/.test(w) ? 'high' : '';
  }
  function priceText(game, p) {
    if (!p) return '';
    const u = BUDGETS[game].label;
    if (p.min != null && p.max != null) return p.min === p.max ? `khoảng ${num(p.min)} ${u}` : `${num(p.min)}–${num(p.max)} ${u}`;
    return p.min != null ? `từ ${num(p.min)} ${u}` : p.max != null ? `tới ${num(p.max)} ${u}` : '';
  }

  // Price movement of a build. `items` = its guide's uniques priced by poe.ninja: [{ name, price: { div, change, listings } }].
  // Only items that matter for the total count: at least 0.1 divine and 5% of the dearest one. Without prices, what a source said.
  function volatility(b, items) {
    const most = Math.max(0, ...(items || []).map((x) => x.price?.div || 0));
    const list = (items || []).filter((x) => x.price && x.price.div >= Math.max(0.1, most * 0.05) && typeof x.price.change === 'number');
    if (list.length) {
      const top = list.reduce((a, x) => (x.price.change > a.price.change ? x : a));
      const low = list.reduce((a, x) => (x.price.change < a.price.change ? x : a));
      const c = top.price.change, thin = top.price.listings != null && top.price.listings < 15;
      const say = (x) => `${x.name} ${x.price.change > 0 ? '+' : ''}${x.price.change}% trong 7 ngày`;
      if (c > 30 || (c > 15 && thin)) return { key: 'fomo', why: say(top), from: 'poe.ninja' };
      if (c > 10) return { key: 'up', why: say(top), from: 'poe.ninja' };
      if (low.price.change < -15) return { key: 'down', why: say(low), from: 'poe.ninja' };
      return { key: 'stable', why: `${list.length} món đáng giá đổi không quá 15% trong 7 ngày`, from: 'poe.ninja' };
    }
    return VOL[b.priceTrend] ? { key: b.priceTrend, why: b.priceTrendNote || '', from: 'guide' } : null;
  }
  // Cheapest and dearest unique the guides mention, in divine. null without prices.
  function itemSpan(items) {
    const v = (items || []).filter((x) => x.price?.div != null).sort((a, b) => a.price.div - b.price.div);
    return v.length ? { min: v[0], max: v[v.length - 1], n: v.length } : null;
  }

  // Strong and weak points. Builds saved before these fields existed get them from their 1–5 scores.
  function points(b) {
    const pros = [...(b.pros || [])], cons = [...(b.cons || [])];
    const s = (k) => +b[k] || 0;
    if (!pros.length) { if (s('clear') >= 5) pros.push('Clear rất nhanh'); if (s('boss') >= 5) pros.push('Giết boss rất tốt'); if (s('tank') >= 5) pros.push('Rất trâu'); if (/^de$/.test(fold(b.difficulty))) pros.push('Dễ chơi'); }
    if (!cons.length) { if (s('clear') && s('clear') <= 3) cons.push(`Clear chỉ ${s('clear')}/5`); if (s('boss') && s('boss') <= 3) cons.push(`Boss chỉ ${s('boss')}/5`); if (s('tank') && s('tank') <= 3) cons.push(`Thủ chỉ ${s('tank')}/5`); if (/kho/.test(fold(b.difficulty))) cons.push('Đòi hỏi tay nghề'); }
    return { pros: pros.slice(0, 3), cons: cons.slice(0, 3) };
  }

  // The same build can be in both lists under slightly different names ("Righteous Fire" + Chieftain, "Righteous Fire Chieftain").
  const keyOf = (b) => [...new Set(fold(`${b.name} ${b.class}`).split(/[^a-z0-9]+/).filter((w) => w && !/^(build|the|of|marauder|witch|templar|duelist|ranger|shadow|scion)$/.test(w)))].sort().join(' ');
  const filled = (v) => v != null && v !== '' && !(Array.isArray(v) && !v.length);
  const over = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b || {})) if (filled(v)) o[k] = v; return o; };
  // → [{ id, starter, trend }]: one entry per build. The Starter id wins, so guides and favourites stay attached.
  function merge(starters, trends) {
    const out = (starters || []).map((b) => ({ id: b.id, starter: b, trend: null })), map = new Map(out.map((e) => [keyOf(e.starter), e]));
    for (const t of trends || []) {
      const e = out.find((x) => x.id === t.id) || map.get(keyOf(t));
      if (e && !e.trend) e.trend = t; else if (!e) out.push({ id: t.id, starter: null, trend: t });
    }
    return out;
  }
  // What to show for an entry: in the Trend view the trend text and rank come first, elsewhere the starter's.
  function pick(e, view) {
    const b = view === 'trend' || !e.starter ? over(e.starter || {}, e.trend) : over(e.trend || {}, e.starter);
    return { ...b, id: e.id, share: e.trend?.share || '', shareOf: e.trend?.shareOf || '', shareAt: e.trend?.shareAt || '', move: e.trend?.move || '' };
  }

  // ---------- Cleaning AI output. Numbers are kept only with a quote that really is in the sources. ----------
  const flat = (s) => fold(s).replace(/[^\p{L}\p{N}.%]+/gu, ' ').trim();
  const text = (v, n = 160) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const list = (v, n = 3) => (Array.isArray(v) ? v : typeof v === 'string' ? [v] : []).map((x) => text(x)).filter(Boolean).slice(0, n);
  const hasNum = (quote, v) => (quote.match(/\d+(?:[.,]\d+)*/g) || []).some((x) => +x.replace(/,(?=\d{3}\b)/g, '').replace(',', '.') === v);
  // rates: { chaos: divine value of one chaos, … }. corpus: text of every source page.
  function cleanPrice(game, p, corpus, rates) {
    if (!p || typeof p !== 'object') return null;
    const B = BUDGETS[game], q = text(p.quote, 200), n = (v) => (typeof v === 'number' && isFinite(v) && v >= 0 ? v : null);
    let min = n(p.min), max = n(p.max);
    if ((min == null && max == null) || !q || !flat(corpus).includes(flat(q))) return null;
    if ((min != null && !hasNum(q, min)) || (max != null && !hasNum(q, max))) return null;
    const u = fold(p.unit).replace(/^(div|divines|divine orbs?)$/, 'divine').replace(/^(ex|exalts|exalted orbs?)$/, 'exalted').replace(/^(c|chaos orbs?)$/, 'chaos').replace(/^(fe|flame elementium)$/, 'fe');
    let k = u === fold(B.unit) ? 1 : B.rateFrom.includes(u) ? rates?.[u] : null;
    if (!k) return null;
    if (min != null && max != null && min > max) [min, max] = [max, min];
    const r = (v) => (v == null ? null : +(v * k).toPrecision(3));
    return { min: r(min), max: r(max), quote: q };
  }
  function cleanExtra(game, b, corpus, rates) {
    const share = text(b.share, 12), okShare = /^\d+([.,]\d+)?\s*%$/.test(share) && flat(corpus).includes(flat(share));
    const up = b.upgrades && typeof b.upgrades === 'object' ? b.upgrades : {};
    const upgrades = Object.fromEntries(Object.keys(TIERS).map((t) => [t, list(up[t], 4)]).filter(([, v]) => v.length));
    return {
      skill: text(b.skill, 60), stage: ['starter', 'endgame', 'both'].includes(b.stage) ? b.stage : '',
      price: cleanPrice(game, b.price, corpus, rates), pros: list(b.pros), cons: list(b.cons), upgrades,
      priceTrend: ['stable', 'up', 'fomo'].includes(b.priceTrend) ? b.priceTrend : '', priceTrendNote: text(b.priceTrendNote),
      share: okShare ? share.replace(/\s/g, '') : '', shareOf: okShare && ['build', 'skill', 'ascendancy'].includes(b.shareOf) ? b.shareOf : '', move: ['up', 'down', 'steady', 'new'].includes(b.move) ? b.move : '',
    };
  }
  // Extra fields both AI prompts ask for.
  function schema(game) {
    const B = BUDGETS[game];
    return `"skill":"skill gây sát thương chính, tên tiếng Anh","price":{"min":số hoặc null,"max":số hoặc null,"unit":"${[B.unit, ...B.rateFrom].join('|')}","quote":"câu trong NGUỒN nêu đúng con số này, chép nguyên văn"} hoặc null nếu NGUỒN không nêu tổng chi phí của build (KHÔNG tự ước),"priceTrend":"stable|up|fomo hoặc '' — chỉ ghi khi NGUỒN nói đồ của build đang giữ giá, tăng giá, hoặc bị săn lùng/đẩy giá","priceTrendNote":"món nào, vì sao","pros":["2–3 ưu điểm, mỗi ý dưới 12 từ"],"cons":["2–3 nhược điểm: vốn, tay nghề, món bắt buộc đắt, điểm yếu phòng thủ"],"upgrades":{"cheap":["đồ cần có khi tổng vốn ${range(game, 'cheap')}"],"mid":["nâng cấp khi có ${range(game, 'mid')}"],"high":["nâng cấp khi có ${range(game, 'high')}"]}`;
  }

  const api = { BUDGETS, GAME_ID, TIERS, VOL, STAGE_TIER, num, fold, range, band, tierOf, priceText, volatility, itemSpan, points, keyOf, merge, pick, cleanPrice, cleanExtra, schema };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BuildsCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
