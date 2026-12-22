// Экран на телевизоре. Стрелки ← → (или кликер) листают экраны — телефоны переключаются сами.

import { EVENT, SLIDES, QUESTION_COUNT, TALK_COUNT } from './config.js';
import { openStore, DEMO, ROOM, DEFAULT_ROOM, el, plural, clampSlide } from './store.js';
import { visible, hiddenCount, people, cloudWords, percentStats, choiceStats, matchStats, multiStats } from './tally.js';

const root = document.getElementById('root');
const offlineBar = document.getElementById('offline');
const PALETTE = ['#A99BFF', '#5EE0C9', '#FF8FC2', '#FFD166', '#7CC4FF', '#B9F27C', '#FF9F6E'];

let store = null;
let slide = 0;
let answers = {};
let builtSlide = -1;
let seen = {};            // какие ответы уже показаны — новые появляются с анимацией
let refs = {};
let shownAvg = 0;
let joined = 0;
let revealed = false;   // клавиша R: показать правильный ответ на этом слайде

// ---------- адрес для телефонов ----------

function answerUrl() {
  const u = new URL('answer.html', location.href);
  u.search = '';
  u.hash = '';
  if (ROOM !== DEFAULT_ROOM) u.searchParams.set('room', ROOM);
  return u.toString();
}

function qrSvg(text, ecc) {
  /* global qrcode */
  if (typeof qrcode !== 'function') return null;
  const qr = qrcode(0, ecc || 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const m = 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += 'M' + (c + m) + ' ' + (r + m) + 'h1v1h-1z';
  }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 ' + (n + 2 * m) + ' ' + (n + 2 * m));
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.innerHTML = '<rect width="100%" height="100%" fill="#fff"/><path fill="#0B0B12" d="' + d + '"/>';
  return svg;
}

// ---------- каркас ----------

function header(right) {
  return el('header', { class: 's-head' }, [
    el('div', { class: 's-logo' }, [el('span', { class: 's-dot' }), EVENT.title]),
    el('div', { class: 's-date', text: EVENT.date }),
    el('div', { class: 'grow' }),
    el('div', { class: 's-ctx', text: right })
  ]);
}

function progress() {
  return el('div', { class: 's-progress' }, SLIDES.map((s, i) =>
    el('i', { class: (s.type === 'question' ? 'q' : 'talk') + (i === slide ? ' on' : i < slide ? ' done' : '') })
  ));
}

// ---------- экраны ----------

function build() {
  const s = SLIDES[slide];
  refs = {};
  shownAvg = 0;
  revealed = false;
  root.replaceChildren();
  root.className = 's-root ' + (s.type === 'question' ? 'is-question kind-' + s.kind : 'is-' + s.type);
  if (s.type === 'talk') buildTalk(s);
  else if (s.type === 'quote') buildQuote(s);
  else if (s.type === 'join') buildJoin(s);
  else if (s.type === 'community') buildCommunity(s);
  else if (s.type === 'videos') buildVideos(s);
  else buildQuestion(s);
  builtSlide = slide;
  update();
  updateMenu();
}

function buildJoin(s) {
  const url = answerUrl();
  const qr = qrSvg(url);
  refs.joined = el('div', { class: 'j-n', text: String(joined) });
  refs.joinedLabel = el('div', { class: 'j-l' });
  root.append(
    header('ПОДКЛЮЧАЙТЕСЬ'),
    el('main', { class: 'j-main' }, [
      el('div', { class: 'j-qr' }, [qr || el('div', { class: 'q-qr-fallback', text: url })]),
      el('div', { class: 'j-side' }, [
        el('h1', { class: 'j-title', text: s.title }),
        el('div', { class: 'j-hint', text: s.hint }),
        el('div', { class: 'j-count' }, [refs.joined, refs.joinedLabel])
      ])
    ]),
    el('footer', { class: 's-foot' }, [progress()])
  );
  paintJoined();
}

function paintJoined() {
  if (!refs.joined) return;
  if (refs.joined.textContent !== String(joined)) {
    refs.joined.textContent = String(joined);
    refs.joined.classList.remove('bump');
    void refs.joined.offsetWidth;
    refs.joined.classList.add('bump');
  }
  refs.joinedLabel.textContent = plural(joined, 'телефон уже подключился', 'телефона уже подключились', 'телефонов уже подключились');
}

