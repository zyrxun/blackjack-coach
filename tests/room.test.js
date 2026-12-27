import test from 'node:test';
import assert from 'node:assert/strict';
import { Room, SeatView, SEATS, START_BANK, LIMIT } from '../src/engine/room.js';
import { Table } from '../src/engine/blackjack.js';
import { mulberry32 } from '../src/engine/shoe.js';

// a table that keeps its list of events, the way the database does
function makeTable(seed = 1) {
  const room = new Room(seed);
  const log = [];
  let clock = 1_800_000_000_000;
  const send = (u, k, a = null, wait = 700) => {
    clock += wait;
    const e = { u, k, a, at: clock };
    log.push(e);
    return room.apply(log.length - 1, e);
  };
  return { room, log, send };
}
const snapshot = room => JSON.stringify([[...room.players.values()], room.round, room.shoe.cards, room.counter, room.since]);
const c = (...ranks) => ranks.map(rank => ({ rank, suit: 'S' }));
// deal these cards next, in this order
function stack(room, ...ranks) {
  const next = c(...ranks);
  const real = room.shoe.deal.bind(room.shoe);
  room.shoe.deal = rng => next.shift() || real(rng);
}

test('seven people can sit, and no more', () => {
  const { room, send } = makeTable();
  for (let i = 0; i < SEATS; i++) assert.ok(send(`p${i}`, 'sit', `Player ${i}`));
  assert.equal(SEATS, 7);
  assert.equal(send('p7', 'sit', 'Late'), false);
  assert.equal(room.seated().length, 7);
  assert.ok(send('p3', 'leave'));
  assert.ok(send('p7', 'sit', 'Late'));
  assert.equal(room.players.get('p7').seat, 3, 'the free seat is reused');
});

test('the cards are dealt when everybody has bet, in seat order', () => {
  const { room, send } = makeTable();
  send('a', 'sit', 'Ann'); send('b', 'sit', 'Bo');
  stack(room, '10', '9', '7', '8', '6', '10');
  assert.ok(send('b', 'bet', 25));
  assert.equal(room.round, null, 'still waiting for Ann');
  assert.deepEqual(room.waiting().uids, ['a']);
  assert.ok(send('a', 'bet', 5));
  assert.deepEqual(room.round.spots.map(s => [s.uid, s.hands[0].cards.map(x => x.rank).join()]), [['a', '10,8'], ['b', '9,6']]);
  assert.deepEqual(room.round.dealer.map(d => [d.card.rank, d.faceUp]), [['7', true], ['10', false]]);
  assert.equal(send('b', 'act', 'S'), false, 'not their turn');
  assert.ok(send('a', 'act', 'S'));
  assert.ok(send('b', 'act', 'S'));
  assert.equal(room.round.phase, 'settle');
  assert.deepEqual(room.round.spots.map(s => s.results[0]), [{ outcome: 'win', net: 5 }, { outcome: 'lose', net: -25 }]);
  assert.deepEqual([room.players.get('a').bank, room.players.get('b').bank], [START_BANK + 5, START_BANK - 25]);
});

test('time runs out on people who do nothing, and then nobody waits for them', () => {
  const { room, send } = makeTable();
  send('a', 'sit', 'Ann'); send('b', 'sit', 'Bo');
  send('a', 'bet', 5);
  assert.equal(send('a', 'time', null, LIMIT.bet - 1000), false, 'too early');
  assert.ok(send('a', 'time', null, 1000));
  assert.deepEqual(room.round.spots.map(s => s.uid), ['a']);
  while (!room.betting) assert.ok(send('b', 'time', null, LIMIT.player));
  assert.equal(room.players.get('a').idle, 2);
  // Ann is away now, so Bo can play without her
  assert.ok(send('b', 'bet', 5));
  assert.deepEqual(room.round.spots.map(s => s.uid), ['b']);
});

test('leaving never holds up the table', () => {
  const { room, send } = makeTable();
  send('a', 'sit', 'Ann'); send('b', 'sit', 'Bo');
  stack(room, '10', '9', '7', '3', '3', '10');
  send('a', 'bet', 5); send('b', 'bet', 5);
  assert.ok(send('a', 'leave'));
  assert.deepEqual(room.waiting().uids, ['b'], 'Ann stands on what she has');
  assert.ok(send('a', 'gone', 'b'));
  assert.equal(room.round.phase, 'settle');
  // she comes back to the chips she had
  const { bank } = room.players.get('a');
  assert.ok(send('a', 'sit', 'Ann'));
  assert.equal(room.players.get('a').bank, bank);
});

test('insurance is asked of everyone at once', () => {
  const { room, send } = makeTable();
  send('a', 'sit', 'Ann'); send('b', 'sit', 'Bo');
  stack(room, '10', '9', 'A', '8', '7', 'K');
  send('a', 'bet', 10); send('b', 'bet', 10);
  assert.deepEqual(room.waiting(), { phase: 'insurance', uids: ['a', 'b'], until: room.since + LIMIT.insurance });
  assert.equal(send('a', 'act', 'H'), false);
  assert.ok(send('b', 'ins', 1));
  assert.equal(send('b', 'ins', 0), false, 'one answer each');
  assert.ok(send('a', 'ins', 0));
  assert.deepEqual([room.players.get('a').bank, room.players.get('b').bank], [990, 1000]);
});

test('a player out of chips can take more, and only then', () => {
  const { room, send } = makeTable();
  send('a', 'sit', 'Ann');
  assert.equal(send('a', 'more'), false);
  stack(room, '10', '7', '6', '10');
  send('a', 'bet', 1000); send('a', 'act', 'S');
  assert.equal(room.players.get('a').bank, 0);
  assert.equal(send('a', 'bet', 5), false);
  assert.ok(send('a', 'more'));
  assert.deepEqual([room.players.get('a').bank, room.players.get('a').bought], [1000, 2000]);
});

