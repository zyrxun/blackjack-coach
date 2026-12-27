// lab.test.js — Bankroll Lab: the measured edge table and the risk maths
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyse, riskOfRuin, bankrollFor, simulatePaths, spreadUnits, EDGE_TABLE, FLAT_EDGE } from '../src/engine/lab.js';
import { betSpread } from '../src/engine/strategy.js';
import { measure, LO } from '../tools/build-edge-table.mjs';

test('the edge table is complete and rises with the count', () => {
  assert.ok(Math.abs(EDGE_TABLE.reduce((n, r) => n + r.share, 0) - 1) < 0.001);
  for (let i = 1; i < EDGE_TABLE.length; i++) assert.ok(EDGE_TABLE[i].edge > EDGE_TABLE[i - 1].edge);
  assert.ok(FLAT_EDGE < -0.003 && FLAT_EDGE > -0.004);
});

test('the engine still plays the way the table was measured', () => {
  const n = 400000, bins = measure(n, 5);
  for (const r of EDGE_TABLE) {
    const [count, sum, sq] = bins[r.tc - LO];
    assert.ok(Math.abs(count / n - r.share) < 0.012, `share at ${r.tc}`);
    assert.ok(Math.abs(sum / count - r.edge) < 5 * Math.sqrt(sq / count / count), `edge at ${r.tc}`);
  }
});

test('the ramp matches the one taught, up to 12 units, and respects the cap', () => {
  for (let tc = -4; tc <= 5; tc++) assert.equal(spreadUnits(tc, 12), betSpread(tc, 1));
  assert.equal(spreadUnits(8, 20), 20);
  assert.equal(spreadUnits(8, 6), 6);
});

test('flat betting loses, spreading wins, sitting out helps', () => {
  const flat = analyse({ unit: 5, maxUnits: 1 }), spread = analyse({ unit: 5, maxUnits: 12 });
  assert.ok(flat.ev < 0);
  assert.ok(spread.ev > 0);
  assert.ok(analyse({ unit: 5, maxUnits: 12, leave: true }).ev > spread.ev);
});

test('risk of ruin falls with bankroll and inverts cleanly', () => {
  const { ev, variance } = analyse({ unit: 5, maxUnits: 12 });
  assert.equal(riskOfRuin(5000, -1, 100), 1);
  assert.ok(riskOfRuin(1000, ev, variance) > 0.4); // "about half the time" in the betting lesson
  assert.ok(riskOfRuin(5000, ev, variance) < 0.05);
  assert.ok(Math.abs(riskOfRuin(bankrollFor(0.05, ev, variance), ev, variance) - 0.05) < 1e-9);
});

test('simulated players go broke about as often as the formula says', () => {
  const a = analyse({ unit: 5, maxUnits: 12 });
  const sim = simulatePaths({ bankroll: 1500, ev: a.ev, sd: a.sd, handsPerHour: 100, hours: 5000, unit: 5 }, 2000);
  assert.ok(Math.abs(sim.busted - riskOfRuin(1500, a.ev, a.variance)) < 0.08, `${sim.busted}`);
  assert.deepEqual(sim.low, simulatePaths({ bankroll: 1500, ev: a.ev, sd: a.sd, handsPerHour: 100, hours: 5000, unit: 5 }, 2000).low);
});
