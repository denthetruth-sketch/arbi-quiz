// Пульт ведущей. Меняет экраны, начисляет баллы, видит ответы. Держите открытым один пульт.

import { R1, R2, R3, R3_MAIN } from './data.js';
import * as G from './game.js';
import { ROOM, QUERY, R, set, update, watch, el, mount, runClocks, now, timeLeft } from './db.js';

const root = document.getElementById('root');
const STEPS = G.buildSteps(R1);
let data = {};
let loaded = false;
let menu = false;

const st = () => data.state || {};
const idx = () => Math.min(STEPS.length - 1, st().step || 0);
const step = () => STEPS[idx()];
const list = () => G.playerList(data.players);
const byId = (id) => list().find((p) => p.id === id) || { name: '—', num: '' };
const r3 = () => data.r3 || {};
const run = (sec) => ({ timerEnd: now() + sec * 1000, timerDur: sec });
const stop = { timerEnd: null, timerDur: null };

// ---------- ход игры ----------

function pubOf(s, reveal) {
  const q = R1[s.bi].q[s.qi];
  const p = { k: G.qKey(s), t: q.t, o: q.o, img: q.img || null };
  return reveal ? { ...p, c: q.c, ex: q.ex || null } : p;
}

function go(i) {
  const n = Math.max(0, Math.min(STEPS.length - 1, i));
  const s = STEPS[n];
  const state = { step: n, type: s.type, ...stop };
  const up = {};
  if (s.type === 'q') Object.assign(state, run(R1[s.bi].sec), { pub: pubOf(s) });
  if (s.type === 'a') {
    state.pub = pubOf(s, true);
    up['awards/r1/' + G.qKey(s)] = G.awardsFor(R1[s.bi].q[s.qi], (data.answers || {})[G.qKey(s)], data.players);
  }
  if (s.type === 'r2' && !(data.r2 || {}).turn && list().length) up['r2/turn'] = list()[0].id;
  up.state = state;
  menu = false;
  update(R(), up);
}

function r2(act) {
  const next = G.r2Act(data.r2, data.players, act, R2);
  if (!next) return;
  const up = { r2: next };
  if (act.type !== 'score' && act.type !== 'turn') {
    // ошибся — следующий отвечает сразу, поэтому время идёт заново
    const again = act.type === 'wrong' && next.open.phase === 'q';
    Object.assign(up, { 'state/timerEnd': again ? now() + G.ANSWER_SEC * 1000 : null, 'state/timerDur': again ? G.ANSWER_SEC : null });
  }
  update(R(), up);
}

function startPhrase(i) {
  const k = G.pKey(i);
  if ((r3().done || {})[k] && !confirm('Эту фразу уже сыграли. Сыграть заново? Её баллы обнулятся.')) return;
  const up = { 'r3/cur': i, 'r3/phase': 'write', 'r3/pub': { t: R3[i].t }, ['awards/r3/' + k]: null };
  ['answers', 'votes', 'lines', 'marks', 'done'].forEach((x) => { up['r3/' + x + '/' + k] = null; });
  const t = run(G.WRITE_SEC);
  update(R(), { ...up, 'state/timerEnd': t.timerEnd, 'state/timerDur': t.timerDur });
}

function toVote() {
  const i = r3().cur;
  const k = G.pKey(i);
  const t = run(G.VOTE_SEC);
  update(R(), {
    'r3/phase': 'vote', ['r3/lines/' + k]: G.buildLines(R3[i], (r3().answers || {})[k], ROOM + k),
    'state/timerEnd': t.timerEnd, 'state/timerDur': t.timerDur
  });
}

function toJudge() {
  const k = G.pKey(r3().cur);
  update(R(), {
    'r3/phase': 'judge', ['r3/marks/' + k]: (r3().marks || {})[k] || G.truthMarks(r3().lines[k]),
    'state/timerEnd': null, 'state/timerDur': null
  });
}

function award() {
  const k = G.pKey(r3().cur);
  const res = G.scorePhrase(r3().lines[k], (r3().votes || {})[k], (r3().marks || {})[k], data.players);
  const pts = {};
  Object.entries(res).forEach(([id, x]) => { pts[id] = x.sum; });
  update(R(), { ['awards/r3/' + k]: pts, 'r3/phase': 'result', ['r3/done/' + k]: true });
}