// QR сообщества — с высокой коррекцией ошибок, чтобы логотип Telegram в центре не мешал считыванию
const TG_LOGO = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><circle cx="12" cy="12" r="12" fill="#2AABEE"/>' +
  '<path fill="#fff" d="M5.4 11.7 17.2 7.1c.55-.2 1.03.13.85.95l-2 9.45c-.15.67-.55.83-1.1.52l-3.05-2.25-1.47 1.42c-.16.16-.3.3-.62.3l.22-3.1 5.65-5.1c.25-.22-.05-.34-.38-.12l-6.98 4.4-3-.94c-.66-.2-.67-.66.13-.98Z"/></svg>';

// ---------- видео ----------
// Вертикальные 9:16. Играют без звука по кругу; клик — включить звук (с начала), ещё клик — выключить.
// Пока файла нет — рамка с подписью, слайд не ломается.

function videoFrame(src, label, cls) {
  const v = el('video', { src, muted: true, loop: true, playsinline: true, autoplay: true, preload: 'auto' });
  v.muted = true;
  const sound = el('div', { class: 'v-sound', text: '🔇' });
  const frame = el('div', { class: 'v-frame ' + (cls || '') }, [
    v,
    el('div', { class: 'v-missing' }, [el('b', { text: label ? 'Видео ' + label : 'Видео' }), el('span', { text: 'появится здесь, когда файл будет в ai-club/' + src })]),
    label ? el('div', { class: 'v-label', text: label }) : null,
    sound
  ]);
  v.addEventListener('error', () => frame.classList.add('missing'));
  v.addEventListener('loadeddata', () => frame.classList.remove('missing'));
  frame.addEventListener('click', () => {
    if (frame.classList.contains('missing')) return;
    const turnOn = v.muted;
    root.querySelectorAll('.v-frame video').forEach((o) => { o.muted = true; });
    root.querySelectorAll('.v-sound').forEach((o) => { o.textContent = '🔇'; });
    if (turnOn) { v.muted = false; v.currentTime = 0; v.play().catch(() => {}); sound.textContent = '🔊'; }
  });
  v.play().catch(() => {});
  return frame;
}

function buildVideos(s) {
  root.append(
    header(s.videos.length > 1 ? 'ВИДЕО' : 'ВИДЕО'),
    el('main', { class: 'v-main' }, [
      el('div', { class: 'v-head' }, [
        el('h1', { class: 'v-title', text: s.title }),
        el('div', { class: 'v-hint', text: s.hint })
      ]),
      el('div', { class: 'v-row n' + s.videos.length }, s.videos.map((x) => videoFrame(x.src, x.label)))
    ]),
    el('footer', { class: 's-foot' }, [progress()])
  );
}

function buildCommunity(s) {
  const qr = s.url ? qrSvg(s.url, 'H') : null;
  root.append(
    header('СООБЩЕСТВО'),
    el('main', { class: 'c-main' }, [
      el('div', { class: 'c-left' }, [
        el('h1', { class: 'c-title', text: s.title }),
        el('div', { class: 'c-text', text: s.text }),
        el('div', { class: 'c-stats' }, (s.stats || []).map((x) => el('div', { class: 'c-stat' }, [el('b', { text: x.value }), el('span', { text: x.label })]))),
        el('div', { class: 'c-scan' }, [el('b', { text: s.scan }), el('span', { text: s.scanSub })])
      ]),
      el('div', { class: 'c-shot' }, [
        el('div', { class: 'c-frame' }, [el('img', { src: s.image, alt: 'Ветка AI Club в Insight Community' })]),
        el('div', { class: 'c-qr' }, qr
          ? [qr, el('div', { class: 'c-logo' })]
          : [el('div', { class: 'c-qr-missing', text: 'Впишите ссылку на сообщество в config.js' })])
      ])
    ]),
    el('footer', { class: 's-foot' }, [progress()])
  );
  const logo = root.querySelector('.c-logo');
  if (logo) logo.innerHTML = TG_LOGO;
}

