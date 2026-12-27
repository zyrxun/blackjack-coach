// drill.js — count training: cards flash by, you keep the running (and true) count
import { Shoe } from '../engine/shoe.js';
import { HILO_TAGS } from '../engine/count.js';
import { cardNode, el, showModal, hideModal, trayNode, signed } from './cards.js';
import { save } from './store.js';

let state = null;
let session = null;
const $ = id => document.getElementById(id);

export const DECK_GOAL = 30; // seconds per deck: a common casino-ready target

export function initDrill(stateRef) {
  state = stateRef;
  $('drill-start').addEventListener('click', startDrill);
  $('drill-next').addEventListener('click', dealNext);
  $('drill-quit').addEventListener('click', () => endDrill(false));
  document.addEventListener('keydown', e => {
    if (e.code !== 'Space' || !session || session.asking || session.pace !== 'manual') return;
    if ($('screen-drill').classList.contains('hidden')) return;
    e.preventDefault();
    dealNext();
  });
  enterDrill();
}

export function enterDrill() {
  const best = bestDeck();
  $('drill-best').textContent = best
    ? `Your best clean deck: ${best} seconds. ${best <= DECK_GOAL ? 'That is casino speed.' : `Aim for ${DECK_GOAL}.`}`
    : `Goal: count down one deck in under ${DECK_GOAL} seconds with no mistakes.`;
}

// fastest error-free run of a deck or more, scaled to one deck
function bestDeck() {
  const times = state.stats.drills.filter(d => d.kind === 'count' && d.correct === d.checks && d.cards >= 45)
    .map(d => Math.round(d.seconds * 52 / d.cards));
  return times.length ? Math.min(...times) : null;
}

function startDrill() {
  const size = parseInt($('drill-cards').value, 10);
  const mode = $('drill-mode').value;
  // running count: one shuffled pack with 3 cards kept back, so the last count
  // is never automatically zero. True count: a real 6-deck shoe.
  const shoe = new Shoe(mode === 'true' ? 6 : Math.max(1, size / 52), 0.95);
  session = {
    mode, shoe, size: mode === 'true' ? size : size - 3,
    group: parseInt($('drill-group').value, 10),
    checks: $('drill-checks').value, hints: $('drill-hints').checked, pace: $('drill-pace').value,
    i: 0, rc: 0, right: 0, asked: 0, streak: 0, bestStreak: 0, asking: false,
    nextCheck: 0, counting: 0, since: Date.now(), timer: null,
  };
  if (mode === 'true') for (let k = Math.floor(Math.random() * 100); k > 0; k--) session.rc += HILO_TAGS[session.shoe.deal().rank]; // sit down part-way in
  planCheck();
  ['drill-config', 'drill-summary', 'drill-tag'].forEach(id => $(id).classList.add('hidden'));
  $('drill-run').classList.remove('hidden');
  $('drill-next').classList.toggle('hidden', session.pace !== 'manual');
  $('drill-card-slot').replaceChildren();
  $('drill-note').textContent = mode === 'true' ? `The running count is ${signed(session.rc)} as you sit down. Carry on from there.` : '';
  renderProgress();
  dealNext();
  resume();
}

function planCheck() {
  session.nextCheck = session.checks === 'end' ? session.size : session.i + 8 + Math.floor(Math.random() * 7);
}
function resume() {
  session.since = Date.now();
  if (session.pace !== 'manual' && !session.timer) session.timer = setInterval(dealNext, parseInt(session.pace, 10) * (session.group > 1 ? 1.4 : 1));
}
function pause() {
  clearInterval(session.timer);
  session.timer = null;
  session.counting += Date.now() - session.since;
}

function dealNext() {
  if (!session || session.asking) return;
  if (session.i >= session.size) { askCount(true); return; }
  if (session.i >= session.nextCheck) { askCount(false); return; }
  const cards = [];
  while (cards.length < session.group && session.i < session.size) {
    const c = session.shoe.deal();
    session.rc += HILO_TAGS[c.rank];
    session.i++;
    cards.push(c);
  }
  $('drill-card-slot').replaceChildren(...cards.map(c => cardNode(c, { showTag: session.hints })));
  if (session.hints) {
    const sum = cards.reduce((n, c) => n + HILO_TAGS[c.rank], 0);
    $('drill-tag').textContent = cards.length > 1 ? `These ${cards.length} make ${signed(sum)}` : `${cards[0].rank} is ${signed(sum)}`;
    $('drill-tag').classList.remove('hidden');
  }
  renderProgress();
}

function renderProgress() {
  $('drill-progress-bar').style.width = (100 * session.i / session.size) + '%';
}

