import test from 'node:test';
import assert from 'node:assert/strict';
import { reactionFor } from '../src/ui/dealer.js';

test('dealer reacts to how the round ended', () => {
  assert.equal(reactionFor({ net: 15, playerBlackjack: true, dealerBust: false }), 'laugh');
  assert.equal(reactionFor({ net: 10, playerBlackjack: false, dealerBust: true }), 'gasp');
  assert.equal(reactionFor({ net: 10, playerBlackjack: false, dealerBust: false }), 'pout');
  assert.equal(reactionFor({ net: -10, playerBlackjack: false, dealerBust: false }), 'smirk');
  assert.equal(reactionFor({ net: 0, playerBlackjack: true, dealerBust: false }), 'push');
  // a dealer bust does not save a hand that already lost
  assert.equal(reactionFor({ net: -10, playerBlackjack: false, dealerBust: true }), 'smirk');
});