function buildQuote(s) {
  root.append(
    header(''),
    el('main', { class: 'z-main' + (s.text.length > 130 ? ' xlong' : '') }, [
      el('div', { class: 'z-mark', text: '“' }),
      el('blockquote', { class: 'z-text' + (s.text.length > 130 ? ' xlong' : s.text.length > 70 ? ' long' : ''), text: s.text }),
      el('div', { class: 'z-author' }, [
        el('span', { class: 'z-dash' }),
        el('div', {}, [el('div', { text: s.author }), s.role ? el('div', { class: 'z-role', text: s.role }) : null])
      ])
    ]),
    el('footer', { class: 's-foot' }, [progress()])
  );
}

function buildTalk(s) {
  const initials = s.speaker.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  root.append(
    header('ДОКЛАД ' + s.n + ' ИЗ ' + TALK_COUNT),
    el('main', { class: 't-main' }, [
      el('div', { class: 't-num', text: String(s.n).padStart(2, '0') }),
      el('div', { class: 't-body' }, [
        el('div', { class: 't-topic', text: s.topic }),
        el('h1', { class: 't-title' + (s.title.length > 50 ? ' long' : ''), text: s.title }),
        el('div', { class: 't-speaker' }, [
          el('div', { class: 't-ava', text: initials || '•' }),
          el('div', {}, [
            el('div', { class: 't-name', text: s.speaker }),
            s.role ? el('div', { class: 't-role', text: s.role }) : null
          ])
        ])
      ])
    ]),
    el('footer', { class: 's-foot' }, [progress()])
  );
}

function buildQuestion(s) {
  const url = answerUrl();
  const qr = qrSvg(url);
  refs.count = el('div', { class: 'q-count-n', text: '0' });
  refs.countLabel = el('div', { class: 'q-count-l', text: 'человек ответили' });
  refs.stage = el('div', { class: 'q-stage' });
  refs.inner = el('div', { class: 'q-inner' });
  refs.stage.append(refs.inner);

  root.append(
    header('ВОПРОС ' + s.n + ' ИЗ ' + QUESTION_COUNT),
    el('main', { class: 'q-main' }, [
      el('section', { class: 'q-left' }, [
        el('h1', { class: 'q-title' + (s.title.length > 55 ? ' long' : ''), text: s.title }),
        refs.stage
      ]),
      el('aside', { class: 'q-right' }, [
        el('div', { class: 'q-qr' }, [qr || el('div', { class: 'q-qr-fallback', text: url })]),
        el('div', { class: 'q-scan' }, [
          el('div', { class: 'q-scan-t', text: 'Наведите камеру' }),
          el('div', { class: 'q-scan-s', text: 'и ответьте с телефона' })
        ]),
        el('div', { class: 'q-count' }, [refs.count, refs.countLabel])
      ])
    ]),
    el('footer', { class: 's-foot' }, [progress()])
  );
}

// ---------- ответы ----------

function update() {
  const s = SLIDES[slide];
  if (s.type !== 'question' || !refs.stage) return;
  const bucket = answers[s.id] || {};
  const n = s.kind === 'multi' ? multiStats(bucket, s.options.length).n
    : (s.kind === 'percent' || s.kind === 'choice' || s.kind === 'scale' || s.kind === 'duel') ? visible(bucket).length : people(bucket);
  if (refs.count.textContent !== String(n)) {
    refs.count.textContent = String(n);
    refs.count.classList.remove('bump');
    void refs.count.offsetWidth;
    refs.count.classList.add('bump');
  }
  refs.countLabel.textContent = plural(n, 'человек ответил', 'человека ответили', 'человек ответили');

  const firstPaint = !seen[s.id];
  seen[s.id] = seen[s.id] || new Set();

  if (s.kind === 'percent') renderPercent(bucket);
  else if (s.kind === 'choice' || s.kind === 'multi') renderChoice(s, bucket);
  else if (s.kind === 'duel') renderDuel(s, bucket);
  else if (s.kind === 'scale') renderScale(s, bucket);
  else if (visible(bucket).length === 0) renderEmpty();
  else if (s.kind === 'cloud') renderCloud(s, bucket, firstPaint);
  else if (s.kind === 'match') renderMatch(s, bucket, firstPaint);
  else renderCards(s, bucket, firstPaint);

  updateMenu();
}

