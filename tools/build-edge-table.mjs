// Measures the player's edge at every true count by playing millions of rounds
// on the app's own engine. Prints the rows for src/engine/edge-table.js.
//   node tools/build-edge-table.mjs [million rounds] [seed]
import { writeFileSync } from 'node:fs';
import { Table } from '../src/engine/blackjack.js';
import { Shoe, mulberry32 } from '../src/engine/shoe.js';
import { withDeviations, basicStrategy, insuranceDeviation } from '../src/engine/strategy.js';

export const LO = -6, HI = 8;
export function measure(rounds, seed, count = true) {
  const t = new Table({});
  t.shoe = new Shoe(6, 0.75, mulberry32(seed));
  const bins = Array.from({ length: HI - LO + 1 }, () => [0, 0, 0]);
  for (let i = 0; i < rounds; i++) {
    t.bankroll = 1e6; t.history.length = 0;
    t.shuffleIfDue();
    const tc = t.trueCount;
    const r = t.startRound(10);
    if (r.phase === 'insurance') t.resolveInsurance(count && insuranceDeviation(t.trueCount));
    while (r.phase === 'player') {
      const h = r.hands[r.active], av = t.availableActions(r.active);
      const o = { canDouble: av.includes('D'), canSplit: av.includes('P'), canSurrender: av.includes('R') };
      t.playerAction(count ? withDeviations(h.cards, r.dealer[0].card, t.trueCount, o).action : basicStrategy(h.cards, r.dealer[0].card, o));
    }
    const x = (t.bankroll - 1e6) / 10;
    const b = bins[Math.max(LO, Math.min(HI, tc)) - LO];
    b[0]++; b[1] += x; b[2] += x * x;
  }
  return bins;
}
if (process.argv[1].endsWith('build-edge-table.mjs')) {
  const n = Number(process.argv[2] || 1) * 1e6, seed = Number(process.argv[3] || 1);
  const out = { n, count: measure(n, seed), basic: measure(n / 2, seed + 500, false) };
  if (process.argv[4]) writeFileSync(process.argv[4], JSON.stringify(out)); // raw totals, to add runs together
  else {
    const rows = out.count.map(([c, s, q], i) => `  { tc: ${i + LO}, share: ${(c / n).toFixed(5)}, edge: ${(s / c).toFixed(5)}, sq: ${(q / c).toFixed(4)} },`);
    console.log(rows.join('\n'));
    console.log('FLAT_EDGE', (out.basic.reduce((s, r) => s + r[1], 0) / (n / 2)).toFixed(5));
  }
}
