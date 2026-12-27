// ev.test.js — the chart and the count plays must agree with exact expected value
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePlays, dealerOdds, rankOdds } from '../src/engine/ev.js';
import { basicStrategy, I18, FAB4 } from '../src/engine/strategy.js';

const C = rank => ({ rank, suit: 'S' });
const up = u => C(u === 11 ? 'A' : String(u));
const hard = t => (t <= 11 ? [C('2'), C(String(t - 2))] : [C('10'), C(String(t - 10))]);

test('dealer outcomes add to one and bust rates match the lessons', () => {
  for (let u = 2; u <= 11; u++) {
    const sum = Object.values(dealerOdds(u, rankOdds())).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9);
  }
  assert.ok(Math.abs(dealerOdds(6, rankOdds()).bust - 0.42) < 0.01);
  assert.ok(Math.abs(dealerOdds(7, rankOdds()).bust - 0.26) < 0.01);
});

test('every chart play is the best play (within a hundredth of a bet)', () => {
  const hands = [];
  for (let t = 6; t <= 19; t++) hands.push(hard(t));
  for (let x = 2; x <= 9; x++) hands.push([C('A'), C(String(x))]);
  for (const r of ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10']) hands.push([C(r), C(r)]);
  for (const cards of hands) for (let u = 2; u <= 11; u++) {
    const ev = evaluatePlays({ cards, dealerUp: up(u) });
    const best = Math.max(...Object.values(ev));
    const play = basicStrategy(cards, up(u));
    assert.ok(best - ev[play] < 0.01, `${cards.map(c => c.rank)} v ${u}: ${play} gives up ${(best - ev[play]).toFixed(3)}`);
  }
});

test('every count play flips within one true count of its index', () => {
  for (const d of [...I18.filter(x => x.t !== 'INS'), ...FAB4]) {
    const cards = d.t === 'TT' ? [C('10'), C('10')] : hard(d.t);
    const other = d.a === 'P' ? 'S' : 'H';
    const gain = tc => { const ev = evaluatePlays({ cards, dealerUp: up(d.up), trueCount: tc }); return ev[d.a] - ev[other]; };
    assert.ok(gain(d.i + 1) > 0, `${d.name} should be right just above ${d.i}`);
    assert.ok(gain(d.i - 1) < 0, `${d.name} should be wrong just below ${d.i}`);
  }
});

test('insurance breaks even between +3 and +4 before rounding down', () => {
  assert.ok(3 * rankOdds(3)[10] - 1 < 0);
  assert.ok(3 * rankOdds(4)[10] - 1 > 0);
});
