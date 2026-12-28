// Табло на проекторе. Только показывает состояние, ничего не пишет.

import {
  QUIZ, MAX_TEAMS, DEFAULT_ROOM, R, onValue, onConnection, serverNow,
  stepAt, roundOf, questionOf, roundLabel, keyOf,
  fmtClock, sortedTeams, ranked, el, ROOM
} from './shared.js';

const root = document.getElementById('root');
const offlineBar = document.getElementById('offline');
const LETTERS = ['A', 'B', 'C', 'D'];

let data = {};
let clockNodes = [];

onConnection((ok) => { offlineBar.hidden = ok; });

onValue(R(), (snap) => {
  data = snap.val() || {};
  render();
});

// ---------- каркас ----------

function head(ctx) {
  return el('div', { class: 'bhead' }, [
    el('div', { class: 'ip-word' }, [el('b', { text: 'INSIGHT' }), el('span', { text: 'PLACE' })]),
    el('div', { class: 'grow' }),
    el('div', { class: 'bctx', text: ctx || QUIZ.title })
  ]);
}

function foot(right) {
  return el('div', { class: 'bfoot' }, [
    el('span', { text: 'insightplaces.com' }),
    el('span', { class: 'mid', text: 'INSIGHT PLACE · ПХУКЕТ' }),
    el('div', { class: 'grow' }),
    el('span', { class: 'right', text: right || QUIZ.footer || '' })
  ]);
}

function timerBar() {
  const bar = el('div', { class: 'bbar' }, [el('i', {})]);
  clockNodes.push({ kind: 'bar', node: bar });
  return bar;
}

function timerClock() {
  const c = el('div', { class: 'clock', text: '—' });
  clockNodes.push({ kind: 'clock', node: c });
  return c;
}

// ---------- звук таймера ----------
// Браузер не даёт сайту играть звук, пока по странице не кликнули,
// поэтому звук включается кнопкой в углу табло — один раз после открытия.

const SOUND_KEY = 'insight-ny:board-sound';
let audio = null;
let soundOn = false;
let lastTickSec = null;
try { soundOn = localStorage.getItem(SOUND_KEY) === '1'; } catch (e) { soundOn = false; }

const soundBtn = el('button', { class: 'sound-btn', onclick: toggleSound });
document.body.appendChild(soundBtn);

function soundReady() {
  return soundOn && audio && audio.state === 'running';
}

function paintSoundBtn() {
  soundBtn.textContent = soundReady() ? '🔊 Звук' : soundOn ? '🔈 Нажмите для звука' : '🔇 Звук';
  soundBtn.classList.toggle('on', soundReady());
}

function toggleSound() {
  if (soundOn && soundReady()) {
    soundOn = false;
  } else {
    soundOn = true;
    if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
    audio.resume().then(paintSoundBtn);
  }
  try { localStorage.setItem(SOUND_KEY, soundOn ? '1' : '0'); } catch (e) { /* приватный режим */ }
  paintSoundBtn();
}
paintSoundBtn();

let noise = null;
function playTick(tock, loud) {
  if (!soundReady()) return;
  if (!noise) {
    noise = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.05), audio.sampleRate);
    const ch = noise.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
  }
  const t = audio.currentTime;
  const src = audio.createBufferSource();
  src.buffer = noise;
  const bp = audio.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = tock ? 2200 : 3200;
  bp.Q.value = 6;
  const g = audio.createGain();
  g.gain.setValueAtTime(loud ? 1.6 : 0.8, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
  src.connect(bp).connect(g).connect(audio.destination);
  src.start(t);
  src.stop(t + 0.05);
}

