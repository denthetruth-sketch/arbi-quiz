// Большой экран. Показывает игру; нажимать можно только кнопки табло во втором раунде.

import { R1, R2 } from './data.js';
import * as G from './game.js';
import { ROOM, QUERY, R, set, update, watch, el, mount, runClocks, snow, tree } from './db.js';

const root = document.getElementById('root');
const STEPS = G.buildSteps(R1);
let data = {};
const st = () => data.state || {};
const step = () => STEPS[Math.min(STEPS.length - 1, st().step || 0)];
const list = () => G.playerList(data.players);
const byId = (id) => list().find((p) => p.id === id) || { name: '', num: '' };

// ---------- каркас ----------

function head(right, dark) {
  return el('header', { class: 'top' },
    el('img', { class: 'logo', src: dark ? './logo-white.png' : './logo.png', alt: 'Insight Place' }),
    el('span', { class: 'grow' }),
    right && el('span', { class: 'pill', text: right }));
}
const bar = () => el('div', { class: 'bar' }, el('i', { 'data-bar': '' }));
const clockBig = () => el('div', { class: 'clock', 'data-clock': '' });
const tag = (p) => el('b', { class: 'num', text: p.num });

function dark(kids, side) {
  return el('section', { class: 'screen dark grain' }, head(null, true),
    el('div', { class: 'hero' }, el('div', { class: 'hero-l' }, kids), side || tree()));
}

function whoDone(label, done) {
  const l = list();
  return el('footer', { class: 'who' },
    el('span', { class: 'who-l', text: label + ' ' + l.filter((p) => done[p.id] != null).length + ' из ' + l.length }),
    l.map((p) => el('span', { class: 'chip' + (done[p.id] != null ? ' on' : '') }, tag(p), p.name)));
}

// ---------- экраны ----------

let qrCache;
function qr(url) {
  if (!qrCache) {
    const q = window.qrcode(0, 'M');
    q.addData(url);
    q.make();
    qrCache = q.createDataURL(12, 0);
  }
  return qrCache;
}

