// play.js — game mode: persistent player bankrolls, live HUD, EV feedback
import { Table } from '../engine/blackjack.js';
import { SEATS as MAX_FRIENDS } from '../engine/room.js';
import { handValue } from '../engine/hand.js';
import { withDeviations, basicStrategy, insuranceDeviation, betSpread, ACTION_NAMES } from '../engine/strategy.js';
import { cardNode, el, showModal, hideModal, fmtMoney, signed } from './cards.js';
import { whyText, deviationText } from './explain.js';
import { reviewMove, reviewInsurance, reviewList, moveTag, moveToast } from './review.js';
import { save } from './store.js';
import { sfx, setSoundEnabled } from './sound.js';
import { openGlossary } from './glossary.js';
import { DEALERS, mountDealer, seatDealer, nextDealer, currentDealer, dealerHand, dealerArt, dealerReact, reactionFor } from './dealer.js';
import { calm, animateCards, measure, sweepCards, slideChips, chipColor } from './deal.js';
import { createFx, cutIn } from './fx.js';
import { createDragon } from './dragon.js';

// one table for everyone: the game the lessons teach (6D S17 DAS LS, 75% pen)
export const GAME_RULES = { numDecks: 6, hitSoft17: false, das: true, surrender: true, penetration: 0.75, minBet: 5 };
export const START_BANKROLLS = [500, 1000, 2500];

let state = null;
let gotoFn = null;
let table = null;
let profileId = null;
let run = null;
let pendingBet = 0;
let countVisible = true;
let shownRound = null;      // the round whose cards are on the felt
const cardNodes = new Map(); // card -> its element, kept between redraws so moves can be animated
let shownTotals = {};       // totals on screen, held back until the new card has landed
let pending = null;         // what appears once the cards are face up
let fx = null;
let dragon = null;
let roundsWithDealer = 0;
let bannerTimer = null;
let roundSeq = 0;
let settleFxSeq = -1;
let lastBankroll = null;    // for the HUD bankroll bump
let hintShown = false;      // coach answer revealed for the current decision
let moves = [];             // this round's moves, each judged, kept until the next deal
let roundsSinceCheck = 0;
let friends = null;         // set at a shared table: what this screen can ask of it (see friends.js)

const SEATS = [{ name: 'Kohaku', art: 'JD' }, { name: 'Yoru', art: 'QS' }];

// ---------- lifecycle ----------
export function initPlay(stateRef, goto) {
  state = stateRef;
  gotoFn = goto;
  setSoundEnabled(state.settings.sound);
  const $ = id => document.getElementById(id);
  mountDealer($('play-dealer-art'), $('play-dealer-bubble'));
  const felt = document.querySelector('.table-felt');
  const px = () => parseFloat(getComputedStyle(felt).getPropertyValue('--art')) || 2; // one art pixel
  fx = createFx(felt, px);
  dragon = createDragon(felt, { px, still: calm, isVisible: () => !$('screen-play').classList.contains('hidden') });

  document.querySelectorAll('#play-bet-controls [data-chip]').forEach(b =>
    b.addEventListener('click', () => {
      if (table?.round && table.round.phase !== 'settle') return;
      pendingBet = Math.min(pendingBet + parseInt(b.dataset.chip, 10), table ? table.bankroll : 0);
      sfx('chip');
      renderAll();
    }));
  $('play-bet-clear').addEventListener('click', () => { pendingBet = table ? table.rules.minBet : 5; renderAll(); });
  $('play-deal').addEventListener('click', () => (friends ? placeBet() : dealRound()));
  $('play-next').addEventListener('click', nextRound);
  $('play-menu').addEventListener('click', () => gotoFn('runs')); // this also leaves a shared table
  $('play-count-toggle').addEventListener('click', () => {
    countVisible = !countVisible;
    state.settings.showCount = countVisible;
    save(state);
    renderAll();
  });
  document.querySelectorAll('#play-actions [data-action]').forEach(b =>
    b.addEventListener('click', () => doAction(b.dataset.action)));
  $('play-ins-yes').addEventListener('click', () => resolveInsurance(true));
  $('play-ins-no').addEventListener('click', () => resolveInsurance(false));

  document.addEventListener('keydown', e => {
    if ($('screen-play').classList.contains('hidden')) return;
    const k = e.key.toLowerCase();
    if (k === 'h') doAction('H');
    else if (k === 's') doAction('S');
    else if (k === 'd') doAction('D');
    else if (k === 'p') doAction('P');
    else if (k === 'r') doAction('R');
    else if (k === 'y' && table?.round?.phase === 'insurance') resolveInsurance(true);
    else if (k === 'n' && table?.round?.phase === 'insurance') resolveInsurance(false);
    else if (e.key === 'Enter' && table?.round?.phase === 'settle') {
      if (!$('modal').classList.contains('hidden')) return;
      if (e.target.matches?.('button:focus-visible, summary:focus-visible')) return; // let the focused button act
      e.preventDefault();
      nextRound();
    }
  });
}

export function enterRuns() {
  const list = document.getElementById('runs-list');
  const profiles = Object.entries(state.profiles);
  const cards = profiles.map(([id, p]) => {
    const acc = p.decisions ? Math.round(100 * p.correct / p.decisions) + '%' : '—';
    const card = el('button', { class: 'run-card' + (p.busted ? ' busted' : '') });
    card.innerHTML = `
      ${p.busted ? '<span class="run-status bust">BUSTED</span>' : `<span class="run-status" style="color:var(--muted)">${p.rounds} rounds</span>`}
      <span class="run-icon">${p.busted ? '💀' : '🎰'}</span>
      <h3>${p.name}</h3>
      <div class="run-goal">Bankroll ${fmtMoney(p.bankroll)}</div>
      <div class="run-desc">start ${fmtMoney(p.start)} · net <b style="color:${p.net > 0 ? 'var(--good)' : p.net < 0 ? 'var(--bad)' : 'inherit'}">${p.net >= 0 ? '+' : ''}${fmtMoney(p.net)}</b> · acc ${acc}</div>
      <div class="run-progress"><div style="font-size:0.82em;color:var(--muted);margin-top:4px">${p.busted ? 'Felted. A real player starts a new bankroll.' : `Last played ${new Date(p.lastPlayed).toLocaleDateString()}`}</div></div>`;
    if (!p.busted) card.addEventListener('click', () => startRun(id));
    return card;
  });
  const addCard = el('button', { class: 'run-card add-card' });
  addCard.innerHTML = `<span class="run-icon">➕</span><h3>New player</h3>
    <div class="run-desc">Start another bankroll. Every player keeps their own persistent roll.</div>`;
  addCard.addEventListener('click', () => showCreateForm());
  const kids = [...cards, addCard];
  if (!profiles.length) {
    kids.unshift(el('p', { style: 'color:var(--muted);max-width:560px;margin:0 auto 14px' },
      'A player is a persistent bankroll — it carries across sessions, wins and losses, exactly like real life. Cash out anytime; the roll stays until you bust it.'));
  }
  list.replaceChildren(...kids);
}