function askCount(final) {
  const s = session;
  s.asking = true;
  pause();
  $('drill-card-slot').replaceChildren(); // nothing left to recount
  const decks = Math.max(0.5, Math.round(s.shoe.cardsRemaining / 26) / 2);
  const rcBox = el('input', { type: 'number', step: '1', placeholder: 'running', 'aria-label': 'Running count' });
  const tcBox = s.mode === 'true' ? el('input', { type: 'number', step: '1', placeholder: 'true', 'aria-label': 'True count' }) : null;
  const verdict = el('div', { class: 'verdict', 'aria-live': 'polite' });
  const btn = el('button', { class: 'btn primary', type: 'submit' }, 'Check');
  let checked = false;
  const form = el('form', {},
    el('div', { style: 'font-weight:700' }, final ? 'Last one. What is the count?' : 'What is the count?'),
    tcBox ? trayNode(decks) : null, rcBox, tcBox, verdict, el('div', { style: 'margin-top:8px' }, btn));
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (checked) {
      hideModal();
      s.asking = false;
      if (final) { endDrill(true); return; }
      planCheck();
      resume();
      dealNext();
      return;
    }
    const rc = parseInt(rcBox.value, 10);
    if (Number.isNaN(rc)) { rcBox.focus(); return; }
    if (tcBox && Number.isNaN(parseInt(tcBox.value, 10))) { tcBox.focus(); return; }
    checked = true;
    const tc = Math.floor(s.rc / decks);
    const okRc = rc === s.rc, okTc = !tcBox || parseInt(tcBox.value, 10) === tc;
    const ok = okRc && okTc;
    s.asked++;
    if (ok) { s.right++; s.streak++; s.bestStreak = Math.max(s.bestStreak, s.streak); } else s.streak = 0;
    const lines = [okRc ? `✓ Running count ${signed(s.rc)}` : `✗ Running count was ${signed(s.rc)}, you said ${signed(rc)}`];
    if (tcBox) lines.push(okTc ? `✓ True count ${signed(tc)}` : `✗ True count was ${signed(tc)}: about ${decks} decks left`);
    if (final && s.mode !== 'true') lines.push(`The 3 cards kept back add up to ${signed(-s.rc)}, which brings the pack to 0`);
    if (!okRc && !final) lines.push(`Carry on from ${signed(s.rc)}`);
    verdict.replaceChildren(...lines.map(l => el('div', {}, l)));
    verdict.className = 'verdict ' + (ok ? 'ok' : 'no');
    rcBox.disabled = true;
    if (tcBox) tcBox.disabled = true;
    btn.textContent = final ? 'See results' : 'Continue';
    btn.focus();
  });
  showModal(form);
  rcBox.focus();
}

function endDrill(finished) {
  if (!session) return;
  const s = session;
  if (!s.asking) pause();
  clearInterval(s.timer);
  session = null;
  hideModal();
  $('drill-run').classList.add('hidden');
  $('drill-card-slot').replaceChildren();
  if (!finished) { $('drill-config').classList.remove('hidden'); enterDrill(); return; }
  const before = bestDeck();
  const seconds = Math.max(1, Math.round(s.counting / 1000));
  const perDeck = Math.round(seconds * 52 / s.i);
  const clean = s.right === s.asked;
  state.stats.drills.unshift({
    when: Date.now(), mode: s.mode === 'true' ? 'True count' : 'Running count', kind: 'count',
    cards: s.i, checks: s.asked, correct: s.right, bestStreak: s.bestStreak, seconds,
  });
  state.stats.drills = state.stats.drills.slice(0, 100);
  save(state);
  const record = clean && s.i >= 45 && (before === null || perDeck < before);
  const advice = !clean ? 'Slow down until it is perfect. Speed comes from accuracy, not the other way round.'
    : s.group === 1 ? 'Clean. Now try two cards at a time and cancel the high-low pairs.'
      : perDeck > DECK_GOAL ? `Clean. Keep at it until a deck takes ${DECK_GOAL} seconds.`
        : s.mode === 'true' ? 'Clean and fast. Try it at the table with the count hidden.' : 'Clean and fast. Try the true count next.';
  $('drill-summary').replaceChildren(
    el('div', { class: 'panel-title' }, record ? '🏮 New best' : 'Drill finished'),
    el('div', { class: 'stats-tables' },
      el('div', {},
        el('div', { class: `big-stat ${clean ? 'good' : ''}` }, `${s.right} of ${s.asked}`),
        el('div', {}, 'counts right')),
      el('table', { class: 'stats' },
        el('tr', {}, el('td', {}, 'Cards counted'), el('td', {}, String(s.i))),
        el('tr', {}, el('td', {}, 'Time counting'), el('td', {}, `${seconds} s`)),
        el('tr', {}, el('td', {}, 'Speed per deck'), el('td', {}, `${perDeck} s (goal ${DECK_GOAL} s)`)))),
    el('p', {}, advice),
    el('div', { style: 'margin-top:12px; display:flex; gap:10px; flex-wrap:wrap' },
      el('button', { class: 'btn primary', onclick: startDrill }, 'Go again'),
      el('button', { class: 'btn', onclick: () => { $('drill-summary').classList.add('hidden'); $('drill-config').classList.remove('hidden'); enterDrill(); } }, 'Change setup')));
  $('drill-summary').classList.remove('hidden');
}

export function drillIsActive() {
  return !!session;
}