function renderEmpty() {
  refs.inner.className = 'q-inner empty';
  refs.inner.replaceChildren(
    el('div', { class: 'q-empty' }, [
      el('div', { class: 'q-dots' }, [el('i'), el('i'), el('i')]),
      el('div', { text: 'Ждём первые ответы' })
    ])
  );
  refs.inner.style.fontSize = '';
}

function colorFor(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

function hideKeys(qid, keys) {
  keys.forEach((k) => store.setHidden(qid, k, true));
}

function renderCloud(s, bucket, firstPaint) {
  const words = cloudWords(bucket, !s.single);
  const max = words[0] ? words[0].count : 1;
  // крупные слова — в середину, мелкие — по краям
  const arranged = [];
  words.forEach((w, i) => { if (i % 2) arranged.push(w); else arranged.unshift(w); });

  const known = seen[s.id];
  refs.inner.className = 'q-inner cloud';
  refs.inner.replaceChildren(...arranged.map((w) => {
    const t = max > 1 ? Math.sqrt((w.count - 1) / (max - 1)) : 0;
    const isNew = !firstPaint && !known.has(w.key + '#' + w.count);
    const node = el('span', {
      class: 'w' + (isNew ? ' new' : ''),
      title: 'Двойной клик — скрыть',
      style: 'font-size:' + (1 + t * 1.9).toFixed(2) + 'em;color:' + colorFor(w.key) + ';font-weight:' + (t > 0.5 ? 700 : t > 0 ? 600 : 500),
      ondblclick: () => hideKeys(s.id, w.answerKeys)
    }, [w.label, w.count > 1 ? el('sup', { text: String(w.count) }) : null]);
    return node;
  }));
  words.forEach((w) => known.add(w.key + '#' + w.count));
  fit(4.2, 1.1);
}

function renderCards(s, bucket, firstPaint) {
  const list = visible(bucket).reverse();
  const known = seen[s.id];
  refs.inner.className = 'q-inner cards';
  refs.inner.replaceChildren(...list.map((a) => {
    const isNew = !firstPaint && !known.has(a.key);
    return el('div', {
      class: 'card' + (isNew ? ' new' : ''),
      title: 'Двойной клик — скрыть',
      style: '--c:' + colorFor(a.key),
      ondblclick: () => hideKeys(s.id, [a.key])
    }, [a.t]);
  }));
  list.forEach((a) => known.add(a.key));
  fit(2.1, 0.95);
}

// «Могу помочь» | «Совпадения» | «Ищу помощь».
// Когда запрос появляется с обеих сторон, он прилетает из боковой колонки в центр.
function renderMatch(s, bucket, firstPaint) {
  const { give, seek, matches } = matchStats(bucket);
  const known = seen[s.id];

  // где слова стояли до перерисовки — чтобы совпавшее красиво перелетело в центр
  const before = new Map();
  if (refs.inner.classList.contains('match')) {
    refs.inner.querySelectorAll('[data-key]').forEach((n) => {
      before.set(n.dataset.side + ':' + n.dataset.key, n.getBoundingClientRect());
    });
  }

  const side = (list, name, color) => {
    const max = list[0] ? list[0].count : 1;
    return list.map((w) => {
      const t = max > 1 ? Math.sqrt((w.count - 1) / (max - 1)) : 0;
      const id = name + ':' + w.key + '#' + w.count;
      const node = el('span', {
        class: 'w' + (!firstPaint && !known.has(id) ? ' new' : ''),
        'data-key': w.key, 'data-side': name,
        title: 'Двойной клик — скрыть',
        style: 'font-size:' + (1 + t * 0.5).toFixed(2) + 'em;color:' + color + ';font-weight:' + (t > 0.5 ? 700 : t > 0 ? 600 : 500),
        ondblclick: () => hideKeys(s.id, w.answerKeys)
      }, [w.label, w.count > 1 ? el('sup', { text: String(w.count) }) : null]);
      known.add(id);
      return node;
    });
  };

  const pairs = matches.map((m) => {
    const id = 'pair:' + m.key;
    const node = el('div', {
      class: 'm-pair' + (!firstPaint && !known.has(id) && !before.has('pair:' + m.key) ? ' new' : ''),
      'data-key': m.key, 'data-side': 'pair', 'data-give': m.giveKey, 'data-seek': m.seekKey,
      title: 'Двойной клик — скрыть',
      ondblclick: () => hideKeys(s.id, m.answerKeys)
    }, [
      m.same
        ? el('span', { class: 'm-pl', text: m.label })
        : el('span', { class: 'm-pl two' }, [el('span', { class: 'g', text: m.giveLabel }), el('span', { class: 'k', text: m.seekLabel })]),
      el('span', { class: 'm-pn' }, [el('b', { class: 'g', text: String(m.give) }), ' ⇄ ', el('b', { class: 'k', text: String(m.seek) })])
    ]);
    known.add(id);
    return node;
  });

  const col = (cls, head, sub, body) => el('div', { class: 'm-col ' + cls }, [
    el('div', { class: 'm-head' }, [el('span', { class: 'm-dot' }), head, sub ? el('span', { class: 'm-sub', text: sub }) : null]),
    el('div', { class: 'm-body' }, body)
  ]);

  refs.inner.className = 'q-inner match';
  refs.inner.replaceChildren(
    col('give', s.give.short, null, side(give, 'give', 'var(--violet)')),
    col('pairs', 'Совпадения', matches.length ? String(matches.length) : null,
      pairs.length ? pairs : [el('div', { class: 'm-wait', text: 'Здесь встретятся одинаковые запросы' })]),
    col('seek', s.seek.short, null, side(seek, 'seek', 'var(--mint)'))
  );
  fitMatch();

  // перелёт: из старого места в новое
  refs.inner.querySelectorAll('.m-pair[data-key]').forEach((n) => {
    if (before.has('pair:' + n.dataset.key)) return;
    const was = before.get('give:' + n.dataset.give) || before.get('seek:' + n.dataset.seek);
    if (!was) return;
    const now = n.getBoundingClientRect();
    const dx = (was.left + was.width / 2) - (now.left + now.width / 2);
    const dy = (was.top + was.height / 2) - (now.top + now.height / 2);
    n.animate([
      { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.85)', opacity: 0.7 },
      { transform: 'none', opacity: 1 }
    ], { duration: 1100, easing: 'cubic-bezier(.2,.8,.2,1)' });
    n.classList.add('just');
  });
}

// каждая колонка должна влезть по высоте — уменьшаем общий шрифт
function fitMatch() {
  const inner = refs.inner;
  const base = parseFloat(getComputedStyle(root).fontSize) || 16;
  const bodies = [...inner.querySelectorAll('.m-body')];
  inner.classList.add('measuring');
  let f = 1.7;
  inner.style.fontSize = f * base + 'px';
  let guard = 60;
  const pills = [...inner.querySelectorAll('.m-pair')];
  const over = () => bodies.some((b) => b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1)
    || pills.some((p) => p.scrollWidth > p.clientWidth + 1);
  while (guard-- > 0 && f > 0.9 && over()) {
    f = Math.max(0.9, f * 0.94);
    inner.style.fontSize = f * base + 'px';
  }
  inner.classList.remove('measuring');
}

// шрифт уменьшается, пока всё не влезет; если ответов совсем много — внизу обрезаются самые старые.
// Меряем с выравниванием по левому верхнему краю: при центровке вылезающее за край не попадает в scrollHeight.
function fit(maxRem, minRem) {
  const stage = refs.stage;
  const inner = refs.inner;
  const cs = getComputedStyle(stage);
  const availH = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const availW = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const base = parseFloat(getComputedStyle(root).fontSize) || 16;
  inner.classList.add('measuring');
  let f = maxRem;
  inner.style.fontSize = f * base + 'px';
  let guard = 60;
  while (guard-- > 0 && f > minRem && (inner.scrollHeight > availH + 1 || inner.scrollWidth > availW + 1)) {
    f = Math.max(minRem, f * 0.94);
    inner.style.fontSize = f * base + 'px';
  }
  inner.classList.remove('measuring');
}

// выбор: горизонтальные столбики в порядке вариантов, лидер подсвечен
function renderChoice(s, bucket) {
  const { n, counts } = s.kind === 'multi' ? multiStats(bucket, s.options.length) : choiceStats(bucket, s.options.length);
  if (!refs.rows) {
    refs.rows = s.options.map((label, i) => {
      const fill = el('i', { style: '--c:' + PALETTE[i % PALETTE.length] });
      const num = el('b');
      const pct = el('span', { class: 'c-pct' });
      const row = el('div', { class: 'c-row' }, [
        el('div', { class: 'c-label', text: label }),
        el('div', { class: 'c-track' }, [fill]),
        el('div', { class: 'c-num' }, [num, pct])
      ]);
      return { row, fill, num, pct };
    });
    refs.inner.className = 'q-inner choice' + (s.options.length > 6 ? ' many' : '');
    refs.inner.style.fontSize = '';
    refs.inner.replaceChildren(
      ...(s.kind === 'multi' ? [el('div', { class: 'c-note', text: 'Можно несколько ответов · проценты — от ответивших' })] : []),
      ...refs.rows.map((r) => r.row)
    );
  }
  const top = Math.max(1, ...counts);
  const lead = Math.max(...counts);
  refs.rows.forEach((r, i) => {
    r.fill.style.width = (counts[i] / top * 100) + '%';
    r.num.textContent = String(counts[i]);
    r.pct.textContent = n ? Math.round(counts[i] / n * 100) + '%' : '';
    r.row.classList.toggle('lead', lead > 0 && counts[i] === lead);
    r.row.classList.toggle('zero', counts[i] === 0);
    r.row.classList.toggle('correct', revealed && s.correct === i);
  });
}

// «Видео 1 или видео 2»: оба видео рядом, под каждым доля голосов
function renderDuel(s, bucket) {
  const { n, counts } = choiceStats(bucket, s.options.length);
  if (!refs.duel) {
    refs.duel = s.options.map((label, i) => {
      const frame = videoFrame(s.videos[i], String(i + 1), 'small');
      const fill = el('i');
      const pct = el('b', { text: '—' });
      const num = el('span');
      const verdict = el('div', { class: 'd-verdict' });
      const col = el('div', { class: 'd-col' }, [frame, verdict, el('div', { class: 'd-bar' }, [fill]), el('div', { class: 'd-num' }, [pct, num])]);
      return { col, fill, pct, num, verdict };
    });
    refs.inner.className = 'q-inner duel';
    refs.inner.style.fontSize = '';
    refs.inner.replaceChildren(...refs.duel.map((d) => d.col));
  }
  const lead = Math.max(...counts);
  refs.duel.forEach((d, i) => {
    const p = n ? Math.round(counts[i] / n * 100) : 0;
    d.fill.style.width = p + '%';
    d.pct.textContent = n ? p + '%' : '—';
    d.num.textContent = counts[i] + ' ' + plural(counts[i], 'голос', 'голоса', 'голосов');
    d.col.classList.toggle('lead', lead > 0 && counts[i] === lead);
    const show = revealed && s.correct != null;
    d.col.classList.toggle('is-ai', show && s.correct === i);
    d.col.classList.toggle('is-real', show && s.correct !== i);
    d.verdict.textContent = show ? (s.correct === i ? 'ИИ-аватар' : 'Настоящее') : '';
  });
}

// шкала: ступени слева направо, высота — сколько человек, внизу метка «зал в среднем»
function renderScale(s, bucket) {
  const k = s.options.length;
  const { n, counts, avg } = choiceStats(bucket, k);
  if (!refs.steps) {
    refs.steps = s.options.map((label, i) => {
      const fill = el('i', { style: 'opacity:' + (0.55 + 0.45 * i / (k - 1)).toFixed(2) });
      const num = el('b');
      const col = el('div', { class: 'sc-col' }, [
        el('div', { class: 'sc-bar' }, [num, fill]),
        el('div', { class: 'sc-step', text: String(i + 1) }),
        el('div', { class: 'sc-label', text: label })
      ]);
      return { col, fill, num };
    });
    refs.pin = el('div', { class: 'sc-pin' }, [el('span', { text: 'зал в среднем' })]);
    refs.inner.className = 'q-inner scale';
    refs.inner.style.fontSize = '';
    refs.inner.replaceChildren(
      el('div', { class: 'sc-cols' }, refs.steps.map((x) => x.col)),
      el('div', { class: 'sc-axis' }, [el('div', { class: 'sc-line' }), refs.pin])
    );
  }
  const top = Math.max(1, ...counts);
  refs.steps.forEach((x, i) => {
    x.col.classList.toggle('correct', revealed && s.correct === i);
    x.fill.style.height = (counts[i] / top * 100) + '%';
    x.num.textContent = counts[i] ? String(counts[i]) : '';
  });
  refs.pin.hidden = !n;
  refs.pin.style.left = ((avg + 0.5) / k * 100) + '%';
}

function renderPercent(bucket) {
  const { n, avg, bins } = percentStats(bucket);
  if (!refs.pct) {
    const R = 46;
    const C = 2 * Math.PI * R;
    refs.ringC = C;
    refs.ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    refs.ring.setAttribute('viewBox', '0 0 100 100');
    refs.ring.setAttribute('class', 'p-ring');
    refs.ring.innerHTML =
      '<defs><linearGradient id="pg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#A99BFF"/><stop offset="1" stop-color="#5EE0C9"/></linearGradient></defs>' +
      '<circle cx="50" cy="50" r="' + R + '" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="5"/>' +
      '<circle class="arc" cx="50" cy="50" r="' + R + '" fill="none" stroke="url(#pg)" stroke-width="5" stroke-linecap="round" transform="rotate(-90 50 50)" stroke-dasharray="0 ' + C + '"/>';
    refs.avg = el('div', { class: 'p-avg', text: '—' });
    refs.avgSub = el('div', { class: 'p-avg-sub', text: 'в среднем делегируют ИИ' });
    refs.bars = el('div', { class: 'p-bars' });
    refs.barNodes = bins.map((_, i) => {
      const fill = el('i');
      const num = el('b');
      const col = el('div', { class: 'p-col' }, [el('div', { class: 'p-track' }, [num, fill]), el('span', { text: i === 9 ? '90+' : String(i * 10) })]);
      refs.bars.append(col);
      return { fill, num };
    });
    refs.pct = el('div', { class: 'p-wrap' }, [
      el('div', { class: 'p-gauge' }, [refs.ring, el('div', { class: 'p-center' }, [refs.avg, refs.avgSub])]),
      el('div', { class: 'p-dist' }, [el('div', { class: 'p-dist-t', text: 'Сколько человек в каждом десятке процентов' }), refs.bars])
    ]);
    refs.inner.className = 'q-inner percent';
    refs.inner.style.fontSize = '';
    refs.inner.replaceChildren(refs.pct);
  }
  const arc = refs.ring.querySelector('.arc');
  arc.setAttribute('stroke-dasharray', (refs.ringC * (n ? avg : 0) / 100).toFixed(2) + ' ' + refs.ringC.toFixed(2));
  const top = Math.max(1, ...bins);
  bins.forEach((b, i) => {
    refs.barNodes[i].fill.style.height = (b / top * 100) + '%';
    refs.barNodes[i].num.textContent = b ? String(b) : '';
  });
  if (!n) { refs.avg.textContent = '—'; shownAvg = 0; return; }
  // число плавно докручивается до нового среднего
  const from = shownAvg;
  const to = avg;
  const t0 = performance.now();
  const tick = (now) => {
    const k = Math.min(1, (now - t0) / 700);
    const e = 1 - Math.pow(1 - k, 3);
    const v = from + (to - from) * e;
    refs.avg.textContent = Math.round(v) + '%';
    if (k < 1 && refs.avg.isConnected) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  shownAvg = avg;
}

// ---------- пульт: стрелки и меню в углу ----------

function go(n) {
  const next = clampSlide(n);
  if (next === slide) return;
  slide = next;
  build();
  store.setSlide(next).catch(showDbError);
}

document.addEventListener('keydown', (e) => {
  if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); go(slide + 1); }
  else if (['ArrowLeft', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); go(slide - 1); }
  else if (e.key === 'Home') go(0);
  else if (e.key === 'End') go(SLIDES.length - 1);
  else if (/^[1-9]$/.test(e.key) && Number(e.key) <= SLIDES.length) go(Number(e.key) - 1);
  else if (e.key === 'f' || e.key === 'а') toggleFull();
  else if (e.key === 'r' || e.key === 'к') toggleReveal();
});

