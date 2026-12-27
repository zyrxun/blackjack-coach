// lab.js — Bankroll Lab: what a bet spread earns, how much it swings, and how
// likely it is to go broke. Uses the edge at each true count measured on this
// app's own engine (edge-table.js), so answers are exact and instant.
import { EDGE_TABLE, FLAT_EDGE } from './edge-table.js';
import { mulberry32 } from './shoe.js';

// units to bet at a true count, capped by the player's biggest bet
export function spreadUnits(tc, maxUnits) {
  const ramp = tc <= 1 ? 1 : tc === 2 ? 2 : tc === 3 ? 4 : tc === 4 ? 8 : tc === 5 ? 12 : tc === 6 ? 16 : 20;
  return Math.min(maxUnits, ramp);
}

// per-hand mean and variance in dollars, plus the breakdown by count
export function analyse({ unit, maxUnits, leave = false }) {
  const rows = EDGE_TABLE.map(({ tc, share, edge, sq }) => {
    const units = leave && tc < -1 ? 0 : spreadUnits(tc, maxUnits);
    return { tc, share, edge, units, bet: units * unit, ev: share * edge * units * unit, sq: share * sq * (units * unit) ** 2 };
  });
  const ev = rows.reduce((n, r) => n + r.ev, 0);
  const variance = rows.reduce((n, r) => n + r.sq, 0) - ev * ev;
  return { rows, ev, variance, sd: Math.sqrt(variance), wagered: rows.reduce((n, r) => n + r.share * r.bet, 0) };
}

// chance of ever losing the whole bankroll if you keep these bets forever
export function riskOfRuin(bankroll, ev, variance) {
  return ev <= 0 ? 1 : Math.exp(-2 * ev * bankroll / variance);
}
export function bankrollFor(risk, ev, variance) {
  return ev <= 0 ? Infinity : -Math.log(risk) * variance / (2 * ev);
}

// many possible futures for one bankroll, in up to 100 steps
export function simulatePaths({ bankroll, ev, sd, handsPerHour, hours, unit }, count = 400, seed = 7) {
  const rng = mulberry32(seed);
  const steps = Math.min(100, hours);
  const n = handsPerHour * hours / steps;
  const paths = [];
  let busted = 0, ahead = 0;
  for (let k = 0; k < count; k++) {
    let b = bankroll;
    const path = [b];
    for (let s = 0; s < steps; s++) {
      if (b >= unit) {
        const z = Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
        const from = b;
        b += ev * n + sd * Math.sqrt(n) * z;
        // broke now, or dipped to zero somewhere inside this step (Brownian bridge)
        if (b < unit || rng() < Math.exp(-2 * from * b / (sd * sd * n))) b = 0;
      }
      path.push(b);
    }
    if (b === 0) busted++;
    if (b > bankroll) ahead++;
    paths.push(path);
  }
  const finals = paths.map(p => p[steps]).sort((a, b) => a - b);
  const at = q => finals[Math.min(count - 1, Math.floor(q * count))];
  return { paths, steps, busted: busted / count, ahead: ahead / count, low: at(0.1), mid: at(0.5), high: at(0.9) };
}

export { EDGE_TABLE, FLAT_EDGE };
