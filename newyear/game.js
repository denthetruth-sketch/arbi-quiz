// Чистые правила игры: порядок экранов, баллы, табло второго раунда, фразы третьего.
// Здесь нет ни базы, ни браузера, поэтому правила проверяются отдельно: node test-game.mjs

export const MAX_PLAYERS = 9;
export const NAME_MAX = 20;
export const LETTERS = ['А', 'Б', 'В', 'Г'];
export const ANSWER_SEC = 15;   // раунд 2: ответ и бонус
export const WRITE_SEC = 60;    // раунд 3: придумать продолжение
export const VOTE_SEC = 30;     // раунд 3: проголосовать
export const BONUS = 100;
export const GIFT = 300;
export const LUCK = 300;
// Сюрприз «Подарок»: true — 300 списываются у дарителя, false — дарит игра.
export const GIFT_FROM_GIVER = false;

export const SURPRISES = {
  flip: { name: 'Плюс на минус', text: 'Все баллы того, кто открыл, меняют знак.' },
  luck: { name: 'Удача', text: 'Кто открыл, сразу получает 300.' },
  gift: { name: 'Подарок', text: 'Кто открыл, дарит 300 любому другому игроку.' },
  swap: { name: 'Обмен', text: 'Кто открыл, меняется баллами с любым игроком.' },
  double: { name: 'Двойная цена', text: 'Этот вопрос стоит вдвое дороже.' }
};

// ---------- порядок экранов ----------

export function buildSteps(R1) {
  const s = [{ type: 'lobby' }, { type: 'intro', round: 1 }];
  R1.forEach((b, bi) => {
    s.push({ type: 'block', bi });
    b.q.forEach((q, qi) => { s.push({ type: 'q', bi, qi }); s.push({ type: 'a', bi, qi }); });
  });
  s.push({ type: 'table', round: 1 });
  s.push({ type: 'intro', round: 2 }, { type: 'r2' }, { type: 'table', round: 2 });
  s.push({ type: 'intro', round: 3 }, { type: 'r3' });
  s.push({ type: 'final' }, { type: 'end' });
  return s;
}

export const qKey = (step) => 'b' + step.bi + 'q' + step.qi;

export const ROUND_NAMES = { 1: '52 вопроса', 2: 'Ответ за 300', 3: 'Продолжи фразу' };

export function stepTitle(step, R1) {
  switch (step.type) {
    case 'lobby': return 'Сбор игроков';
    case 'intro': return 'Раунд ' + step.round + ', заставка';
    case 'block': return 'Блок ' + (step.bi + 1) + ', заставка';
    case 'q': return 'Блок ' + (step.bi + 1) + ', вопрос ' + (step.qi + 1) + ' из ' + R1[step.bi].q.length;
    case 'a': return 'Блок ' + (step.bi + 1) + ', ответ ' + (step.qi + 1);
    case 'table': return 'Таблица после раунда ' + step.round;
    case 'r2': return 'Раунд 2, табло';
    case 'r3': return 'Раунд 3, фразы';
    case 'final': return 'Общая таблица';
    case 'end': return 'Победитель';
    default: return '';
  }
}

// ---------- игроки ----------

export function playerList(players) {
  return Object.entries(players || {})
    .filter(([, p]) => p && p.name)
    .map(([id, p]) => ({ id, name: p.name, num: Number(p.num) || 0, code: p.code || '' }))
    .sort((a, b) => a.num - b.num);
}

export const cleanName = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);

const sameName = (a, b) => cleanName(a).toLowerCase().replace(/ё/g, 'е') === cleanName(b).toLowerCase().replace(/ё/g, 'е');

// Добавить игрока: { players } или { error }. Номер — первый свободный, код — для входа с другого телефона.
export function addPlayer(players, id, rawName, rand = Math.random) {
  const name = cleanName(rawName);
  const all = { ...(players || {}) };
  if (!name) return { error: 'empty' };
  if (all[id]) return { players: all };
  const list = Object.values(all).filter(Boolean);
  if (list.length >= MAX_PLAYERS) return { error: 'full' };
  if (list.some((p) => sameName(p.name, name))) return { error: 'taken' };
  let num = 1;
  while (list.some((p) => Number(p.num) === num)) num++;
  let code;
  do { code = String(1000 + Math.floor(rand() * 9000)); } while (list.some((p) => p.code === code));
  all[id] = { name, num, code };
  return { players: all };
}

