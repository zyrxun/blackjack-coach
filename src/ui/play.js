// play.js — game mode: persistent player bankrolls, live HUD, EV feedback
import { Table } from '../engine/blackjack.js';
import { handValue } from '../engine/hand.js';
import { withDeviations, basicStrategy, insuranceDeviation, betSpread, ACTION_NAMES } from '../engine/strategy.js';
import { evaluatePlays, rankOdds } from '../engine/ev.js';
import { cardNode, el, showModal, hideModal, fmtMoney, flipUp, signed } from './cards.js';
import { whyText, deviationText } from './explain.js';
import { save } from './store.js';
import { sfx, setSoundEnabled } from './sound.js';
import { openGlossary } from './glossary.js';
import { mountDealer, dealerReact, dealerDeals, reactionFor } from './dealer.js';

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
let lastKeys = new Set();
let bannerTimer = null;
let roundSeq = 0;
let settleFxSeq = -1;
let holeKeys = new Set();   // dealer cards currently (or last seen) face down
let lastBankroll = null;    // for the HUD bankroll bump
let hintShown = false;      // coach answer revealed for the current decision
let roundsSinceCheck = 0;

const SEATS = [{ name: 'Kohaku', art: 'JD' }, { name: 'Yoru', art: 'QS' }];

// ---------- lifecycle ----------
export function initPlay(stateRef, goto) {
  state = stateRef;
  gotoFn = goto;
  setSoundEnabled(state.settings.sound);
  const $ = id => document.getElementById(id);
  mountDealer($('play-dealer-art'), $('play-dealer-bubble'));

  document.querySelectorAll('#play-bet-controls [data-chip]').forEach(b =>
    b.addEventListener('click', () => {
      if (table?.round && table.round.phase !== 'settle') return;
      pendingBet = Math.min(pendingBet + parseInt(b.dataset.chip, 10), table ? table.bankroll : 0);
      sfx('chip');
      renderAll();
    }));
  $('play-bet-clear').addEventListener('click', () => { pendingBet = table ? table.rules.minBet : 5; renderAll(); });
  $('play-deal').addEventListener('click', dealRound);
  $('play-next').addEventListener('click', nextRound);
  $('play-menu').addEventListener('click', () => gotoFn('runs'));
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
      if (e.target.matches?.('button:focus-visible')) return; // let the focused button act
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
  table = new Table({ ...GAME_RULES, others: state.settings.others });
  table.bankroll = run.bankroll;
  pendingBet = GAME_RULES.minBet;
  countVisible = state.settings.showCount;
  lastKeys = new Set();
  roundSeq++;
  gotoFn('play');
  renderAll();
  dealerReact('bet', { delay: 500 });
}

// ---------- round flow ----------
// clear the finished hand off the felt, ready for the next bet
function nextRound() {
  if (table?.round?.phase !== 'settle') return;
  if (table.bankroll < table.rules.minBet) return; // the bust summary is on its way
  table.round = null;
  hideBanner();
  renderAll();
  dealerReact('bet');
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
  table.startRound(bet);
  roundSeq++;
  holeKeys.clear();
  run.bankroll = table.bankroll;
  save(state);
  sfx('chip');
  setTimeout(() => sfx('card'), 120);
  hideBanner();
  setMessage('');
  dealerReact(table.round.phase === 'insurance' ? 'ask' : 'deal');
  if (betNote && state.settings.feedback) renderBanner('bad', '💰', betNote, '');
  if (grade !== null && state.settings.shuffleQuiz) askCountCheck('Shuffle! What was the running count?', grade);
  renderAll();
}

// ---------- animation helpers ----------
// deal cards face-down, then flip them face-up on landing (dealer-style)
function scheduleFlip(node, delay = 320) {
  setTimeout(() => {
    if (!node.isConnected) return;
    node.classList.add('flipping');
    flipUp(node);
    setTimeout(() => node.classList.remove('flipping'), 600);
  }, delay);
}