// Само: закрыть приём, когда ответили все или вышло время. Секунда запаса — на дорогу последнего ответа.
function auto() {
  if (!loaded) return;
  const s = step();
  const ended = st().timerEnd && now() > st().timerEnd + 1000;
  if (s.type === 'r3' && r3().cur != null) {
    const k = G.pKey(r3().cur);
    const all = (x) => list().length > 0 && list().every((p) => (x || {})[p.id] != null);
    if (r3().phase === 'write' && (ended || all((r3().answers || {})[k]))) toVote();
    else if (r3().phase === 'vote' && (ended || all((r3().votes || {})[k]))) toJudge();
  }
  if (s.type === 'a') {
    // ответ, долетевший в последний момент или введённый с пульта, тоже считается
    const key = G.qKey(s);
    const want = G.awardsFor(R1[s.bi].q[s.qi], (data.answers || {})[key], data.players);
    const have = ((data.awards || {}).r1 || {})[key] || {};
    if (Object.keys(want).some((id) => want[id] !== have[id])) set(R('awards/r1/' + key), want);
  }
}

// ---------- кусочки интерфейса ----------

const btn = (text, fn, cls, off) => el('button', { type: 'button', class: 'btn sm ' + (cls || 'light'), onclick: fn, disabled: !!off, text });
const panel = (title, ...kids) => el('section', { class: 'panel' }, title && el('h2', { text: title }), kids);
const row = (...kids) => el('div', { class: 'row' }, kids);
const note = (t) => el('p', { class: 'note', text: t });
const tag = (p) => el('b', { class: 'num', text: p.num });

function timer(sec) {
  return row(el('span', { class: 'cclock', 'data-clock': '–:––' }),
    btn('Старт ' + sec + ' с', () => update(R('state'), run(sec)), 'dark'),
    btn('+15 с', () => update(R('state'), { timerEnd: Math.max(now(), st().timerEnd || 0) + 15000, timerDur: Math.ceil((timeLeft(st()) || 0) / 1000) + 15 })),
    btn('Стоп', () => update(R('state'), { timerEnd: now() })));
}

function nav() {
  const i = idx();
  const jumps = [['Старт', 0], ['Раунд 1', 1], ['Блок 2', STEPS.findIndex((s) => s.type === 'block' && s.bi === 1)], ['Блок 3', STEPS.findIndex((s) => s.type === 'block' && s.bi === 2)],
    ['Раунд 2', STEPS.findIndex((s) => s.type === 'intro' && s.round === 2)], ['Раунд 3', STEPS.findIndex((s) => s.type === 'intro' && s.round === 3)],
    ['Итоги', STEPS.findIndex((s) => s.type === 'final')]];
  return el('section', { class: 'panel navp' },
    el('div', { class: 'where' }, el('b', { text: G.stepTitle(step(), R1) }),
      el('span', { text: i + 1 < STEPS.length ? 'Дальше: ' + G.stepTitle(STEPS[i + 1], R1) : 'Это последний экран' })),
    row(btn('Назад', () => go(i - 1), 'light', i === 0), btn('Вперёд', () => go(i + 1), (['r2', 'r3'].includes(step().type) ? 'light' : 'orange') + ' wide', i === STEPS.length - 1), btn('Перейти', () => { menu = !menu; render(); })),
    menu ? row(jumps.map(([t, n]) => btn(t, () => go(n), n === i ? 'dark' : 'light'))) : null);
}

function round1() {
  const s = step();
  const q = R1[s.bi].q[s.qi];
  const k = G.qKey(s);
  const ans = (data.answers || {})[k] || {};
  return panel('Ответы: ' + list().filter((p) => ans[p.id] != null).length + ' из ' + list().length,
    s.type === 'q' ? timer(R1[s.bi].sec) : null,
    el('p', { class: 'qh', text: q.t }),
    el('p', { class: 'ah', text: G.LETTERS[q.c] + '. ' + q.o[q.c] }), q.ex ? note(q.ex) : null,
    el('div', { class: 'rows' }, list().map((p) => {
      const a = ans[p.id];
      return el('div', { class: 'prow' }, tag(p), el('span', { class: 'pn', text: p.name }),
        el('div', { class: 'mini' }, q.o.map((_, i) => el('button', {
          type: 'button', 'aria-label': p.name + ': ' + G.LETTERS[i], class: a != null && Number(a) === i ? 'on' : '',
          onclick: () => set(R('answers/' + k + '/' + p.id), i), text: G.LETTERS[i]
        }))));
    })),
    note('Завис телефон: выберите ответ за игрока здесь.'));
}