function lobby() {
  const url = location.href.replace(/board\.html.*$/, 'play.html') + QUERY;
  const l = list();
  return dark([
    el('p', { class: 'eyebrow', text: '29 декабря, 11:00' }),
    el('h1', { class: 'display' }, 'Новогодний ', el('em', { text: 'квиз' })),
    el('p', { class: 'lead', text: 'Наведите камеру на код и напишите своё имя. Каждый играет сам за себя.' }),
    el('div', { class: 'joined' },
      l.length ? l.map((p) => el('span', { class: 'chip big' }, tag(p), p.name)) : el('span', { class: 'chip big ghost', text: 'Ждём игроков' }))
  ], el('div', { class: 'qr' }, el('img', { src: qr(url), alt: 'QR-код для входа' }), el('span', { text: url.replace(/^https?:\/\//, '') })));
}

const INTRO = {
  1: ['Три блока: вопросы, кадры из фильмов, ёлки.', 'Отвечаете со своего телефона.', 'Верный ответ: 1 балл.'],
  2: ['Выбираете тему и цену, на ответ 15 секунд.', 'За ошибку баллы не снимаются.', 'Ответили с первого раза: бонусный вопрос.', 'Каждые 100 на табло: 1 балл в общий счёт.'],
  3: ['Допишите фразу так, чтобы вам поверили. Потом ищем, где правда.', 'Нашли или сами написали правду: 2 балла.', 'Поверили в вашу выдумку: по баллу за каждого.']
};
const rules = (a) => el('ul', { class: 'rules' }, a.map((t) => el('li', { text: t })));

const intro = (s) => dark([
  el('p', { class: 'eyebrow', text: 'Раунд ' + s.round }),
  el('h1', { class: 'display', text: G.ROUND_NAMES[s.round] }),
  rules(INTRO[s.round])
]);

const block = (s) => {
  const b = R1[s.bi];
  const n = b.q.length;
  return dark([
    el('p', { class: 'eyebrow', text: 'Раунд 1, блок ' + (s.bi + 1) }),
    el('h1', { class: 'display', text: b.name }),
    rules([b.intro, n + ' ' + G.plural(n, 'вопрос', 'вопроса', 'вопросов') + ', на ответ ' + b.sec + ' секунд.'])
  ]);
};

function question(s, reveal) {
  const b = R1[s.bi];
  const q = b.q[s.qi];
  const ans = (data.answers || {})[G.qKey(s)] || {};
  const right = list().filter((p) => ans[p.id] != null && Number(ans[p.id]) === q.c);
  const opts = el('div', { class: 'opts n' + q.o.length }, q.o.map((t, i) =>
    el('div', { class: 'opt' + (reveal ? (i === q.c ? ' yes' : ' no') : '') },
      el('b', { text: G.LETTERS[i] }), el('span', { text: t }))));
  const ex = reveal && q.ex && el('p', { class: 'explain', text: q.ex });
  const title = el('h2', { class: 'question', text: q.t });
  return el('section', { class: 'screen' + (q.img ? ' with-img' : '') },
    head('Блок ' + (s.bi + 1) + ' · ' + (s.qi + 1) + ' из ' + b.q.length),
    reveal ? el('div', { class: 'bar off' }) : bar(),
    q.img
      ? el('div', { class: 'split fit' },
        el('div', { class: 'photo' }, el('img', { src: './img/' + q.img + '.jpg', alt: '' })),
        el('div', { class: 'col' }, reveal ? null : clockBig(), title, opts, ex))
      : el('div', { class: 'col wide fit' },
        el('div', { class: 'qrow' }, title, reveal ? null : clockBig()), opts, ex),
    reveal
      ? el('footer', { class: 'who' }, el('span', { class: 'who-l', text: right.length ? 'Угадали' : 'Никто не угадал' }),
        right.map((p) => el('span', { class: 'chip on' }, tag(p), p.name)))
      : whoDone('Ответили', ans));
}

function table(s) {
  const rows = G.ranking(data);
  const cols = s.type === 'final'
    ? [['Раунд 1', (r) => G.fmt(r.r1)], ['Раунд 2', (r) => G.fmt(r.r2)], ['Раунд 3', (r) => G.fmt(r.r3)], ['Сумма', (r) => G.fmt(r.total)]]
    : s.round === 2
      ? [['Раунд 1', (r) => G.fmt(r.r1)], ['Табло', (r) => G.fmt(r.board)], ['Раунд 2', (r) => G.fmt(r.r2)], ['Сумма', (r) => G.fmt(r.total)]]
      : [['Баллы', (r) => G.fmt(r.r1)]];
  if (s.type === 'final' && data.tb && !data.tb.closed) return tie();
  return el('section', { class: 'screen' }, head(s.type === 'final' ? 'Все раунды' : 'Раунд ' + s.round),
    el('h2', { class: 'section', text: s.type === 'final' ? 'Общая таблица' : 'После раунда ' + s.round }),
    el('div', { class: 'table', style: '--c:' + cols.length },
      el('div', { class: 'tr-h' }, el('span'), el('span'), cols.map(([n]) => el('span', { text: n }))),
      rows.map((r) => el('div', { class: 'tr-r' + (r.place === 1 && r.total > 0 ? ' first' : '') },
        el('b', { class: 'place', text: r.place }),
        el('span', { class: 'nm' }, r.name, r.diff != null && s.type === 'final' && rows.some((x) => x !== r && x.total === r.total)
          ? el('small', { text: 'ошибка ' + r.diff + ' ' + G.plural(r.diff, 'минута', 'минуты', 'минут') }) : null),
        cols.map(([, f], i) => el('span', { class: i === cols.length - 1 ? 'sum' : '', text: f(r) }))))));
}

const tie = () => el('section', { class: 'screen' }, head('Ничья'), bar(),
  el('div', { class: 'col wide fit' }, el('div', { class: 'qrow' },
    el('h2', { class: 'question', text: 'Сколько минут осталось до Нового года на Пхукете?' }), clockBig()),
  el('p', { class: 'explain', text: 'Без часов и телефона. Напишите число, побеждает самый близкий ответ.' })),
  whoDone('Написали', data.tb.answers || {}));

function end() {
  const rows = G.ranking(data);
  const win = rows.filter((r) => r.place === 1);
  const rest = rows.filter((r) => r.place === 2 || r.place === 3);
  if (!win.length) return dark([el('h1', { class: 'display', text: 'С Новым годом' })]);
  return dark([
    el('p', { class: 'eyebrow', text: win.length > 1 ? 'Победители' : 'Победитель' }),
    el('h1', { class: 'display' + (win.length > 1 ? ' small' : ''), text: win.map((r) => r.name).join(', ') }),
    el('p', { class: 'lead', text: G.points(win[0].total) }),
    el('div', { class: 'joined' }, rest.map((r) => el('span', { class: 'chip big' }, el('b', { class: 'num', text: r.place }), r.name + ' · ' + G.fmt(r.total)))),
    el('p', { class: 'lead wish', text: 'С Новым годом. Спасибо, что играли.' })
  ]);
}

// ---------- раунд 2 ----------

function openCell(cell) {
  if (step().type !== 'r2') return;
  const next = G.r2Act(data.r2, data.players, { type: 'open', cell }, R2);
  if (next) { set(R('r2'), next); update(R('state'), { timerEnd: null, timerDur: null }); }
}

function players2(cur) {
  const sc = (data.r2 || {}).scores || {};
  return el('footer', { class: 'p2' }, list().map((p) =>
    el('div', { class: 'p2c' + (p.id === cur ? ' cur' : '') },
      el('span', { class: 'p2n' }, tag(p), el('span', { text: p.name })),
      el('b', { text: G.fmt(sc[p.id] || 0) }))));
}

function round2() {
  const r2 = data.r2 || {};
  const o = r2.open;
  if (!o) {
    const turn = byId(r2.turn);
    return el('section', { class: 'screen r2' }, head(turn.name ? 'Выбирает №' + turn.num + ', ' + turn.name : 'Ответ за 300'),
      el('div', { class: 'grid' }, R2.map((t, ti) => el('div', { class: 'gc' },
        el('div', { class: 'theme', text: t.name }),
        t.cells.map((c, ci) => {
          const k = G.cellKey(ti, ci);
          return el('button', { class: 'cell', type: 'button', disabled: !!(r2.played || {})[k], onclick: () => openCell(k), text: c.p });
        })))),
      players2(r2.turn));
  }
  const cell = G.cellOf(R2, o.cell);
  const theme = R2[o.cell.split('_')[0]].name;
  const who = byId(o.phase === 'q' ? o.ans : o.won || o.chooser);
  const label = theme + ' · ' + G.priceOf(cell);

  if (o.phase === 'surprise') {
    const s = G.SURPRISES[cell.s];
    const me = byId(o.chooser);
    const sc = (r2.scores || {});
    const t = o.target && byId(o.target);
    let res = null;
    if (o.done) {
      res = {
        flip: me.name + ': теперь ' + G.fmt(sc[o.chooser] || 0) + '.',
        luck: me.name + ' получает ' + G.LUCK + '.',
        gift: t && me.name + ' дарит ' + G.GIFT + '. Получает ' + t.name + '.',
        swap: t && me.name + ' и ' + t.name + ' поменялись баллами.',
        double: 'Цена вопроса: ' + G.priceOf(cell) + '.'
      }[cell.s];
    }
    return el('section', { class: 'screen r2' }, head(theme + ' · ' + cell.p),
      el('div', { class: 'plate' }, el('span', { text: 'Сюрприз' }), el('h2', { text: s.name }), el('p', { text: res || s.text })),
      players2(o.chooser));
  }
  const bonus = o.phase === 'b' || o.phase === 'ba';
  const shown = o.phase === 'a' || o.phase === 'ba';
  const answer = bonus ? cell.ba : G.answerOf(cell);
  let verdict = null;
  if (o.phase === 'a') verdict = o.won ? who.name + ': +' + G.priceOf(cell) : 'Никто не ответил';
  if (o.phase === 'ba') verdict = o.bonus === 'yes' ? who.name + ': +' + G.BONUS : 'Бонус не взят';
  return el('section', { class: 'screen r2' }, head(bonus ? 'Бонусный вопрос · ' + G.BONUS : label), shown ? el('div', { class: 'bar off' }) : bar(),
    el('div', { class: 'col wide fit' },
      el('div', { class: 'qrow' }, el('div', null,
        cell.tf && !bonus ? el('p', { class: 'eyebrow', text: 'Правда или нет?' }) : null,
        theme === 'Что общего?' ? el('p', { class: 'eyebrow', text: 'Что общего?' }) : null,
        el('h2', { class: 'question', text: bonus ? cell.b : cell.t })), shown ? null : clockBig()),
      !bonus && cell.o ? el('div', { class: 'opts n3' }, cell.o.map((x, i) =>
        el('div', { class: 'opt' + (shown ? (i === cell.c ? ' yes' : ' no') : '') }, el('b', { text: G.LETTERS[i] }), el('span', { text: x })))) : null,
      shown && (bonus || !cell.o) ? el('div', { class: 'opt yes solo' }, el('span', { text: answer })) : null,
      shown && !bonus && cell.ex ? el('p', { class: 'explain', text: cell.ex }) : null,
      el('p', { class: 'verdict' }, shown ? verdict : ['Отвечает ', el('b', { text: '№' + who.num + ', ' + who.name })])),
    players2(who.id));
}

// ---------- раунд 3 ----------

function round3() {
  const r3 = data.r3 || {};
  if (r3.cur == null || !r3.pub) {
    return dark([el('p', { class: 'eyebrow', text: 'Раунд 3' }), el('h1', { class: 'display', text: 'Приготовьте телефоны' })]);
  }
  const k = G.pKey(r3.cur);
  const phrase = r3.pub.t;
  if (r3.phase === 'write') {
    return el('section', { class: 'screen' }, head('Продолжите фразу'), bar(),
      el('div', { class: 'col wide fit' }, el('div', { class: 'qrow' }, el('h2', { class: 'question', text: phrase }), clockBig())),
      whoDone('Отправили', (r3.answers || {})[k] || {}));
  }
  const lines = (r3.lines || {})[k] || [];
  const votes = (r3.votes || {})[k] || {};
  const marks = (r3.marks || {})[k] || {};
  const res = r3.phase === 'result';
  const sc = res ? G.scorePhrase(lines, votes, marks, data.players) : {};
  return el('section', { class: 'screen' },
    head(res ? 'Правда' : r3.phase === 'vote' ? 'Где правда?' : 'Голоса собраны'), r3.phase === 'vote' ? bar() : el('div', { class: 'bar off' }),
    el('div', { class: 'col wide fit' },
      el('div', { class: 'qrow' }, el('h2', { class: 'question mid', text: phrase }), r3.phase === 'vote' ? clockBig() : null),
      el('div', { class: 'lines' + (lines.length > 5 ? ' two' : '') }, lines.map((l, i) => {
        const v = list().filter((p) => votes[p.id] != null && Number(votes[p.id]) === i);
        const ok = marks['l' + i];
        return el('div', { class: 'line' + (res ? (ok ? ' yes' : ' no') : '') },
          el('b', { text: i + 1 }),
          el('div', null, el('span', { class: 'lt', text: l.text }),
            res ? el('small', { text: (l.by === 'truth' ? 'настоящий ответ' : byId(l.by).name) + (v.length ? ' · выбрали: ' + v.map((p) => p.name).join(', ') : '') }) : null));
      }))),
    res
      ? el('footer', { class: 'who' }, list().map((p) => ({ p, s: (sc[p.id] || {}).sum || 0 })).sort((a, b) => b.s - a.s)
        .map(({ p, s }) => el('span', { class: 'chip' + (s ? ' on' : '') }, tag(p), p.name + ' ' + G.signed(s))))
      : whoDone('Проголосовали', votes));
}

// ---------- сборка ----------

function view() {
  const s = step();
  switch (s.type) {
    case 'lobby': return lobby();
    case 'intro': return intro(s);
    case 'block': return block(s);
    case 'q': return question(s, false);
    case 'a': return question(s, true);
    case 'r2': return round2();
    case 'r3': return round3();
    case 'table': case 'final': return table(s);
    default: return end();
  }
}

const paint = mount(root, view);
let shownKey = null;
function render() {
  paint();
  const s = st();
  const o = (data.r2 || {}).open;
  const key = [s.step, step().type === 'r2' ? (o ? o.cell + o.phase + (o.done || '') : '') : '', step().type === 'r3' ? (data.r3 || {}).cur + (data.r3 || {}).phase : ''].join();
  if (key !== shownKey) {
    shownKey = key;
    const sec = root.firstElementChild;
    if (sec) sec.classList.add('enter');
  }
  document.body.classList.toggle('is-dark', !!root.querySelector('.dark'));
  fit();
  preload();
}

// Длинный текст уменьшается ступеньками, пока не поместится.
function fit() {
  const box = root.querySelector('.fit');
  if (!box) return;
  let f = 1;
  box.style.setProperty('--fit', 1);
  while (f > 0.5 && (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth > box.clientWidth + 1)) {
    f -= 0.04;
    box.style.setProperty('--fit', f.toFixed(2));
  }
}
addEventListener('resize', fit);
document.fonts.ready.then(fit);

// Все картинки загружаются заранее, чтобы кадр появился сразу.
const keep = [];
let preloaded = false;
function preload() {
  if (preloaded) return;
  preloaded = true;
  R1.forEach((b) => b.q.forEach((q) => { if (q.img) { const i = new Image(); i.src = './img/' + q.img + '.jpg'; keep.push(i); } }));
}

// ---------- звук ----------
// Браузер разрешает звук только после нажатия, поэтому кнопка нажимается один раз после открытия.

const btn = document.getElementById('sound');
let audio = null;
btn.addEventListener('click', () => {
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  audio.resume().then(() => { btn.hidden = true; beep(880, 0.12); });
});
function beep(f, len) {
  if (!audio || audio.state !== 'running') return;
  const t = audio.currentTime;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.frequency.value = f;
  g.gain.setValueAtTime(0.25, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + len);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + len);
}
let lastSec = null;
runClocks(st, G.clock, (left) => {
  const sec = left == null ? null : Math.ceil(left / 1000);
  if (sec !== lastSec) {
    if (lastSec != null && sec != null && sec < lastSec) {
      if (sec === 0) beep(330, 0.5);
      else beep(sec <= 5 ? 1320 : 990, sec <= 5 ? 0.09 : 0.04);
    }
    lastSec = sec;
  }
});

snow(document.getElementById('snow'), 90);
watch((d) => { data = d; render(); });
if (ROOM !== 'MAIN') document.title = ROOM + ' · ' + document.title;