function tickClocks() {
  const st = data.state || {};
  const end = st.timerEnd || 0;
  const dur = (st.timerDur || 0) * 1000;
  const left = end ? Math.max(0, end - serverNow()) : 0;
  const warn = end > 0 && left <= 10000 && left > 0;

  // тик раз в секунду, пока идёт таймер; последние 10 секунд — громче
  const running = end > 0 && left > 0 && !st.locked;
  const sec = running ? Math.ceil(left / 1000) : null;
  if (sec !== lastTickSec) {
    if (sec != null && lastTickSec != null) playTick(sec % 2 === 0, sec <= 10);
    lastTickSec = sec;
  }

  clockNodes.forEach(({ kind, node }) => {
    if (kind === 'clock') {
      node.textContent = end ? fmtClock(left) : '—';
      node.classList.toggle('warn', warn);
    } else {
      const pct = end && dur ? Math.max(0, Math.min(100, (left / dur) * 100)) : 0;
      node.firstChild.style.width = pct + '%';
      node.classList.toggle('warn', warn);
    }
  });
  requestAnimationFrame(tickClocks);
}
requestAnimationFrame(tickClocks);

// ---------- экраны ----------

function screenLobby() {
  const teams = sortedTeams(data.teams);
  const joinUrl = location.href.replace(/board\.html.*$/, 'play.html') + (ROOM !== DEFAULT_ROOM ? '?room=' + ROOM : '');

  // игроков может быть много: показываем последних подключившихся, остальные — числом
  const SHOW = 36;
  const recent = teams.slice(-SHOW);
  const rows = recent.map((t) => el('div', { class: 'join-row' }, [el('i', {}), el('span', { text: t.name })]));
  if (teams.length > SHOW) rows.unshift(el('div', { class: 'join-row more' }, [el('span', { text: 'и ещё ' + (teams.length - SHOW) })]));
  if (!teams.length) rows.push(el('div', { class: 'join-row empty' }, [el('i', {}), el('span', { text: 'ждём первых игроков…' })]));

  const qrImg = el('img', { alt: '', src: './qr.png' });
  qrImg.onerror = () => { qrImg.replaceWith(el('div', { class: 'qr-url', text: joinUrl })); };

  return [
    head(QUIZ.date || ''),
    el('div', { class: 'lobby' }, [
      el('div', { class: 'lobby-left' }, [
        QUIZ.eyebrow ? el('div', { class: 'lobby-eyebrow', text: QUIZ.eyebrow }) : null,
        el('h1', { class: 'lobby-title serif', text: QUIZ.title }),
        el('p', { class: 'lobby-sub', text: QUIZ.subtitle }),
        el('div', { class: 'lobby-how', text: 'Наведите камеру на QR-код, впишите имя и отвечайте со своего телефона.' })
      ]),
      el('div', { class: 'lobby-right' }, [
        el('div', { class: 'qr-card' }, [qrImg]),
        el('div', { class: 'join-card' }, [
          el('div', { class: 'join-head' }, [
            el('div', { class: 'lbl', text: 'ПОДКЛЮЧИЛИСЬ' }),
            el('div', { class: 'grow' }),
            el('b', { text: String(teams.length) })
          ]),
          el('div', { class: 'join-list' }, rows)
        ])
      ])
    ]),
    foot()
  ];
}

function screenRound(step) {
  const r = roundOf(step);
  const stats = (r.stats || []).map((s) =>
    el('div', { class: 'rstat' }, [el('b', { text: s.v }), el('span', { text: s.l })])
  );
  if (r.note) stats.push(el('div', { class: 'rnote' }, [
    el('b', { text: r.note.title }),
    el('span', { text: r.note.text })
  ]));

  return [
    head(),
    el('div', { class: 'bbody', style: 'gap:2rem;justify-content:center' }, [
      el('div', { class: 'chip out', style: 'align-self:flex-start', text: 'РАУНД ' + r.n }),
      el('h1', { class: 'rtitle serif', text: r.name }),
      el('p', { class: 'rintro', text: r.intro }),
      el('div', { class: 'rstats', style: 'margin-top:1rem' }, stats)
    ]),
    foot()
  ];
}