export function findByCode(players, raw) {
  const c = String(raw || '').replace(/\D/g, '');
  const hit = c.length === 4 && Object.entries(players || {}).find(([, p]) => p && p.code === c);
  return hit ? hit[0] : null;
}

// ---------- общий счёт ----------

const num = (v) => Number(v) || 0;

export function awardSum(data, round, pid) {
  const byKey = ((data.awards || {})[round]) || {};
  return Object.values(byKey).reduce((s, x) => s + num(x && x[pid]), 0);
}

// Каждые 100 на табло — 1 балл в общий счёт.
export const boardToPoints = (v) => Math.trunc(num(v) / 100) || 0;

export function scoreOf(data, pid) {
  const adj = data.adj || {};
  const r1 = awardSum(data, 'r1', pid) + num((adj.r1 || {})[pid]);
  const board = num((((data.r2 || {}).scores) || {})[pid]);
  const r2 = boardToPoints(board);
  const r3 = awardSum(data, 'r3', pid) + num((adj.r3 || {})[pid]);
  return { r1, board, r2, r3, total: r1 + r2 + r3 };
}

// Таблица с местами. Равные суммы делят место, если их не развёл вопрос про минуты.
export function ranking(data) {
  const tb = tieDiffs(data);
  const rows = playerList(data.players).map((p) => ({ ...p, ...scoreOf(data, p.id), diff: tb[p.id] }));
  const d = (r) => (r.diff == null ? Infinity : r.diff);
  rows.sort((a, b) => b.total - a.total || (d(a) === d(b) ? a.num - b.num : d(a) - d(b)));
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    r.place = prev && prev.total === r.total && d(prev) === d(r) ? prev.place : i + 1;
  });
  return rows;
}

// ---------- ничья: сколько минут до Нового года на Пхукете ----------

export const NEW_YEAR = Date.UTC(2026, 11, 31, 17, 0, 0); // 1 января 2027, 00:00, UTC+7
export const minutesLeft = (at) => Math.max(0, Math.round((NEW_YEAR - at) / 60000));

export function tieDiffs(data) {
  const out = {};
  if (!data.tb || !data.tb.closed) return out;
  Object.entries(data.tb.answers || {}).forEach(([pid, a]) => {
    if (a && a.v != null) out[pid] = Math.abs(num(a.v) - minutesLeft(num(a.at)));
  });
  return out;
}

// ---------- раунд 1 ----------

export function awardsFor(q, answers, players) {
  const out = {};
  playerList(players).forEach((p) => {
    out[p.id] = answers && answers[p.id] != null && Number(answers[p.id]) === q.c ? 1 : 0;
  });
  return out;
}

// ---------- раунд 2 ----------
// Состояние меняется только через r2Act(состояние, игроки, действие, вопросы).
// Возвращает новое состояние или null, если действие сейчас невозможно.
// Перед каждым действием прошлое состояние кладётся в history, поэтому любой шаг отменяется.

export const cellKey = (ti, ci) => ti + '_' + ci;
export function cellOf(R2, key) {
  const [ti, ci] = String(key).split('_').map(Number);
  return R2[ti] && R2[ti].cells[ci];
}
export const priceOf = (cell) => cell.p * (cell.s === 'double' ? 2 : 1);
// Сколько человек могут ответить: правда или нет — один, с вариантами — двое, без вариантов — трое.
export const attemptsOf = (cell) => (cell.tf ? 1 : cell.o ? 2 : 3);
export const answerOf = (cell) => (cell.o ? cell.o[cell.c] : cell.a);

export function nextAfter(list, pid) {
  if (!list.length) return null;
  const i = list.findIndex((p) => p.id === pid);
  return list[(i + 1) % list.length].id;
}

const playedCount = (r2) => Object.keys(r2.played || {}).length;

// Полные круги кончились — остались последние вопросы, их выбирают те, у кого меньше баллов.
export function isLeftover(r2, list, total = 25) {
  return list.length > 0 && playedCount(r2) >= Math.floor(total / list.length) * list.length;
}

