// curriculum.js — Story Mode: the learning path from first hand to card counter.
// Pure data + helpers (no DOM) so tests can validate the whole path.
import { randomScenario, scenarioKey, basicStrategy, betSpread, withDeviations, insuranceDeviation, I18, FAB4 } from './strategy.js';
import { cardValue, RANKS, SUITS } from './hand.js';
import { tagFor } from './count.js';
import { Shoe } from './shoe.js';

// ---- the crew ---------------------------------------------------------------
export const CAST = {
  kohaku: { name: 'Kohaku', art: 'JD', role: 'runs the practice stall' },
  yoru: { name: 'Yoru', art: 'QS', role: 'keeps the count' },
  akane: { name: 'Akane', art: 'QH', role: 'places the big bets' },
  midori: { name: 'Midori', art: 'KC', role: 'pit boss of the Moon Table' },
};

export const PROLOGUE = [
  ['kohaku', 'You came! Lantern Night, best night of the year. See the table at the top of the steps? That is the Moon Table. Nobody has beaten it in ten years.'],
  ['midori', 'Ten years and counting. Come and try it, if you can afford the lesson.'],
  ['yoru', 'She is good. But the cards that leave the shoe tell you what is left in it, and she cannot hide that.'],
  ['akane', 'So we train you. Kohaku for the basics, Yoru for the count, me for the money. Then you take the seat.'],
];

export const CHAPTERS = [
  { id: 'stalls', title: 'The Lantern Stalls', host: 'kohaku', blurb: 'When to hit and when to stand.' },
  { id: 'chart', title: 'The Whole Chart', host: 'yoru', blurb: 'Doubles, soft hands, splits and surrender. Finishing this unlocks Play.' },
  { id: 'count', title: 'Learning to See', host: 'yoru', blurb: 'Running count, reading the discard tray, true count.' },
  { id: 'money', title: 'Where the Money Is', host: 'akane', blurb: 'Bet sizing, insurance, and when to break the chart.' },
  { id: 'moon', title: 'The Moon Table', host: 'midori', blurb: 'Everything at once, against the house.' },
];

// ---- stage filters (declarative, so tests can verify coverage) -------------
// { kind: 'hard'|'soft'|'pair'|'any', total?: [min,max], up?: [min,max], ranks?: [...] }
// or { anyOf: [filter, ...] }
export function scenarioMatches(s, filter) {
  if (!filter || filter.kind === 'any') return true;
  if (filter.anyOf) return filter.anyOf.some(f => scenarioMatches(s, f));
  const key = scenarioKey(s.cards, s.dealerUp);
  const [kind, totalTok, , upTok] = key.split('-');
  if (kind !== filter.kind) return false;
  if (filter.ranks && !filter.ranks.includes(totalTok)) return false;
  if (filter.total) {
    const t = Number(totalTok);
    if (t < filter.total[0] || t > filter.total[1]) return false;
  }
  if (filter.up) {
    const u = Number(upTok);
    if (u < filter.up[0] || u > filter.up[1]) return false;
  }
  return true;
}

// hands with an obvious answer: fine now and then, dull as a steady diet
export function isTrivial(s) {
  const [kind, total] = scenarioKey(s.cards, s.dealerUp).split('-');
  return (kind === 'hard' && (Number(total) >= 17 || Number(total) <= 8))
    || (kind === 'pair' && total === '10') || (kind === 'soft' && Number(total) >= 19);
}

// a practice hand for a stage; mixed stages skip most of the obvious ones
export function dealScenario(filter, rng = Math.random) {
  let s;
  for (let i = 0; i < 5000; i++) {
    s = randomScenario(rng);
    if (!scenarioMatches(s, filter)) continue;
    if (filter && filter.kind === 'any' && isTrivial(s) && rng() < 0.75) continue;
    return s;
  }
  return s;
}

export function starsFor(accuracy) {
  if (accuracy >= 95) return 3;
  if (accuracy >= 85) return 2;
  if (accuracy >= 75) return 1;
  return 0;
}

// ---- question generators ----------------------------------------------------
const pickOf = (list, rng) => list[Math.floor(rng() * list.length)];

export function makeCountSequence(rng = Math.random, n = 10) {
  const cards = new Shoe(1, 0.75, rng).cards.slice(0, n);
  return { cards, expected: cards.reduce((sum, c) => sum + tagFor(c.rank), 0) };
}