function showCreateForm() {
  const form = el('div', {},
    el('div', { style: 'font-weight:800;font-size:1.15em;margin-bottom:6px' }, 'New player — pick a starting bankroll'),
    el('p', { style: 'color:var(--muted);margin:0 0 12px' }, '6 decks · S17 · DAS · late surrender · 75% pen · $5 min'),
    el('div', { style: 'display:flex;gap:10px;justify-content:center;flex-wrap:wrap' },
      ...START_BANKROLLS.map(b => el('button', { class: 'btn primary', onclick: () => { hideModal(); createProfile(b); } }, fmtMoney(b)))),
    el('div', { style: 'margin-top:12px' }, el('button', { class: 'btn', onclick: hideModal }, 'Cancel')));
  showModal(form);
}

function createProfile(bankroll) {
  const n = Object.keys(state.profiles).length + 1;
  const id = 'p' + Date.now().toString(36);
  state.profiles[id] = {
    name: `Player ${n}`, bankroll, start: bankroll, busted: false, created: Date.now(), lastPlayed: Date.now(),
    rounds: 0, hands: 0, wagered: 0, net: 0, history: [{ r: 0, b: bankroll }],
    decisions: 0, correct: 0, evLostUsd: 0, streak: 0, bestStreak: 0, points: 0,
  };
  state.activeProfile = id;
  save(state);
  startRun(id);
}

function startRun(id) {
  profileId = id;
  run = state.profiles[id];
  if (!run || run.busted) { gotoFn('runs'); return; }
  run.lastPlayed = Date.now();
  save(state);
  friends = null;
  table = new Table({ ...GAME_RULES, others: state.settings.others });
  table.bankroll = run.bankroll;
  openTable();
}

// a clean felt for whichever table was just set up
function openTable() {
  pendingBet = GAME_RULES.minBet;
  countVisible = state.settings.showCount;
  shownRound = null;
  cardNodes.clear();
  shownTotals = {};
  pending = null;
  roundSeq++;
  hideBanner();
  clearMoves();
  gotoFn('play');
  changeDealer(false);
  renderAll();
  dealerReact('hello', { delay: 500 });
}

// ---------- a table shared with friends ----------
// view is a SeatView. hooks: send(kind, detail), isHere(uid), invite()
export function sitAt(view, hooks) {
  friends = hooks;
  table = view;
  const { me } = view;
  const staked = view.round && view.round.phase !== 'settle' ? view.round.hands.reduce((n, h) => n + h.bet, 0) : 0;
  run = {
    name: 'your chips', bankroll: me.bank, start: me.bought, net: me.bank + staked - me.bought, history: [],
    rounds: me.rounds, hands: 0, wagered: 0, decisions: 0, correct: 0, evLostUsd: 0, streak: 0, bestStreak: 0, points: 0,
  };
  openTable();
  if (view.round?.phase === 'settle') settleFxSeq = roundSeq; // that round was over before we came
}

export function standUp() {
  friends = null;
  table = null;
  run = null;
  setClock('');
}

// An event has come in. apply() puts it on the table, mine says it is this player's own.
// Returns how long the table needs to show it, in ms.
export function playEvent(e, mine, apply, draw = true) {
  const checks = mine && state.settings.feedback;
  const asked = mine ? table.round?.phase : null;
  const tc = table.shoe.needsShuffle && e.k === 'bet' ? 0 : table.trueCount;
  const pre = e.k === 'act' && asked === 'player' ? snapshot() : null;
  const stake = table.round?.bet;
  const bank = table.bankroll;
  const round = table.room.round;
  if (!apply()) return 0;
  if (mine && e.k === 'bet') {
    hideBanner();
    clearMoves();
    const note = gradeBet(e.a, tc, bank);
    if (note && checks) {
      renderBanner('bad move', '💰', `<b>${note.title}</b>. ${note.why}`);
      addMove({ ok: false, ...note });
    }
    sfx('chip');
  }
  if (pre) {
    if (e.a !== 'H') sfx(e.a === 'D' || e.a === 'P' ? 'chip' : 'flip');
    if (checks) grade({ hand: pre.hand, ...reviewMove(pre, e.a) });
  }
  if (checks && e.k === 'ins' && asked === 'insurance') grade(reviewInsurance(tc, !!e.a, stake));
  if (mine) hintShown = false;
  if (table.room.round !== round) {
    if (dealerIsDone()) changeDealer(false);
    roundsWithDealer++;
    roundSeq++;
    setMessage('');
    dealerReact(table.room.round.phase === 'insurance' ? 'ask' : 'deal');
  }
  run.bankroll = table.bankroll;
  return draw ? renderAll() : 0;
}

export const redraw = () => { renderAll(); };

export function setClock(text, urgent = false) {
  const clock = document.getElementById('play-clock');
  if (clock.textContent !== text) clock.textContent = text;
  clock.classList.toggle('hidden', !text);
  clock.classList.toggle('urgent', urgent);
}

// send something to the table. The buttons wait until it has come back as an event, or was refused
async function ask(kind, detail) {
  document.querySelectorAll('#play-actions button, #play-bet-controls button').forEach(b => { b.disabled = true; });
  if (!await friends.send(kind, detail)) redraw();
}

function placeBet() {
  if (table.bankroll < table.rules.minBet) { ask('more'); return; }
  pendingBet = Math.max(table.rules.minBet, Math.min(pendingBet, table.bankroll));
  ask('bet', pendingBet);
}