function screenBet(step) {
  const r = roundOf(step);
  const bets = (data.bets || {})[keyOf(step)] || {};
  const teams = sortedTeams(data.teams);

  const cards = (teams.length > 12 ? [] : teams).map((t) => {
    const done = bets[t.id] != null;
    return el('div', { class: 'bet-team' + (done ? ' done' : '') }, [
      el('div', { class: 'nm', text: t.name }),
      el('div', { class: 'st', text: done ? 'СТАВКА ПРИНЯТА' : 'думает…' })
    ]);
  });

  const range = r.betMax == null ? 'от 1 до всех своих баллов' : 'от ' + r.betMin + ' до ' + r.betMax + ' баллов';

  return [
    head(roundLabel(r) + ' · СТАВКИ'),
    el('div', { class: 'bbody', style: 'gap:2.5rem;justify-content:center;align-items:center;text-align:center' }, [
      el('h1', { class: 'rtitle serif', text: 'ДЕЛАЕМ СТАВКУ' }),
      el('p', { class: 'rintro', style: 'text-align:center', text: 'Вопрос вы ещё не видели. Ставка ' + range + ' — и назад её уже не забрать.' }),
      el('div', { class: 'bet-grid' }, cards),
      el('div', { class: 'counter', style: 'font-size:1.25rem', text: Object.keys(bets).length + ' / ' + teams.length + ' поставили' })
    ]),
    foot('СТАВКА ДЕЛАЕТСЯ ДО ВОПРОСА')
  ];
}

function statusStrip(step) {
  const answers = (data.answers || {})[keyOf(step)] || {};
  const teams = sortedTeams(data.teams);
  const chips = (teams.length > 14 ? [] : teams).map((t) => {
    const on = answers[t.id] != null;
    return el('div', { class: 'tchip' + (on ? ' on' : '') }, [el('i', {}), el('span', { text: t.name })]);
  });
  return el('div', { class: 'status' }, [
    el('div', { class: 'lbl', text: 'ОТВЕТИЛИ' }),
    ...chips,
    el('div', { class: 'grow' }),
    el('div', { class: 'counter', text: Object.keys(answers).length + ' / ' + teams.length })
  ]);
}

function screenQuestion(step) {
  const r = roundOf(step);
  const q = questionOf(step);
  const isMc = r.kind === 'mc';

  const qhead = el('div', { class: 'qhead' }, [
    el('div', { class: 'chip out', text: q.tag || ((isMc ? 'ВОПРОС ' : 'СТАВКА ') + (step.qi + 1)) }),
    el('div', { class: 'grow' }),
    isMc
      ? el('div', { class: 'chip pts' }, [
          el('b', { text: String(r.points) }),
          el('span', { text: r.points === 1 ? 'БАЛЛ' : 'БАЛЛА' })
        ])
      : el('div', { class: 'chip', text: 'СТАВКА НА КОНУ' }),
    timerClock()
  ]);

  const body = [];
  if (isMc) {
    body.push(el('div', { class: 'opts' }, q.options.map((o, i) =>
      el('div', { class: 'opt' }, [
        el('div', { class: 'letter', text: LETTERS[i] }),
        el('div', { class: 'body', text: o })
      ])
    )));
  } else {
    body.push(el('div', {
      style: 'flex-grow:1;display:flex;align-items:center;justify-content:center;background:var(--card);border:1px solid var(--line);border-radius:1rem;padding:2rem;'
    }, [
      el('div', {
        style: 'font-size:1.375rem;color:var(--dim);font-style:italic;text-align:center'
      }, ['Вариантов ответа нет — команда фиксирует свой ответ на телефоне'])
    ]));
  }

  return [
    head(roundLabel(r)),
    timerBar(),
    qhead,
    el('h1', { class: 'qtext' + (q.text.length > 260 ? ' xsmall' : q.text.length > 180 ? ' small' : ''), text: q.text }),
    ...body,
    statusStrip(step),
    foot()
  ];
}