// four neighbouring answers, with the right one in a random place
export function choiceSet(expected, rng = Math.random, lo = -Infinity) {
  let start = expected - Math.floor(rng() * 4);
  if (start < lo) start = lo;
  return [0, 1, 2, 3].map(i => start + i);
}

export function trueCountAnswer({ rc, decks }) {
  return Math.floor(rc / decks);
}
export function makeTrueCount(rng = Math.random) {
  const decks = pickOf([1, 1.5, 2, 2.5, 3, 4, 5], rng);
  let rc = 0;
  while (Math.abs(rc) < 2) rc = Math.round((rng() * 2 - 0.8) * 5 * Math.sqrt(decks + 1));
  return { rc, decks };
}

export const UNIT_CHOICES = [1, 2, 4, 8, 12];
export function betAnswer({ tc }, unit = 5) {
  return betSpread(tc, unit) / unit;
}
export function makeBet(rng = Math.random, i = 0) {
  return { tc: [-2, 2, 4, 1, 3, 5, 0, 6][i % 8] + (i >= 8 ? pickOf([-1, 0, 1], rng) : 0) };
}

// decks left in a 6-deck shoe, judged from the discard tray (nearest half deck)
export function makeTray(rng = Math.random) {
  const left = 1.5 + Math.floor(rng() * 9) * 0.5; // 1.5 .. 5.5
  return { left, total: 6 };
}

export function makeInsurance(rng = Math.random, i = 0) {
  const tc = [0, 3, 2, 5, -1, 4][i % 6];
  const hands = [['10', 'J'], ['9', '2'], ['A', 'K'], ['10', '6'], ['8', '8'], ['A', 'Q']];
  const cards = hands[i % 6].map(rank => ({ rank, suit: pickOf(SUITS, rng) }));
  return { tc, cards, dealerUp: { rank: 'A', suit: pickOf(SUITS, rng) }, take: insuranceDeviation(tc) };
}

// cards that make a play's total; three cards when it is too late to surrender
function cardsForPlay(d, threeCards, rng) {
  const suited = ranks => ranks.map(rank => ({ rank, suit: pickOf(SUITS, rng) }));
  if (d.t === 'TT') return suited(['K', 'K']);
  for (;;) {
    const ranks = Array.from({ length: threeCards ? 3 : 2 }, () => pickOf(RANKS.filter(r => r !== 'A'), rng));
    if (ranks.reduce((n, r) => n + cardValue(r), 0) === d.t && ranks[0] !== ranks[1]) return suited(ranks);
  }
}

// a hand sitting right at the edge of one of the named plays
export function makeDeviation(names, rng = Math.random) {
  const pick = pickOf(names, rng);
  const list = pick.startsWith('fab:') ? 'fab' : 'i18';
  const name = pick.replace('fab:', '');
  const d = (list === 'fab' ? FAB4 : I18).find(x => x.name === name);
  // 15 and 16 v 9, 10: stand-or-hit only comes up once surrender is gone
  const three = list !== 'fab' && d.t >= 15;
  const cards = cardsForPlay(d, three, rng);
  const tc = d.i + pickOf([-2, -1, 0, 1], rng);
  const up = d.up === 11 ? 'A' : d.up === 10 ? pickOf(['10', 'J', 'Q', 'K'], rng) : String(d.up);
  return { cards, dealerUp: { rank: up, suit: pickOf(SUITS, rng) }, tc };
}

// a stretch of a real shoe for the final stage: count it, convert it, bet it, play it
export function makeShoeRounds(rounds = 4, rng = Math.random) {
  const shoe = new Shoe(6, 0.75, rng);
  const out = [];
  let rc = 0;
  // start part-way in, with a count the crew hands over
  const skip = 60 + Math.floor(rng() * 90);
  for (let i = 0; i < skip; i++) rc += tagFor(shoe.deal().rank);
  for (let r = 0; r < rounds; r++) {
    const start = rc;
    const seen = Array.from({ length: 14 }, () => shoe.deal());
    for (const c of seen) rc += tagFor(c.rank);
    const left = Math.max(0.5, Math.round(shoe.cardsRemaining / 26) / 2);
    const tc = Math.floor(rc / left);
    out.push({ start, seen, rc, left, tc, hand: { ...dealScenario({ kind: 'any' }, rng), tc } });
  }
  return out;
}

