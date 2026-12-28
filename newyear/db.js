// Подключение к базе и помощники интерфейса. Правила игры лежат в game.js.

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getDatabase, ref, onValue, get, set, update, runTransaction
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';
import { firebaseConfig } from '../firebase-config.js';

export { get, set, update, runTransaction };

// База общая с квизом ARBI (rooms/) и ИИ-клубом (aiclub/), данные этого квиза лежат отдельно.
const ROOT = 'newyear';

// ?room=TEST открывает отдельную комнату: можно репетировать, не трогая настоящую игру.
export const ROOM = (new URLSearchParams(location.search).get('room') || 'MAIN')
  .toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'MAIN';
export const QUERY = ROOM === 'MAIN' ? '' : '?room=' + ROOM;

const db = getDatabase(initializeApp(firebaseConfig, 'newyear'));
export const R = (sub) => ref(db, ROOT + '/' + ROOM + (sub ? '/' + sub : ''));

let offset = 0;
onValue(ref(db, '.info/serverTimeOffset'), (s) => { offset = s.val() || 0; });
export const now = () => Date.now() + offset;

const bar = document.getElementById('offline');
let denied = false;
onValue(ref(db, '.info/connected'), (s) => { if (bar && !denied) bar.hidden = s.val() === true; });

export function watch(cb) {
  onValue(R(), (s) => cb(s.val() || {}), () => {
    denied = true;
    if (bar) { bar.hidden = false; bar.textContent = 'База закрыта. Откройте ветку newyear в правилах Firebase.'; }
  });
}

export const timeLeft = (st) => (st && st.timerEnd ? Math.max(0, st.timerEnd - now()) : null);

// ---------- DOM ----------

export function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  Object.entries(attrs || {}).forEach(([k, v]) => {
    if (v == null || v === false) return;
    if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  });
  kids.flat(3).forEach((c) => { if (c != null && c !== false) n.append(c); });
  return n;
}

// Перерисовка: только если экран изменился, не под пальцем и без потери набранного текста.
// Поля ввода узнаются по data-k.
export function mount(root, view) {
  let last = null;
  let down = false;
  let late = false;
  const free = () => { if (!down) return; down = false; if (late) { late = false; setTimeout(render, 0); } };
  document.addEventListener('pointerdown', () => { down = true; }, true);
  ['pointerup', 'pointercancel'].forEach((e) => document.addEventListener(e, () => setTimeout(free, 30), true));
  window.addEventListener('blur', free);

  function render() {
    if (down) { late = true; return; }
    const box = el('div', null, view());
    const html = box.innerHTML;
    if (html === last) return;
    last = html;
    const typed = {};
    root.querySelectorAll('input[data-k]').forEach((i) => { if (i.value !== i.defaultValue) typed[i.dataset.k] = i.value; });
    const a = document.activeElement;
    const focus = a && a.dataset && a.dataset.k ? { k: a.dataset.k, s: a.selectionStart, e: a.selectionEnd } : null;
    root.replaceChildren(...box.childNodes);
    root.querySelectorAll('input[data-k]').forEach((i) => {
      if (typed[i.dataset.k] != null) i.value = typed[i.dataset.k];
      if (focus && focus.k === i.dataset.k) { i.focus({ preventScroll: true }); try { i.setSelectionRange(focus.s, focus.e); } catch (e) { /* не текстовое поле */ } }
    });
  }
  return render;
}

// Каждый кадр обновляет часы: data-clock — цифры, data-bar — полоса.
export function runClocks(getState, format, onFrame) {
  const frame = () => {
    const st = getState() || {};
    const left = timeLeft(st);
    const warn = left != null && left > 0 && left <= 5000;
    document.querySelectorAll('[data-clock]').forEach((n) => {
      const t = left == null ? (n.dataset.clock || '') : format(left);
      if (n.textContent !== t) n.textContent = t;
      n.classList.toggle('warn', warn);
    });
    document.querySelectorAll('[data-bar]').forEach((n) => {
      n.style.transform = 'scaleX(' + (left != null && st.timerDur ? Math.min(1, left / (st.timerDur * 1000)) : 0) + ')';
    });
    if (onFrame) onFrame(left);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// ---------- новогоднее оформление ----------
// Снег и ёлка собраны из квадрата — знака Insight Place.

export function snow(canvas, count) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const g = canvas.getContext('2d');
  const fit = () => { canvas.width = innerWidth; canvas.height = innerHeight; };
  fit();
  addEventListener('resize', fit);
  const flakes = Array.from({ length: count }, () => ({
    x: Math.random(), y: Math.random(), s: 0.25 + Math.random() ** 2, w: Math.random() * 6.28, v: 0.6 + Math.random() * 0.6
  }));
  let prev = performance.now();
  const draw = (t) => {
    const dt = Math.min(0.1, (t - prev) / 1000);
    prev = t;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#fff';
    const u = Math.max(canvas.height, 600) / 90;
    flakes.forEach((f) => {
      f.y += dt * 0.045 * f.v * (0.5 + f.s);
      if (f.y > 1.03) { f.y = -0.03; f.x = Math.random(); }
      const x = (f.x + Math.sin(t / 2600 + f.w) * 0.012) * canvas.width;
      const a = u * f.s;
      g.globalAlpha = 0.25 + 0.5 * f.s;
      g.fillRect(x, f.y * canvas.height, a, a);
    });
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

const TREE = [1, 3, 5, 3, 5, 7, 5, 7, 9];
export function tree() {
  const lights = ['2.0', '3.3', '4.1', '5.5', '6.1', '7.4', '8.2', '8.7'];
  const rows = TREE.map((n, r) => el('div', { class: 'tr' }, Array.from({ length: n }, (_, c) => {
    const lit = lights.indexOf(r + '.' + c);
    const cls = r === 0 ? 'star' : lit >= 0 ? 'lit' : (r + c + (n - 1) / 2) % 2 ? 'a' : 'b';
    return el('i', { class: cls, style: lit >= 0 ? 'animation-delay:' + (lit * 0.45).toFixed(2) + 's' : null });
  })));
  rows.push(el('div', { class: 'tr' }, el('i', { class: 'trunk' })));
  return el('div', { class: 'tree', 'aria-hidden': 'true' }, rows);
}
