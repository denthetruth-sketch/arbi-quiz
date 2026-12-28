// Телефон игрока: ввести имя, отвечать на вопросы и делать ставки. Каждый играет за себя.

import {
  QUIZ, TEAM_NAMES, R, db, ref, onValue, get, set, onConnection, serverNow,
  stepAt, roundOf, questionOf, roundLabel, keyOf, fmtClock, clampBet, el, ROOM, path,
  cleanTeamName, nameTaken, MAX_TEAMS, NAME_MAX, makeTeamCode, findTeamByCode
} from './shared.js';

const root = document.getElementById('root');
const offlineBar = document.getElementById('offline');
const LETTERS = ['A', 'B', 'C', 'D'];
const STORE_KEY = 'insight-ny:' + ROOM + ':player';

let data = {};
let myId = null;
let clockNode = null;
let busy = false;
let loaded = false; // пришёл ли хоть один ответ от базы
let lastSig = null;  // что было на экране в прошлый раз
const drafts = {};   // недоотправленный текст в полях ответа и ставки

try { myId = localStorage.getItem(STORE_KEY); } catch (e) { myId = null; }

onConnection((ok) => { offlineBar.hidden = ok; });

onValue(R(), (snap) => {
  data = snap.val() || {};
  loaded = true;
  render();
});

function me() {
  return myId && data.teams ? data.teams[myId] : null;
}

function timeLeft() {
  const st = data.state || {};
  if (!st.timerEnd) return null;
  return Math.max(0, st.timerEnd - serverNow());
}

function canAnswer() {
  const st = data.state || {};
  if (st.locked) return false;
  const left = timeLeft();
  return left == null || left > 0;
}