const RESULTS = { bj: 'blackjack', win: 'win', lose: 'lose', push: 'push', bust: 'bust', surrender: 'surrender' };

// everybody else at the shared table: their cards, bets and chips
function friendSeats(r, place, onDealt, onReveal) {
  const { room, uid } = table;
  const spots = r ? room.round.spots : [];
  const people = room.seated().map(p => [p, spots.find(s => s.uid === p.uid)]);
  for (const s of spots) if (room.players.get(s.uid).seat === null) people.push([room.players.get(s.uid), s]); // left in the middle
  const playing = r && r.phase !== 'settle' ? room.waiting() : null;
  return people.filter(([p]) => p.uid !== uid).map(([p, spot]) => {
    const order = spots.indexOf(spot);
    const chips = el('span', {});
    const note = el('div', { class: 'seat-note' });
    const show = text => { note.textContent = text; };
    const betting = p.bet ? `bet ${fmtMoney(p.bet)} ✓` : p.seat === null ? 'left' : p.idle > 1 ? 'sitting out' : p.bank < table.rules.minBet ? 'out of chips' : 'choosing a bet';
    const money = () => { chips.textContent = fmtMoney(p.bank); shownTotals[`bank${p.uid}`] = p.bank; };
    chips.textContent = fmtMoney(shownTotals[`bank${p.uid}`] ?? p.bank);
    if (!spot) {
      show(playing ? 'joins next round' : betting);
      money();
    } else {
      const staked = spot.hands.reduce((n, h) => n + h.bet, 0);
      const count = spot.hands.map(h => handValue(h.cards).total).join(' / ');
      show(shownTotals[p.uid] || fmtMoney(staked));
      onDealt.push(() => { shownTotals[p.uid] = `${count} · ${fmtMoney(staked)}`; show(shownTotals[p.uid]); });
      onReveal.push(() => {
        money();
        if (!spot.results) return;
        const net = spot.results.reduce((n, x) => n + x.net, 0) + spot.insuranceNet;
        note.classList.add(net > 0 ? 'win' : net < 0 ? 'lose' : 'push');
        show(p.bet ? betting : `${spot.results.length === 1 ? RESULTS[spot.results[0].outcome] : count} ${net > 0 ? '+' : ''}${fmtMoney(net)}`);
      });
    }
    return el('div', { class: `seat friend${playing?.uids.includes(p.uid) ? ' turn' : ''}${friends.isHere(p.uid) ? '' : ' away'}`, 'data-uid': p.uid },
      el('div', { class: 'seat-hands' }, ...(spot ? spot.hands : []).map((h, hi) =>
        el('div', { class: 'seat-cards' }, ...h.cards.map((c, ci) => place(c, true, ci * 100 + order * 10 + hi, true))))),
      el('div', { class: 'seat-name' }, el('b', {}, p.name), ' ', chips), note);
  });
}

// somebody dropped off or came back
export function refreshHere() {
  document.querySelectorAll('#play-others .friend').forEach(s => s.classList.toggle('away', !friends.isHere(s.dataset.uid)));
}

const dealerIsDone = () => state.settings.dealerWho === 'turns' && roundsWithDealer >= 8;

// a new face at the table when the dealers take turns
function changeDealer(greet = true) {
  roundsWithDealer = 0;
  const before = currentDealer();
  seatDealer(nextDealer(state.settings.dealerWho, before.id));
  if (greet && currentDealer() !== before) dealerReact('hello', { delay: 500 });
}

// ---------- round flow ----------
// clear the finished hand off the felt, ready for the next bet
function nextRound() {
  if (friends || table?.round?.phase !== 'settle') return;
  if (table.bankroll < table.rules.minBet) return; // the bust summary is on its way
  table.round = null;
  hideBanner();
  renderAll();
  if (dealerIsDone()) changeDealer();
  else dealerReact('bet');
}

function dealRound() {
  if (!table || (table.round && table.round.phase !== 'settle')) return;
  if (table.bankroll < table.rules.minBet) { endRun('bust'); return; }
  // with the count hidden, stop now and then to check it
  if (!countVisible && state.settings.shuffleQuiz && table.counter.seen > 0 && !table.shoe.needsShuffle && ++roundsSinceCheck >= 6) {
    roundsSinceCheck = 0;
    askCountCheck('Quick check. What is the running count?', table.runningCount, dealRound);
    return;
  }
  const grade = table.shoe.needsShuffle ? table.runningCount : null;
  if (grade !== null) roundsSinceCheck = 0;
  const bet = Math.max(table.rules.minBet, Math.min(pendingBet, table.bankroll));
  pendingBet = bet;
  hintShown = false;
  table.shuffleIfDue();
  const betNote = gradeBet(bet, table.trueCount);
  if (dealerIsDone()) changeDealer(false); // for players who tap Deal without Next round
  roundsWithDealer++;
  table.startRound(bet);
  roundSeq++;
  run.bankroll = table.bankroll;
  save(state);
  sfx('chip');
  hideBanner();
  clearMoves();
  setMessage('');
  dealerReact(table.round.phase === 'insurance' ? 'ask' : 'deal');
  if (betNote && state.settings.feedback) {
    renderBanner('bad move', '💰', `<b>${betNote.title}</b>. ${betNote.why}`);
    addMove({ ok: false, ...betNote });
  }
  if (grade !== null && state.settings.shuffleQuiz) askCountCheck('Shuffle! What was the running count?', grade);
  renderAll();
}

// bets are half the skill: check the size against the count (never blame a short bankroll)
function gradeBet(bet, tc, bankroll = table.bankroll) {
  const want = Math.min(betSpread(tc, table.rules.minBet), bankroll);
  const low = tc >= 2 && bet < want / 2;
  const high = tc <= 1 && bet > table.rules.minBet * 2;
  run.bets = (run.bets || 0) + 1;
  if (!low && !high) { run.betsRight = (run.betsRight || 0) + 1; return null; }
  return {
    spot: `You bet ${fmtMoney(bet)}`,
    title: `Bet too ${low ? 'small' : 'big'}. Correct bet: ${fmtMoney(want)}`,
    why: low ? `At true count ${signed(tc)} you have the edge, so bet more.` : `At true count ${signed(tc)} there is little or no edge to bet on.`,
  };
}

