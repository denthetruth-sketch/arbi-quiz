// Подсчёт ответов. Без браузера и базы — только данные, чтобы было что проверить отдельно.

export function visible(bucket) {
  return Object.entries(bucket || {})
    .filter(([, a]) => a && !a.hidden)
    .map(([key, a]) => ({ key, ...a }))
    .sort((x, y) => (x.at || 0) - (y.at || 0) || (x.key < y.key ? -1 : 1));
}

export function hiddenCount(bucket) {
  return Object.values(bucket || {}).filter((a) => a && a.hidden).length;
}

// сколько разных телефонов ответило
export function people(bucket) {
  return new Set(visible(bucket).map((a) => a.d)).size;
}

export function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'`.!?()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// «CRM, Excel; опросы» — это три источника, а не один
export function splitParts(text) {
  return String(text || '')
    .split(/[,;\n/+]|\s+и\s+/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => normalize(p).length > 0);
}

// облако: одинаковые ответы склеиваются, показывается самое частое написание
export function cloudWords(bucket, split = true) {
  const groups = new Map();
  visible(bucket).forEach((a) => {
    (split ? splitParts(a.t) : [String(a.t || '').replace(/\s+/g, ' ').trim()].filter(Boolean)).forEach((part) => {
      const k = normalize(part);
      if (!groups.has(k)) groups.set(k, { key: k, count: 0, forms: new Map(), answerKeys: new Set(), first: a.at || 0 });
      const g = groups.get(k);
      g.count += 1;
      g.forms.set(part, (g.forms.get(part) || 0) + 1);
      g.answerKeys.add(a.key);
    });
  });
  return [...groups.values()].map((g) => {
    let label = '';
    let best = -1;
    g.forms.forEach((n, form) => { if (n > best) { best = n; label = form; } });
    return { key: g.key, label, count: g.count, answerKeys: [...g.answerKeys], first: g.first };
  }).sort((a, b) => b.count - a.count || a.first - b.first);
}

export function percentStats(bucket) {
  const vals = visible(bucket)
    .map((a) => Number(a.v))
    .filter((v) => Number.isFinite(v))
    .map((v) => Math.max(0, Math.min(100, v)));
  const bins = new Array(10).fill(0);
  vals.forEach((v) => { bins[Math.min(9, Math.floor(v / 10))] += 1; });
  const n = vals.length;
  const avg = n ? vals.reduce((s, v) => s + v, 0) / n : 0;
  return { n, avg, bins };
}

// выбор варианта: сколько за каждый и средняя ступень (для шкалы)
export function choiceStats(bucket, k) {
  const counts = new Array(k).fill(0);
  let sum = 0;
  let n = 0;
  visible(bucket).forEach((a) => {
    const v = Number(a.v);
    if (!Number.isInteger(v) || v < 0 || v >= k) return;
    counts[v] += 1;
    sum += v;
    n += 1;
  });
  return { n, counts, avg: n ? sum / n : 0 };
}

// «Могу помочь» / «Ищу помощь»: одинаковые запросы с двух сторон — совпадения.
// Сравниваем по основам слов (до 5 первых букв, без последней), чтобы «автоматизация» и «автоматизацию»,
// «чат-бот» и «чат-боты» совпали.
export function stemKey(text) {
  return normalize(text)
    .split(/[\s-]+/)
    .filter((w) => w.length > 1)
    .map((w) => (w.length <= 3 ? w : w.slice(0, Math.min(5, w.length - 1))))
    .join(' ');
}

export function matchStats(bucket) {
  const sides = { give: new Map(), seek: new Map() };
  visible(bucket).forEach((a) => {
    const side = a.side === 'seek' ? 'seek' : 'give';
    splitParts(a.t).forEach((part) => {
      const k = stemKey(part);
      if (!k) return;
      const m = sides[side];
      if (!m.has(k)) m.set(k, { key: k, count: 0, forms: new Map(), answerKeys: new Set(), first: a.at || 0 });
      const g = m.get(k);
      g.count += 1;
      g.forms.set(part, (g.forms.get(part) || 0) + 1);
      g.answerKeys.add(a.key);
    });
  });
  const finish = (g) => {
    let label = '';
    let best = -1;
    g.forms.forEach((n, form) => { if (n > best) { best = n; label = form; } });
    return { key: g.key, label, count: g.count, answerKeys: [...g.answerKeys], first: g.first };
  };
  const give = [...sides.give.values()].map(finish);
  const seek = [...sides.seek.values()].map(finish);

  // совпадение: одинаковые запросы или один целиком входит в другой («чат-бот» ↔ «чат-бот для отеля»)
  const STOP = new Set(['ии', 'ai', 'для', 'по', 'и', 'в', 'во', 'на', 'с', 'со', 'как', 'это', 'мне', 'про', 'от', 'до', 'из', 'или', 'a']);
  const tokens = (k) => new Set(k.split(' ').filter((t) => t && !STOP.has(t)));
  const within = (a, b) => a.size > 0 && [...a].every((t) => b.has(t));
  const related = (g, x) => {
    if (g.key === x.key) return 2;
    const tg = tokens(g.key);
    const tx = tokens(x.key);
    return within(tg, tx) || within(tx, tg) ? 1 : 0;
  };
  const order = (a, b) => b.count - a.count || a.first - b.first;
  const usedG = new Set();
  const usedS = new Set();
  const matches = [];
  [2, 1].forEach((level) => {
    give.slice().sort(order).forEach((g) => {
      if (usedG.has(g.key)) return;
      const x = seek.slice().sort(order).find((c) => !usedS.has(c.key) && related(g, c) === level);
      if (!x) return;
      usedG.add(g.key);
      usedS.add(x.key);
      matches.push({
        key: g.key + '|' + x.key, giveKey: g.key, seekKey: x.key,
        label: g.label, giveLabel: g.label, seekLabel: x.label, same: level === 2,
        give: g.count, seek: x.count,
        answerKeys: [...g.answerKeys, ...x.answerKeys], first: Math.max(g.first, x.first)
      });
    });
  });
  matches.sort((a, b) => (b.give + b.seek) - (a.give + a.seek) || a.first - b.first);
  return {
    give: give.filter((w) => !usedG.has(w.key)).sort(order),
    seek: seek.filter((w) => !usedS.has(w.key)).sort(order),
    matches
  };
}

// несколько вариантов с одного телефона: { vs: [номера] }; доля — от числа ответивших
export function multiStats(bucket, k) {
  const counts = new Array(k).fill(0);
  let n = 0;
  visible(bucket).forEach((a) => {
    const vs = Array.isArray(a.vs) ? a.vs : [];
    const ok = [...new Set(vs.map(Number))].filter((v) => Number.isInteger(v) && v >= 0 && v < k);
    if (!ok.length) return;
    n += 1;
    ok.forEach((v) => { counts[v] += 1; });
  });
  return { n, counts };
}