function round2() {
  const s = data.r2 || {};
  const o = s.open;
  const undo = btn('Отменить последнее', () => r2({ type: 'undo' }), 'light', !(s.history || []).length);
  if (!list().length) return panel('Табло', note('Нет игроков.'));
  if (!o) {
    const turn = byId(s.turn);
    const left = G.isLeftover(s, list());
    return panel('Выбирает №' + turn.num + ', ' + turn.name,
      left ? note('Последние вопросы: выбирают те, у кого меньше баллов.') : null,
      el('div', { class: 'cgrid' }, R2.map((t, ti) => el('div', null, el('span', { text: t.name }), t.cells.map((c, ci) => {
        const k = G.cellKey(ti, ci);
        return el('button', { type: 'button', disabled: !!(s.played || {})[k], onclick: () => r2({ type: 'open', cell: k }), text: c.p + (c.s ? ' ·' : '') });
      })))),
      note('Точка — под кнопкой сюрприз. На большом экране её не видно.'),
      el('p', { class: 'lbl', text: 'Передать ход' }),
      row(list().map((p) => btn(p.num + ' ' + p.name, () => r2({ type: 'turn', pid: p.id }), p.id === s.turn ? 'dark' : 'light'))),
      row(undo));
  }
  const cell = G.cellOf(R2, o.cell);
  const title = R2[o.cell.split('_')[0]].name + ', ' + cell.p;
  const chooser = byId(o.chooser);
  if (o.phase === 'surprise') {
    const x = G.SURPRISES[cell.s];
    const need = cell.s === 'gift' || cell.s === 'swap';
    return panel(title, el('p', { class: 'qh', text: 'Сюрприз: ' + x.name }), note(x.text),
      o.done ? row(btn('К вопросу', () => r2({ type: 'question' }), 'orange wide'))
        : need ? [el('p', { class: 'lbl', text: chooser.name + (cell.s === 'gift' ? ' дарит' : ' меняется с') }),
          row(list().filter((p) => p.id !== o.chooser).map((p) => btn(p.num + ' ' + p.name, () => r2({ type: 'surprise', target: p.id }), 'dark')))]
          : row(btn('Применить: ' + chooser.name, () => r2({ type: 'surprise' }), 'orange wide')),
      row(undo));
  }
  const bonus = o.phase === 'b' || o.phase === 'ba';
  const tried = (o.tried || []).length;
  const body = [el('p', { class: 'qh', text: bonus ? 'Бонус: ' + cell.b : cell.t }),
    !bonus && cell.o ? note(cell.o.map((t, i) => G.LETTERS[i] + '. ' + t).join('   ')) : null,
    el('p', { class: 'ah', text: bonus ? cell.ba : G.answerOf(cell) }), !bonus && cell.ex ? note(cell.ex) : null];
  if (o.phase === 'q') {
    return panel(title, body, timer(G.ANSWER_SEC),
      el('p', { class: 'lbl', text: 'Отвечает №' + byId(o.ans).num + ', ' + byId(o.ans).name + '. Попытка ' + (tried + 1) + ' из ' + Math.min(G.attemptsOf(cell), list().length) }),
      row(btn('Верно, +' + G.priceOf(cell), () => r2({ type: 'right' }), 'orange wide'), btn('Неверно или молчит', () => r2({ type: 'wrong' }), 'dark wide')),
      row(btn('Показать ответ', () => r2({ type: 'reveal' })), undo));
  }
  if (o.phase === 'b') {
    return panel(title, body, timer(G.ANSWER_SEC), el('p', { class: 'lbl', text: 'Отвечает ' + byId(o.won).name }),
      row(btn('Верно, +' + G.BONUS, () => r2({ type: 'bonusRight' }), 'orange wide'), btn('Неверно', () => r2({ type: 'bonusWrong' }), 'dark wide')), row(undo));
  }
  return panel(title, body,
    G.canBonus(o) ? row(btn('Бонусный вопрос', () => r2({ type: 'bonus' }), 'orange wide'), btn('К табло без бонуса', () => r2({ type: 'close' })))
      : row(btn('К табло', () => r2({ type: 'close' }), 'orange wide')),
    row(undo));
}