test('one person alone gets exactly the same results as the normal table', () => {
  const rng = mulberry32(99);
  for (let game = 0; game < 400; game++) {
    const table = new Table({ others: 0 });
    const { room, send } = makeTable(game);
    room.shoe.deal = () => shoe.shift();
    send('a', 'sit', 'Ann');
    const shoe = table.shoe.cards.slice().reverse();
    for (let round = 0; round < 6; round++) {
      const bet = 5 * (1 + Math.floor(rng() * 40));
      if (table.bankroll < bet) break;
      table.startRound(bet);
      assert.ok(send('a', 'bet', bet));
      const view = new SeatView(room, 'a');
      for (;;) {
        const r = table.round;
        if (r.phase === 'insurance' && table.bankroll < bet / 2) { table.resolveInsurance(false); continue; } // the shared table does not ask people who cannot pay
        assert.equal(view.round.phase, r.phase);
        assert.deepEqual(view.round.hands, r.hands);
        assert.deepEqual(view.round.dealer, r.dealer);
        assert.deepEqual([view.bankroll, view.runningCount], [table.bankroll, table.runningCount]);
        if (r.phase === 'settle') { assert.deepEqual([view.round.results, view.round.insuranceNet], [r.results, r.insuranceNet]); break; }
        if (r.phase === 'insurance') { const take = rng() < 0.5; table.resolveInsurance(take); assert.ok(send('a', 'ins', take ? 1 : 0)); continue; }
        const acts = table.availableActions(r.active);
        assert.deepEqual(view.availableActions(r.active), acts);
        const act = acts[Math.floor(rng() * acts.length)];
        table.playerAction(act);
        assert.ok(send('a', 'act', act));
      }
    }
  }
});

test('anything can be sent in any order: chips add up, nothing breaks, and everyone sees the same table', () => {
  const rng = mulberry32(7);
  const pick = list => list[Math.floor(rng() * list.length)];
  let rounds = 0;
  for (let game = 0; game < 60; game++) {
    const { room, log, send } = makeTable(game);
    const late = new Room(game); // somebody who only gets the events afterwards
    const ids = Array.from({ length: 9 }, (_, i) => `p${i}`);
    for (let i = 0; i < 500; i++) {
      const u = rng() < 0.7 && room.waiting().uids.length ? pick(room.waiting().uids) : pick(ids);
      const k = pick(['sit', 'bet', 'bet', 'act', 'act', 'act', 'act', 'ins', 'time', 'more', ...(rng() < 0.1 ? ['leave', 'gone', 'junk'] : [])]);
      const a = { sit: `N${i}`, bet: pick([5, 25, 130, 2.5, -5, NaN, 'x', 1e9]), act: pick(['H', 'S', 'D', 'P', 'R', 'S', 'Z', null]), ins: pick([0, 1]), gone: pick(ids) }[k] ?? null;
      const before = room.round;
      send(u, k, a, pick([10, 400, 21000]));
      if (room.round !== before) rounds++;
      const bets = room.betting ? 0 : room.round.spots.reduce((s, x) => s + x.insurance * (x.insuranceNet ? 0 : 1) + x.hands.reduce((t, h) => t + h.bet, 0), 0);
      for (const p of room.players.values()) assert.ok(p.bank >= 0 && Number.isFinite(p.bank), `${p.uid} has ${p.bank}`);
      if (room.betting && room.round) for (const s of room.round.spots) assert.equal(s.results.length, s.hands.length);
      assert.ok(room.betting || bets > 0);
      const w = room.waiting();
      if (!room.betting) assert.ok(w.uids.length > 0 && w.uids.every(id => room.players.get(id).seat !== null), 'only waits for people who are here');
      assert.ok(room.seated().length <= SEATS);
      assert.equal(new Set(room.seated().map(p => p.seat)).size, room.seated().length);
    }
    log.forEach((e, n) => late.apply(n, e));
    assert.equal(snapshot(late), snapshot(room));
  }
  assert.ok(rounds > 1000, `${rounds} rounds`);
});

test('the next card depends on when the server gets the move', () => {
  const next = at => { const room = new Room(5); room.apply(0, { u: 'a', k: 'sit', a: 'Ann', at: 1e12 }); room.apply(1, { u: 'a', k: 'bet', a: 5, at }); return JSON.stringify(room.round.dealer); };
  assert.equal(next(1e12 + 5), next(1e12 + 5));
  assert.notEqual(next(1e12 + 5), next(1e12 + 6));
});

test('cards come out evenly', () => {
  const room = new Room(11);
  const seen = {};
  let n = 0;
  room.apply(n++, { u: 'a', k: 'sit', a: 'Ann', at: 1e12 });
  for (let i = 0; i < 40000; i++) {
    const p = room.players.get('a');
    p.bank = 1000;
    const k = room.betting ? 'bet' : room.round.phase === 'insurance' ? 'ins' : 'act';
    room.apply(n++, { u: 'a', k, a: { bet: 5, ins: 0, act: 'S' }[k], at: 1e12 + n * 1370 });
    if (k === 'bet') for (const x of [room.round.dealer[0].card, ...room.round.spots[0].hands[0].cards]) seen[x.rank] = (seen[x.rank] || 0) + 1;
  }
  const total = Object.values(seen).reduce((a, b) => a + b, 0);
  for (const [rank, count] of Object.entries(seen)) assert.ok(Math.abs(count / total - 1 / 13) < 0.006, `${rank}: ${(count / total).toFixed(4)}`);
});
