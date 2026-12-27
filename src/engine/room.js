// room.js — one table shared by up to seven people (engine, no DOM and no network).
//
// Nobody's browser is in charge. Everything that happens is an event {u, k, a, at}: who, what, a detail, and
// the server's time. Everyone gets the same events in the same order and feeds them to a Room, so everyone
// works out the same table. An event that is not allowed is ignored, the same way for everyone.
//
//   sit (name)    take a seat           act (H S D P R)  play a hand
//   bet (amount)  join the next round   ins (0 or 1)     answer the insurance question
//   more          new chips when broke  time             the time to bet, answer or play is up
//   leave         give up the seat      gone (who)       somebody lost their connection
import { RANKS, SUITS, TEN_VALUED, handValue, isBlackjack, isBust, isPair } from './hand.js';
import { Counter } from './count.js';
import { mulberry32 } from './shoe.js';

export const ROOM_VERSION = 1; // raise this when the same events would give a different table
export const SEATS = 7;
export const START_BANK = 1000;
export const LIMIT = { bet: 20000, insurance: 15000, player: 30000 }; // ms
const RULES = { numDecks: 6, hitSoft17: false, das: true, surrender: true, blackjackPays: 1.5, penetration: 0.75, maxHands: 4, minBet: 5 };
const IDLE = 2; // rounds missed before the others stop waiting for you

// Cards are picked at random when they are dealt, from a number that includes the server's time.
// That way not even somebody reading the code can tell which card comes next.
class OpenShoe {
  constructor() { this.shuffle(); }
  shuffle() {
    this.cards = [];
    for (let d = 0; d < RULES.numDecks; d++) for (const suit of SUITS) for (const rank of RANKS) this.cards.push({ rank, suit });
    this.cutIndex = Math.floor(this.cards.length * (1 - RULES.penetration));
  }
  deal(rng) {
    if (!this.cards.length) this.shuffle();
    const i = Math.floor(rng() * this.cards.length);
    const card = this.cards[i];
    this.cards[i] = this.cards[this.cards.length - 1];
    this.cards.pop();
    return card;
  }
  get decksRemaining() { return this.cards.length / 52; }
  get needsShuffle() { return this.cards.length <= this.cutIndex; }
}

const newHand = bet => ({ cards: [], bet, doubled: false, surrendered: false, stood: false, busted: false, fromSplit: false, splitAces: false, result: null });
const isDone = h => h.stood || h.busted || h.surrendered;
const natural = h => isBlackjack(h.cards) && !h.fromSplit;

// what a finished hand is worth, in bets
function outcome(h, dealer) {
  const house = handValue(dealer).total;
  const mine = handValue(h.cards).total;
  if (h.surrendered) return ['surrender', -0.5];
  if (h.busted) return ['bust', -1];
  if (natural(h)) return isBlackjack(dealer) ? ['push', 0] : ['bj', RULES.blackjackPays];
  if (isBlackjack(dealer)) return ['lose', -1];
  if (house > 21 || mine > house) return ['win', 1];
  return mine < house ? ['lose', -1] : ['push', 0];
}