function lowest(r2, list) {
  const extra = r2.extra || {};
  const free = list.filter((p) => !extra[p.id]);
  const pool = free.length ? free : list;
  const sc = (p) => num((r2.scores || {})[p.id]);
  return pool.slice().sort((a, b) => sc(a) - sc(b) || a.num - b.num)[0].id;
}

export function r2Act(prev, players, act, R2) {
  const list = playerList(players);
  const base = prev || {};
  if (act.type === 'undo') {
    const h = base.history || [];
    if (!h.length) return null;
    return { ...JSON.parse(h[h.length - 1]), history: h.slice(0, -1) };
  }
  if (!list.length) return null;
  const { history, ...clean } = base;
  const r2 = JSON.parse(JSON.stringify(clean));
  r2.scores = r2.scores || {};
  r2.played = r2.played || {};
  const has = (id) => list.some((p) => p.id === id);
  const add = (id, v) => { r2.scores[id] = num(r2.scores[id]) + v; };
  const o = r2.open;
  const cell = o && cellOf(R2, o.cell);
  if (!has(r2.turn)) r2.turn = list[0].id;

  switch (act.type) {
    case 'open': {
      const c = cellOf(R2, act.cell);
      if (o || !c || r2.played[act.cell]) return null;
      r2.open = { cell: act.cell, chooser: r2.turn, ans: r2.turn, phase: c.s ? 'surprise' : 'q' };
      break;
    }
    case 'surprise': {
      if (!o || o.phase !== 'surprise' || o.done) return null;
      const me = o.chooser;
      const t = act.target;
      if (cell.s === 'gift' || cell.s === 'swap') { if (!has(t) || t === me) return null; }
      if (cell.s === 'flip') r2.scores[me] = -num(r2.scores[me]) || 0;
      if (cell.s === 'luck') add(me, LUCK);
      if (cell.s === 'gift') { add(t, GIFT); if (GIFT_FROM_GIVER) add(me, -GIFT); }
      if (cell.s === 'swap') {
        const mine = num(r2.scores[me]);
        r2.scores[me] = num(r2.scores[t]);
        r2.scores[t] = mine;
      }
      o.done = true;
      if (t) o.target = t;
      break;
    }
    case 'question':
      if (!o || o.phase !== 'surprise' || !o.done) return null;
      o.phase = 'q';
      break;
    case 'right':
      if (!o || o.phase !== 'q') return null;
      add(o.ans, priceOf(cell));
      o.won = o.ans;
      o.phase = 'a';
      break;
    case 'wrong': {
      if (!o || o.phase !== 'q') return null;
      o.tried = [...(o.tried || []), o.ans];
      let next = o.ans;
      do { next = nextAfter(list, next); } while (o.tried.includes(next) && next !== o.ans);
      if (o.tried.length >= attemptsOf(cell) || o.tried.includes(next)) o.phase = 'a';
      else o.ans = next;
      break;
    }
    case 'reveal':
      if (!o || o.phase !== 'q') return null;
      o.phase = 'a';
      break;
    case 'bonus':
      if (!canBonus(o)) return null;
      o.phase = 'b';
      break;
    case 'bonusRight':
    case 'bonusWrong':
      if (!o || o.phase !== 'b') return null;
      o.bonus = act.type === 'bonusRight' ? 'yes' : 'no';
      if (o.bonus === 'yes') add(o.won, BONUS);
      o.phase = 'ba';
      break;
    case 'close': {
      if (!o || (o.phase !== 'a' && o.phase !== 'ba')) return null;
      const wasLeft = isLeftover(r2, list);
      r2.played[o.cell] = o.won || '-';
      if (wasLeft) r2.extra = { ...(r2.extra || {}), [o.chooser]: true };
      delete r2.open;
      r2.turn = isLeftover(r2, list) ? lowest(r2, list) : nextAfter(list, o.chooser);
      break;
    }
    case 'turn':
      if (o || !has(act.pid)) return null;
      r2.turn = act.pid;
      break;
    case 'score':
      if (!has(act.pid) || !Number.isFinite(act.value)) return null;
      r2.scores[act.pid] = Math.trunc(act.value) || 0;
      break;
    default:
      return null;
  }
  r2.history = [...(history || []), JSON.stringify(clean)].slice(-20);
  return r2;
}