// gold coin burst over a winning hand
function coinBurst(host, n = 12) {
  const colors = ['#f1c40f', '#e67e22', '#f39c12', '#d4af37', '#2ecc71'];
  for (let i = 0; i < n; i++) {
    const p = el('span', { class: 'fx-coin' });
    const ang = -Math.random() * Math.PI;           // upward semicircle
    const dist = 60 + Math.random() * 80;
    p.style.setProperty('--dx', `${Math.round(Math.cos(ang) * dist)}px`);
    p.style.setProperty('--dy', `${Math.round(Math.sin(ang) * dist - 30)}px`);
    p.style.setProperty('--rot', `${Math.round(Math.random() * 720 - 360)}deg`);
    p.style.animationDelay = `${(Math.random() * 0.15).toFixed(2)}s`;
    p.style.background = colors[i % colors.length];
    host.append(p);
    setTimeout(() => p.remove(), 1300);
  }
}

// bets are half the skill: check the size against the count (never blame a short bankroll)
function gradeBet(bet, tc) {
  const want = Math.min(betSpread(tc, table.rules.minBet), table.bankroll);
  const low = tc >= 2 && bet < want / 2;
  const high = tc <= 1 && bet > table.rules.minBet * 2;
  run.bets = (run.bets || 0) + 1;
  if (!low && !high) { run.betsRight = (run.betsRight || 0) + 1; return null; }
  return low ? `Bet too small. At true count ${signed(tc)} you have the edge: the ramp says ${fmtMoney(want)}.`
    : `Bet too big. At true count ${signed(tc)} there is little or no edge to bet on: the ramp says ${fmtMoney(want)}.`;
}