// the move the crew expects in a practice hand; tc = null means "play the chart"
export function expectedPlay({ cards, dealerUp }, tc, { surrender = true } = {}) {
  const two = cards.length === 2;
  const opts = { canDouble: two, canSplit: two, canSurrender: two && surrender };
  if (tc === null) return { action: basicStrategy(cards, dealerUp, opts), deviation: null };
  return withDeviations(cards, dealerUp, tc, opts);
}

// ---- the path ---------------------------------------------------------------
export const STAGES = [
  {
    id: 'first-hands', chapter: 'stalls', icon: '🌅', title: 'First light',
    blurb: 'The two easiest decisions in the game.',
    scene: [['kohaku', 'Rule one: get closer to 21 than the dealer without going over. Go over and you lose on the spot, even if the dealer goes over later.']],
    teach: [
      'Face cards are worth 10. An ace is worth 1 or 11, whichever helps you.',
      'Hard 8 or less: always hit. No card can bust you.',
      'Hard 17 or more: always stand. At least 9 of the 13 ranks would bust you.',
      'Everything from 9 to 16 depends on the dealer’s card too. None of those come up yet. You will learn them one group at a time.',
    ],
    challenge: { kind: 'hands', count: 8, surrender: false, filter: { anyOf: [{ kind: 'hard', total: [5, 8] }, { kind: 'hard', total: [17, 20] }] } },
    outro: ['kohaku', 'See? Half the hands you will ever get play themselves. Now the other half.'],
  },
  {
    id: 'stiff-hands', chapter: 'stalls', icon: '🃏', title: 'The dealer’s weakness',
    blurb: 'Your 12 to 16 against a weak dealer card, 2 to 6.',
    scene: [['kohaku', 'A hard 12 to 16 is called a stiff: one ten and you are out. But look at the dealer. She has to draw to 17 whether she likes it or not.']],
    teach: [
      'Showing a 4, 5 or 6, the dealer busts about 4 times in 10.',
      'So 13 to 16 against 2 to 6: stand, and let her take the risk.',
      'One exception: hit 12 against a 2 or 3. Only tens bust you, and she is not weak enough yet.',
    ],
    challenge: { kind: 'hands', count: 10, surrender: false, filter: { kind: 'hard', total: [12, 16], up: [2, 6] } },
    outro: ['kohaku', 'You stood on 13 and didn’t flinch. Most people here can’t do that.'],
  },
  {
    id: 'strong-dealer', chapter: 'stalls', icon: '🛡️', title: 'Respect the strong card',
    blurb: 'The same stiff hands against 7 to ace.',
    scene: [['kohaku', 'Now flip it. The dealer shows a 7 or better. She makes 17 or more about three times in four, so standing on 15 is just losing politely.']],
    teach: [
      '12 to 16 against 7, 8, 9, 10 or ace: hit.',
      'You will bust often, and it will feel wrong. Standing loses more.',
      'Keep hitting until you reach 17 or bust.',
    ],
    challenge: { kind: 'hands', count: 8, surrender: false, filter: { kind: 'hard', total: [12, 16], up: [7, 11] } },
    outro: ['kohaku', 'It stings when you bust. Do it anyway. That is the whole trick.'],
  },
  {
    id: 'never-bust', chapter: 'stalls', icon: '🏮', title: 'Kohaku’s test',
    blurb: 'All the hard hands, mixed together.',
    scene: [['kohaku', 'No hints now. Look at your total, look at her card, decide. Get through me and Yoru will take you seriously.']],
    teach: [
      '8 or less: hit. 17 or more: stand.',
      '13 to 16: stand against 2 to 6, hit against 7 to ace.',
      '12: stand against 4, 5 and 6 only.',
    ],
    challenge: { kind: 'hands', count: 12, surrender: false, filter: { anyOf: [{ kind: 'hard', total: [12, 16] }, { kind: 'hard', total: [12, 16] }, { kind: 'hard', total: [17, 18] }, { kind: 'hard', total: [7, 8] }] } },
    outro: ['kohaku', 'That is everything I have. Yoru! This one is ready.'],
  },
  {
    id: 'double-down', chapter: 'chart', icon: '💰', title: 'Press your edge',
    blurb: 'Twice the money, one more card.',
    scene: [['yoru', 'Doubling is how you get paid for a good spot. You put out a second bet and take exactly one card, so do it when one card is likely to be enough.']],
    teach: [
      '11: double against everything except an ace.',
      '10: double against 2 to 9. Hit against 10 or ace.',
      '9: double against 3 to 6 only. Otherwise hit.',
      '8 or less: just hit.',
    ],
    challenge: { kind: 'hands', count: 12, surrender: false, filter: { kind: 'hard', total: [8, 11] } },
    outro: ['yoru', 'Correct. Skipping doubles is one of the most expensive habits a player can have.'],
  },
  {
    id: 'soft-hands', chapter: 'chart', icon: '🍡', title: 'The ace is two cards',
    blurb: 'Hands with an ace cannot bust on the next card.',
    scene: [['yoru', 'An ace that still counts as 11 makes the hand soft. Take a bad card and the ace drops to 1, so you get a free try. Use it.']],
    teach: [
      'A,2 and A,3: double against 5 and 6. Otherwise hit.',
      'A,4 and A,5: double against 4, 5 and 6. Otherwise hit.',
      'A,6: double against 3 to 6. Otherwise hit. Never stand on soft 17.',
      'A,7: double against 3 to 6, stand against 2, 7 and 8, hit against 9, 10 and ace.',
      'A,8 and A,9: stand.',
    ],
    challenge: { kind: 'hands', count: 14, surrender: false, filter: { anyOf: [{ kind: 'soft', total: [13, 18] }, { kind: 'soft', total: [13, 18] }, { kind: 'soft', total: [19, 19], up: [5, 7] }] } },
    outro: ['yoru', 'Soft hands are where tourists give up the most without noticing. You noticed.'],
  },
  {
    id: 'pairs-101', chapter: 'chart', icon: '👯', title: 'The four fixed pairs',
    blurb: 'Aces, eights, tens and fives never change their mind.',
    scene: [['yoru', 'Splitting turns one hand into two, with a second bet. Four pairs have the same answer nearly every time, so learn those first.']],
    teach: [
      'A,A: always split. Two hands starting from 11.',
      '8,8: always split. 16 is the worst total there is; two eights are not.',
      '10,10: never split. You already have 20.',
      '5,5: never split. Play it as a 10: double against 2 to 9, hit against 10 or ace.',
    ],
    challenge: { kind: 'hands', count: 10, surrender: false, filter: { kind: 'pair', ranks: ['A', '8', '10', '5'] } },
    outro: ['yoru', 'If you ever split tens, make sure I am not watching.'],
  },
  {
    id: 'pairs-small', chapter: 'chart', icon: '🎎', title: 'The other pairs',
    blurb: 'Twos, threes, fours, sixes, sevens and nines.',
    scene: [['yoru', 'The rest depend on the dealer. The pattern is the one you know: attack weak cards, back away from strong ones.']],
    teach: [
      '2,2, 3,3 and 7,7: split against 2 to 7. Otherwise hit.',
      '6,6: split against 2 to 6. Otherwise hit.',
      '4,4: split against 5 and 6 only. Otherwise hit.',
      '9,9: split against 2 to 9, except 7. Stand against 7, 10 and ace.',
      'Why not 7? Your 18 already beats the 17 she is most likely to have.',
    ],
    challenge: { kind: 'hands', count: 12, surrender: false, filter: { kind: 'pair', ranks: ['2', '3', '4', '6', '7', '9'] } },
    outro: ['yoru', 'Good. One tool left, and it is the one people are too proud to use.'],
  },
  {
    id: 'surrender', chapter: 'chart', icon: '🏳️', title: 'Know when to fold',
    blurb: 'Lose half a bet instead of most of one.',
    scene: [['yoru', 'Surrender gives back half your bet and ends the hand. It is right when you would win less than one time in four. That is only four hands.']],
    teach: [
      '16 against 9, 10 or ace: surrender.',
      '15 against 10: surrender.',
      'Not 8,8. Split those, even against a 10.',
      'You can only surrender your first two cards. After a hit it is gone.',
    ],
    challenge: { kind: 'hands', count: 12, filter: { anyOf: [{ kind: 'hard', total: [14, 17], up: [8, 11] }, { kind: 'hard', total: [15, 16], up: [9, 11] }, { kind: 'pair', ranks: ['8'], up: [9, 11] }] } },
    outro: ['yoru', 'Losing half on purpose. That is discipline, and you will need it when the bets get big.'],
  },
  {
    id: 'chart-boss', chapter: 'chart', icon: '📜', title: 'The full chart',
    blurb: '20 hands from anywhere on the chart. Unlocks Play.',
    scene: [
      ['yoru', 'Twenty hands. Anything can come up. Play them all correctly and the house keeps about a third of a cent of every dollar you bet.'],
      ['midori', 'A third of a cent is still mine, little one.'],
    ],
    teach: [
      'Check in this order: surrender, split, double, then hit or stand.',
      'Hands you miss will come back before the stage ends.',
    ],
    challenge: { kind: 'hands', count: 20, filter: { kind: 'any' } },
    outro: ['yoru', 'That is perfect basic strategy. The practice tables are open to you now. Next, we take the rest of the edge.'],
  },
  {
    id: 'card-tags', chapter: 'count', icon: '🔢', title: 'Every card has a price',
    blurb: 'Plus one, zero, minus one.',
    scene: [['yoru', 'Watch what leaves the shoe. When small cards go, the shoe left behind is richer in tens and aces, and that is good for you. So a small card leaving is plus one.']],
    teach: [
      '2, 3, 4, 5, 6: +1. They are gone, and you wanted them gone.',
      '7, 8, 9: 0. Ignore them.',
      '10, J, Q, K, A: −1. Those were the ones you wanted to be dealt.',
      'Keep one total in your head. That is the running count.',
    ],
    challenge: { kind: 'count', seqs: 5, cardsPer: 8, group: 1, ms: 1000 },
    outro: ['yoru', 'You are counting cards. It is only adding and subtracting one.'],
  },
  {
    id: 'card-pairs', chapter: 'count', icon: '🎴', title: 'Two at a time',
    blurb: 'Nobody counts one card at a time. Cancel them out.',
    scene: [['yoru', 'A king and a five land together. Do not think minus one, plus one. Think nothing. Counters see pairs that cancel, and only add what is left over.']],
    teach: [
      'High + low = 0. Skip it and move on.',
      'Low + low = +2. High + high = −2.',
      'Anything with a 7, 8 or 9 is just the other card.',
      'The cards turn face down again before I ask, so no recounting.',
    ],
    challenge: { kind: 'count', seqs: 5, cardsPer: 14, group: 2, ms: 1300 },
    outro: ['yoru', 'That is the speed of a real table. The Count Drill will make it automatic.'],
  },
  {
    id: 'deck-eye', chapter: 'count', icon: '👁️', title: 'Reading the tray',
    blurb: 'How many decks are left? Look at the discards.',
    scene: [['yoru', 'A count of plus six means very different things with five decks left or with one. Nobody will tell you how many are left. The discard tray will.']],
    teach: [
      'Used cards stack up in the tray. Six decks minus the stack is what is left.',
      'Six decks fill the tray here, so a half-full tray means three decks left.',
      'The nearest half deck is accurate enough.',
    ],
    challenge: { kind: 'decks', count: 8 },
    outro: ['yoru', 'Close enough to bet on. Now put the two numbers together.'],
  },
  {
    id: 'true-count', chapter: 'count', icon: '➗', title: 'The true count',
    blurb: 'Running count divided by decks left.',
    scene: [['yoru', 'Divide the running count by the decks left. That is the true count, extra high cards per deck, and it is the only number that decides anything.']],
    teach: [
      'True count = running count ÷ decks left.',
      'Round down. +7 with 2 decks left is 3.5, so +3.',
      'Round down below zero too: −3 with 2 decks left is −1.5, so −2.',
      'Dividing by a half? Double both: 6 ÷ 1.5 is 12 ÷ 3.',
    ],
    challenge: { kind: 'truecount', count: 10 },
    outro: ['yoru', 'I have nothing left to teach you about seeing. Akane will teach you what it is worth.'],
  },
  {
    id: 'bet-the-count', chapter: 'money', icon: '📈', title: 'Bet the rich shoe',
    blurb: 'Small when it is cold, big when it is hot.',
    scene: [['akane', 'Counting without changing your bet is a party trick. Each true count point moves the odds about half a percent your way. At zero the house is just ahead. At plus one you are, barely. From plus two it is worth real money.']],
    teach: [
      'One unit is your smallest bet. Here, $5.',
      '+1 or lower: 1 unit. +2: 2 units. +3: 4 units. +4: 8 units. +5 and up: 12 units.',
      'Never raise a bet because you are losing, or lower it because you are winning. Only the count moves it.',
    ],
    challenge: { kind: 'bet', count: 10 },
    outro: ['akane', 'Most of a counter’s profit comes from what you just did. The rest is polish.'],
  },
  {
    id: 'insurance', chapter: 'money', icon: '☂️', title: 'The insurance trap',
    blurb: 'The best-known sucker bet, and when it is not one.',
    scene: [
      ['midori', 'I have an ace showing. Insurance, anyone? Protect that lovely hand of yours.'],
      ['akane', 'It does not protect anything. It is a separate bet that her hidden card is a ten.'],
    ],
    teach: [
      'It pays 2 to 1, so it only wins money if more than a third of the cards left are tens.',
      'In a fresh shoe 31% are. Say no.',
      'At a true count of +3 or more there are enough. Say yes.',
      'Your own hand does not matter. Even with a blackjack, “even money” is the same bet.',
    ],
    challenge: { kind: 'insurance', count: 6 },
    outro: ['akane', 'This one decision is worth more than any other change you will make to the chart.'],
  },
  {
    id: 'deviations', chapter: 'money', icon: '⚡', title: 'When the shoe runs hot',
    blurb: 'High counts change a few plays.',
    scene: [['akane', 'The chart assumes a fresh shoe. When it is full of tens, she busts more and so do you. That makes standing and doubling better. These few are worth knowing.']],
    teach: [
      '16 against 10, too late to surrender: stand at 0 or higher.',
      '15 against 10, too late to surrender: stand at +4 or higher.',
      '12 against 3: stand at +2. 12 against 2: stand at +3.',
      '11 against ace: double at +1. 9 against 2: double at +1.',
      '10 against 10 or ace: double at +4.',
    ],
    challenge: { kind: 'hands', count: 12, grade: 'deviations', plays: ['16 v 10', '16 v 10', '15 v 10', '12 v 3', '12 v 2', '11 v A', '9 v 2', '10 v 10', '10 v A'] },
    outro: ['akane', 'You stood on 16 against a ten because the count said so. The whole table thinks you are mad. Perfect.'],
  },
  {
    id: 'cold-deck', chapter: 'money', icon: '❄️', title: 'When the shoe runs cold',
    blurb: 'Low counts, and four more surrenders.',
    scene: [['akane', 'It works in reverse too. When the tens are gone, she stops busting, so stop waiting for it. And when they are thick, give up a few more bad hands.']],
    teach: [
      'Below 0, hit 12 against 4. Below −1, hit 12 against 6 and 13 against 2.',
      'Below −2, hit 12 against 5 and 13 against 3.',
      'Extra surrenders: 15 against ace at +1, 15 against 9 at +2, 14 against 10 at +3.',
      '15 against 10: below 0, hit it instead of surrendering.',
    ],
    challenge: { kind: 'hands', count: 12, grade: 'deviations', plays: ['12 v 4', '12 v 5', '12 v 6', '13 v 2', '13 v 3', 'fab:15 v A', 'fab:15 v 9', 'fab:14 v 10', 'fab:15 v 10'] },
    outro: ['akane', 'That is all we know. She has seen you practising, by the way. She is holding a seat.'],
  },
  {
    id: 'moon-table', chapter: 'moon', icon: '🌕', title: 'The Moon Table',
    blurb: 'Count, convert, bet and play. No help.',
    scene: [
      ['midori', 'So you are the one they have been hiding. Sit. Six decks, and I deal quickly.'],
      ['yoru', 'I counted the first part of the shoe for you. Take it from there.'],
    ],
    teach: [
      'Each round: watch the cards, give the running count, then the true count.',
      'Then size your bet, and play your hand at that count.',
      'You are told the right number after each step, so one slip will not sink the round.',
    ],
    challenge: { kind: 'shoe', rounds: 5 },
    outro: ['midori', 'Ten years. Well played. The seat is yours whenever you want it, though I would rather you did not want it often.'],
  },
];

export const PLAY_GATE = 'chart-boss'; // passing this stage opens the tables
