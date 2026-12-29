// Проверка правил и данных: node newyear/test-game.mjs
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { R1, R2, R3, R3_MAIN } from './data.js';
import * as G from './game.js';

const mk = (n) => {
  let p = {};
  for (let i = 1; i <= n; i++) p = G.addPlayer(p, 'x' + i, 'Игрок ' + i).players;
  return p;
};
const run = (r2, p, ...acts) => acts.reduce((s, a) => {
  const n = G.r2Act(s, p, typeof a === 'string' ? { type: a } : a, R2);
  assert.ok(n, 'невозможно: ' + JSON.stringify(a));
  return n;
}, r2);
const open = (cell) => ({ type: 'open', cell });

// данные
assert.deepEqual(R1.map((b) => b.q.length), [27, 15, 10]);
assert.deepEqual(R1.map((b) => b.sec), [15, 10, 15]);
R1.forEach((b, bi) => b.q.forEach((q) => {
  assert.ok(q.o[q.c], q.t);
  assert.equal(!!q.ex, bi !== 1, q.t);
  if (q.img) ['', '-s'].forEach((s) => assert.ok(existsSync(new URL('./img/' + q.img + s + '.jpg', import.meta.url))));
}));
assert.equal(R1.flatMap((b) => b.q).filter((q) => q.img).length, 20);
assert.equal(R2.flatMap((t) => t.cells).length, 25);
const sur = {};
R2.forEach((t) => t.cells.forEach((c, i) => { assert.equal(c.p, (i + 1) * 100); if (c.s) sur[c.s] = t.name + ' ' + c.p; }));
assert.deepEqual(sur, { gift: 'Ёлка в +30 200', double: 'Правда или снег 300', flip: 'Еда 200', luck: 'Приметы 300', swap: 'Что общего? 400' });
assert.equal(R3.length, 8);
assert.equal(R3_MAIN.length, 5);
R3.forEach((p) => p.also.split(', ').concat(p.a).forEach((w) => assert.match(w, new RegExp(p.stem, 'i'))));

// игроки: номера, занятые имена, предел
{
  const p = mk(9);
  assert.equal(G.addPlayer(p, 'y', 'Ещё').error, 'full');
  assert.equal(G.addPlayer(mk(2), 'y', ' игрок  1 ').error, 'taken');
  const q = mk(3); delete q.x2;
  assert.equal(G.addPlayer(q, 'y', 'Новый').players.y.num, 2);
  assert.equal(G.findByCode(p, p.x4.code), 'x4');
}

// раунд 2: переход хода, попытки, бонус
{
  const p = mk(4);
  let s = run(null, p, open('0_0'), 'right');
  assert.equal(s.scores.x1, 100);
  s = run(s, p, 'bonus', 'bonusRight', 'close');
  assert.equal(s.scores.x1, 200);
  assert.equal(s.turn, 'x2');
  assert.equal(G.r2Act(s, p, open('0_0'), R2), null, 'сыгранный не открывается');
  // без вариантов: трое; ответил второй, ход не теряется, бонуса нет
  s = run(s, p, open('0_2'), 'wrong');
  assert.equal(s.open.ans, 'x3');
  s = run(s, p, 'right');
  assert.equal(s.scores.x3, 300);
  assert.equal(G.canBonus(s.open), false);
  s = run(s, p, 'close');
  assert.equal(s.turn, 'x3');
  // правда или нет: одна попытка; с вариантами: две; без вариантов: три
  assert.equal(run(s, p, open('1_0'), 'wrong').open.phase, 'a');
  assert.equal(run(s, p, open('0_3'), 'wrong').open.phase, 'q');
  assert.equal(run(s, p, open('0_3'), 'wrong', 'wrong').open.phase, 'a');
  assert.equal(run(s, p, open('2_0'), 'wrong', 'wrong').open.phase, 'q');
  assert.equal(run(s, p, open('2_0'), 'wrong', 'wrong', 'wrong').open.phase, 'a');
  // отмена возвращает всё как было
  const { history: h1, ...a } = s;
  const { history: h2, ...b } = run(s, p, open('1_0'), 'right', 'undo', 'undo');
  assert.deepEqual(a, b);
}
// сюрпризы
{
  const p = mk(3);
  const s0 = { turn: 'x1', scores: { x1: 500, x2: -200 } };
  const act = (cell, target) => run(s0, p, open(cell), { type: 'surprise', target }, 'question');
  assert.equal(act('2_1').scores.x1, -500);
  assert.equal(act('3_2').scores.x1, 800);
  assert.equal(act('0_1', 'x3').scores.x3, 300);
  assert.equal(act('0_1', 'x3').scores.x1, 500);
  assert.deepEqual(act('4_3', 'x2').scores, { x1: -200, x2: 500 });
  assert.equal(run(act('1_2'), p, 'right').scores.x1, 1100);
  assert.equal(G.r2Act(run(s0, p, open('4_3')), p, { type: 'surprise', target: 'x1' }, R2), null);
  assert.equal(G.r2Act(run(s0, p, open('4_3')), p, { type: 'question' }, R2), null, 'сначала сюрприз');
}
// последние вопросы выбирают отстающие: 9 → 7, 8 → 1, 7 → 4, 6 → 1
[[9, 7], [8, 1], [7, 4], [6, 1]].forEach(([n, left]) => {
  const p = mk(n);
  let s = null;
  const choosers = [];
  for (let t = 0; t < 5; t++) for (let c = 0; c < 5; c++) {
    const cell = R2[t].cells[c];
    s = run(s, p, open(t + '_' + c));
    choosers.push(s.open.chooser);
    if (cell.s) s = run(s, p, { type: 'surprise', target: G.nextAfter(G.playerList(p), s.open.chooser) }, 'question');
    s = run(s, p, (t + c) % 2 ? 'right' : 'reveal', 'close');
  }
  const last = choosers.slice(25 - left);
  assert.equal(new Set(last).size, left, 'последние вопросы — разным игрокам');
  choosers.slice(0, 25 - left).forEach((id, i) => assert.equal(id, 'x' + (i % n + 1)));
});
{
  const p = mk(8);
  const played = {}; for (let i = 0; i < 23; i++) played[Math.floor(i / 5) + '_' + (i % 5)] = '-';
  const s = run({ turn: 'x8', played, scores: { x1: 300, x5: -400 } }, p, open('4_4'), 'reveal', 'close');
  assert.equal(s.turn, 'x5');
}

