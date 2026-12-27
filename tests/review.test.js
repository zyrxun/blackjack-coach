import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewMove, reviewInsurance } from '../src/ui/review.js';

const c = (...ranks) => ranks.map(rank => ({ rank, suit: 'S' }));
const spot = (cards, up, tc = 0, allowed = ['H', 'S', 'D', 'R']) =>
  ({ cards: c(...cards), up: c(up)[0], allowed, bet: 10, tc, rules: { hitSoft17: false } });

test('a wrong move names the correct one, says why, and has a cost', () => {
  const m = reviewMove(spot(['3', '4'], '8'), 'S');
  assert.equal(m.ok, false);
  assert.equal(m.did, 'stood');
  assert.equal(m.bestName, 'Hit');
  assert.equal(m.spot, 'Hard 7 against an 8');
  assert.match(m.why, /too low to double/);
  assert.ok(m.cost > 0);
  assert.ok(m.odds[0].startsWith('Hit '), 'the best move is listed first');
});

test('a right move is right and costs nothing', () => {
  const m = reviewMove(spot(['3', '4'], '8'), 'H');
  assert.deepEqual([m.ok, m.cost, m.star], [true, 0, false]);
});

test('the count can change the correct move', () => {
  const hand = ['10', '6'];
  const low = reviewMove(spot(hand, '10', -2, ['H', 'S']), 'S');
  assert.deepEqual([low.ok, low.bestName], [false, 'Hit']);
  const high = reviewMove(spot(hand, '10', 3, ['H', 'S']), 'S');
  assert.deepEqual([high.ok, high.star], [true, true]);
});

test('only moves you could make are suggested', () => {
  assert.equal(reviewMove(spot(['10', '6'], '10', -2), 'H').bestName, 'Surrender');
  assert.equal(reviewMove(spot(['5', '4', '7'], '10', -2, ['H', 'S']), 'S').bestName, 'Hit');
});

test('a better play than the one taught is not called a mistake', () => {
  const m = reviewMove(spot(['A', '8'], '6', 5), 'D');
  assert.deepEqual([m.ok, m.cost], [true, 0]);
  assert.match(m.why, /lessons say stand here/);
});

test('insurance is judged on the count', () => {
  assert.equal(reviewInsurance(0, true, 10).bestName, 'No insurance');
  assert.equal(reviewInsurance(0, false, 10).ok, true);
  assert.equal(reviewInsurance(4, false, 10).bestName, 'Take insurance');
  assert.ok(reviewInsurance(0, true, 10).cost > 0);
});