function snapshot() {
  const r = table.round;
  const h = r.hands[r.active];
  return {
    hand: h,
    cards: h.cards.slice(),
    up: r.dealer[0].card,
    allowed: table.availableActions(r.active).slice(),
    bet: h.bet,
    tc: table.trueCount,
    rules: { hitSoft17: table.rules.hitSoft17 },
  };
}

function doAction(action) {
  if (!table?.round || table.round.phase !== 'player') return;
  const pre = snapshot();
  if (!pre.allowed.includes(action)) return;
  if (friends) { ask('act', action); return; }
  table.playerAction(action);
  hintShown = false;
  if (action !== 'H') sfx(action === 'D' || action === 'P' ? 'chip' : 'flip');
  run.bankroll = table.bankroll;
  if (state.settings.feedback) grade({ hand: pre.hand, ...reviewMove(pre, action) });
  save(state);
  renderAll();
}

function resolveInsurance(take) {
  if (table?.round?.phase !== 'insurance') return;
  if (friends) { ask('ins', take ? 1 : 0); return; }
  const tc = table.trueCount;
  const bet = table.round.bet;
  hintShown = false;
  table.resolveInsurance(take);
  run.bankroll = table.bankroll;
  if (state.settings.feedback) grade(reviewInsurance(tc, take, bet));
  save(state);
  renderAll();
}

// ---------- reviewing your moves ----------
function grade(m) {
  run.decisions++;
  if (m.ok) {
    run.correct++;
    run.streak++;
    run.bestStreak = Math.max(run.bestStreak, run.streak);
    run.points += 10 + run.streak * 2;
    sfx(run.streak >= 3 ? 'streak' : 'correct');
  } else {
    run.streak = 0;
    run.evLostUsd += m.cost;
    sfx('wrong');
  }
  addMove(m);
  showBanner(`${m.ok ? 'ok' : 'bad'} move${m.star ? ' dev' : ''}`, moveToast(m));
}

function addMove(m) {
  moves.push({ ...m, fresh: true });
  renderReview();
}

function clearMoves() {
  moves = [];
  renderReview();
}

function renderReview() {
  const box = document.getElementById('play-review');
  if (!state.settings.feedback) {
    box.replaceChildren(el('div', { class: 'panel-title' }, 'Your moves'),
      el('span', {}, 'Your moves are not being checked. '), el('button', { class: 'btn small', onclick: toggleReview }, 'Check my moves'));
  } else if (!moves.length) {
    box.replaceChildren(el('div', { class: 'panel-title' }, 'Your moves'), el('p', { class: 'move-empty' }, 'After each move, the correct one shows here.'));
  } else box.replaceChildren(...reviewList(moves));
}

function toggleReview() {
  state.settings.feedback = !state.settings.feedback;
  save(state);
  if (!state.settings.feedback) moves = [];
  renderAll();
  renderReview();
  renderBanner('', '🎯', state.settings.feedback ? 'Your moves are checked again. After each one you will see the correct move.' : 'Your moves are no longer checked. Tap 🎯 to turn it back on.');
}

function renderBanner(cls, icon, html) {
  const main = el('span', { class: 'fb-main' });
  main.innerHTML = html;
  showBanner(cls, [el('span', { class: 'fb-icon' }, icon), main]);
}

// a note at the top of the screen. Wide screens show judged moves beside the table instead.
function showBanner(cls, parts) {
  const b = document.getElementById('play-feedback');
  b.className = `fb-banner ${cls}`;
  b.replaceChildren(...parts);
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(hideBanner, !cls.startsWith('bad') ? 6000 : friends ? 7000 : 12000); // friends play on behind it
}

function hideBanner() {
  const b = document.getElementById('play-feedback');
  b.classList.add('hidden');
  b.classList.remove('ok', 'bad', 'dev', 'move');
}

// ---------- HUD ----------
function rank(acc, decisions) {
  if (decisions < 8) return '—';
  if (acc < 60) return '🐟 Fish';
  if (acc < 75) return '👤 Tourist';
  if (acc < 85) return '📈 Basic';
  if (acc < 92) return '🧠 Counter';
  if (acc < 97) return '💼 AP';
  return '🦈 Shark';
}