// раунд 3: пример из ТЗ, но за правду максимум 2 (правка Den от 29 декабря)
{
  const p = mk(7); // 1 Аня, 2 Дима, 3 Лена, 4 Марк
  const ans = { x1: 'На роликах.', x2: 'роликах', x3: 'на осликах', x4: 'лыжах', x5: 'санях', x6: 'метле', x7: 'трамвае' };
  const L = G.buildLines(R3[0], ans, 's');
  assert.equal(L.length, 8);
  assert.equal(L.filter((l) => l.text === 'роликах').length, 3);
  const at = (id) => L.findIndex((l) => l.by === id);
  assert.equal(G.canVote(L, 'x1', at('x1')), false);
  assert.equal(G.canVote(L, 'x1', at('x2')), true);
  const votes = { x1: at('x2'), x2: at('x3'), x3: at('truth'), x4: at('x3') };
  const r = G.scorePhrase(L, votes, G.truthMarks(L), p);
  assert.deepEqual([r.x1.sum, r.x2.sum, r.x3.sum, r.x4.sum, r.x5.sum], [2, 2, 4, 0, 0]);
}
// одинаковые выдумки: голоса складываются каждому автору, друг за друга нельзя
{
  const p = mk(6);
  const L = G.buildLines(R3[0], { x1: 'осликах', x2: 'Осликах!', x3: 'лыжах' }, 's');
  const at = (id) => L.findIndex((l) => l.by === id);
  assert.equal(G.canVote(L, 'x1', at('x2')), false);
  const r = G.scorePhrase(L, { x4: at('x1'), x5: at('x1'), x6: at('x2'), x1: at('x2') }, G.truthMarks(L), p);
  assert.equal(r.x1.sum, 3);
  assert.equal(r.x2.sum, 3);
  // опечатка засчитывается галочкой
  const M = G.buildLines(R3[0], { x1: 'ролеках' }, 's');
  const i = M.findIndex((l) => l.by === 'x1');
  assert.equal(G.scorePhrase(M, { x2: i }, G.truthMarks(M), p).x1.sum, 1);
  const marks = G.toggleMark(M, G.truthMarks(M), i);
  const z = G.scorePhrase(M, { x2: i }, marks, p);
  assert.deepEqual([z.x1.sum, z.x2.sum], [2, 2]);
}
assert.equal(G.tidyAnswer('  Жёлтые   ТРУСЫ… ', R3[2].t), 'трусы');

// общий счёт и места
{
  const data = {
    players: mk(3),
    awards: { r1: { b0q0: { x1: 1, x2: 1 }, b0q1: { x1: 1 } }, r3: { p0: { x2: 4 } } },
    adj: { r1: { x3: 5 } },
    r2: { scores: { x1: 700, x2: -300, x3: 0 } }
  };
  const t = G.ranking(data);
  assert.deepEqual(t.map((r) => [r.id, r.total, r.place]), [['x1', 9, 1], ['x3', 5, 2], ['x2', 2, 3]]);
  data.adj.r1.x2 = 3;
  assert.deepEqual(G.ranking(data).map((r) => r.place), [1, 2, 2]);
  const at = G.NEW_YEAR - 1000 * 60000;
  data.tb = { closed: true, answers: { x2: { v: 990, at }, x3: { v: 1200, at } } };
  assert.deepEqual(G.ranking(data).map((r) => [r.id, r.place]), [['x1', 1], ['x2', 2], ['x3', 3]]);
}
assert.equal(G.buildSteps(R1).filter((s) => s.type === 'q').length, 52);
console.log('Все проверки пройдены');