function toggleReveal() {
  const s = SLIDES[slide];
  if (s.type !== 'question' || s.correct == null) return;
  revealed = !revealed;
  update();
  updateMenu();
}

function toggleFull() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
}

const menu = {};
function buildMenu() {
  menu.pos = el('span', { class: 'm-pos' });
  menu.hidden = el('button', { class: 'm-btn', onclick: restoreHidden });
  menu.clear = el('button', { class: 'm-btn danger', text: 'Очистить ответы', onclick: clearAnswers });
  menu.reveal = el('button', { class: 'm-btn', title: 'Клавиша R', onclick: toggleReveal });
  menu.box = el('div', { class: 'menu' }, [
    el('button', { class: 'm-btn', text: '←', title: 'Назад (стрелка влево)', onclick: () => go(slide - 1) }),
    menu.pos,
    el('button', { class: 'm-btn', text: '→', title: 'Вперёд (стрелка вправо)', onclick: () => go(slide + 1) }),
    el('span', { class: 'm-sep' }),
    menu.reveal,
    menu.hidden,
    menu.clear,
    el('button', { class: 'm-btn', text: '⛶', title: 'Полный экран (F)', onclick: toggleFull })
  ]);
  document.body.append(menu.box);
  let timer = null;
  const wake = () => {
    document.body.classList.add('awake');
    clearTimeout(timer);
    timer = setTimeout(() => document.body.classList.remove('awake'), 2500);
  };
  document.addEventListener('mousemove', wake);
  menu.box.addEventListener('mouseenter', () => clearTimeout(timer));
  menu.box.addEventListener('mouseleave', wake);
}

