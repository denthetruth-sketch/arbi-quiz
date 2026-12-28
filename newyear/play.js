// Телефон игрока. Верных ответов здесь нет: вопрос приходит из базы, когда его открывает ведущая.

import * as G from './game.js';
import { ROOM, R, set, runTransaction, get, watch, el, mount, runClocks, snow, now, timeLeft } from './db.js';

const root = document.getElementById('root');
const KEY = 'newyear:' + ROOM + ':player';
let data = {};
let loaded = false;
let my = null;
let error = '';
let byCode = false;
let busy = false;
let pick = null;      // выбранная, но ещё не отправленная строка в третьем раунде
let open = null;      // можно ли сейчас отвечать — чтобы перерисовать экран, когда время вышло
try { my = localStorage.getItem(KEY); } catch (e) { /* приватный режим */ }

const st = () => data.state || {};
const me = () => my && data.players && data.players[my];
const canSend = () => { const l = timeLeft(st()); return l == null || l > 0; };

function enter(id) {
  my = id;
  error = '';
  try { localStorage.setItem(KEY, id); } catch (e) { /* приватный режим */ }
  render();
}

const ERR = {
  empty: 'Напишите своё имя.',
  full: 'Все места заняты. Подойдите к ведущей.',
  taken: 'Такое имя уже есть. Добавьте букву фамилии.'
};

async function guard(fn) {
  if (busy) return;
  busy = true;
  error = '';
  try { await fn(); } catch (e) { error = 'Не получилось. Проверьте интернет и попробуйте ещё раз.'; }
  busy = false;
  render();
}

const join = () => guard(async () => {
  const name = root.querySelector('[data-k=name]').value;
  const id = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  let err = null;
  // транзакция: два человека не получат один номер, даже если войдут одновременно
  const res = await runTransaction(R('players'), (cur) => {
    const r = G.addPlayer(cur, id, name);
    err = r.error || null;
    return r.players;
  });
  if (err || !res.committed) { error = ERR[err] || ERR.empty; return; }
  data = { ...data, players: res.snapshot.val() };
  enter(id);
});

const back = () => guard(async () => {
  const players = (await get(R('players'))).val();
  const id = G.findByCode(players, root.querySelector('[data-k=code]').value);
  if (!id) { error = 'Такого кода нет. Спросите у ведущей.'; return; }
  data = { ...data, players };
  enter(id);
});

const send = (path, v) => guard(async () => { if (canSend()) await set(R(path + '/' + my), v); });

// ---------- экраны ----------

const onEnter = (fn) => (e) => { if (e.key === 'Enter') { e.preventDefault(); fn(); } };
const btn = (text, fn, cls) => el('button', { type: 'button', class: 'btn ' + (cls || 'orange'), onclick: fn, text });
const err = () => el('p', { class: 'err', role: 'alert', text: error });

function login() {
  return [
    el('header', { class: 'ph' }, el('img', { class: 'logo', src: './logo.png', alt: 'Insight Place' })),
    el('main', { class: 'pm mid' },
      el('h1', { class: 'ptitle' }, 'Новогодний ', el('em', { text: 'квиз' })),
      byCode
        ? [el('p', { class: 'psub', text: 'Введите код из четырёх цифр. Он был на вашем телефоне, его видит и ведущая.' }),
          el('input', { 'data-k': 'code', class: 'field', inputmode: 'numeric', maxlength: 4, placeholder: 'Код', 'aria-label': 'Код', autocomplete: 'off', onkeydown: onEnter(back) }),
          err(), btn('Вернуться в игру', back)]
        : [el('p', { class: 'psub', text: 'Каждый играет сам за себя. Напишите имя, его увидят на большом экране.' }),
          el('input', { 'data-k': 'name', class: 'field', maxlength: G.NAME_MAX, placeholder: 'Имя', 'aria-label': 'Имя', autocomplete: 'off', onkeydown: onEnter(join) }),
          err(), btn('Играть', join)],
      btn(byCode ? 'Я ещё не в игре' : 'Я уже в игре', () => { byCode = !byCode; error = ''; render(); }, 'plain'))
  ];
}