function renderHud() {
  applyLook();
  const hud = document.getElementById('play-hud');
  const acc = run.decisions ? Math.round(100 * run.correct / run.decisions) : 100;
  const peak = (run.history || []).reduce((m, h) => Math.max(m, h.b), run.bankroll);
  const bankChanged = lastBankroll !== null && lastBankroll !== run.bankroll;
  lastBankroll = run.bankroll;
  const scrolled = hud.querySelector('.hud-stats')?.scrollLeft || 0;
  const focusId = hud.contains(document.activeElement) ? document.activeElement.id : null;
  hud.innerHTML = `
    <div class="hud-stats">
    <div class="hud-box${bankChanged ? ' bump' : ''}"><span class="v">${fmtMoney(run.bankroll)}</span><span class="k">${run.name}</span></div>
    <div class="hud-box"><span class="v" style="color:var(--gold-text)">${fmtMoney(peak)}</span><span class="k">peak roll</span></div>
    <div class="hud-box"><span class="v" style="color:${run.net > 0 ? 'var(--good)' : run.net < 0 ? 'var(--bad)' : 'inherit'}">${run.net > 0 ? '+' : ''}${fmtMoney(run.net)}</span><span class="k">net · ${run.rounds} rds</span></div>
    <div class="hud-box"><span class="v" style="color:var(--gold-text)">${run.evLostUsd > 0.005 ? '-' + fmtMoney(run.evLostUsd) : '$0'}</span><span class="k">EV lost</span></div>
    <div class="hud-box"><span class="v">${acc}%</span><span class="k">accuracy${run.decisions ? ` (${run.correct}/${run.decisions})` : ''}</span></div>
    <div class="hud-box"><span class="v">${run.bets ? Math.round(100 * (run.betsRight || 0) / run.bets) + '%' : '—'}</span><span class="k">bets on count</span></div>
    <div class="hud-box"><span class="v ${run.streak >= 3 ? 'hud-flame' : ''}">${run.streak >= 3 ? '🔥' : ''}${run.streak}×</span><span class="k">streak</span></div>
    <div class="hud-box"><span class="v">${run.points}</span><span class="k">pts · ${rank(acc, run.decisions)}</span></div>
    </div>
    <div class="hud-tools">
    <button class="hud-btn ${state.settings.feedback ? '' : 'off'}" id="hud-feedback" title="Check my moves" aria-label="Check my moves" aria-pressed="${state.settings.feedback}">🎯</button>
    ${friends
    ? `<button class="hud-btn invite" id="hud-friends" title="Invite friends" aria-label="Invite friends. ${table.room.seated().length} of ${MAX_FRIENDS} seats taken">👥 ${table.room.seated().length}/${MAX_FRIENDS}</button>`
    : `<button class="hud-btn ${state.settings.others ? '' : 'off'}" id="hud-others" title="Other players at the table" aria-label="Other players at the table: ${state.settings.others}">👥${state.settings.others || ''}</button>`}
    <button class="hud-btn ${state.settings.sound ? '' : 'off'}" id="hud-sound" title="Sound" aria-label="Sound" aria-pressed="${state.settings.sound}">🔊</button>
    <button class="hud-btn ${state.settings.dealer ? '' : 'off'}" id="hud-dealer" title="Choose your dealer" aria-label="Choose your dealer">🎴</button>
    <button class="hud-btn" id="hud-glossary" title="What do these words mean?" aria-label="What do these words mean?">📖</button>
    ${friends ? '' : '<button class="hud-btn" id="hud-cash" title="Cash out and end the run" aria-label="Cash out and end the run">💵</button>'}
    </div>`;
  hud.querySelector('.hud-stats').scrollLeft = scrolled;
  if (focusId) document.getElementById(focusId)?.focus();
  document.getElementById('hud-feedback').addEventListener('click', toggleReview);
  document.getElementById('hud-friends')?.addEventListener('click', () => friends.invite());
  document.getElementById('hud-others')?.addEventListener('click', () => {
    state.settings.others = (state.settings.others + 1) % (SEATS.length + 1);
    table.rules.others = state.settings.others;
    save(state);
    renderHud();
    renderBanner('', '👥', state.settings.others
      ? `${SEATS.slice(0, state.settings.others).map(s => s.name).join(' and ')} will join from the next round. Count their cards too.`
      : 'You will be alone at the table from the next round.');
  });
  document.getElementById('hud-dealer').addEventListener('click', pickDealer);
  document.getElementById('hud-glossary').addEventListener('click', () => openGlossary());
  document.getElementById('hud-sound').addEventListener('click', () => {
    state.settings.sound = !state.settings.sound;
    setSoundEnabled(state.settings.sound);
    save(state);
    renderHud();
  });
  document.getElementById('hud-cash')?.addEventListener('click', () => {
    if (run.rounds === 0) { gotoFn('runs'); return; }
    confirmCashOut();
  });
}

// switch the decorations on and off to match the settings
function applyLook() {
  const { dealer, effects } = state.settings;
  document.querySelector('.dealer-area').classList.toggle('solo', !dealer); // solo = cards only
  fx.set(effects);
  dragon.set(state.settings.dragon);
}

function pickDealer() {
  const choose = (dealer, who) => {
    const before = currentDealer();
    Object.assign(state.settings, { dealer, dealerWho: who });
    save(state);
    hideModal();
    renderHud();
    if (!dealer || who === before.id) return;
    if (who !== 'turns') seatDealer(who);
    if (currentDealer() !== before) dealerReact('hello', { delay: 500 });
  };
  const { dealer, dealerWho } = state.settings;
  const option = (d, picked) => {
    const face = el('div', { class: 'pick-face' }, el('div', { class: 'pick-sprite' }));
    for (const [k, v] of Object.entries(dealerArt(d))) face.style.setProperty(k, v);
    return el('button', { class: `pick-dealer${picked ? ' on' : ''}`, 'aria-pressed': String(picked), onclick: () => choose(true, d.id) },
      face, el('b', {}, d.name), el('span', {}, d.about));
  };
  showModal(el('div', {},
    el('div', { class: 'panel-title' }, 'Choose your dealer'),
    el('div', { class: 'pick-grid' }, ...DEALERS.map(d => option(d, dealer && dealerWho === d.id))),
    el('div', { class: 'pick-more' },
      el('button', { class: `btn${dealer && dealerWho === 'turns' ? ' primary' : ''}`, onclick: () => choose(true, 'turns') }, 'Take turns'),
      el('button', { class: `btn${dealer ? '' : ' primary'}`, onclick: () => choose(false, dealerWho) }, 'No dealer'),
      el('button', { class: 'btn', onclick: hideModal }, 'Close'))));
}

function confirmCashOut() {
  showModal(el('div', {},
    el('div', { style: 'font-weight:800;font-size:1.2em' }, 'Leave the table?'),
    el('p', { style: 'color:var(--muted)' }, `Your bankroll stays at ${fmtMoney(run.bankroll)} (net ${run.net >= 0 ? '+' : ''}${fmtMoney(run.net)}) — waiting for next session, just like a real player walking away.`),
    el('div', { style: 'display:flex;gap:10px;justify-content:center;margin-top:12px' },
      el('button', { class: 'btn primary', onclick: () => { hideModal(); endRun('cashed'); } }, 'Walk away'),
      el('button', { class: 'btn', onclick: hideModal }, 'Keep playing'))));
}

