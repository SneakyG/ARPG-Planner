// English search keywords. Every outbound search link (YouTube, Google, wiki, guide sites) must use English,
// because the community content is in English while the AI writes Vietnamese labels.
// Shared by the page (window.EnQ) and the Node updater (require('../docs/en.js')).
(function (root) {
  // Vietnamese phrase → English term. Longest phrases first so "đầu game" wins over "game".
  const DICT = [
    ['cốt truyện', 'campaign'], ['chiến dịch', 'campaign'], ['nhiệm vụ', 'quests'],
    ['đầu game', 'early game'], ['đầu mùa', 'league start'], ['khởi đầu', 'league start'], ['mới bắt đầu', 'league start'],
    ['cuối game', 'endgame'], ['giai đoạn cuối', 'endgame'], ['giữa game', 'mid game'],
    ['săn boss', 'bossing'], ['đánh boss', 'bossing'], ['boss', 'bossing'],
    ['bản đồ', 'mapping'], ['chạy map', 'mapping'], ['tháp', 'tower'],
    ['tiền tệ', 'currency'], ['vật phẩm hiếm', 'rare items'], ['đồ hiếm', 'rare items'], ['vật phẩm', 'items'],
    ['mảnh vỡ', 'shards'], ['mảnh', 'fragments'], ['ngọc', 'gems'], ['đá quý', 'gems'],
    ['rương', 'strongbox'], ['chế tạo', 'crafting'], ['bán', 'selling'],
    ['giá rẻ', 'budget'], ['rẻ', 'budget'], ['ít vốn', 'budget'], ['không vốn', 'zero investment'],
    ['an toàn', 'safe'], ['nhanh', 'fast'], ['tự động', 'afk'],
    ['cày', 'farming'], ['nông trại', 'farming'],
    ['triệu hồi', 'minion'], ['quân đoàn', 'army'], ['mũi tên', 'arrow'], ['giáo', 'spear'], ['khiên', 'shield'],
    ['sét', 'lightning'], ['lửa', 'fire'], ['băng', 'cold'], ['độc', 'poison'], ['phép', 'spell'],
  ];
  // Unaccented Vietnamese words that look like English tokens but must be dropped.
  const STOP = new Set('va voi cho cac nhung la co khi de o tai can hay neu thi tu den mot hai ba nhieu it rat qua sau truoc trong ngoai theo bang cua ma nay kia do vao ra len xuong lam duoc khong chi con nen dung hoac moi the khai tim nhan mua gia tang giam dung chay thu lay giu mo dat an tranh tap toi uu hoa loi nhuan ket hop chon nang cap hinh che tao dao san danh bat phan thuong dang nhap kiem tien'.split(' '));
  const KEEP_LOWER = new Set(['farm', 'farming', 'atlas', 'tree', 'map', 'maps', 'mapping', 'boss', 'bossing', 'currency', 'build', 'setup', 'strongbox', 'tier', 'endgame', 'league', 'start', 'starter', 'juice', 'juicing', 'afk']);
  const ascii = (w) => /^[A-Za-z0-9][A-Za-z0-9'+\-.]*$/.test(w);
  const isEnglish = (s) => !!s && !/[^\x00-\x7F–—’]/.test(String(s));

  // Turn a (possibly Vietnamese) label into a short English query: dictionary terms + English words already
  // in the text (mechanic and item names such as Breach, Precursor Tower, Chaos Orb), in reading order.
  function terms(text) {
    const src = String(text || '');
    const low = src.toLowerCase();
    const hits = [];
    const taken = new Array(low.length).fill(false);
    for (const [vi, en] of DICT) {
      let i = low.indexOf(vi);
      while (i >= 0) {
        if (!taken.slice(i, i + vi.length).some(Boolean)) {
          for (let k = i; k < i + vi.length; k++) taken[k] = true;
          hits.push({ at: i, t: en });
        }
        i = low.indexOf(vi, i + vi.length);
      }
    }
    const re = /[^\s,.;:()\/"“”'!?·|]+/g;
    let m;
    while ((m = re.exec(src))) {
      const w = m[0];
      if (taken[m.index] || !ascii(w)) continue;
      const lw = w.toLowerCase();
      if (STOP.has(lw)) continue;
      if (/^[a-z]/.test(w) && !KEEP_LOWER.has(lw)) continue; // lowercase ASCII is usually unaccented Vietnamese
      hits.push({ at: m.index, t: lw === 'farm' ? 'farming' : w });
    }
    return hits.sort((a, b) => a.at - b.at).map((h) => h.t);
  }
  function uniq(list) {
    const seen = new Set();
    return list.filter((t) => { const k = t.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  }
  // q(primary, ...extra): English query from the main label, topped up from extra text when it is too thin.
  function q(primary, ...extra) {
    if (isEnglish(primary) && String(primary).trim()) return String(primary).trim();
    let t = uniq(terms(primary));
    for (const e of extra) {
      if (t.filter((x) => x !== 'farming').length >= 2) break;
      t = uniq([...t, ...terms(e)]);
    }
    const farming = t.includes('farming');
    t = t.filter((x) => x !== 'farming').slice(0, 4);
    if (farming || !t.length) t.push('farming');
    return t.join(' ');
  }
  const api = { q, terms, isEnglish };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EnQ = api;
})(typeof window !== 'undefined' ? window : globalThis);