function frame(kids, opt = {}) {
  const p = me();
  return [
    el('header', { class: 'ph' }, el('b', { class: 'num', text: p.num }), el('span', { class: 'pname', text: p.name }),
      el('span', { class: 'grow' }), opt.clock ? el('span', { class: 'pclock', 'data-clock': '' }) : el('span', { class: 'pill', text: G.points(G.scoreOf(data, my).total) })),
    opt.clock ? el('div', { class: 'bar' }, el('i', { 'data-bar': '' })) : null,
    el('main', { class: 'pm' + (opt.mid ? ' mid' : '') }, kids, error ? err() : null)
  ];
}
const message = (title, sub, extra) => frame([el('h1', { class: 'ptitle', text: title }), sub && el('p', { class: 'psub', text: sub }), extra], { mid: true });

function question(reveal) {
  const q = st().pub;
  if (!q) return message('Смотрите на экран');
  const mine = ((data.answers || {})[q.k] || {})[my];
  const live = !reveal && canSend();
  const good = reveal && mine != null && Number(mine) === q.c;
  return frame([
    q.img ? el('img', { class: 'pimg', src: './img/' + q.img + '-s.jpg', alt: '' }) : null,
    el('h1', { class: 'pq', text: q.t }),
    el('div', { class: 'popts' }, q.o.map((t, i) => el('button', {
      type: 'button',
      class: 'popt' + (mine != null && Number(mine) === i ? ' mine' : '') + (reveal ? (i === q.c ? ' yes' : ' no') : ''),
      'aria-pressed': String(Number(mine) === i && mine != null),
      disabled: !live, onclick: () => send('answers/' + q.k, i)
    }, el('b', { text: G.LETTERS[i] }), el('span', { text: t })))),
    el('p', { class: 'pnote' + (good ? ' good' : ''), text: reveal
      ? (good ? 'Верно, +1 балл.' : mine == null ? 'Вы не ответили.' : 'Не угадали.')
      : !live ? 'Время вышло.' : mine != null ? 'Ответ принят. Пока идёт время, его можно поменять.' : 'Выберите ответ.' }),
    reveal && q.ex ? el('p', { class: 'psub', text: q.ex }) : null
  ], { clock: !reveal });
}

function round2() {
  const r2 = data.r2 || {};
  const s = G.scoreOf(data, my);
  const o = r2.open;
  const turn = o ? (o.phase === 'q' ? o.ans : null) : r2.turn;
  const title = turn === my ? (o ? 'Отвечаете вы' : 'Ваш ход') : 'Играем вслух';
  return message(title, turn === my && !o ? 'Назовите тему и цену.' : 'Вопросы на большом экране.',
    el('div', { class: 'pscore' }, el('span', { text: 'На табло' }), el('b', { text: G.fmt(s.board) })));
}