function round3() {
  const x = r3();
  const done = x.done || {};
  const active = x.cur != null && !done[G.pKey(x.cur)];
  const next = [...R3_MAIN, ...R3.map((_, i) => i).filter((i) => !R3_MAIN.includes(i))].find((i) => !done[G.pKey(i)]);
  const pick = panel('Фразы',
    active ? null : next != null ? row(btn((R3_MAIN.includes(next) ? 'Открыть фразу ' : 'Запасная фраза ') + (next + 1), () => startPhrase(next), 'orange wide')) : null,
    el('div', { class: 'rows' }, R3.map((p, i) => el('div', { class: 'prow' }, el('b', { class: 'num' + (done[G.pKey(i)] ? ' off' : ''), text: i + 1 }),
      el('span', { class: 'pn', text: p.a + (R3_MAIN.includes(i) ? '' : ' (запасная)') }),
      btn(done[G.pKey(i)] ? 'Сыграна' : 'Открыть', () => startPhrase(i), 'light', active && i === x.cur)))));
  if (x.cur == null) return pick;

  const k = G.pKey(x.cur);
  const p = R3[x.cur];
  const lines = (x.lines || {})[k] || [];
  const votes = (x.votes || {})[k] || {};
  const answers = (x.answers || {})[k] || {};
  const marks = (x.marks || {})[k] || {};
  const top = [el('p', { class: 'qh', text: p.t }), el('p', { class: 'ah', text: p.a }), note('Тоже засчитываем: ' + p.also + '.')];
  const name = 'Фраза ' + (x.cur + 1);

  if (x.phase === 'write') {
    const wait = list().filter((q) => answers[q.id] == null);
    return [panel(name + ': отправили ' + (list().length - wait.length) + ' из ' + list().length, top, timer(G.WRITE_SEC),
      row(btn('Показать ответы сейчас', toVote)),
      wait.length ? el('p', { class: 'lbl', text: 'Завис телефон: ввести ответ за игрока' }) : null,
      el('div', { class: 'rows' }, wait.map((q) => {
        const key = 'h' + k + q.id;
        return el('div', { class: 'prow' }, tag(q), el('span', { class: 'pn', text: q.name }),
          el('input', { 'data-k': key, class: 'field sm', maxlength: 60, 'aria-label': 'Ответ за ' + q.name }),
          btn('ОК', () => { const v = root.querySelector('[data-k="' + key + '"]').value; if (G.tidyAnswer(v, p.t)) set(R('r3/answers/' + k + '/' + q.id), v); }));
      })))];
  }
  if (x.phase === 'vote') {
    const wait = list().filter((q) => votes[q.id] == null);
    return [panel(name + ': голосов ' + (list().length - wait.length) + ' из ' + list().length, top, timer(G.VOTE_SEC),
      row(btn('Закрыть голосование', toJudge)),
      wait.length ? el('p', { class: 'lbl', text: 'Завис телефон: номер строки за игрока' }) : null,
      el('div', { class: 'rows' }, wait.map((q) => el('div', { class: 'prow' }, tag(q), el('span', { class: 'pn', text: q.name }),
        el('div', { class: 'mini' }, lines.map((l, i) => el('button', {
          type: 'button', title: l.text, 'aria-label': q.name + ': строка ' + (i + 1), disabled: !G.canVote(lines, q.id, i),
          onclick: () => set(R('r3/votes/' + k + '/' + q.id), i), text: i + 1
        })))))))];
  }
  const judge = x.phase === 'judge';
  const res = G.scorePhrase(lines, votes, marks, data.players);
  return [panel(name + (judge ? ': отметьте верные строки' : ': баллы начислены'), top,
    el('div', { class: 'rows' }, lines.map((l, i) => {
      const v = list().filter((q) => votes[q.id] != null && Number(votes[q.id]) === i).map((q) => q.name);
      return el('button', {
        type: 'button', class: 'mark' + (marks['l' + i] ? ' on' : ''), disabled: !judge, 'aria-pressed': String(!!marks['l' + i]),
        onclick: () => set(R('r3/marks/' + k), G.toggleMark(lines, marks, i))
      }, el('i'), el('span', null, l.text, el('small', { text: (l.by === 'truth' ? 'настоящий ответ' : byId(l.by).name) + (v.length ? ' · голоса: ' + v.join(', ') : '') })));
    })),
    note(list().map((q) => q.name + ' ' + G.signed(res[q.id].sum)).join(', ')),
    judge ? row(btn('Начислить баллы', award, 'orange wide')) : row(btn('Исправить отметки', () => update(R('r3'), { phase: 'judge', ['done/' + k]: null }))),
    el('p', { class: 'lbl', text: 'История' }), note(p.story)), judge ? null : pick];
}

