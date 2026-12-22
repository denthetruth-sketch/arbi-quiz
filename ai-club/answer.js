// Телефон гостя. Показывает тот вопрос, который сейчас на экране, и сам переключается вслед за ним.

import { EVENT, SLIDES } from './config.js';
import { openStore, deviceId, ROOM, el, clampSlide } from './store.js';

const root = document.getElementById('root');
const offlineBar = document.getElementById('offline');
const DEVICE = deviceId();
const MINE_KEY = 'aiclub:mine:' + ROOM;

let store = null;
let slide = -1;

// свои ответы помним в браузере — чтобы показать «Вы ответили»
function loadMine() {
  try { return JSON.parse(localStorage.getItem(MINE_KEY)) || {}; } catch (e) { return {}; }
}
function saveMine(m) {
  try { localStorage.setItem(MINE_KEY, JSON.stringify(m)); } catch (e) { /* приватный режим */ }
}
let mine = loadMine();

function top() {
  return el('div', { class: 'ph-top' }, [
    el('span', { class: 's-dot' }),
    el('span', { class: 'ph-brand', text: EVENT.title }),
    el('span', { class: 'grow' }),
    el('span', { class: 'ph-date', text: EVENT.date })
  ]);
}

function render() {
  const s = SLIDES[slide];
  root.replaceChildren(top());
  if (s.type === 'talk') renderWait(s);
  else if (s.type === 'quote') renderQuote();
  else if (s.type === 'join') renderJoined();
  else if (s.type === 'community') renderCommunity(s);
  else if (s.kind === 'match') renderMatch(s);
  else if (s.kind === 'percent') renderPercent(s);
  else if (s.type === 'videos') renderWatch(s);
  else if (s.kind === 'multi') renderMulti(s);
  else if (s.kind === 'choice' || s.kind === 'scale' || s.kind === 'duel') renderChoice(s);
  else renderText(s);
  window.scrollTo(0, 0);
}

function renderCommunity(s) {
  root.append(el('div', { class: 'ph-card ph-wait' }, [
    el('div', { class: 'ph-label', text: 'Сообщество' }),
    el('h1', { class: 'ph-talk', text: s.title }),
    el('div', { class: 'ph-hint', text: s.text }),
    s.url ? el('a', { class: 'ph-btn', href: s.url, target: '_blank', rel: 'noopener', text: 'Вступить в Insight Community' }) : null,
    el('div', { class: 'ph-note', text: 'Следующий вопрос появится здесь сам — эту страницу можно не закрывать.' })
  ]));
}