// Бонус — только тому, кто сам выбрал вопрос и ответил верно с первого раза.
export function canBonus(o) {
  return !!(o && o.phase === 'a' && o.won && o.won === o.chooser && !(o.tried || []).length);
}

// ---------- раунд 3 ----------

export const pKey = (i) => 'p' + i;
const ANSWER_MAX = 60;

// Как строка выглядит на экране: маленькими буквами, без точки в конце.
// Если игрок повторил последнее слово фразы («на роликах» после «…на»), оно убирается,
// иначе его строка отличалась бы от настоящей.
export function tidyAnswer(raw, phrase) {
  let s = String(raw || '').replace(/\s+/g, ' ').trim().toLowerCase()
    .replace(/^[…."«»“”'\s]+|[…."«»“”'!,;\s]+$/g, '').slice(0, ANSWER_MAX).trim();
  const last = String(phrase || '').replace(/[….\s]+$/g, '').split(' ').pop().toLowerCase();
  if (last && s.startsWith(last + ' ')) s = s.slice(last.length + 1).trim();
  return s;
}

const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return h >>> 0;
}

// Строки для голосования. Порядок случайный, но одинаковый, кто бы его ни считал.
// g — номер группы у одинаковых выдумок: за них авторы голосовать не могут, а голоса складываются.
export function buildLines(phrase, answers, seed) {
  const truth = new RegExp(phrase.stem, 'i');
  const rows = Object.entries(answers || {})
    .map(([by, text]) => ({ by, text: tidyAnswer(text, phrase.t) }))
    .filter((r) => r.text);
  rows.push({ by: 'truth', text: tidyAnswer(phrase.a) });
  rows.sort((a, b) => hash(seed + a.by) - hash(seed + b.by));
  const groups = {};
  rows.forEach((r, i) => {
    const n = norm(r.text);
    if (truth.test(n) || truth.test(r.text)) return;
    if (groups[n] == null) groups[n] = i;
    r.g = groups[n];
  });
  return rows;
}

export function canVote(lines, pid, i) {
  const line = lines[i];
  if (!line || line.by === pid) return false;
  const own = lines.find((l) => l.by === pid);
  return !(own && own.g != null && own.g === line.g);
}

const sameText = (a, b) => norm(a.text) === norm(b.text);

// Отметка ставится сразу на все одинаковые строки.
export function toggleMark(lines, marks, i) {
  const on = !(marks || {})['l' + i];
  const out = { ...(marks || {}) };
  lines.forEach((l, j) => { if (sameText(l, lines[i])) { if (on) out['l' + j] = true; else delete out['l' + j]; } });
  return out;
}

export function truthMarks(lines) {
  return toggleMark(lines, {}, lines.findIndex((l) => l.by === 'truth'));
}

// Написал правду или проголосовал за верную строку: 2. Вместе тоже 2, за правду больше не бывает.
// За выдумку: 1 за каждый голос.
export function scorePhrase(lines, votes, marks, players) {
  const ok = (i) => !!(marks || {})['l' + i];
  const out = {};
  playerList(players).forEach(({ id }) => {
    const own = lines.findIndex((l) => l.by === id);
    const v = (votes || {})[id];
    const r = { truth: 0, vote: 0, fooled: 0 };
    if (own >= 0 && ok(own)) r.truth = 2;
    if (!r.truth && v != null && canVote(lines, id, Number(v)) && ok(Number(v))) r.vote = 2;
    if (own >= 0 && !ok(own)) {
      r.fooled = Object.entries(votes || {}).filter(([pid, x]) =>
        pid !== id && lines[x] && canVote(lines, pid, Number(x)) && sameText(lines[x], lines[own])).length;
    }
    out[id] = { ...r, sum: r.truth + r.vote + r.fooled };
  });
  return out;
}

// ---------- мелочи ----------

export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}
export const points = (n) => fmt(n) + ' ' + plural(n, 'балл', 'балла', 'баллов');
export const fmt = (n) => (n < 0 ? '−' + Math.abs(n) : String(n));
export const signed = (n) => (n > 0 ? '+' + n : fmt(n));
export const clock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
