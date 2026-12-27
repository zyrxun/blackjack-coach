// review.js — looks back at each move you made: right or not, the correct move, and why
import { withDeviations, basicStrategy, insuranceDeviation, ACTION_NAMES } from '../engine/strategy.js';
import { evaluatePlays, rankOdds } from '../engine/ev.js';
import { el, fmtMoney, signed } from './cards.js';
import { whyText, deviationText, handLabel } from './explain.js';

const DID = { H: 'hit', S: 'stood', D: 'doubled', P: 'split', R: 'surrendered' };
const DOING = { H: 'hitting', S: 'standing', D: 'doubling', P: 'splitting', R: 'surrendering' };
const cents = n => `${n < 0 ? '−' : '+'}$${Math.abs(n).toFixed(2)}`;
const upName = card => (card.rank === 'A' ? 'an ace' : card.rank === '8' ? 'an 8' : `a ${['J', 'Q', 'K'].includes(card.rank) ? '10' : card.rank}`);

// pre = the hand as it was when you chose: {cards, up, allowed, bet, tc, rules}
export function reviewMove(pre, action) {
  const opts = { canDouble: pre.allowed.includes('D'), canSplit: pre.allowed.includes('P'), canSurrender: pre.allowed.includes('R') };
  const rec = withDeviations(pre.cards, pre.up, pre.tc, opts);
  const basic = basicStrategy(pre.cards, pre.up, opts);
  const taught = pre.allowed.includes(rec.action) ? rec.action : basic;
  // half a point up, because the true count was rounded down
  const evs = evaluatePlays({ cards: pre.cards, dealerUp: pre.up, trueCount: pre.tc + 0.5, h17: pre.rules.hitSoft17, actions: pre.allowed });
  const better = action !== taught && evs[action] > evs[taught]; // a count play the lessons leave out
  const ok = action === taught || better;
  return {
    ok,
    star: ok && !better && !!rec.deviation,
    did: DID[action],
    best: DID[better ? action : taught],
    bestName: ACTION_NAMES[better ? action : taught],
    spot: `${handLabel(pre.cards)} against ${upName(pre.up)}`,
    why: better ? `The lessons say ${ACTION_NAMES[taught].toLowerCase()} here, but at true count ${signed(pre.tc)} ${DOING[action]} is worth a little more.`
      : rec.deviation ? deviationText(rec.deviation, taught, basic, pre.tc) : whyText({ cards: pre.cards, dealerUp: pre.up }, taught),
    odds: Object.entries(evs).sort((x, y) => y[1] - x[1]).map(([a, v]) => `${ACTION_NAMES[a]} ${cents(v)}`),
    cost: ok ? 0 : Math.max(0, evs[taught] - evs[action]) * pre.bet,
  };
}

export function reviewInsurance(tc, take, bet) {
  const ev = 3 * rankOdds(tc + 0.5)[10] - 1; // per $1 of insurance, judged on what the count can tell you
  const right = insuranceDeviation(tc);
  const ok = take === right;
  return {
    ok,
    did: take ? 'took insurance' : 'said no to insurance',
    best: right ? 'taken insurance' : 'said no to insurance',
    bestName: right ? 'Take insurance' : 'No insurance',
    spot: 'Insurance against an ace',
    why: right ? `True count is ${signed(tc)}. At +3 or more there are enough tens left, so take it.`
      : `True count is ${signed(tc)}. Below +3 there are not enough tens left, so say no.`,
    cost: ok ? 0 : Math.abs(ev) * (bet / 2),
  };
}

const icon = m => (m.star ? '⭐' : m.ok ? '✓' : '✗');
const costText = m => (m.cost > 0.005 ? `This mistake costs about ${fmtMoney(Math.round(m.cost * 100) / 100)} on average.` : '');

// the short note beside your cards
export function moveTag(m) {
  return el('span', { class: `move-tag ${m.ok ? 'ok' : 'bad'}${m.fresh ? ' fresh' : ''}` },
    icon(m), el('span', { class: 'move-tag-text' }, m.ok ? ' Right move' : ` Should have ${m.best}`));
}

// the message over the header on small screens
export function moveToast(m) {
  return [el('span', { class: 'fb-icon' }, icon(m)),
    el('span', { class: 'fb-main' }, ...(m.ok ? [`You ${m.did}. `, el('b', {}, 'Right move.'), m.star ? ` ${m.why}` : '']
      : [`You ${m.did}. Correct move: `, el('b', {}, m.bestName), `. ${m.why}`])),
    m.cost > 0.005 ? el('span', { class: 'fb-cost' }, costText(m)) : null].filter(Boolean);
}

function moveCard(m, open) {
  return el('details', { class: `move ${m.ok ? 'ok' : 'bad'}`, open: open ? '' : false },
    el('summary', {}, el('span', { class: 'move-icon', 'aria-hidden': 'true' }, icon(m)),
      el('span', {}, el('small', {}, m.spot),
        m.title ? el('b', {}, m.title) : m.ok ? el('b', {}, `You ${m.did}. Right move.`) : [`You ${m.did}. Correct move: `, el('b', {}, m.bestName)])),
    el('p', {}, m.why),
    m.cost > 0.005 ? el('p', { class: 'fb-cost' }, costText(m)) : null,
    m.odds ? el('p', { class: 'move-odds' }, 'Average result per $1 bet: ', ...m.odds.flatMap((o, i) => [i ? ' · ' : '', el('span', {}, o)])) : null);
}

// every move of the round, newest first. The last move and the last mistake are open, the rest open with a tap.
export function reviewList(moves) {
  const right = moves.filter(m => m.ok).length;
  const mistake = moves.findLastIndex(m => !m.ok);
  return [
    el('div', { class: 'panel-title' }, 'Your moves', moves.length > 1 ? el('span', { class: 'move-tally' }, `${right} of ${moves.length} right`) : null),
    ...moves.map((m, i) => moveCard(m, i === mistake || i === moves.length - 1)).reverse(),
  ];
}