// два поля: «могу помочь» и «ищу помощь» — одной кнопкой уходят оба, если заполнены
function renderMatch(s) {
  const mk = (cfg, side) => {
    const input = el('textarea', { class: 'ph-input', maxlength: String(s.maxLen), rows: '2', placeholder: cfg.placeholder, enterkeyhint: 'next' });
    return { side, input, label: el('div', { class: 'ph-flabel ' + side }, [el('i'), cfg.label]) };
  };
  const fields = [mk(s.give, 'give'), mk(s.seek, 'seek')];
  const btn = el('button', { class: 'ph-btn', text: 'Отправить', disabled: true });
  const status = el('div', { class: 'ph-status' });
  const mineBox = el('div', { class: 'ph-mine' });

  function paintMine() {
    const l = mine[s.id] || [];
    mineBox.replaceChildren(...(l.length ? [
      el('div', { class: 'ph-mine-t', text: 'Ваши ответы на экране' }),
      ...l.map((x) => el('div', { class: 'ph-mine-i ' + x.side, text: (x.side === 'seek' ? s.seek.short : s.give.short) + ': ' + x.t }))
    ] : []));
  }
  const refresh = () => { btn.disabled = fields.every((f) => !f.input.value.trim()); };
  fields.forEach((f) => f.input.addEventListener('input', refresh));

  btn.addEventListener('click', () => {
    const items = fields
      .map((f) => ({ side: f.side, t: f.input.value.replace(/\s+/g, ' ').trim().slice(0, s.maxLen) }))
      .filter((x) => x.t);
    if (!items.length) return;
    btn.disabled = true;
    btn.textContent = 'Отправляем…';
    status.className = 'ph-status';
    status.textContent = '';
    const job = sendWithTimeout(Promise.all(items.map((x) => store.addText(s.id, x.t, DEVICE, { side: x.side }))));
    job.onSlow(() => { status.textContent = 'Интернет медленный — ответ уйдёт, как только появится связь.'; });
    job.promise.then(() => {
      job.done();
      mine[s.id] = [...(Array.isArray(mine[s.id]) ? mine[s.id] : []), ...items];
      saveMine(mine);
      fields.forEach((f) => { f.input.value = ''; });
      btn.textContent = 'Отправить ещё';
      status.className = 'ph-status ok';
      status.textContent = 'Отправлено — смотрите на экран! Можно добавить ещё.';
      paintMine();
    }).catch((err) => {
      job.done();
      btn.disabled = false;
      btn.textContent = 'Отправить';
      status.className = 'ph-status err';
      status.textContent = 'Не отправилось. Попробуйте ещё раз.' + (err && err.code ? ' (' + err.code + ')' : '');
    });
  });

  root.append(el('div', { class: 'ph-card' }, [
    el('div', { class: 'ph-label', text: 'Вопрос ' + s.n }),
    el('h1', { class: 'ph-q', text: s.title }),
    el('div', { class: 'ph-hint', text: s.hint }),
    fields[0].label, fields[0].input,
    fields[1].label, fields[1].input,
    btn,
    status
  ]), mineBox);
  if ((mine[s.id] || []).length) btn.textContent = 'Отправить ещё';
  paintMine();
}

function renderWatch(s) {
  root.append(el('div', { class: 'ph-card ph-wait' }, [
    el('div', { class: 'ph-label', text: 'Смотрите на экран' }),
    el('h1', { class: 'ph-talk', text: s.title }),
    el('div', { class: 'ph-hint', text: s.hint }),
    el('div', { class: 'ph-note', text: 'Вопрос появится здесь сам — страницу можно не закрывать.' })
  ]));
}

// несколько вариантов: отметил галочками — отправил; можно поменять и отправить снова
function renderMulti(s) {
  const prev = Array.isArray(mine[s.id]) ? mine[s.id] : [];
  const picked = new Set(prev);
  const status = el('div', { class: 'ph-status' + (prev.length ? ' ok' : ''), text: prev.length ? 'Ваш ответ на экране. Можно поменять.' : '' });
  const btn = el('button', { class: 'ph-btn', text: prev.length ? 'Изменить ответ' : 'Отправить', disabled: !picked.size });
  const buttons = s.options.map((label, i) => el('button', {
    class: 'ph-opt check' + (picked.has(i) ? ' on' : ''),
    onclick: () => {
      if (picked.has(i)) picked.delete(i); else picked.add(i);
      buttons[i].classList.toggle('on', picked.has(i));
      btn.disabled = !picked.size;
    }
  }, [el('span', { class: 'ph-box' }), el('span', { text: label })]));

  btn.addEventListener('click', () => {
    const vs = [...picked].sort((a, b) => a - b);
    if (!vs.length) return;
    btn.disabled = true;
    btn.textContent = 'Отправляем…';
    const job = sendWithTimeout(store.setOwn(s.id, { vs }, DEVICE));
    job.onSlow(() => { status.className = 'ph-status'; status.textContent = 'Интернет медленный — ответ уйдёт, как только появится связь.'; });
    job.promise.then(() => {
      job.done();
      mine[s.id] = vs;
      saveMine(mine);
      btn.disabled = false;
      btn.textContent = 'Изменить ответ';
      status.className = 'ph-status ok';
      status.textContent = 'Принято! Смотрите на экран — можно поменять.';
    }).catch((err) => {
      job.done();
      btn.disabled = false;
      btn.textContent = 'Отправить';
      status.className = 'ph-status err';
      status.textContent = 'Не отправилось. Попробуйте ещё раз.' + (err && err.code ? ' (' + err.code + ')' : '');
    });
  });

  root.append(el('div', { class: 'ph-card' }, [
    el('div', { class: 'ph-label', text: 'Вопрос ' + s.n }),
    el('h1', { class: 'ph-q', text: s.title }),
    el('div', { class: 'ph-hint', text: s.hint }),
    el('div', { class: 'ph-opts' }, buttons),
    btn,
    status
  ]));
}