function endRun(status) {
  run.bankroll = table ? table.bankroll : run.bankroll;
  if (status === 'bust') run.busted = true;
  save(state);
  const acc = run.decisions ? Math.round(100 * run.correct / run.decisions) : 0;
  const title = status === 'bust' ? '💀 FELTED' : '💵 Walked away';
  if (status === 'bust') sfx('lose');
  showModal(el('div', {},
    el('div', { style: 'font-weight:900;font-size:1.4em;margin-bottom:8px' }, title),
    status === 'bust'
      ? el('p', { style: 'color:var(--muted)' }, 'Bankroll gone. In real life this is the one number that matters — this player is done. Start a new player with a fresh roll.')
      : el('p', { style: 'color:var(--muted)' }, `${run.name} keeps ${fmtMoney(run.bankroll)} for next session.`),
    el('table', { class: 'stats', style: 'margin:0 auto' },
      el('tr', {}, el('td', {}, 'Bankroll'), el('td', {}, fmtMoney(run.bankroll))),
      el('tr', {}, el('td', {}, 'Net (all sessions)'), el('td', {}, `${run.net >= 0 ? '+' : ''}${fmtMoney(run.net)}`)),
      el('tr', {}, el('td', {}, 'Rounds / hands'), el('td', {}, `${run.rounds} / ${run.hands}`)),
      el('tr', {}, el('td', {}, 'Decision accuracy'), el('td', {}, `${acc}% (${run.correct}/${run.decisions})`)),
      el('tr', {}, el('td', {}, 'EV lost to mistakes'), el('td', {}, fmtMoney(run.evLostUsd))),
      el('tr', {}, el('td', {}, 'Points'), el('td', {}, `${run.points} · ${rank(acc, run.decisions)}`)),
    ),
    el('div', { style: 'display:flex;gap:10px;justify-content:center;margin-top:14px' },
      ...(status === 'bust' ? [el('button', { class: 'btn primary', onclick: () => { hideModal(); gotoFn('runs'); } }, 'Players')] : []),
      el('button', { class: 'btn', onclick: () => { hideModal(); gotoFn('runs'); } }, 'Players list'))));
}

// ---------- rendering ----------
function setMessage(html, cls) {
  const m = document.getElementById('play-message');
  m.innerHTML = html ? `<span class="msg-pop ${cls || ''}">${html}</span>` : '';
}

function outcomeText(results, insurance) {
  const total = results.reduce((s, r) => s + r.net, 0) + insurance;
  const names = { bj: 'BLACKJACK!', win: 'Win', lose: 'Lose', push: 'Push', bust: 'Bust', surrender: 'Surrender' };
  const label = results.map(r => names[r.outcome]).join(' · ') + (insurance > 0 ? ' · Insurance pays' : insurance < 0 ? ' · Insurance lost' : '');
  return `${label} <span class="${total > 0 ? 'win' : total < 0 ? 'lose' : 'push'}">${total > 0 ? '+' : ''}${fmtMoney(total)}</span>`;
}