export class Room {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.rules = RULES;
    this.shoe = new OpenShoe();
    this.counter = new Counter();
    this.players = new Map(); // uid -> player, kept after they leave so they can come back to their chips
    this.round = null;        // {phase: 'insurance' | 'player' | 'settle', dealer, spots, turn}
    this.since = null;        // when the current wait began
    this.time = 0;
  }

  get betting() { return !this.round || this.round.phase === 'settle'; }
  get trueCount() { return this.counter.trueCount(this.shoe.decksRemaining); }
  seated() { return [...this.players.values()].filter(p => p.seat !== null).sort((a, b) => a.seat - b.seat); }
  spotOf(uid) { return this.round?.spots.find(s => s.uid === uid) || null; }

  // who everybody is waiting for, and how long they have. No limit until somebody has bet.
  waiting() {
    const r = this.round;
    if (this.betting) {
      const open = this.seated().filter(p => !p.bet && p.idle < IDLE && p.bank >= RULES.minBet);
      return { phase: 'bet', uids: open.map(p => p.uid), until: this.since === null ? null : this.since + LIMIT.bet };
    }
    const uids = r.phase === 'insurance' ? r.spots.filter(s => s.insured === null).map(s => s.uid) : [r.spots[r.turn].uid];
    return { phase: r.phase, uids, until: this.since + LIMIT[r.phase] };
  }

  availableActions(uid, i) {
    const r = this.round;
    const spot = r?.phase === 'player' ? r.spots[r.turn] : null;
    if (!spot || spot.uid !== uid) return [];
    const h = spot.hands[i ?? spot.active];
    if (!h || isDone(h)) return [];
    const { bank } = this.players.get(uid);
    const two = h.cards.length === 2;
    const a = ['H', 'S'];
    if (two && !h.splitAces && bank >= h.bet && (RULES.das || !h.fromSplit)) a.push('D');
    if (two && isPair(h.cards) && !h.splitAces && spot.hands.length < RULES.maxHands && bank >= h.bet) a.push('P');
    if (two && RULES.surrender && !h.fromSplit) a.push('R');
    return a;
  }

  // would this event be accepted now?
  can(uid, k, a, at = this.time) {
    const p = this.players.get(uid);
    const here = !!p && p.seat !== null;
    const w = this.waiting();
    switch (k) {
      case 'sit': return !here && typeof a === 'string' && a.trim().length > 0 && this.seated().length < SEATS;
      case 'bet': return here && this.betting && !p.bet && Number.isFinite(a) && a >= RULES.minBet && a <= p.bank;
      case 'ins': return this.round?.phase === 'insurance' && w.uids.includes(uid);
      case 'act': return this.availableActions(uid).includes(a);
      case 'more': return here && this.betting && !p.bet && p.bank < RULES.minBet;
      case 'time': return w.until !== null && at >= w.until;
      case 'leave': return here;
      case 'gone': return this.players.has(a) && this.players.get(a).seat !== null;
      default: return false;
    }
  }

  // take the next event. Returns whether it changed anything.
  apply(n, e) {
    const at = Number(e?.at) || 0;
    this.time = Math.max(this.time, at);
    if (!e || !this.can(e.u, e.k, e.a, this.time)) return false;
    this.rng = mulberry32((this.seed ^ Math.imul(n + 1, 0x9E3779B1) ^ (at % 4294967296)) >>> 0);
    const p = this.players.get(e.u);
    if (p && e.k !== 'time' && e.k !== 'gone') p.idle = 0;
    this[`_${e.k}`](e.u, e.a, p);
    return true;
  }

  // ---- events ---------------------------------------------------------
  _sit(uid, name, p) {
    const taken = this.seated().map(x => x.seat);
    const seat = [...Array(SEATS).keys()].find(s => !taken.includes(s));
    if (p) Object.assign(p, { seat, name: name.trim().slice(0, 16) });
    else this.players.set(uid, { uid, seat, name: name.trim().slice(0, 16), bank: START_BANK, bought: START_BANK, bet: 0, idle: 0, rounds: 0 });
  }

  _bet(uid, amount, p) {
    p.bet = Math.round(amount * 100) / 100;
    this.since ??= this.time;
    this._dealIfReady();
  }

  _more(uid, a, p) { p.bank += START_BANK; p.bought += START_BANK; }

  _ins(uid, take) {
    const spot = this.spotOf(uid);
    spot.insured = !!take;
    if (take) { spot.insurance = spot.bet / 2; this.players.get(uid).bank -= spot.insurance; }
    this._insuranceDone();
  }

  _act(uid, action) {
    const spot = this.round.spots[this.round.turn];
    const p = this.players.get(uid);
    const h = spot.hands[spot.active];
    if (action === 'H') {
      this._dealTo(h);
      if (isBust(h.cards)) { h.busted = true; h.result = 'bust'; }
      else if (handValue(h.cards).total === 21) h.stood = true;
    } else if (action === 'S') {
      h.stood = true;
    } else if (action === 'D') {
      p.bank -= h.bet;
      h.bet *= 2;
      h.doubled = true;
      this._dealTo(h);
      if (isBust(h.cards)) { h.busted = true; h.result = 'bust'; }
      h.stood = true;
    } else if (action === 'P') {
      p.bank -= h.bet;
      const other = newHand(h.bet);
      other.cards.push(h.cards.pop());
      spot.hands.splice(spot.active + 1, 0, other);
      for (const x of [h, other]) {
        x.fromSplit = true;
        x.splitAces = x.cards[0].rank === 'A';
        this._dealTo(x);
        if (x.splitAces || handValue(x.cards).total === 21) x.stood = true; // split aces get one card each
      }
    } else if (action === 'R') {
      h.surrendered = true;
    }
    this._nextTurn();
  }

  _leave(uid, a, p) {
    p.seat = null;
    p.bet = 0;
    const r = this.round;
    const spot = this.spotOf(uid);
    if (this.betting) { this._dealIfReady(); return; }
    if (!spot) return;
    spot.left = true;
    if (r.phase === 'insurance') { spot.insured ??= false; this._insuranceDone(); }
    else if (r.spots[r.turn] === spot) this._nextTurn();
  }

  _gone(uid, who) { this._leave(who, null, this.players.get(who)); }

  _time() {
    const w = this.waiting();
    for (const uid of w.uids) {
      const p = this.players.get(uid);
      p.idle = w.phase === 'player' ? IDLE : p.idle + 1;
    }
    if (w.phase === 'bet') this._deal();
    else if (w.phase === 'insurance') { for (const s of this.round.spots) s.insured ??= false; this._insuranceDone(); }
    else { for (const h of this.round.spots[this.round.turn].hands) if (!isDone(h)) h.stood = true; this._nextTurn(); }
  }

  // ---- the round ------------------------------------------------------
  _dealTo(hand) {
    const card = this.shoe.deal(this.rng);
    hand.cards.push(card);
    this.counter.add(card);
  }

  _dealDealer(faceUp) {
    const card = this.shoe.deal(this.rng);
    this.round.dealer.push({ card, faceUp });
    if (faceUp) this.counter.add(card);
  }

  _showHole() {
    const hole = this.round.dealer[1];
    if (!hole.faceUp) { hole.faceUp = true; this.counter.add(hole.card); }
  }

  _dealIfReady() {
    if (this.seated().some(p => p.bet) && !this.waiting().uids.length) this._deal();
    else if (!this.seated().some(p => p.bet)) this.since = null;
  }

  _deal() {
    if (this.shoe.needsShuffle) { this.shoe.shuffle(); this.counter.reset(); }
    const spots = this.seated().filter(p => p.bet).map(p => {
      const spot = { uid: p.uid, name: p.name, bet: p.bet, hands: [newHand(p.bet)], active: 0, insured: null, insurance: 0, insuranceNet: 0, results: null, left: false };
      p.bank -= p.bet;
      p.bet = 0;
      p.rounds++;
      return spot;
    });
    this.round = { phase: 'player', dealer: [], spots, turn: 0 };
    this.since = this.time;
    for (const up of [true, false]) {
      for (const s of spots) this._dealTo(s.hands[0]);
      this._dealDealer(up); // the first one face up
    }
    const { card } = this.round.dealer[0];
    if (card.rank === 'A') {
      this.round.phase = 'insurance';
      for (const s of spots) if (this.players.get(s.uid).bank < s.bet / 2) s.insured = false; // cannot afford it
      this._insuranceDone();
    } else if (!TEN_VALUED.has(card.rank) || !this._dealerHasIt()) this._startPlay();
  }

  _insuranceDone() {
    if (this.round.spots.some(s => s.insured === null)) return;
    if (this._dealerHasIt()) return;
    for (const s of this.round.spots) s.insuranceNet = -s.insurance;
    this._startPlay();
  }

  // the dealer looks at the hidden card. With a blackjack the round is over.
  _dealerHasIt() {
    if (!isBlackjack(this.round.dealer.map(d => d.card))) return false;
    this._showHole();
    this._settle();
    return true;
  }

  _startPlay() {
    this.round.phase = 'player';
    for (const s of this.round.spots) if (handValue(s.hands[0].cards).total === 21) s.hands[0].stood = true;
    this._nextTurn();
  }

  // find the next hand that still needs a decision, or let the dealer play
  _nextTurn() {
    const r = this.round;
    this.since = this.time;
    for (; r.turn < r.spots.length; r.turn++) {
      const s = r.spots[r.turn];
      if (s.left) for (const h of s.hands) if (!isDone(h)) h.stood = true;
      const i = s.hands.findIndex(h => !isDone(h));
      if (i >= 0) { s.active = i; return; }
    }
    this._showHole();
    if (r.spots.some(s => s.hands.some(h => !h.busted && !h.surrendered && !natural(h)))) {
      for (;;) {
        const { total, soft } = handValue(r.dealer.map(d => d.card));
        if (total > 17 || (total === 17 && !(soft && RULES.hitSoft17))) break;
        this._dealDealer(true);
      }
    }
    this._settle();
  }

  _settle() {
    const r = this.round;
    const dealer = r.dealer.map(d => d.card);
    for (const s of r.spots) {
      const p = this.players.get(s.uid);
      s.results = s.hands.map(h => {
        const [name, times] = outcome(h, dealer);
        h.result = name;
        p.bank += h.bet * (1 + times);
        return { outcome: name, net: h.bet * times };
      });
      if (s.insurance && isBlackjack(dealer)) { p.bank += s.insurance * 3; s.insuranceNet = s.insurance * 2; }
    }
    r.phase = 'settle';
    this.since = null;
  }
}