function tiePanel() {
  const t = data.tb;
  return panel('Ничья за призовое место',
    note('Каждый пишет, сколько минут осталось до Нового года на Пхукете. Часы и телефон для подсказки нельзя. Места разойдутся по точности.'),
    t && !t.closed ? [timer(45), row(btn('Показать результат', () => update(R(), { 'tb/closed': true, 'state/timerEnd': null, 'state/timerDur': null }), 'orange wide'))]
      : row(btn('Задать вопрос', () => { const r = run(45); update(R(), { tb: { on: true }, 'state/timerEnd': r.timerEnd, 'state/timerDur': r.timerDur }); }, 'dark'), t ? btn('Убрать результат', () => set(R('tb'), null)) : null));
}

// ---------- игроки и ручная правка ----------

function saveScore(kind, id, raw) {
  const v = Number(String(raw).replace('−', '-').replace(/[^0-9-]/g, ''));
  if (!Number.isFinite(v)) return;
  if (kind === 'r2') r2({ type: 'score', pid: id, value: v });
  else set(R('adj/' + kind + '/' + id), v - G.awardSum(data, kind, id));
}

function drop(id) {
  const p = byId(id);
  if (!confirm('Удалить игрока ' + p.name + ' вместе с баллами?')) return;
  const up = { ['players/' + id]: null, ['adj/r1/' + id]: null, ['adj/r3/' + id]: null, ['r2/scores/' + id]: null };
  if ((data.r2 || {}).turn === id && list().length > 1) up['r2/turn'] = G.nextAfter(list(), id);
  update(R(), up);
}

function people() {
  const rows = G.ranking(data).sort((a, b) => a.num - b.num);
  const cell = (kind, r, v) => {
    const key = 's' + kind + r.id;
    const save = (e) => { if (e.target.value !== e.target.defaultValue) { const x = e.target.value; e.target.value = e.target.defaultValue; saveScore(kind, r.id, x); } };
    return el('input', { 'data-k': key, class: 'field sm n', value: v, 'aria-label': r.name + ', ' + kind, onchange: save });
  };
  return panel('Игроки: ' + rows.length + ' из ' + G.MAX_PLAYERS,
    rows.length ? el('div', { class: 'scores' },
      ['', '', 'Р1', 'Табло', 'Р3', 'Сумма', ''].map((t) => el('span', { class: 'lbl', text: t })),
      rows.map((r) => [tag(r), el('span', { class: 'pn' }, r.name, el('small', { text: 'код ' + r.code })),
        cell('r1', r, r.r1), cell('r2', r, r.board), cell('r3', r, r.r3), el('b', { text: G.fmt(r.total) }),
        el('button', { type: 'button', class: 'x', 'aria-label': 'Удалить ' + r.name, onclick: () => drop(r.id), text: '×' })])) : note('Пока никто не вошёл.'),
    note('Любую цифру можно поправить: введите новую и нажмите Enter. В «Табло» можно уйти в минус.'));
}

const GAME = { answers: null, awards: null, adj: null, r2: null, r3: null, tb: null, state: { step: 0, type: 'lobby' } };
function danger() {
  return panel('Новая игра',
    row(btn('Обнулить счёт', () => { if (confirm('Обнулить весь счёт и вернуться к началу? Игроки останутся.')) update(R(), GAME); }),
      btn('Удалить всех игроков', () => { if (confirm('Удалить всех игроков и весь счёт?')) update(R(), { ...GAME, players: null }); })),
    note('После репетиции удалите игроков: номера раздаются заново.'));
}

function view() {
  if (!loaded) return el('p', { class: 'note', text: 'Подключаемся.' });
  const t = step().type;
  return [
    el('header', { class: 'ctop' }, el('img', { class: 'logo', src: './logo.png', alt: 'Insight Place' }), el('span', { class: 'grow' }),
      el('a', { class: 'pill', href: './board.html' + QUERY, target: '_blank', text: 'Большой экран' })),
    nav(),
    el('div', { class: 'cols' },
      el('div', null, t === 'q' || t === 'a' ? round1() : t === 'r2' ? round2() : t === 'r3' ? round3() : t === 'final' ? tiePanel() : null),
      el('div', null, people(), danger()))
  ];
}

const render = mount(root, view);
runClocks(st, G.clock);
setInterval(auto, 300);
watch((d) => { data = d; loaded = true; render(); });
if (ROOM !== 'MAIN') document.title = ROOM + ' · ' + document.title;