// draw the table as it is now. Returns how long the cards take to land, in ms
function renderAll() {
  const $ = id => document.getElementById(id);
  if (!table || !run) return 0;
  $('screen-play').classList.toggle('shared', !!friends);
  const r = table.round;
  const fresh = r !== shownRound;
  const layer = $('play-fx-layer');

  // anything still waiting for a card to land happens now, or never if that round is gone
  if (pending) {
    const { round, steps } = pending;
    pending = null;
    steps.forEach(s => clearTimeout(s.timer));
    if (round === r) steps.forEach(s => s.run());
  }
  const settling = r && r.phase === 'settle' && r.results && settleFxSeq !== roundSeq;

  // keep each card's element between redraws; only new cards are dealt
  const before = fresh ? new Map() : measure(cardNodes.values());
  if (fresh) {
    if (cardNodes.size) sweepCards(layer, [...cardNodes.values()]);
    cardNodes.clear();
    shownTotals = {};
    shownRound = r;
  }
  const dealt = [];
  const reveal = [];
  const place = (card, faceUp, order, small = false, draw = false) => {
    let node = cardNodes.get(card);
    if (!node) {
      node = cardNode(card, { faceDown: !faceUp, small });
      cardNodes.set(card, node);
      dealt.push([order, node, draw]);
    } else if (faceUp && !node.classList.contains('up')) {
      node.classList.add('up');
      reveal.push(node);
    }
    return node;
  };
  const totalText = cards => { const { total, soft } = handValue(cards); return (soft && total !== 21 ? 'soft ' : '') + total; };
  const onDealt = [];  // runs once your cards are face up
  const onReveal = []; // runs once the dealer's are too

  // dealer
  $('play-dealer-cards').replaceChildren(...(r ? r.dealer.map((d, i) => place(d.card, d.faceUp, i * 100 + 99, false, !fresh)) : []));
  const badge = $('play-dealer-total');
  const seen = r ? r.dealer.filter(d => d.faceUp).map(d => d.card) : [];
  const dealerText = seen.length ? totalText(seen) + (r.dealer.some(d => !d.faceUp) ? ' + ?' : '') : '';
  badge.textContent = shownTotals.dealer || '';
  badge.classList.toggle('hidden', !shownTotals.dealer);
  onReveal.push(() => {
    shownTotals.dealer = dealerText;
    badge.textContent = dealerText;
    badge.classList.toggle('hidden', !dealerText);
  });

  // the other seats
  if (friends) $('play-others').replaceChildren(...friendSeats(r, place, onDealt, onReveal));
  else $('play-others').replaceChildren(...(r ? r.others.map((o, i) => el('div', { class: 'seat' },
    el('div', { class: 'seat-cards' }, ...o.cards.map((c, ci) => place(c, true, ci * 100 + i, true))),
    el('div', { class: 'seat-name' }, `${SEATS[i].name} ${handValue(o.cards).total}${o.result ? ` · ${o.result}` : ''}`))) : []));

  // player hands
  const mine = friends && r ? table.room.round.spots.findIndex(s => s.uid === table.uid) : SEATS.length; // where you sit in the dealing order
  const handEls = (r ? r.hands : []).map((h, i) => {
    const text = totalText(h.cards);
    const total = el('span', { class: `hand-total${shownTotals[i] ? '' : ' waiting'}` }, shownTotals[i] || text);
    const result = el('span', {});
    const move = moves.findLast(m => m.hand === h);
    const handEl = el('div', { class: `player-hand ${i === r.active && r.phase === 'player' ? 'active' : ''}` },
      el('div', { class: 'cards-row' }, ...h.cards.map((c, ci) => place(c, true, ci * 100 + mine * 10 + i))),
      el('div', { class: 'hand-meta' }, move ? moveTag(move) : null, total, el('span', { class: 'hand-bet' }, fmtMoney(h.bet)), result),
      el('div', { class: 'chip-stack' }, ...Array.from({ length: chipsFor(h.bet) }, (_, c) => {
        const coin = el('div', { class: 'chip-coin' });
        coin.style.background = chipColor(c);
        return coin;
      })));
    onDealt.push(() => {
      shownTotals[i] = text;
      total.textContent = text;
      total.classList.remove('waiting');
    });
    onReveal.push(() => {
      if (!h.result || !r.results) return;
      const { net } = r.results[i];
      result.className = `hand-result ${net > 0 ? 'win' : net < 0 ? 'lose' : 'push'}`;
      result.textContent = h.result.toUpperCase();
    });
    return handEl;
  });
  $('play-hands').replaceChildren(...handEls);
  moves.forEach(m => { m.fresh = false; });

  // the dealer's own draws come last; in a new round their two cards are dealt along with yours
  dealt.sort((a, b) => a[0] - b[0]);
  const isDraw = d => d[2];
  const { dealtBy, doneBy: wait } = animateCards({
    before, reveal, dealt: dealt.filter(d => !isDraw(d)).map(d => d[1]), draws: dealt.filter(isDraw).map(d => d[1]),
    from: state.settings.dealer ? dealerHand() : null,
    onLand: card => fx.land(centreOf(card), card.matches('.ace, .face-card')),
  });
  if (fresh && r) r.hands.forEach((h, i) => slideChips(layer, $('play-bet-amount').offsetParent ? $('play-bet-amount') : document.querySelector('.control-bar'), handEls[i].querySelector('.chip-stack'), chipsFor(h.bet)));
  if (settling) {
    settleFxSeq = roundSeq;
    onReveal.push(() => showResult(r, handEls));
  }
  // the count and the bankroll would give the hidden cards away, so they wait too
  onReveal.push(() => { renderCount(); $('hdr-bankroll').textContent = fmtMoney(table.bankroll); });
  if (!settling) renderHud(); else onReveal.push(renderHud);
  const steps = [[dealtBy, onDealt], [wait, onReveal]].map(([at, list]) => ({ at, run: () => list.forEach(f => f()) }));
  pending = { round: r, steps };
  for (const step of [...steps]) {
    const go = () => { steps.shift(); if (!steps.length) pending = null; step.run(); };
    if (step.at) step.timer = setTimeout(go, step.at); else go();
  }
  $('hdr-bankroll').classList.remove('hidden');
  dragon.wake();

  // phase controls
  const betting = !r || r.phase === 'settle';
  $('play-bet-controls').classList.toggle('hidden', !betting);
  $('play-actions').classList.toggle('hidden', betting);
  $('play-next').style.display = r?.phase === 'settle' && !friends ? '' : 'none';
  const broke = table.bankroll < table.rules.minBet;
  const placed = friends ? table.me?.bet : 0;
  document.querySelectorAll('#play-bet-controls button').forEach(b => { b.disabled = !!placed || (!!friends && broke && b.id !== 'play-deal'); });
  $('play-deal').textContent = !friends ? 'Deal' : placed ? 'Bet placed' : broke ? 'Get $1,000 more' : 'Place bet';
  $('play-menu').textContent = friends ? '‹ Leave' : '‹ Runs';
  $('play-bet-amount').textContent = fmtMoney(placed || pendingBet);

  if (r && r.phase === 'insurance') {
    $('play-ins-yes').classList.remove('hidden');
    $('play-ins-no').classList.remove('hidden');
    setMessage(`Dealer shows an ace — insurance? (costs ${fmtMoney(r.bet / 2)}, pays 2:1)`);
  } else {
    $('play-ins-yes').classList.add('hidden');
    $('play-ins-no').classList.add('hidden');
  }

  document.querySelectorAll('#play-actions [data-action]').forEach(b => {
    const allowed = r && r.phase === 'player' ? table.availableActions(r.active) : [];
    b.disabled = !allowed.includes(b.dataset.action);
    b.classList.toggle('hidden', r?.phase === 'insurance');
  });
  $('play-ins-yes').disabled = $('play-ins-no').disabled = false;

  // bookkeeping happens straight away; the message and effects wait for the cards
  if (settling && !r.results.length) {
    setMessage(''); // you were not in this round
  } else if (settling) {
    run.rounds++;
    run.hands += r.results.length;
    run.wagered += r.bet;
    run.net += netOf(r);
    run.bankroll = table.bankroll;
    run.history = run.history || [{ r: 0, b: run.start }];
    run.history.push({ r: run.rounds, b: run.bankroll });
    if (run.history.length > 500) run.history.shift();
    save(state);
    if (wait) setMessage('');
    if (broke && !friends) setTimeout(() => endRun('bust'), wait + 900);
  } else if (r && (r.phase === 'player' || r.phase === 'wait')) {
    setMessage(''); // drop the insurance question once it is answered
  } else if (!r) {
    setMessage(friends ? '' : `Bet ${fmtMoney(pendingBet)} and deal`);
  }

  renderCoach();
  return wait;
}

const netOf = r => r.results.reduce((s, x) => s + x.net, 0) + r.insuranceNet;
const chipsFor = bet => Math.max(1, Math.min(6, Math.round(bet / (table.rules.minBet * 2) || 1)));
const centreOf = node => { const b = node.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; };

