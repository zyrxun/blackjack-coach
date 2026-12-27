import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { DEALERS, nextDealer, reactionFor } from '../src/ui/dealer.js';

test('dealer reacts to how the round ended', () => {
  assert.equal(reactionFor({ net: 15, playerBlackjack: true, dealerBust: false }), 'laugh');
  assert.equal(reactionFor({ net: 10, playerBlackjack: false, dealerBust: true }), 'gasp');
  assert.equal(reactionFor({ net: 10, playerBlackjack: false, dealerBust: false }), 'pout');
  assert.equal(reactionFor({ net: -10, playerBlackjack: false, dealerBust: false }), 'smirk');
  assert.equal(reactionFor({ net: 0, playerBlackjack: true, dealerBust: false }), 'push');
  // a dealer bust does not save a hand that already lost
  assert.equal(reactionFor({ net: -10, playerBlackjack: false, dealerBust: true }), 'smirk');
});

test('every dealer has art and a line for every moment', () => {
  const moments = Object.keys(DEALERS[0].lines);
  for (const d of DEALERS) {
    for (const file of [d.sheet, d.scene]) assert.ok(existsSync(new URL(`../assets/art/${file}`, import.meta.url)), file);
    for (const m of moments) assert.ok(d.lines[m]?.length && d.lines[m].every(l => l.length <= 26), `${d.id} ${m}`); // longer lines do not fit a phone
  }
});

test('dealers take turns, or stay when one is picked', () => {
  assert.equal(nextDealer('shion', 'reika'), 'shion');
  for (const { id } of DEALERS) for (const r of [0, 0.5, 0.999]) assert.notEqual(nextDealer('turns', id, () => r), id);
});

test('the offline copy includes every script', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const dir of ['engine', 'ui']) {
    for (const f of readdirSync(new URL(`../src/${dir}/`, import.meta.url))) assert.ok(sw.includes(`src/${dir}/${f}`), f);
  }
});