function updateMenu() {
  if (!menu.box) return;
  const s = SLIDES[slide];
  menu.pos.textContent = (slide + 1) + ' / ' + SLIDES.length;
  const isQ = s.type === 'question';
  const h = isQ ? hiddenCount(answers[s.id]) : 0;
  menu.hidden.hidden = !h;
  menu.hidden.textContent = 'Вернуть скрытые (' + h + ')';
  menu.clear.hidden = !isQ && s.type !== 'join';
  menu.clear.textContent = s.type === 'join' ? 'Обнулить счётчик' : 'Очистить ответы';
  menu.reveal.hidden = !(isQ && s.correct != null);
  menu.reveal.textContent = revealed ? 'Скрыть ответ (R)' : 'Показать ответ (R)';
}

function restoreHidden() {
  const s = SLIDES[slide];
  Object.entries(answers[s.id] || {}).forEach(([k, a]) => { if (a && a.hidden) store.setHidden(s.id, k, false); });
}

function clearAnswers() {
  const s = SLIDES[slide];
  if (s.type === 'join') {
    if (confirm('Обнулить счётчик подключившихся телефонов? Телефоны, которые уже открыты, заново не посчитаются, пока их не обновят.')) store.clearJoined();
    return;
  }
  if (!confirm('Удалить все ответы на вопрос «' + s.title + '»? Вернуть их будет нельзя.')) return;
  seen[s.id] = null;
  store.clear(s.id);
}

function showDbError(err) {
  offlineBar.hidden = false;
  offlineBar.textContent = 'База не пускает запись: ' + (err && err.message ? err.message : err) + ' — см. README, раздел «Правила базы»';
}

// ---------- старт ----------

window.addEventListener('resize', () => { if (builtSlide >= 0) update(); });

(async function start() {
  try {
    store = await openStore();
  } catch (e) {
    root.replaceChildren(el('div', { class: 'fatal', text: 'Не удалось подключиться к базе. Проверьте интернет и обновите страницу.' }));
    return;
  }
  buildMenu();
  if (DEMO) document.body.classList.add('demo');
  store.onConnection((ok) => { offlineBar.hidden = ok; if (!ok) offlineBar.textContent = 'Нет связи с базой — проверьте интернет'; });
  store.onSlide((v) => {
    const n = clampSlide(v == null ? 0 : Number(v));
    if (n !== slide || builtSlide < 0) { slide = n; build(); }
  }, showDbError);
  store.onJoined((n) => { joined = n; paintJoined(); });
  store.onAnswers((v) => {
    answers = v;
    if (builtSlide < 0) build(); else update();
  }, showDbError);
})();
