// explain.js — plain-English reasons behind each play, shared by every mode
import { upValue, ACTION_NAMES } from '../engine/strategy.js';
import { handValue, isPair, TEN_VALUED } from '../engine/hand.js';
import { signed } from './cards.js';

export function handLabel(cards) {
  const { total, soft } = handValue(cards);
  return isPair(cards) ? `Pair of ${cards[0].rank}s, ${soft ? 'soft ' : ''}${total}` : `${soft ? 'Soft' : 'Hard'} ${total}`;
}

export function prettyKey(k) {
  const [kind, total, , up] = k.split('-');
  const upTxt = up === '11' ? 'A' : up;
  return kind === 'pair' ? `${total},${total} v ${upTxt}` : `${kind} ${total} v ${upTxt}`;
}

export function deviationText(d, action, basic, tc) {
  const when = d.below ? `below ${signed(d.index)}` : `at ${signed(d.index)} or higher`;
  const why = d.below
    ? action === 'H' ? 'There are fewer tens left, so the dealer busts less and hitting is safer.' : 'There are fewer tens left.'
    : action === 'R' ? 'There are more tens left, so this hand gets worse. Save half the bet.'
      : action === 'S' ? 'There are more tens left, so you are likelier to bust if you hit.'
        : 'There are more tens left to land on your hand.';
  return `The chart says ${ACTION_NAMES[basic].toLowerCase()}, but ${when} you ${ACTION_NAMES[action].toLowerCase()}. It is ${signed(tc)} now. ${why}`;
}

const DEALER = {
  2: 'A 2 makes a hand about two times in three', 3: 'A 3 busts about 37% of the time', 4: 'A 4 busts about 39% of the time',
  5: 'A 5 busts about 42% of the time', 6: 'A 6 busts about 42% of the time',
};

// why `act` is the basic-strategy play for {cards, dealerUp}
export function whyText({ cards, dealerUp }, act) {
  const up = upValue(dealerUp);
  const { total, soft } = handValue(cards);
  const x = up === 11 ? 'an ace' : up === 8 ? 'an 8' : `a ${up}`;
  const weak = up <= 6;
  if (act === 'R') return `${total} against ${x} wins less than one time in four, so giving up half the bet costs less than playing.`;
  if (isPair(cards)) {
    const r = cards[0].rank;
    if (r === 'A') return act === 'P' ? 'Two hands starting from 11 beat one soft 12. Always split aces.' : 'These aces cannot be split again, so take a card.';
    if (r === '8' && act === 'P') return '16 is the worst total in the game. Two hands starting from 8 lose less or win more. Always split.';
    if (TEN_VALUED.has(r)) return 'You have 20, which already beats almost everything. Leave it alone.';
    if (r === '5') return act === 'D' ? '5,5 is just a 10, and a 10 doubles here. Never split it.' : `5,5 is just a 10. Against ${x}, one card is not enough to double on, so hit.`;
    if (r === '9') {
      if (act === 'P') return `18 is only average. Against ${x}, two hands starting from 9 do better.`;
      return up === 7 ? 'Her likeliest total is 17, and your 18 beats it. Stand.' : `Against ${x}, splitting just puts more money at risk. Keep the 18.`;
    }
    if (act === 'P') return r === '7'
      ? `14 is a bad total. Two hands starting from 7 do better against ${x}.`
      : r === '4' ? `The dealer busts so often with ${x} that a second bet pays, because you can double after splitting.`
        : `The dealer is weak enough with ${x} that two bets beat one.`;
    if (act === 'H') return `Against ${x}, splitting means two weak hands and twice the bet. Just hit.`;
  }
  if (soft) {
    if (act === 'D') return `You cannot bust on one card, and the dealer is weak with ${x}. Get more money out.`;
    if (act === 'S') return total >= 19 ? `${total} wins most of the time. Stand.`
      : weak ? '18 is good enough here, and it is too late to double. Stand.' : `18 is ahead of or level with what ${x} usually makes. Stand.`;
    if (total === 18) return `Against ${x}, 18 loses more often than it wins, and you cannot bust. Try to improve.`;
    return `You cannot bust, and soft ${total} rarely wins as it is. Take a card.`;
  }
  if (act === 'D') return `Any ten gives you ${total + 10}${total === 11 ? ', the best hand there is' : ''}. ${weak ? `The dealer is weak with ${x} too.` : `That beats what ${x} usually makes.`} Put more money out.`;
  if (act === 'S') {
    if (total >= 17) return `Most cards bust ${total}. Stand on every hard 17 and up.`;
    return `${DEALER[up]}, and she must draw. Stand and let her take the risk.`;
  }
  if (total <= 8) return `Nothing can bust ${total}, and it is too low to double. Hit.`;
  if (total === 9) return `9 only doubles against 3 to 6. Here, just hit.`;
  if (total === 10 || total === 11) return cards.length > 2 ? `Nothing can bust ${total}, and it is too late to double. Hit.` : `Against ${x} you may need more than one card, so hit instead of doubling.`;
  if (total === 12 && up <= 3) return `Only tens bust 12, and ${x} is not weak enough to wait for. Hit.`;
  return `She makes 17 or better about three times in four with ${x}. ${total} only wins if she busts, so hit.`;
}