function screenReveal(step) {
  const r = roundOf(step);
  const q = questionOf(step);
  const isMc = r.kind === 'mc';

  const nodes = [
    head(roundLabel(r) + ' · ОТВЕТ'),
    el('div', { class: 'chip out', style: 'align-self:flex-start', text: 'ОТВЕТ' })
  ];

  if (isMc) {
    nodes.push(el('div', { class: 'answer' }, [
      el('div', { class: 'letter', text: LETTERS[q.correct] }),
      el('div', { class: 'body', text: q.options[q.correct] })
    ]));
  } else {
    nodes.push(el('div', { class: 'answer' }, [
      el('div', { class: 'body', style: 'font-size:calc(2.75rem * var(--fit, 1))', text: q.answerLabel })
    ]));
  }

  nodes.push(el('div', { style: 'display:flex;flex-direction:column;gap:.75rem;margin-top:1.5rem;flex-grow:1' }, [
    el('div', { class: 'explain-lbl', text: 'РАЗБОР' }),
    el('p', { class: 'explain', text: q.explain }),
    q.source ? el('div', { class: 'source', text: 'Источник: ' + q.source }) : null
  ]));

  nodes.push(foot('ТЕПЕРЬ ПОНЯТНО'));
  return nodes;
}

// Место: 1 + сколько игроков набрали больше. При равенстве баллов место общее.
const placeOf = (all, t) => 1 + all.filter((x) => x.score > t.score).length;

function screenScoreboard(step) {
  const all = ranked(data.teams);
  const list = all.slice(0, 10);
  const rows = list.map((t, i) => {
    return el('div', { class: 'srow' + (placeOf(all, t) === 1 ? ' lead' : '') }, [
      el('div', { class: 'pos', text: String(placeOf(all, t)) }),
      el('div', { class: 'nm', text: t.name }),
      el('div', { class: 'sc', text: String(t.score) })
    ]);
  });

  return [
    head('ТАБЛО'),
    el('div', { class: 'bbody', style: 'gap:1.5rem;justify-content:center' }, [
      el('h1', { class: 'rtitle serif', style: 'font-size:3.5rem', text: 'Топ-10 после раунда ' + roundOf(step).n }),
      el('div', { class: 'scores' + (rows.length > 5 ? ' two' : '') }, rows.length ? rows : [el('div', { class: 'rintro', text: 'Игроков пока нет' })]),
      all.length > 10 ? el('div', { class: 'counter', style: 'font-size:1.125rem', text: 'Всего игроков: ' + all.length + '. Своё место каждый видит на телефоне.' }) : null
    ]),
    foot()
  ];
}

function screenTransition() {
  return [
    head('ПЕРЕХОД'),
    el('div', { class: 'quote' }, [
      el('div', { class: 'quote-mark', text: '“' }),
      el('div', { style: 'width:4rem;height:2px;background:var(--orange)' }),
      el('p', { class: 'quote-text', text: QUIZ.transition })
    ]),
    foot()
  ];
}

function screenPartner() {
  return [
    head('О ПАРТНЁРЕ'),
    el('div', { class: 'bbody', style: 'gap:1.75rem;justify-content:center' }, [
      el('div', { class: 'chip out', style: 'align-self:flex-start', text: QUIZ.partner ? QUIZ.partner.label || '' : '' }),
      el('h1', { class: 'serif', style: 'margin:0;font-size:3.25rem;line-height:1.1', text: QUIZ.partner.title }),
      el('div', { class: 'pgrid' }, QUIZ.partner.items.map((it) =>
        el('div', { class: 'pcard' }, [
          el('div', { class: 'n', text: it.n }),
          el('div', {}, [el('b', { text: it.title }), el('span', { text: it.text })])
        ])
      ))
    ]),
    foot()
  ];
}

