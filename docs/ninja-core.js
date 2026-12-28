// Gear suggestions ("Ninja Gear Sync"): rules without any DOM, shared by the page (window.NinjaCore, used by ninja.js)
// and the updater (require('../docs/ninja-core.js') in lib/ninja-gear.js).
//
// What the sources allow (https://poe.ninja/docs/api):
//   - economy endpoints are public: price, listings and 7-day change of every unique  -> used, through GitHub Actions
//   - builds/ladder/character endpoints are internal and closed to third parties     -> never called
// So "share of the ladder" is not available. Real usage shares come only from Path of Building codes the visitor pastes.
(function (root) {
  const GAME_ID = { poe: 'poe1', poe2: 'poe2', tli: 'torchlight' };
  const ADAPTERS = {
    poe: { ok: true, realm: 'poe1', pobRoot: 'PathOfBuilding', unit: 'chaos', types: ['UniqueWeapon', 'UniqueArmour', 'UniqueAccessory', 'UniqueFlask', 'UniqueJewel'] },
    poe2: { ok: true, realm: 'poe2', pobRoot: 'PathOfBuilding2', unit: 'exalted', types: ['UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueFlasks', 'UniqueCharms', 'UniqueJewels'] },
    tli: { ok: false, reason: 'poe.ninja không có dữ liệu Torchlight: Infinite, và chưa có nguồn công khai tương đương.' },
  };
  // Fine slots (one gear slot each) and the coarse slot used by the Craft / Mua đồ / Tự farm cards.
  const SLOTS = { weapon: 'Vũ khí', offhand: 'Tay phụ', body: 'Áo', helmet: 'Mũ', gloves: 'Găng', boots: 'Giày', amulet: 'Dây chuyền', ring: 'Nhẫn', belt: 'Đai', flask: 'Flask / Charm', jewel: 'Jewel' };
  const COARSE = { weapon: 'weapon', offhand: 'weapon', body: 'body', helmet: 'helmet', gloves: 'gloves', boots: 'boots', amulet: 'jewelry', ring: 'jewelry', belt: 'jewelry', flask: 'other', jewel: 'other' };
  const MULTI = new Set(['ring', 'flask', 'jewel']); // several items at once: applying one does not replace another
  const STAGES = { mid: 'Mid-game', endgame: 'Endgame' };
  const CONF = { high: 'Tin cậy cao', mid: 'Tin cậy vừa', low: 'Tin cậy thấp' };

  function slotOf(category, text) {
    const t = String(text || '').toLowerCase();
    if (/flask|charm/i.test(category)) return 'flask';
    if (/jewel/i.test(category)) return 'jewel';
    if (/weapon/i.test(category)) return 'weapon';
    if (/helm/.test(t)) return 'helmet';
    if (/glove/.test(t)) return 'gloves';
    if (/boot/.test(t)) return 'boots';
    if (/body|chest/.test(t)) return 'body';
    if (/shield|quiver|focus|buckler|offhand/.test(t)) return 'offhand';
    if (/amulet|talisman/.test(t)) return 'amulet';
    if (/belt/.test(t)) return 'belt';
    if (/ring/.test(t)) return 'ring';
    return '';
  }

  // Craft / Mua đồ / Tự farm cards only know "jewelry" and "weapon". Their title says which slot it really is, so an
  // amulet recipe is not offered a belt. A title that names no slot fits every slot of its group.
  const FINE = { jewelry: { amulet: /amulet|dây chuyền|talisman/i, ring: /\brings?\b|nhẫn/i, belt: /\bbelts?\b|thắt lưng|(^|[^a-zà-ỹ])đai(?![a-zà-ỹ])|mageblood|headhunter/i }, weapon: { offhand: /shield|khiên|quiver|focus|buckler|tay phụ/i, weapon: /\b(bow|wand|sceptre|staff|sword|axe|mace|dagger|claw|crossbow|spear|flail)s?\b|vũ khí|cung|gậy|kiếm|rìu|búa|đũa/i } };
  function slotFits(slot, recipe, strict) {
    if (COARSE[slot] !== recipe.itemSlot) return false;
    const f = FINE[recipe.itemSlot];
    if (!f) return !strict || recipe.itemSlot !== 'other';
    const text = [recipe.title, recipe.base?.name, ...(recipe.targets || [])].filter(Boolean).join(' ').normalize('NFC');
    const hit = Object.keys(f).filter((k) => f[k].test(text));
    return hit.length ? hit.includes(slot) : !strict;
  }

  // Leveling is locked: cheap low-level uniques are leveling gear and never become a suggestion.
  function isLeveling(it) { return (it.level || 0) < 40 && (it.div ?? 0) < 0.05; }
  // poe.ninja has no stage, so it is read from the price: 1 divine or more = endgame.
  const stageOf = (it) => ((it.div ?? 0) >= 1 ? 'endgame' : 'mid');

  // Unique names that appear in a guide text. Names are matched as whole, capitalised words;
  // "Foulborn X" and "Replica X" are items of their own, so they do not count as X.
  function mentions(text, names) {
    const t = String(text || '').replace(/[’`]/g, "'");
    return names.filter((n) => {
      let i = t.indexOf(n);
      while (i >= 0) {
        if (!/[\w']/.test(t[i - 1] || ' ') && !/\w/.test(t[i + n.length] || ' ') && !/(Foulborn|Replica) $/.test(t.slice(Math.max(0, i - 9), i))) return true;
        i = t.indexOf(n, i + 1);
      }
      return false;
    });
  }

  // ---------- Snapshot file: { gameId, league, snapshotAt, unit, index: {name: item}, builds: {id: {scannedAt, items: [{name, from}]}} }
  function valid(d, game) {
    if (!d || typeof d !== 'object' || d.gameId !== GAME_ID[game]) return 'sai game hoặc sai cấu trúc';
    if (!d.snapshotAt || isNaN(Date.parse(d.snapshotAt))) return 'thiếu thời điểm snapshot';
    if (!d.index || typeof d.index !== 'object' || !d.builds || typeof d.builds !== 'object') return 'thiếu danh sách món';
    const first = Object.values(d.index)[0];
    if (!first || !SLOTS[first.slot]) return 'không có món nào đọc được';
    return '';
  }

  function warningsFor(it, sources) {
    const w = [];
    if (typeof it.change === 'number' && Math.abs(it.change) > 25) w.push(`Giá ${it.change > 0 ? 'tăng' : 'giảm'} ${Math.abs(Math.round(it.change))}% trong 7 ngày${it.change > 0 ? ', có thể đang bị đẩy giá' : ''}.`);
    if (it.listings != null && it.listings < 15) w.push(`Chỉ có ${it.listings} món đang rao, giá dễ sai lệch.`);
    if (it.div == null) w.push('Chưa có giá trên poe.ninja.');
    if (sources != null && sources < 2) w.push('Mới có 1 nguồn nhắc tới món này.');
    return w;
  }
  const confidence = (n) => (n <= 0 ? 'high' : n === 1 ? 'mid' : 'low');

  // Suggestions for one build: uniques named in its guides, priced by poe.ninja.
  function fromSnapshot(snap, build) {
    const b = snap?.builds?.[build.id];
    if (!b) return [];
    return (b.items || []).map(({ name, from }) => {
      const it = snap.index[name];
      if (!it || !SLOTS[it.slot] || isLeveling(it)) return null;
      const w = warningsFor(it, (from || []).length);
      const stage = stageOf(it);
      return { key: [build.id, stage, it.slot, name].join('|'), kind: 'guide', buildId: build.id, buildName: build.name, stage, slot: it.slot, name, base: it.base, mods: it.mods || [], rarity: 'UNIQUE', price: it, from: from || [], share: null,
        reason: `Guide của build nhắc tới: ${(from || []).join(', ')}.`, warnings: w, conf: confidence(w.length), at: snap.snapshotAt };
    }).filter(Boolean);
  }

  // ---------- Path of Building codes pasted by the visitor ----------
  const POB_SLOT = [[/^weapon 1$/i, 'weapon'], [/^weapon 2$/i, 'offhand'], [/^helmet$/i, 'helmet'], [/^body armour$/i, 'body'], [/^gloves$/i, 'gloves'], [/^boots$/i, 'boots'], [/^amulet$/i, 'amulet'], [/^ring \d$/i, 'ring'], [/^belt$/i, 'belt'], [/^(flask|charm) \d$/i, 'flask']];
  const pobSlot = (n) => (POB_SLOT.find(([re]) => re.test(n)) || [])[1] || '';
  function parseItem(text) {
    const L = String(text || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const i = L.findIndex((s) => /^Rarity:/i.test(s));
    if (i < 0) return null;
    const rarity = L[i].split(':')[1].trim().toUpperCase();
    const two = rarity === 'RARE' || rarity === 'UNIQUE' || rarity === 'RELIC';
    const name = L[i + 1] || '', base = two ? L[i + 2] || '' : '';
    const k = L.findIndex((s) => /^Implicits:/i.test(s));
    const mods = (k < 0 ? [] : L.slice(k + 1 + (+L[k].split(':')[1] || 0))).map((s) => s.replace(/\{[^}]*\}/g, '').trim()).filter((s) => s && !/^(Corrupted|Mirrored|Split|Fractured Item)$/i.test(s)).slice(0, 12);
    return name ? { rarity: rarity === 'RELIC' ? 'UNIQUE' : rarity, name, base, mods } : null;
  }
  const generic = (m) => m.replace(/[+-]?\d+(\.\d+)?/g, '#');

  // Suggestions from samples: share = characters wearing it / characters pasted.
  function fromSamples(samples, build, index) {
    const out = [];
    for (const stage of Object.keys(STAGES)) {
      const list = (samples || []).filter((s) => s.stage === stage);
      const seen = new Map();
      for (const s of list) {
        const mine = new Set();
        for (const it of s.items) {
          const rare = it.rarity !== 'UNIQUE';
          const label = rare ? `${it.base || it.name} (rare)` : it.name;
          const id = it.slot + '|' + label;
          if (mine.has(id)) continue;
          mine.add(id);
          const e = seen.get(id) || { slot: it.slot, label, rare, base: it.base, n: 0, mods: new Map() };
          e.n++; it.mods.forEach((m) => e.mods.set(generic(m), (e.mods.get(generic(m)) || 0) + 1)); seen.set(id, e);
        }
      }
      for (const e of seen.values()) {
        const share = e.n / list.length;
        if (list.length > 1 && share < 0.3) continue;
        const it = (!e.rare && index?.[e.label]) || null;
        const w = [];
        if (list.length < 5) w.push(`Mẫu chỉ có ${list.length} nhân vật, chưa đại diện cho meta.`);
        if (list.length < 2) w.push('Một nhân vật có thể dùng đồ rất riêng.');
        if (it) w.push(...warningsFor(it, null));
        out.push({ key: [build.id, stage, e.slot, e.label].join('|'), kind: 'pob', buildId: build.id, buildName: build.name, stage, slot: e.slot, name: e.label, base: e.base, rarity: e.rare ? 'RARE' : 'UNIQUE',
          mods: [...e.mods].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([m]) => m), price: it, from: [], share: { n: e.n, of: list.length },
          reason: `${e.n}/${list.length} nhân vật ${STAGES[stage]} bạn nhập đang mặc món này.`, warnings: w, conf: confidence(w.length), at: list.map((s) => s.at).sort().pop() });
      }
    }
    return out;
  }
  // Both sources together. The same item from both keeps the usage share and the guide names.
  function suggestions(snap, samples, build) {
    const map = new Map(fromSamples(samples, build, snap?.index).map((x) => [x.key, x]));
    for (const g of fromSnapshot(snap, build)) {
      const p = map.get(g.key);
      if (p) map.set(g.key, { ...p, from: g.from, reason: `${p.reason} ${g.reason}` }); else map.set(g.key, g);
    }
    const o = { high: 0, mid: 1, low: 2 }, sl = Object.keys(SLOTS);
    return [...map.values()].sort((a, b) => (b.share?.n || 0) - (a.share?.n || 0) || o[a.conf] - o[b.conf] || sl.indexOf(a.slot) - sl.indexOf(b.slot));
  }

  // ---------- Expected effect of a swap (rules of thumb, shown as "kiểm tra", never as a computed result) ----------
  const DEF = [['Energy Shield', /energy shield/i], ['Evasion', /evasion/i], ['Armour', /\barmou?r\b/i], ['Block', /block/i], ['Life', /maximum life/i]];
  const defs = (x) => DEF.filter(([, re]) => re.test([(x?.mods || []).join(' ')].join(' '))).map(([n]) => n);
  function impact(cur, next, unit, craftTitles) {
    const out = [];
    const p = next.price, was = cur?.price;
    if (p?.price != null) {
      if (was?.price != null) { const d = p.price - was.price; out.push(`Chi phí ${d >= 0 ? 'tăng' : 'giảm'} khoảng ${fmt(Math.abs(d))} ${unit} so với món đang chốt.`); }
      else out.push(`Tốn khoảng ${fmt(p.price)} ${unit}${p.div >= 1 ? ` (${fmt(p.div)} divine)` : ''}.`);
    }
    const a = defs(cur), b = defs(next), lost = a.filter((x) => !b.includes(x)), got = b.filter((x) => !a.includes(x));
    if (cur && lost.length) out.push(`Có thể mất ${lost.join(', ')} so với món đang chốt.`);
    if (got.length) out.push(`Có dòng ${got.join(', ')}: kiểm tra có hợp hướng thủ của build không.`);
    if (next.rarity === 'UNIQUE' && !['flask', 'jewel', 'weapon'].includes(next.slot)) out.push('Món Unique thường không có đủ kháng như đồ rare. Tính lại tổng kháng trước khi thay.');
    if (craftTitles?.length) out.push(`Ô này sẽ không cần làm theo “${craftTitles[0]}” nữa. Công thức vẫn được giữ nguyên trên trang.`);
    return out;
  }
  function fmt(n) { return n >= 100 ? Math.round(n).toLocaleString('vi-VN') : (Math.round(n * 100) / 100).toLocaleString('vi-VN'); }

  const api = { GAME_ID, ADAPTERS, SLOTS, COARSE, MULTI, STAGES, CONF, slotOf, slotFits, isLeveling, stageOf, mentions, valid, fromSnapshot, fromSamples, suggestions, pobSlot, parseItem, impact, fmt };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NinjaCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