function renderJoined() {
  root.append(el('div', { class: 'ph-card ph-wait' }, [
    el('div', { class: 'ph-label', text: 'Вы подключились' }),
    el('h1', { class: 'ph-talk', text: 'Отлично, вы с нами!' }),
    el('div', { class: 'ph-note', text: 'Первый вопрос появится здесь сам — страницу можно не закрывать.' })
  ]));
}

function renderQuote() {
  const started = SLIDES.slice(0, slide).some((x) => x.type === 'question');
  const more = SLIDES.slice(slide + 1).some((x) => x.type === 'question');
  if (started && !more) {
    root.append(el('div', { class: 'ph-card ph-wait' }, [
      el('div', { class: 'ph-label', text: 'Это всё' }),
      el('h1', { class: 'ph-talk', text: 'Спасибо, что были с нами!' }),
      el('div', { class: 'ph-note', text: 'Вопросов больше не будет. Смотрите на экран.' })
    ]));
    return;
  }
  root.append(el('div', { class: 'ph-card ph-wait' }, [
    el('div', { class: 'ph-label', text: started ? 'Небольшая пауза' : 'Добро пожаловать' }),
    el('h1', { class: 'ph-talk', text: started ? 'Смотрите на экран' : 'Скоро начнём' }),
    el('div', { class: 'ph-note', text: 'Следующий вопрос появится здесь сам — страницу можно не закрывать.' })
  ]));
}

function renderWait(s) {
  const next = SLIDES.slice(slide + 1).find((x) => x.type === 'question');
  root.append(el('div', { class: 'ph-card ph-wait' }, [
    el('div', { class: 'ph-label', text: 'Сейчас доклад ' + s.n }),
    el('h1', { class: 'ph-talk', text: s.title }),
    el('div', { class: 'ph-speaker', text: s.speaker + (s.role ? ' · ' + s.role : '') }),
    el('div', { class: 'ph-note', text: next
      ? 'Следующий вопрос появится здесь сам — страницу можно не закрывать.'
      : 'Спасибо за ответы! Вопросов больше не будет.' })
  ]));
}

function sendWithTimeout(promise) {
  let slow = null;
  return {
    promise,
    onSlow(cb) { slow = setTimeout(cb, 6000); },
    done() { clearTimeout(slow); }
  };
}

