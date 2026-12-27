// story.test.js — Story Mode: every stage teaches what it tests, and answers are right
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STAGES, CHAPTERS, CAST, PLAY_GATE, scenarioMatches, dealScenario, starsFor, makeCountSequence, choiceSet,
  trueCountAnswer, makeTrueCount, makeTray, makeBet, betAnswer, UNIT_CHOICES, makeInsurance, makeDeviation, makeShoeRounds, expectedPlay,
} from '../src/engine/curriculum.js';
import { randomScenario, scenarioKey } from '../src/engine/strategy.js';
import { cardValue, handValue } from '../src/engine/hand.js';
import { tagFor } from '../src/engine/count.js';
import { mulberry32 } from '../src/engine/shoe.js';

const hands = STAGES.filter(s => s.challenge.kind === 'hands');

test('the path is well formed', () => {
  assert.equal(new Set(STAGES.map(s => s.id)).size, STAGES.length);
  assert.deepEqual([...new Set(STAGES.map(s => s.chapter))], CHAPTERS.map(c => c.id));
  for (const s of STAGES) {
    assert.ok(s.icon && s.title && s.blurb && s.teach.length >= 2);
    for (const [who, line] of [...s.scene, s.outro]) assert.ok(CAST[who] && line);
  }
  assert.equal(STAGES.findIndex(s => s.id === PLAY_GATE), 9); // "10 stages" on the Play lock
});

test('practice cards come from a real deck: 4 in 13 are worth ten', () => {
  const rng = mulberry32(3);
  let tens = 0;
  for (let i = 0; i < 20000; i++) if (cardValue(randomScenario(rng).dealerUp.rank) === 10) tens++;
  assert.ok(Math.abs(tens / 20000 - 4 / 13) < 0.02, `${tens / 20000}`);
  let sum = 0;
  for (let i = 0; i < 4000; i++) sum += makeCountSequence(rng, 10).expected;
  assert.ok(Math.abs(sum / 4000) < 0.2, 'count sequences lean neither way');
});

test('stages only deal hands that match, and never ask for an untaught play', () => {
  const rng = mulberry32(9);
  const allowed = {
    'first-hands': 'HS', 'stiff-hands': 'HS', 'strong-dealer': 'H', 'never-bust': 'HS',
    'double-down': 'HD', 'soft-hands': 'HSD', 'pairs-101': 'PSDH', 'pairs-small': 'PSH', surrender: 'RHSP',
  };
  for (const st of hands) for (let i = 0; i < 400; i++) {
    const c = st.challenge;
    if (c.plays) continue;
    const s = dealScenario(c.filter, rng);
    assert.ok(scenarioMatches(s, c.filter));
    const { action } = expectedPlay(s, null, { surrender: c.surrender !== false });
    if (allowed[st.id]) assert.ok(allowed[st.id].includes(action), `${st.id}: ${scenarioKey(s.cards, s.dealerUp)} wants ${action}`);
  }
});

test('count-play stages land on both sides of the index', () => {
  const rng = mulberry32(5);
  for (const st of hands.filter(s => s.challenge.plays)) {
    let flips = 0;
    for (let i = 0; i < 1000; i++) {
      const s = makeDeviation(st.challenge.plays, rng);
      assert.ok(handValue(s.cards).total <= 21);
      if (expectedPlay(s, s.tc).deviation) flips++;
    }
    assert.ok(flips > 300 && flips < 700, `${st.id}: ${flips}`);
  }
});

test('multiple choice holds the answer, in no fixed place', () => {
  const rng = mulberry32(2), seen = [0, 0, 0, 0];
  for (let i = 0; i < 4000; i++) {
    const opts = choiceSet(-3, rng);
    assert.equal(new Set(opts).size, 4);
    seen[opts.indexOf(-3)]++;
  }
  assert.ok(Math.min(...seen) > 800, seen.join());
});

test('count, tray, true count, bet and insurance questions', () => {
  const rng = mulberry32(11);
  assert.equal(trueCountAnswer({ rc: -3, decks: 2 }), -2);
  assert.equal(trueCountAnswer({ rc: 7, decks: 2 }), 3);
  for (let i = 0; i < 500; i++) {
    const { cards, expected } = makeCountSequence(rng, 14);
    assert.equal(expected, cards.reduce((n, c) => n + tagFor(c.rank), 0));
    const t = makeTray(rng); assert.ok(t.left >= 1.5 && t.left <= 5.5 && t.left % 0.5 === 0);
    assert.ok(Math.abs(makeTrueCount(rng).rc) >= 2);
    assert.ok(UNIT_CHOICES.includes(betAnswer(makeBet(rng, i))));
    const q = makeInsurance(rng, i); assert.equal(q.take, q.tc >= 3);
  }
});

test('the Moon Table keeps one honest shoe', () => {
  const rounds = makeShoeRounds(5, mulberry32(4));
  rounds.forEach((r, i) => {
    if (i) assert.equal(r.start, rounds[i - 1].rc);
    assert.equal(r.rc, r.start + r.seen.reduce((n, c) => n + tagFor(c.rank), 0));
    assert.equal(r.tc, Math.floor(r.rc / r.left));
    assert.equal(r.hand.tc, r.tc);
  });
});

test('stars thresholds', () => {
  assert.deepEqual([0, 74, 75, 84, 85, 94, 95, 100].map(starsFor), [0, 0, 1, 1, 2, 2, 3, 3]);
});

test('stage 1 never deals a hand that depends on the dealer card', () => {
  const rng = mulberry32(21), { filter } = STAGES[0].challenge;
  for (let i = 0; i < 1000; i++) {
    const s = dealScenario(filter, rng), { total } = handValue(s.cards);
    assert.ok(total <= 8 || total >= 17, `dealt ${total}`);
    assert.equal(expectedPlay(s, null, { surrender: false }).action, total <= 8 ? 'H' : 'S');
  }
});