function tick() {
  if (clockNode) {
    const left = timeLeft();
    clockNode.textContent = left == null ? '' : fmtClock(left);
    clockNode.classList.toggle('warn', left != null && left <= 10000);
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// ---------- вход в команду ----------

async function claim(raw) {
  if (busy) return;
  const name = cleanTeamName(raw);
  if (!name) { pickError('Напишите своё имя'); return; }
  busy = true;
  try {
    const snap = await get(ref(db, path('teams')));
    const teams = snap.val() || {};
    if (Object.keys(teams).length >= MAX_TEAMS) {
      pickError('Мест больше нет. Подойдите к ведущему.');
      busy = false;
      return;
    }
    if (nameTaken(teams, name)) {
      pickError('Такое имя уже есть. Добавьте фамилию или первую букву фамилии. Если это вы — нажмите «Я уже в игре» ниже.');
      busy = false;
      return;
    }
    const id = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const team = { name, score: 0, joinedAt: Date.now(), code: makeTeamCode(teams) };
    await set(ref(db, path('teams/' + id)), team);
    enterTeam(id, team);
  } catch (e) {
    pickError('Не удалось подключиться. Проверьте интернет и попробуйте ещё раз.');
  }
  busy = false;
  render();
}

// Вернуться в уже существующую команду по её коду — со всем счётом.
async function rejoin(raw) {
  if (busy) return;
  if (String(raw || '').replace(/\D/g, '').length !== 4) { pickError('Код — четыре цифры'); return; }
  busy = true;
  try {
    const snap = await get(ref(db, path('teams')));
    const teams = snap.val() || {};
    const id = findTeamByCode(teams, raw);
    if (!id) {
      pickError('Игрока с таким кодом нет. Код был на вашем телефоне, его можно узнать у ведущего.');
    } else {
      enterTeam(id, teams[id]);
    }
  } catch (e) {
    pickError('Не удалось подключиться. Проверьте интернет и попробуйте ещё раз.');
  }
  busy = false;
  render();
}

function enterTeam(id, team) {
  // не ждём, пока база пришлёт обновление: иначе render() не найдёт команду и забудет её
  data = { ...data, teams: { ...(data.teams || {}), [id]: team } };
  myId = id;
  try { localStorage.setItem(STORE_KEY, id); } catch (e) { /* приватный режим */ }
  pick = null;
}

// Экран ввода строится один раз и дальше только обновляется:
// иначе любое изменение в базе стирало бы набранный текст и закрывало клавиатуру.
let pick = null;

function pickError(text) {
  if (pick) pick.err.textContent = text || '';
}

function buildPick() {
  const input = el('input', {
    type: 'text', maxlength: String(NAME_MAX), placeholder: 'Имя и фамилия',
    autocomplete: 'off', enterkeyhint: 'go'
  });
  input.addEventListener('input', () => pickError(''));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') claim(input.value); });
  const err = el('div', { class: 'play-ctx', style: 'color:var(--danger);letter-spacing:0;min-height:1.2em' });
  const ideas = el('div', { class: 'namegrid' });
  const ideasBox = el('div', {}, [
    el('div', { class: 'play-ctx', style: 'margin:8px 0', text: 'ИЛИ ВОЗЬМИТЕ ГОТОВОЕ' }),
    ideas
  ]);
  const full = el('div', { class: 'big-msg', text: 'Все места заняты' });
  const form = el('div', { style: 'display:flex;flex-direction:column;gap:12px' }, [
    input,
    el('button', { class: 'btn primary wide big', text: 'Войти в игру', onclick: () => claim(input.value) }),
    ideasBox
  ]);

  const codeInput = el('input', {
    type: 'text', inputmode: 'numeric', maxlength: '4', placeholder: 'Ваш код, 4 цифры',
    autocomplete: 'off', enterkeyhint: 'go'
  });
  codeInput.addEventListener('input', () => pickError(''));
  codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') rejoin(codeInput.value); });
  const back = el('div', { style: 'display:none;flex-direction:column;gap:12px' }, [
    el('div', { class: 'play-ctx', style: 'letter-spacing:0', text: 'Код показывался на вашем телефоне после входа. Если не помните — спросите у ведущего.' }),
    codeInput,
    el('button', { class: 'btn primary wide big', text: 'Вернуться в игру', onclick: () => rejoin(codeInput.value) })
  ]);
  const toggle = el('button', { class: 'btn ghost wide', onclick: () => { pick.rejoinMode = !pick.rejoinMode; pickError(''); refreshPick(); } });

  const node = el('div', { class: 'play-body' }, [
    el('div', { class: 'play-ctx', text: 'КАЖДЫЙ ИГРАЕТ ЗА СЕБЯ' }),
    form,
    full,
    back,
    err,
    toggle
  ]);
  const title = el('div', { class: 'nm' });
  const headNode = el('div', { class: 'play-head' }, [title]);
  pick = { node, headNode, title, input, err, ideas, ideasBox, form, full, back, toggle, codeInput, rejoinMode: false };
}

function refreshPick() {
  const teams = data.teams || {};
  const isFull = Object.keys(teams).length >= MAX_TEAMS;
  const back = pick.rejoinMode;
  pick.form.style.display = !back && !isFull ? 'flex' : 'none';
  pick.full.style.display = !back && isFull ? '' : 'none';
  pick.back.style.display = back ? 'flex' : 'none';
  pick.toggle.textContent = back ? 'Нет, я новый игрок' : 'Я уже в игре — вернуться';
  pick.title.textContent = back ? 'Вернуться в игру' : 'Как вас зовут?';
  const free = [];
  pick.ideas.textContent = '';
  free.forEach((n) => pick.ideas.appendChild(el('button', {
    text: n,
    onclick: () => { pick.input.value = n; pickError(''); }
  })));
  pick.ideasBox.style.display = free.length ? '' : 'none';
}

function screenPick() {
  if (!pick) buildPick();
  refreshPick();
  return [pick.headNode, pick.node];
}

// ---------- ответы и ставки ----------

async function sendAnswer(step, value) {
  if (!canAnswer() || busy) return;
  busy = true;
  try {
    await set(ref(db, path('answers/' + keyOf(step) + '/' + myId)), value);
  } catch (e) {
    alert('Ответ не ушёл. Проверьте интернет.');
  }
  busy = false;
  render();
}

async function sendBet(step, value) {
  if (busy) return;
  const st = data.state || {};
  if (st.locked) return;
  busy = true;
  try {
    await set(ref(db, path('bets/' + keyOf(step) + '/' + myId)), value);
  } catch (e) {
    alert('Ставка не ушла. Проверьте интернет.');
  }
  busy = false;
  render();
}

function head(t) {
  return el('div', { class: 'play-head' }, [
    el('div', { class: 'nm', text: t.name }),
    t.code ? el('div', { class: 'code', text: 'код ' + t.code }) : null,
    el('div', { class: 'sc', text: t.score + ' б.' })
  ]);
}

function bodyLobby() {
  const t = me();
  return [
    el('div', { class: 'play-ctx', text: 'ВЫ В ИГРЕ' }),
    el('div', { class: 'big-msg', text: 'Ждём остальных игроков' }),
    t.code ? el('div', { class: 'code-box' }, [
      el('div', { class: 'play-ctx', text: 'ВАШ КОД' }),
      el('b', { text: t.code }),
      el('div', { class: 'play-ctx', style: 'letter-spacing:0', text: 'Если телефон сядет — на другом телефоне откройте ту же ссылку, нажмите «Я уже в игре» и введите этот код.' })
    ]) : null,
    el('div', { class: 'play-ctx', text: 'СМОТРИТЕ НА БОЛЬШОЙ ЭКРАН' })
  ];
}

function bodyRound(step) {
  const r = roundOf(step);
  return [
    el('div', { class: 'play-ctx', text: 'РАУНД ' + r.n }),
    el('div', { class: 'big-msg', text: r.name }),
    el('div', { class: 'play-ctx', text: 'ПРИГОТОВЬТЕСЬ' })
  ];
}

function bodyBet(step) {
  const r = roundOf(step);
  const t = me();
  const key = keyOf(step);
  const mine = ((data.bets || {})[key] || {})[myId];
  const st = data.state || {};

  const out = [el('div', { class: 'play-ctx', text: 'СТАВКА ДО ВОПРОСА' })];

  if (r.betMax != null) {
    const picks = [];
    for (let v = r.betMin; v <= r.betMax; v++) {
      const vv = v;
      picks.push(el('button', {
        class: mine === vv ? 'picked' : '',
        text: String(vv),
        disabled: st.locked ? 'disabled' : null,
        onclick: () => sendBet(step, vv)
      }));
    }
    out.push(el('div', { class: 'big-msg', text: 'Сколько баллов ставим?' }));
    out.push(el('div', { class: 'betpick' }, picks));
  } else {
    const max = t.score;
    if (max <= 0) {
      out.push(el('div', { class: 'big-msg', text: 'У вас 0 баллов — ставить нечего' }));
      out.push(el('div', { class: 'play-ctx', text: 'ИГРАЕМ НА ИНТЕРЕС' }));
      return out;
    }
    const dk = 'bet:' + key;
    const input = el('input', { type: 'number', min: String(r.betMin), max: String(max), value: drafts[dk] != null ? drafts[dk] : String(mine || r.betMin) });
    input.addEventListener('input', () => { drafts[dk] = input.value; });
    out.push(el('div', { class: 'big-msg', text: 'Ставка: от 1 до ' + max }));
    out.push(input);
    out.push(el('button', {
      class: mine != null ? 'btn ghost wide big' : 'btn primary wide big',
      text: mine != null ? 'Изменить ставку' : 'Поставить',
      disabled: st.locked ? 'disabled' : null,
      onclick: () => sendBet(step, clampBet(r, input.value, max))
    }));
  }

  if (mine != null) out.push(el('div', { class: 'ok-msg', text: 'Ставка принята: ' + mine }));
  return out;
}

function bodyQuestion(step) {
  const r = roundOf(step);
  const q = questionOf(step);
  const key = keyOf(step);
  const mine = ((data.answers || {})[key] || {})[myId];
  const open = canAnswer();

  clockNode = el('div', { class: 'play-clock' });
  const out = [
    el('div', { class: 'play-ctx', text: q.tag || roundLabel(r) }),
    clockNode
  ];

  if (r.kind === 'mc') {
    out.push(el('div', { class: 'namegrid' },
      q.options.map((o, i) => el('button', {
        class: 'letterbtn' + (Number(mine) === i ? ' picked' : ''),
        text: LETTERS[i],
        disabled: open ? null : 'disabled',
        onclick: () => sendAnswer(step, i)
      }))
    ));
    out.push(el('div', { class: 'play-ctx', text: 'ТЕКСТ ВАРИАНТОВ — НА БОЛЬШОМ ЭКРАНЕ' }));
  } else {
    const dk = 'ans:' + key;
    const val = drafts[dk] != null ? drafts[dk] : (mine != null ? String(mine) : '');
    const input = q.freeText
      ? el('input', { type: 'text', value: val, placeholder: 'например: 2 недели' })
      : el('input', { type: 'number', step: 'any', value: val, placeholder: 'число' });
    input.addEventListener('input', () => { drafts[dk] = input.value; });
    out.push(el('div', { class: 'play-ctx', text: (q.inputLabel || 'ОТВЕТ') + (q.unit ? ', ' + q.unit : '') }));
    out.push(input);
    // ответ можно поправить, пока приём открыт — как и с кнопками A–D
    out.push(el('button', {
      class: mine != null ? 'btn ghost wide big' : 'btn primary wide big',
      text: mine != null ? 'Изменить ответ' : 'Ответить',
      disabled: open ? null : 'disabled',
      onclick: () => {
        const v = q.freeText ? input.value.trim() : input.value;
        if (v === '') return;
        sendAnswer(step, v);
      }
    }));
  }

  if (mine != null) {
    out.push(el('div', { class: 'ok-msg', text: 'Ответ принят' + (r.kind === 'mc' ? ': ' + LETTERS[Number(mine)] : ': ' + mine) }));
  }
  if (!open) out.push(el('div', { class: 'play-ctx', text: 'ПРИЁМ ОТВЕТОВ ЗАКРЫТ' }));
  return out;
}

function bodyReveal(step) {
  const r = roundOf(step);
  const q = questionOf(step);
  const key = keyOf(step);
  const mine = ((data.answers || {})[key] || {})[myId];
  const verdicts = (data.lastVerdicts || {});
  const applied = data.lastKey === key;
  const ok = applied ? verdicts[myId] === true : null;
  const d = applied ? (data.lastDeltas || {})[myId] : null;

  const out = [el('div', { class: 'play-ctx', text: 'ОТВЕТ' })];
  out.push(el('div', { class: 'big-msg', text: r.kind === 'mc' ? LETTERS[q.correct] + ' — ' + q.options[q.correct] : q.answerLabel }));
  if (mine != null && r.kind === 'mc') {
    out.push(el('div', { class: 'play-ctx', text: 'ВЫ ОТВЕТИЛИ: ' + LETTERS[Number(mine)] }));
  }
  if (ok != null) {
    out.push(el('div', {
      class: 'big-msg',
      style: 'color:' + (ok ? 'var(--orange)' : 'var(--dim)'),
      text: (ok ? 'Верно' : 'Неверно') + (d ? '  ' + (d > 0 ? '+' : '') + d : '')
    }));
  }
  return out;
}

// Место игрока: 1 + сколько игроков набрали больше. При равенстве баллов место общее.
function myPlace() {
  const all = Object.values(data.teams || {}).map((t) => Number(t.score) || 0);
  const mine = Number(me().score) || 0;
  return { place: 1 + all.filter((v) => v > mine).length, total: all.length };
}

function bodyScores() {
  const t = me();
  const p = myPlace();
  return [
    el('div', { class: 'play-ctx', text: 'ВАШ СЧЁТ' }),
    el('div', { class: 'play-clock', text: String(t.score) }),
    el('div', { class: 'big-msg', text: p.place + '-е место из ' + p.total }),
    el('div', { class: 'play-ctx', text: 'ТОП-10 — НА БОЛЬШОМ ЭКРАНЕ' })
  ];
}

function bodyEnd() {
  const t = me();
  const p = myPlace();
  return [
    el('div', { class: 'play-ctx', text: 'ИГРА ОКОНЧЕНА' }),
    el('div', { class: 'play-clock', text: String(t.score) }),
    el('div', { class: 'big-msg', text: p.place + '-е место из ' + p.total }),
    el('div', { class: 'play-ctx', text: 'С НОВЫМ ГОДОМ' })
  ];
}

// ---------- сборка ----------

// Телефону важны только своя команда и общий ход игры. Ответы и ставки других команд
// приходят постоянно — если перерисовывать экран на каждый, у капитана посреди набора
// пропадает фокус и закрывается клавиатура.
function screenSig(st, step) {
  if (!loaded || !me()) return null;
  const key = step.ri != null ? keyOf(step) : null;
  const mine = (kind) => (key ? (((data[kind] || {})[key] || {})[myId]) : null);
  return JSON.stringify([
    myId, me(), st.stepIdx || 0, !!st.locked, st.timerEnd || 0,
    mine('answers'), mine('bets'),
    data.lastKey || null, (data.lastVerdicts || {})[myId], (data.lastDeltas || {})[myId],
    (step.type === 'scoreboard' || step.type === 'end') ? Object.values(data.teams || {}).map((t) => t.score) : null
  ]);
}

function render() {
  const st = data.state || {};
  const step = stepAt(st.stepIdx || 0);
  const sig = screenSig(st, step);
  if (sig != null && sig === lastSig) return;
  lastSig = sig;
  clockNode = null;

  let nodes;
  if (!loaded) {
    // до первого ответа базы ничего не решаем: иначе при перезагрузке
    // телефон потеряет сохранённую команду
    nodes = [
      el('div', { class: 'play-head' }, [el('div', { class: 'nm', text: 'Финансовый квиз' })]),
      el('div', { class: 'play-body' }, [
        el('div', { class: 'big-msg', text: 'Подключаемся…' }),
        el('div', { class: 'play-ctx', text: 'ЭТО ЗАЙМЁТ СЕКУНДУ' })
      ])
    ];
  } else if (!me()) {
    if (myId) { try { localStorage.removeItem(STORE_KEY); } catch (e) {} myId = null; }
    if (pick && pick.node.isConnected) { refreshPick(); return; }
    nodes = screenPick();
  } else {
    let body;
    switch (step.type) {
      case 'lobby': body = bodyLobby(); break;
      case 'round': body = bodyRound(step); break;
      case 'bet': body = bodyBet(step); break;
      case 'question': body = bodyQuestion(step); break;
      case 'reveal': body = bodyReveal(step); break;
      case 'scoreboard': body = bodyScores(); break;
      case 'end': body = bodyEnd(); break;
      case 'transition':
      case 'partner': body = [el('div', { class: 'big-msg', text: 'Смотрите на большой экран' })]; break;
      default: body = bodyLobby();
    }
    nodes = [head(me()), el('div', { class: 'play-body' }, body)];
  }

  root.textContent = '';
  nodes.filter(Boolean).forEach((n) => root.appendChild(n));
}

render();
