// ev.js — expected value of every play at a given true count.
// Works out each outcome exactly (no random sampling), using the mix of cards a
// Hi-Lo counter would expect at that count. Treats the shoe as deep, so results
// land within about 0.01 of a bet of the true 6-deck figures.
import { handValue, isPair, cardValue } from './hand.js';

// chance of each card value 1 (ace) .. 10 at a true count: per deck, `tc` more
// high cards than low cards are left
export function rankOdds(tc = 0) {
  const t = Math.max(-16, Math.min(16, tc));
  const high = (20 + t / 2) / 5 / 52;  // each of 10, J, Q, K, A
  const low = (20 - t / 2) / 5 / 52;   // each of 2..6
  const p = [0, high, low, low, low, low, low, 4 / 52, 4 / 52, 4 / 52, high * 4];
  return p;
}

const best = (hard, soft) => (soft && hard + 10 <= 21 ? hard + 10 : hard);

// dealer's final totals given the up-card, after the peek: {17..21, bust}
export function dealerOdds(upValue, p, h17 = false) {
  const out = { 17: 0, 18: 0, 19: 0, 20: 0, 21: 0, bust: 0 };
  const run = (hard, ace, w) => {
    const v = best(hard, ace);
    if (hard > 21) { out.bust += w; return; }
    if (v >= 17 && !(h17 && v === 17 && ace && hard <= 11)) { out[v] += w; return; }
    for (let c = 1; c <= 10; c++) run(hard + c, ace || c === 1, w * p[c]);
  };
  const up = upValue === 11 ? 1 : upValue;
  const barred = up === 1 ? 10 : up === 10 ? 1 : 0; // no blackjack under the hole card
  const scale = 1 / (1 - (barred ? p[barred] : 0));
  for (let c = 1; c <= 10; c++) if (c !== barred) run(up + c, up === 1 || c === 1, p[c] * scale);
  return out;
}

export function evaluatePlays({ cards, dealerUp, trueCount = 0, actions = ['H', 'S', 'D', 'P', 'R'], h17 = false, das = true }) {
  const p = rankOdds(trueCount);
  const odds = dealerOdds(cardValue(dealerUp.rank), p, h17);
  const stand = v => {
    let ev = odds.bust;
    for (let t = 17; t <= 21; t++) ev += odds[t] * Math.sign(v - t);
    return ev;
  };
  const memo = new Map();
  const play = (hard, ace) => { // best of hit and stand from here on
    if (hard > 21) return -1;
    const k = hard * 2 + (ace ? 1 : 0);
    if (!memo.has(k)) memo.set(k, Math.max(stand(best(hard, ace)), hit(hard, ace)));
    return memo.get(k);
  };
  const hit = (hard, ace) => {
    let ev = 0;
    for (let c = 1; c <= 10; c++) ev += p[c] * play(hard + c, ace || c === 1);
    return ev;
  };
  const double = (hard, ace) => {
    let ev = 0;
    for (let c = 1; c <= 10; c++) ev += p[c] * (hard + c > 21 ? -1 : stand(best(hard + c, ace || c === 1)));
    return 2 * ev;
  };
  const ace = cards.some(c => c.rank === 'A');
  const hard = cards.reduce((n, c) => n + (c.rank === 'A' ? 1 : cardValue(c.rank)), 0);
  const out = {};
  for (const a of actions) {
    if (a === 'S') out.S = stand(handValue(cards).total);
    else if (a === 'H') out.H = hit(hard, ace);
    else if (a === 'D') out.D = double(hard, ace);
    else if (a === 'R') out.R = -0.5;
    else if (a === 'P' && isPair(cards)) {
      const v = cards[0].rank === 'A' ? 1 : cardValue(cards[0].rank);
      let ev = 0;
      for (let c = 1; c <= 10; c++) {
        const h = v + c, s = v === 1 || c === 1;
        ev += p[c] * (v === 1 ? stand(best(h, s)) : das ? Math.max(play(h, s), double(h, s)) : play(h, s));
      }
      out.P = 2 * ev;
    }
  }
  return out;
}