function screenEnd() {
  const list = ranked(data.teams);
  const top = list[0];
  return [
    head('СПАСИБО'),
    el('div', { class: 'bbody', style: 'gap:1.75rem;justify-content:center' }, [
      top
        ? el('div', { class: 'winner' }, [
            el('div', { class: 'lbl', text: 'ПОБЕДИТЕЛЬ КВИЗА' }),
            el('div', { class: 'nm serif', text: top.name }),
            el('div', { class: 'sc', text: top.score + ' баллов' })
          ])
        : el('h1', { class: 'rtitle serif', text: QUIZ.ending.title }),
      el('div', { class: 'scores', style: 'flex-grow:0' },
        list.slice(1, 4).map((t) =>
          el('div', { class: 'srow' }, [
            el('div', { class: 'pos', text: String(placeOf(list, t)) }),
            el('div', { class: 'nm', text: t.name }),
            el('div', { class: 'sc', text: String(t.score) })
          ])
        )
      ),
      el('div', { class: 'next-box' }, [
        el('div', { class: 'lbl', text: QUIZ.ending.nextLabel }),
        el('p', { text: QUIZ.ending.next })
      ])
    ]),
    foot()
  ];
}

// ---------- сборка ----------

function render() {
  clockNodes = [];
  const st = data.state || {};
  const step = stepAt(st.stepIdx || 0);

  let nodes;
  switch (step.type) {
    case 'lobby': nodes = screenLobby(); break;
    case 'round': nodes = screenRound(step); break;
    case 'bet': nodes = screenBet(step); break;
    case 'question': nodes = screenQuestion(step); break;
    case 'reveal': nodes = screenReveal(step); break;
    case 'scoreboard': nodes = screenScoreboard(step); break;
    case 'transition': nodes = screenTransition(); break;
    case 'partner': nodes = screenPartner(); break;
    case 'end': nodes = screenEnd(); break;
    default: nodes = screenLobby();
  }

  // заставки — тёмные, со снегом; вопросы и счёт — на светлой «бумаге»
  const dark = ['lobby', 'round', 'transition', 'end'].includes(step.type);
  document.body.classList.toggle('dark', dark);

  root.textContent = '';
  nodes.filter(Boolean).forEach((n) => root.appendChild(n));
  fitText();
}

// ---------- снег на тёмных заставках ----------

const snow = document.createElement('canvas');
snow.className = 'snow';
document.body.prepend(snow);
const flakes = [];
function sizeSnow() {
  snow.width = innerWidth * devicePixelRatio;
  snow.height = innerHeight * devicePixelRatio;
  flakes.length = 0;
  const n = Math.round(innerWidth * innerHeight / 9000);
  for (let i = 0; i < n; i++) {
    flakes.push({ x: Math.random(), y: Math.random(), r: .6 + Math.random() * 2.2, v: .00025 + Math.random() * .0007, d: Math.random() * 6.28 });
  }
}
sizeSnow();
window.addEventListener('resize', sizeSnow);
(function fall() {
  const c = snow.getContext('2d');
  c.clearRect(0, 0, snow.width, snow.height);
  if (document.body.classList.contains('dark')) {
    const k = devicePixelRatio;
    flakes.forEach((f) => {
      f.y += f.v; f.d += .01;
      if (f.y > 1.02) { f.y = -.02; f.x = Math.random(); }
      const x = (f.x + Math.sin(f.d) * .004) * snow.width;
      c.globalAlpha = .25 + f.r / 4;
      c.fillStyle = '#fff';
      c.beginPath(); c.arc(x, f.y * snow.height, f.r * k, 0, 6.283); c.fill();
    });
  }
  requestAnimationFrame(fall);
})();

// Вопрос, варианты и ответ — крупным шрифтом. Если длинный вопрос не влезает
// на экран проектора, их шрифт уменьшается ступеньками, пока всё не поместится.
function fitText() {
  let fit = 1;
  root.style.setProperty('--fit', '1');
  while (fit > 0.5 && root.scrollHeight > root.clientHeight + 1) {
    fit -= 0.05;
    root.style.setProperty('--fit', fit.toFixed(2));
  }
}

window.addEventListener('resize', fitText);

render();