function renderText(s) {
  const list = mine[s.id] || [];
  const input = el('textarea', {
    class: 'ph-input',
    maxlength: String(s.maxLen),
    rows: s.maxLen > 60 ? '4' : s.maxLen > 24 ? '2' : '1',
    placeholder: s.placeholder,
    enterkeyhint: 'send'
  });
  const counter = el('span', { class: 'ph-counter', text: '0 / ' + s.maxLen });
  const btn = el('button', { class: 'ph-btn', text: 'Отправить', disabled: true });
  const status = el('div', { class: 'ph-status' });
  const mineBox = el('div', { class: 'ph-mine' });

  function paintMine() {
    const l = mine[s.id] || [];
    mineBox.replaceChildren(...(l.length ? [
      el('div', { class: 'ph-mine-t', text: l.length === 1 ? 'Ваш ответ на экране' : 'Ваши ответы на экране' }),
      ...l.map((t) => el('div', { class: 'ph-mine-i', text: t }))
    ] : []));
  }

  input.addEventListener('input', () => {
    counter.textContent = input.value.length + ' / ' + s.maxLen;
    btn.disabled = input.value.trim().length === 0;
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!btn.disabled) send(); }
  });
  btn.addEventListener('click', send);

  function send() {
    const text = input.value.replace(/\s+/g, ' ').trim().slice(0, s.maxLen);
    if (!text) return;
    btn.disabled = true;
    btn.textContent = 'Отправляем…';
    status.className = 'ph-status';
    status.textContent = '';
    const job = sendWithTimeout(s.single ? store.setOwn(s.id, { t: text }, DEVICE) : store.addText(s.id, text, DEVICE));
    job.onSlow(() => { status.textContent = 'Интернет медленный — ответ уйдёт, как только появится связь.'; });
    job.promise.then(() => {
      job.done();
      mine[s.id] = s.single ? [text] : [...(mine[s.id] || []), text];
      saveMine(mine);
      input.value = '';
      counter.textContent = '0 / ' + s.maxLen;
      btn.textContent = s.single ? 'Изменить' : 'Отправить ещё';
      status.className = 'ph-status ok';
      status.textContent = s.single
        ? 'Привет, ' + text + '! Смотрите на экран.'
        : 'Отправлено — смотрите на экран! Можно добавить ещё.';
      paintMine();
    }).catch((err) => {
      job.done();
      btn.disabled = false;
      btn.textContent = 'Отправить';
      status.className = 'ph-status err';
      status.textContent = 'Не отправилось. Попробуйте ещё раз.' + (err && err.code ? ' (' + err.code + ')' : '');
    });
  }

  root.append(el('div', { class: 'ph-card' }, [
    el('div', { class: 'ph-label', text: 'Вопрос ' + s.n }),
    el('h1', { class: 'ph-q', text: s.title }),
    el('div', { class: 'ph-hint', text: s.hint }),
    el('div', { class: 'ph-field' }, [input, counter]),
    btn,
    status
  ]), mineBox);
  if (list.length) btn.textContent = s.single ? 'Изменить' : 'Отправить ещё';
  paintMine();
}

// выбор варианта: нажал — сразу отправилось, можно передумать
function renderChoice(s) {
  let current = typeof mine[s.id] === 'number' ? mine[s.id] : null;
  const status = el('div', { class: 'ph-status' + (current != null ? ' ok' : ''), text: current != null ? 'Ваш ответ на экране. Можно поменять.' : '' });
  let busy = false;
  const buttons = s.options.map((label, i) => el('button', {
    class: 'ph-opt' + (s.kind === 'scale' ? ' step' : '') + (i === current ? ' on' : ''),
    onclick: () => pick(i)
  }, [s.kind === 'scale' ? el('span', { class: 'ph-opt-n', text: String(i + 1) }) : null, el('span', { text: label })]));

  function paint() { buttons.forEach((b, i) => b.classList.toggle('on', i === current)); }

  function pick(i) {
    if (busy) return;
    busy = true;
    const prev = current;
    current = i;
    paint();
    buttons.forEach((b) => { b.disabled = true; });
    status.className = 'ph-status';
    status.textContent = 'Отправляем…';
    const job = sendWithTimeout(store.setOwn(s.id, { v: i }, DEVICE));
    job.onSlow(() => { status.textContent = 'Интернет медленный — ответ уйдёт, как только появится связь.'; });
    job.promise.then(() => {
      job.done();
      mine[s.id] = i;
      saveMine(mine);
      status.className = 'ph-status ok';
      status.textContent = 'Принято: «' + s.options[i] + '». Смотрите на экран — можно поменять.';
    }).catch((err) => {
      job.done();
      current = prev;
      paint();
      status.className = 'ph-status err';
      status.textContent = 'Не отправилось. Попробуйте ещё раз.' + (err && err.code ? ' (' + err.code + ')' : '');
    }).finally(() => {
      busy = false;
      buttons.forEach((b) => { b.disabled = false; });
    });
  }

  root.append(el('div', { class: 'ph-card' }, [
    el('div', { class: 'ph-label', text: 'Вопрос ' + s.n }),
    el('h1', { class: 'ph-q', text: s.title }),
    el('div', { class: 'ph-hint', text: s.hint }),
    el('div', { class: 'ph-opts' + (s.kind === 'scale' ? ' scale' : '') }, buttons),
    status
  ]));
}