// the round is over and every card is showing: say who won, and celebrate
function showResult(r, handEls) {
  const layer = document.getElementById('play-fx-layer');
  const badge = document.getElementById('play-dealer-total');
  if (!r.results.length) return;
  const net = netOf(r);
  const blackjack = r.results.some(x => x.outcome === 'bj');
  const dealerBust = handValue(r.dealer.map(d => d.card)).total > 21;
  setMessage(blackjack
    ? `<span class="bj-banner">BLACKJACK!</span> <span class="${net > 0 ? 'win' : 'push'}">${net >= 0 ? '+' : ''}${fmtMoney(net)}</span>`
    : outcomeText(r.results, r.insuranceNet));
  sfx(blackjack ? 'bj' : net > 0 ? 'win' : net < 0 ? 'lose' : 'push');
  dealerReact(reactionFor({ net, playerBlackjack: blackjack, dealerBust }), { delay: 150 });
  if (dealerBust) badge.classList.add('bust-flash');
  setTimeout(() => badge.classList.remove('bust-flash'), 1100);

  r.results.forEach((x, i) => {
    const hand = handEls[i];
    hand.classList.add(x.net > 0 ? 'result-win' : x.net < 0 ? 'result-lose' : 'result-push');
    if (!state.settings.effects) return;
    const chips = hand.querySelector('.chip-stack');
    const at = centreOf(hand.querySelector('.cards-row'));
    if (x.net > 0) {
      fx.ring(at);
      fx.coins(at, x.outcome === 'bj' ? 34 : 18);
      slideChips(layer, badge, chips, chipsFor(x.net), { delay: 120 });
    } else if (x.net < 0) slideChips(layer, chips, badge, chipsFor(-x.net), { delay: 120 });
  });
  if (!state.settings.effects) return;
  if (net > 0) dragon.rush(blackjack ? 2600 : 1300);
  if (blackjack && net > 0) {
    const d = currentDealer();
    cutIn(layer, { text: 'BLACKJACK!', face: dealerArt(d), tint: d.tint });
    fx.petals();
    fx.fire(dragon.mouth, 26);
  }
  if (r.results.some(x => x.outcome === 'bust') && !calm()) {
    document.querySelector('.table-felt').animate([{ transform: 'none' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-2px)' }, { transform: 'none' }], { duration: 260 });
  }
}

function renderCoach() {
  const box = document.getElementById('play-coach');
  const r = table?.round;
  const mode = state.settings.coachMode;
  if (mode === 'off') {
    box.textContent = 'The coach is off. Turn it on in Settings.';
    return;
  }
  // "ask" keeps the answer hidden until you want it, so you decide first
  const reveal = (question, html) => {
    if (mode === 'show' || hintShown) { box.innerHTML = html; return; }
    box.replaceChildren(el('span', {}, question + ' '),
      el('button', { class: 'btn small', onclick: () => { hintShown = true; renderCoach(); } }, 'Show me'));
  };
  if (!r || r.phase === 'settle') {
    const tc = table.trueCount;
    if (table.shoe.needsShuffle) { box.innerHTML = 'The cut card is out. The dealer shuffles before the next hand, so the count goes back to <b>0</b>.'; return; }
    reveal('How much does the count say to bet?', `True count ${signed(tc)}: bet <b>${fmtMoney(betSpread(tc, table.rules.minBet))}</b>.`);
    return;
  }
  if (r.phase === 'insurance') {
    reveal('Is the true count +3 or more?', insuranceDeviation(table.trueCount)
      ? `True count ${signed(table.trueCount)}: <b>take insurance</b>.` : `True count ${signed(table.trueCount)}: <b>no insurance</b>.`);
    return;
  }
  const h = r.hands[r.active];
  if (r.phase === 'wait' || !h) { box.textContent = 'Somebody else is playing. Count their cards while you wait.'; return; }
  const up = r.dealer[0].card;
  const av = table.availableActions(r.active);
  const opts = { canDouble: av.includes('D'), canSplit: av.includes('P'), canSurrender: av.includes('R'), das: table.rules.das };
  const { action, deviation } = withDeviations(h.cards, up, table.trueCount, opts);
  const why = deviation ? deviationText(deviation, action, basicStrategy(h.cards, up, opts), table.trueCount) : whyText({ cards: h.cards, dealerUp: up }, action);
  reveal('What would you do here?', `<b>${ACTION_NAMES[action]}</b>. <span class="why">${why}</span>`);
}

function renderCount() {
  const box = document.getElementById('play-count');
  const tc = table.trueCount;
  const rc = table.runningCount;
  const dk = table.decksRemaining;
  const hdr = document.getElementById('hdr-count');
  hdr.textContent = `RC ${rc > 0 ? '+' : ''}${rc} · TC ${tc > 0 ? '+' : ''}${tc}`;
  hdr.classList.toggle('hidden', !countVisible);
  hdr.classList.toggle('spicy', countVisible && Math.abs(tc) >= 2);
  if (!countVisible) {
    box.innerHTML = '<div class="count-hidden">The count is hidden. Keep it in your head' + (friends ? '.' : ', and I will check it now and then.') + '</div>';
    return;
  }
  const tcCls = tc >= 2 ? 'good' : tc <= -1 ? 'bad' : '';
  box.innerHTML = `
    <div class="stat" data-gloss="rc"><b>${rc > 0 ? '+' : ''}${rc}</b><span>running</span></div>
    <div class="stat" data-gloss="tc"><b class="${tcCls}">${tc > 0 ? '+' : ''}${tc}</b><span>true</span></div>
    <div class="stat" data-gloss="decks"><b>${dk.toFixed(1)}</b><span>decks left</span></div>
    <div class="stat" data-gloss="spread"><b>${fmtMoney(betSpread(tc, table.rules.minBet))}</b><span>bet advice</span></div>`;
  box.querySelectorAll('.stat[data-gloss]').forEach(s =>
    s.addEventListener('click', () => openGlossary(s.dataset.gloss)));
}

function askCountCheck(question, answer, then) {
  const input = el('input', { type: 'number', step: '1', placeholder: 'running count', 'aria-label': 'Running count' });
  const verdict = el('div', { class: 'verdict', 'aria-live': 'polite' });
  const btn = el('button', { class: 'btn primary', type: 'submit' }, 'Check');
  let checked = false;
  const form = el('form', {}, el('div', { style: 'font-weight:700; font-size:1.1em' }, question),
    input, verdict, el('div', { style: 'margin-top:10px' }, btn));
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (checked) { hideModal(); if (then) then(); return; }
    const v = parseInt(input.value, 10);
    if (Number.isNaN(v)) return;
    checked = true;
    const good = v === answer;
    verdict.textContent = good ? `✓ Yes, ${signed(answer)}.` : `✗ It was ${signed(answer)}. You were ${Math.abs(v - answer)} off.`;
    verdict.className = 'verdict ' + (good ? 'ok' : 'no');
    state.stats.play.countGrades.push({ when: Date.now(), actual: answer, guess: v });
    state.stats.play.countGrades = state.stats.play.countGrades.slice(-200);
    save(state);
    input.disabled = true;
    btn.textContent = then ? 'Deal' : 'Continue';
    btn.focus();
  });
  showModal(form);
  input.focus();
}