function round3() {
  const r3 = data.r3 || {};
  if (r3.cur == null || !r3.pub) return message('Продолжи фразу', 'Допишите фразу так, чтобы вам поверили. Потом ищем, где правда.');
  const k = G.pKey(r3.cur);
  const live = canSend();
  if (r3.phase === 'write') {
    const sent = ((r3.answers || {})[k] || {})[my];
    if (sent != null) return message('Ответ отправлен', '«' + G.tidyAnswer(sent, r3.pub.t) + '»');
    if (!live) return message('Время вышло', 'Голосовать вы всё равно сможете.');
    const go = () => {
      const v = root.querySelector('[data-k^=ans]').value;
      if (!G.tidyAnswer(v, r3.pub.t)) { error = 'Напишите ответ.'; render(); return; }
      send('r3/answers/' + k, v.slice(0, 80));
    };
    return frame([
      el('h1', { class: 'pq', text: r3.pub.t }),
      el('input', { 'data-k': 'ans' + k, class: 'field', maxlength: 60, placeholder: 'Ваше продолжение', 'aria-label': 'Ваше продолжение', autocomplete: 'off', onkeydown: onEnter(go) }),
      btn('Отправить', go),
      el('p', { class: 'pnote', text: 'Отправить можно один раз.' })
    ], { clock: true });
  }
  const lines = (r3.lines || {})[k] || [];
  const vote = ((r3.votes || {})[k] || {})[my];
  if (r3.phase === 'vote' && vote == null && live) {
    if (pick && (pick.k !== k || !G.canVote(lines, my, pick.i))) pick = null;
    return frame([
      el('h1', { class: 'pq small', text: r3.pub.t }),
      el('div', { class: 'popts' }, lines.map((l, i) => {
        const can = G.canVote(lines, my, i);
        return el('button', {
          type: 'button', class: 'popt' + (pick && pick.i === i ? ' mine' : ''), disabled: !can,
          'aria-pressed': String(!!pick && pick.i === i), onclick: () => { pick = { k, i }; render(); }
        }, el('b', { text: i + 1 }), el('span', { text: l.text }), can ? null : el('small', { text: l.by === my ? 'ваш ответ' : 'как у вас' }));
      })),
      el('div', { class: 'stick' }, el('button', { type: 'button', class: 'btn orange', disabled: !pick, text: 'Проголосовать', onclick: () => pick && send('r3/votes/' + k, pick.i) }))
    ], { clock: true });
  }
  if (r3.phase === 'result') {
    const s = G.scorePhrase(lines, (r3.votes || {})[k] || {}, (r3.marks || {})[k] || {}, data.players)[my];
    const why = [s.truth && 'написали правду: +2', s.vote && 'нашли правду: +2', s.fooled && 'поверили в вашу выдумку: +' + s.fooled].filter(Boolean);
    return message(G.signed(s.sum) + ' ' + G.plural(s.sum, 'балл', 'балла', 'баллов'), why.length ? why.join(', ') + '.' : 'В этой фразе без баллов.');
  }
  if (vote != null && lines[vote]) return message('Голос принят', '«' + lines[vote].text + '»');
  return message('Время вышло', 'Смотрите на большой экран.');
}

function tie() {
  const a = (data.tb.answers || {})[my];
  if (a) return message('Ответ отправлен', a.v + ' ' + G.plural(a.v, 'минута', 'минуты', 'минут') + '.');
  if (!canSend()) return message('Время вышло');
  const go = () => {
    const v = root.querySelector('[data-k=tb]').value.replace(/\D/g, '');
    if (!v) { error = 'Напишите число.'; render(); return; }
    send('tb/answers', { v: Number(v.slice(0, 7)), at: now() });
  };
  return frame([
    el('h1', { class: 'pq', text: 'Сколько минут осталось до Нового года на Пхукете?' }),
    el('input', { 'data-k': 'tb', class: 'field', inputmode: 'numeric', maxlength: 7, placeholder: 'Минуты', 'aria-label': 'Минуты', autocomplete: 'off', onkeydown: onEnter(go) }),
    btn('Отправить', go)
  ], { clock: true });
}

function place() {
  const r = G.ranking(data).find((x) => x.id === my);
  return message(r.place + ' место', G.points(r.total) + '.');
}

function view() {
  if (!loaded) return el('main', { class: 'pm mid' }, el('p', { class: 'psub', text: 'Подключаемся.' }));
  if (!me()) return login();
  switch (st().type || 'lobby') {
    case 'lobby': return message('Вы в игре', 'Ваш номер ' + me().num + '. Скоро начнём.',
      el('div', { class: 'pscore' }, el('span', { text: 'Код на случай, если сядет телефон' }), el('b', { text: me().code })));
    case 'q': return question(false);
    case 'a': return question(true);
    case 'r2': return round2();
    case 'r3': return round3();
    case 'final': return data.tb && !data.tb.closed ? tie() : place();
    case 'table': case 'end': return place();
    default: return message('Смотрите на экран', 'Телефон держите под рукой.');
  }
}

const paint = mount(root, view);
let screen = '';
function render() {
  const s = [st().step, (data.r3 || {}).cur, (data.r3 || {}).phase].join();
  if (s !== screen) { screen = s; error = ''; pick = null; scrollTo(0, 0); }
  paint();
}

runClocks(st, G.clock, () => { const c = canSend(); if (c !== open) { open = c; render(); } });
snow(document.getElementById('snow'), 26);
watch((d) => { data = d; loaded = true; render(); });