function renderPercent(s) {
  const prev = mine[s.id];
  let value = typeof prev === 'number' ? prev : 30;
  const big = el('div', { class: 'ph-pct', text: value + '%' });
  const range = el('input', { class: 'ph-range', type: 'range', min: '0', max: '100', step: '5', value: String(value) });
  const chips = el('div', { class: 'ph-chips' }, [0, 10, 25, 50, 75, 100].map((v) =>
    el('button', { class: 'ph-chip', text: v + '%', onclick: () => setV(v) })
  ));
  const btn = el('button', { class: 'ph-btn', text: typeof prev === 'number' ? 'Изменить ответ' : 'Отправить' });
  const status = el('div', { class: 'ph-status' + (typeof prev === 'number' ? ' ok' : ''), text: typeof prev === 'number' ? 'Ваш ответ: ' + prev + '%. Можно поменять.' : '' });

  function paintRange() {
    range.style.setProperty('--v', value + '%');
    big.textContent = value + '%';
  }
  function setV(v) { value = v; range.value = String(v); paintRange(); }
  range.addEventListener('input', () => { value = Number(range.value); paintRange(); });
  paintRange();

  btn.addEventListener('click', () => {
    btn.disabled = true;
    btn.textContent = 'Отправляем…';
    const v = value;
    const job = sendWithTimeout(store.setOwn(s.id, { v }, DEVICE));
    job.onSlow(() => { status.className = 'ph-status'; status.textContent = 'Интернет медленный — ответ уйдёт, как только появится связь.'; });
    job.promise.then(() => {
      job.done();
      mine[s.id] = v;
      saveMine(mine);
      btn.disabled = false;
      btn.textContent = 'Изменить ответ';
      status.className = 'ph-status ok';
      status.textContent = 'Принято: ' + v + '%. Смотрите на экран — там среднее по залу.';
    }).catch((err) => {
      job.done();
      btn.disabled = false;
      btn.textContent = 'Отправить';
      status.className = 'ph-status err';
      status.textContent = 'Не отправилось. Попробуйте ещё раз.' + (err && err.code ? ' (' + err.code + ')' : '');
    });
  });

  root.append(el('div', { class: 'ph-card' }, [
    el('div', { class: 'ph-label', text: 'Вопрос ' + s.n }),
    el('h1', { class: 'ph-q', text: s.title }),
    el('div', { class: 'ph-hint', text: s.hint }),
    big,
    range,
    chips,
    btn,
    status
  ]));
}

(async function start() {
  try {
    store = await openStore();
  } catch (e) {
    root.replaceChildren(top(), el('div', { class: 'ph-card' }, [
      el('h1', { class: 'ph-q', text: 'Не удалось подключиться' }),
      el('div', { class: 'ph-hint', text: 'Проверьте интернет и обновите страницу.' })
    ]));
    return;
  }
  store.onConnection((ok) => { offlineBar.hidden = ok; });
  store.join(DEVICE).catch(() => {});
  store.onSlide((v) => {
    const n = clampSlide(v == null ? 0 : Number(v));
    if (n === slide) return;
    slide = n;
    render();
  }, () => {
    root.replaceChildren(top(), el('div', { class: 'ph-card' }, [
      el('h1', { class: 'ph-q', text: 'Опрос пока закрыт' }),
      el('div', { class: 'ph-hint', text: 'Попросите ведущего проверить доступ к базе.' })
    ]));
  });
})();