function snapshot() {
  const r = table.round;
  const h = r.hands[r.active];
  return {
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
  table.playerAction(action);
  hintShown = false;
  sfx(action === 'H' || action === 'D' ? 'card' : 'flip');
  run.bankroll = table.bankroll;
  if (state.settings.feedback) gradeDecision(pre, action);
  save(state);
  renderAll();
}

function resolveInsurance(take) {
  if (table?.round?.phase !== 'insurance') return;
  const tc = table.trueCount;
  const bet = table.round.bet;
  hintShown = false;
  table.resolveInsurance(take);
  run.bankroll = table.bankroll;
  if (state.settings.feedback) gradeInsurance(tc, take, bet);
  save(state);
  renderAll();
}

// ---------- decision grading ----------
function gradeDecision(pre, action) {
  const opts = {
    canDouble: pre.allowed.includes('D'),
    canSplit: pre.allowed.includes('P'),
    canSurrender: pre.allowed.includes('R'),
  };
  const rec = withDeviations(pre.cards, pre.up, pre.tc, opts);
  let expected = rec.action;
  if (!pre.allowed.includes(expected)) expected = basicStrategy(pre.cards, pre.up, opts);
  const correct = action === expected;

  // half a point up, because the true count was rounded down
  const evs = evaluatePlays({ cards: pre.cards, dealerUp: pre.up, trueCount: pre.tc + 0.5, h17: pre.rules.hitSoft17, actions: pre.allowed });
  const cost = correct ? 0 : Math.max(0, evs[expected] - evs[action]) * pre.bet;

  run.decisions++;
  if (correct) {
    run.correct++;
    run.streak++;
    run.bestStreak = Math.max(run.bestStreak, run.streak);
    run.points += 10 + run.streak * 2;
    if (run.streak >= 3) sfx('streak'); else sfx('correct');
  } else {
    run.streak = 0;
    run.evLostUsd += cost;
    sfx('wrong');
  }
  const basic = basicStrategy(pre.cards, pre.up, opts);
  const why = rec.deviation ? deviationText(rec.deviation, expected, basic, pre.tc) : whyText({ cards: pre.cards, dealerUp: pre.up }, expected);
  showBanner({ correct, deviation: rec.deviation, action, expected, evs, cost, why });
}

function gradeInsurance(tc, take, bet) {
  const ev = 3 * rankOdds(tc + 0.5)[10] - 1; // per $1 of insurance, judged on what the count can tell you
  const right = insuranceDeviation(tc);
  const correct = take === right;
  const cost = correct ? 0 : Math.abs(ev) * (bet / 2);
  run.decisions++;
  if (correct) {
    run.correct++;
    run.streak++;
    run.bestStreak = Math.max(run.bestStreak, run.streak);
    run.points += 10 + run.streak * 2;
    sfx('correct');
  } else {
    run.streak = 0;
    run.evLostUsd += cost;
    sfx('wrong');
  }
  const why = right ? `True count is ${signed(tc)}. At +3 or more there are enough tens left, so take it.`
    : `True count is ${signed(tc)}. Below +3 there are not enough tens left, so say no.`;
  showBannerRaw(correct, take ? 'Insurance taken' : 'Insurance declined', why, cost);
}

function showBanner({ correct, deviation, action, expected, evs, cost, why }) {
  const icon = correct ? (deviation ? '⭐' : '✓') : '✗';
  const main = correct ? `<b>${ACTION_NAMES[action]}</b> is right. ${deviation ? why : ''}`
    : `<b>${ACTION_NAMES[expected]}</b>, not ${ACTION_NAMES[action].toLowerCase()}. ${why}`;
  const evStr = Object.entries(evs).sort((x, y) => y[1] - x[1])
    .map(([a, v]) => `${ACTION_NAMES[a]} ${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`)
    .join(' · ');
  const costStr = cost > 0.005 ? `<span class="fb-cost">cost about ${fmtMoney(Math.round(cost * 100) / 100)}</span>` : '';
  renderBanner(correct ? 'ok' : 'bad', icon, main, `<span title="Average result per unit bet">${evStr}</span>${costStr ? '<br>' + costStr : ''}`);
  if (deviation) document.getElementById('play-feedback').classList.add('dev');
}

function showBannerRaw(correct, title, why, cost) {
  const costStr = cost > 0.005 ? `<span class="fb-cost">cost about ${fmtMoney(Math.round(cost * 100) / 100)}</span>` : '';
  renderBanner(correct ? 'ok' : 'bad', correct ? '✓' : '✗', `<b>${title}</b> — ${why}`, costStr);
}

function renderBanner(cls, icon, mainHtml, evHtml) {
  const b = document.getElementById('play-feedback');
  b.className = `fb-banner ${cls}`;
  b.innerHTML = `<span class="fb-icon">${icon}</span><span class="fb-main">${mainHtml}</span><span class="fb-ev">${evHtml || ''}</span>`;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(hideBanner, cls === 'bad' ? 12000 : 6000);
}

function hideBanner() {
  const b = document.getElementById('play-feedback');
  b.classList.add('hidden');
  b.classList.remove('ok', 'bad', 'dev');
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
  document.querySelector('.dealer-area').classList.toggle('solo', !state.settings.dealer); // solo = cards only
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
    <button class="hud-btn ${state.settings.feedback ? '' : 'off'}" id="hud-feedback" title="Instant feedback" aria-label="Instant feedback" aria-pressed="${state.settings.feedback}">🎯</button>
    <button class="hud-btn ${state.settings.others ? '' : 'off'}" id="hud-others" title="Other players at the table" aria-label="Other players at the table: ${state.settings.others}">👥${state.settings.others || ''}</button>
    <button class="hud-btn ${state.settings.sound ? '' : 'off'}" id="hud-sound" title="Sound" aria-label="Sound" aria-pressed="${state.settings.sound}">🔊</button>
    <button class="hud-btn ${state.settings.dealer ? '' : 'off'}" id="hud-dealer" title="Show the dealer" aria-label="Show the dealer" aria-pressed="${state.settings.dealer}">🎴</button>
    <button class="hud-btn" id="hud-glossary" title="What do these words mean?" aria-label="What do these words mean?">📖</button>
    <button class="hud-btn" id="hud-cash" title="Cash out and end the run" aria-label="Cash out and end the run">💵</button>
    </div>`;
  hud.querySelector('.hud-stats').scrollLeft = scrolled;
  if (focusId) document.getElementById(focusId)?.focus();
  document.getElementById('hud-feedback').addEventListener('click', () => {
    state.settings.feedback = !state.settings.feedback;
    save(state);
    renderHud();
  });
  document.getElementById('hud-others').addEventListener('click', () => {
    state.settings.others = (state.settings.others + 1) % (SEATS.length + 1);
    table.rules.others = state.settings.others;
    save(state);
    renderHud();
    renderBanner('', '👥', state.settings.others
      ? `${SEATS.slice(0, state.settings.others).map(s => s.name).join(' and ')} will join from the next round. Count their cards too.`
      : 'You will be alone at the table from the next round.', '');
  });
  document.getElementById('hud-dealer').addEventListener('click', () => {
    state.settings.dealer = !state.settings.dealer;
    save(state);
    renderHud();
  });
  document.getElementById('hud-glossary').addEventListener('click', () => openGlossary());
  document.getElementById('hud-sound').addEventListener('click', () => {
    state.settings.sound = !state.settings.sound;
    setSoundEnabled(state.settings.sound);
    save(state);
    renderHud();
  });
  document.getElementById('hud-cash').addEventListener('click', () => {
    if (run.rounds === 0) { gotoFn('runs'); return; }
    confirmCashOut();
  });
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

function renderAll() {
  const $ = id => document.getElementById(id);
  if (!table || !run) return;
  const r = table.round;

  $('hdr-bankroll').textContent = fmtMoney(table.bankroll);
  $('hdr-bankroll').classList.remove('hidden');
  renderHud();

  // dealer
  const dealerRow = $('play-dealer-cards');
  dealerRow.replaceChildren();
  const newKeys = new Set();
  if (r) {
    r.dealer.forEach((d, di) => {
      const key = `d${di}-${d.card.rank}${d.card.suit}`;
      newKeys.add(key);
      const isNew = d.faceUp && !lastKeys.has(key);
      const wasHidden = d.faceUp && holeKeys.has(key);
      const node = cardNode(d.card, { faceDown: !d.faceUp || isNew || wasHidden });
      if (d.faceUp) holeKeys.delete(key); else holeKeys.add(key);
      if (isNew) {
        node.classList.add('dealt');
        scheduleFlip(node);
      } else if (wasHidden) {
        scheduleFlip(node, 80);
      }
      dealerRow.append(node);
    });
  }
  const badge = $('play-dealer-total');
  if (r && r.dealer.length) {
    const visible = r.dealer.filter(d => d.faceUp).map(d => d.card);
    if (visible.length) {
      const { total, soft } = handValue(visible);
      const holeHidden = r.dealer.some(d => !d.faceUp);
      badge.textContent = (soft && total !== 21 ? `soft ${total}` : String(total)) + (holeHidden ? ' + ?' : '');
      badge.classList.remove('hidden');
    } else badge.classList.add('hidden');
  } else badge.classList.add('hidden');

  // the other seats
  $('play-others').replaceChildren(...(r ? r.others.map((o, i) => el('div', { class: 'seat' },
    el('div', { class: 'seat-cards' }, ...o.cards.map(c => cardNode(c, { small: true }))),
    el('div', { class: 'seat-name' }, `${SEATS[i].name} ${handValue(o.cards).total}${o.result ? ` · ${o.result}` : ''}`))) : []));

  // player hands
  const handsRow = $('play-hands');
  handsRow.replaceChildren();
  if (r) {
    r.hands.forEach((h, i) => {
      const cardsBox = el('div', { class: 'cards-row' });
      h.cards.forEach((c, ci) => {
        const key = `p${i}-${ci}-${c.rank}${c.suit}`;
        newKeys.add(key);
        const isNew = !lastKeys.has(key);
        const node = cardNode(c, { faceDown: isNew });
        if (isNew) {
          node.classList.add('dealt');
          scheduleFlip(node);
        }
        cardsBox.append(node);
      });
      const { total, soft } = handValue(h.cards);
      const meta = el('div', { class: 'hand-meta' },
        el('span', { class: 'hand-total' }, (soft && total !== 21 ? 'soft ' : '') + total),
        el('span', { class: 'hand-bet' }, fmtMoney(h.bet)),
        h.result && r.results ? el('span', {
          class: `hand-result ${r.results[i].net > 0 ? 'win' : r.results[i].net < 0 ? 'lose' : 'push'}`,
        }, h.result.toUpperCase()) : '');
      const handEl = el('div', {
        class: `player-hand ${i === r.active && r.phase === 'player' ? 'active' : ''}`,
      }, cardsBox, meta);
      if (r.phase === 'settle' && r.results && settleFxSeq !== roundSeq) {
        const net = r.results[i].net;
        if (net > 0) {
          handEl.classList.add('result-win');
          coinBurst(handEl, r.results[i].outcome === 'bj' ? 22 : 12);
        } else if (net < 0) handEl.classList.add('result-lose');
      }
      const coins = Math.max(1, Math.min(6, Math.round(h.bet / (table.rules.minBet * 2) || 1)));
      const stack = el('div', { class: 'chip-stack' });
      for (let c = 0; c < coins; c++) {
        const coin = el('div', { class: `chip-coin${c === coins - 1 ? '' : ' no-anim'}` });
        coin.style.background = ['#c0392b', '#2e86c1', '#212f3d', '#7d3c98', '#b89420', '#1e8449'][c % 6];
        stack.append(coin);
      }
      handEl.append(stack);
      handsRow.append(handEl);
    });
  }
  const dealt = [...newKeys].filter(k => !lastKeys.has(k)).length;
  if (dealt) dealerDeals(dealt);
  lastKeys = newKeys;

  // phase controls
  const betting = !r || r.phase === 'settle';
  $('play-bet-controls').classList.toggle('hidden', !betting);
  $('play-actions').classList.toggle('hidden', betting);
  $('play-next').style.display = (r && r.phase === 'settle') ? '' : 'none';
  $('play-bet-amount').textContent = fmtMoney(pendingBet);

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

  // settle effects + bookkeeping
  if (r && r.phase === 'settle' && r.results) {
    const anyBj = r.results.some(x => x.outcome === 'bj');
    const totalNet = r.results.reduce((s, x) => s + x.net, 0) + r.insuranceNet;
    setMessage(anyBj
      ? `<span class="bj-banner">BLACKJACK!</span> <span class="${totalNet > 0 ? 'win' : 'push'}">${totalNet >= 0 ? '+' : ''}${fmtMoney(totalNet)}</span>`
      : outcomeText(r.results, r.insuranceNet));
    if (settleFxSeq !== roundSeq) {
      settleFxSeq = roundSeq;
      sfx(anyBj ? 'bj' : totalNet > 0 ? 'win' : totalNet < 0 ? 'lose' : 'push');
      const dv = handValue(r.dealer.map(d => d.card));
      const badgeEl = $('play-dealer-total');
      dealerReact(reactionFor({ net: totalNet, playerBlackjack: anyBj, dealerBust: dv.total > 21 }), { delay: 450 });
      if (dv.total > 21 && badgeEl) {
        badgeEl.classList.add('bust-flash');
        setTimeout(() => badgeEl.classList.remove('bust-flash'), 1100);
      }
      run.rounds++;
      run.hands += r.results.length;
      run.wagered += r.bet;
      run.net += totalNet;
      run.bankroll = table.bankroll;
      run.history = run.history || [{ r: 0, b: run.start }];
      run.history.push({ r: run.rounds, b: run.bankroll });
      if (run.history.length > 500) run.history.shift();
      save(state);
      renderHud();
      if (run.bankroll < table.rules.minBet) { setTimeout(() => endRun('bust'), 900); }
    }
  } else if (r && r.phase === 'player') {
    setMessage(''); // drop the insurance question once it is answered
  } else if (!r) {
    setMessage(`Bet ${fmtMoney(pendingBet)} and deal`);
  }

  renderCoach();
  renderCount();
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
  if (!h) return;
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
    box.innerHTML = '<div class="count-hidden">The count is hidden. Keep it in your head, and I will check it now and then.</div>';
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