// One person's side of a Room, in the shape of a Table (blackjack.js), so the same screen can show either.
export class SeatView {
  constructor(room, uid) {
    this.room = room;
    this.uid = uid;
    this.rules = { ...RULES, others: 0 };
    this.view = null;
  }

  get shoe() { return this.room.shoe; }
  get counter() { return this.room.counter; }
  get runningCount() { return this.room.counter.runningCount; }
  get decksRemaining() { return this.room.shoe.decksRemaining; }
  get trueCount() { return this.room.trueCount; }
  get me() { return this.room.players.get(this.uid) || null; }
  get bankroll() { return this.me?.bank ?? 0; }
  availableActions(i) { return this.room.availableActions(this.uid, i); }

  // the same object for as long as the round lasts. Phase 'wait' means it is somebody else's move.
  get round() {
    const r = this.room.round;
    if (!r) return null;
    if (this.view?.of !== r) this.view = { of: r, others: [] };
    const s = this.room.spotOf(this.uid);
    const mine = r.phase === 'player' ? r.spots[r.turn] === s : r.phase === 'insurance' ? s?.insured === null : true;
    return Object.assign(this.view, {
      phase: mine ? r.phase : 'wait',
      dealer: r.dealer,
      hands: s ? s.hands : [],
      active: s ? s.active : 0,
      bet: s ? s.bet : 0,
      insuranceNet: s ? s.insuranceNet : 0,
      results: r.phase === 'settle' ? (s ? s.results : []) : null,
    });
  }
}
