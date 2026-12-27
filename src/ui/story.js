// story.js — Story Mode: a crew of card counters trains you to beat the Moon Table.
// Scene -> what to know -> challenge -> stars -> next stage unlocks.
import {
  STAGES, CHAPTERS, CAST, PROLOGUE, PLAY_GATE, starsFor, makeCountSequence, choiceSet, dealScenario,
  trueCountAnswer, makeTrueCount, betAnswer, makeBet, UNIT_CHOICES, makeTray, makeInsurance,
  makeDeviation, makeShoeRounds, expectedPlay,
} from '../engine/curriculum.js';
import { scenarioKey, ACTION_NAMES } from '../engine/strategy.js';
import { isDue, byWeakness, grade, scenarioForKey } from '../engine/spaced.js';
import { handValue, isPair } from '../engine/hand.js';
import { tagFor } from '../engine/count.js';
import { cardNode, el, flipUp, speech, trayNode, signed } from './cards.js';
import { save } from './store.js';
import { whyText, deviationText, handLabel, prettyKey } from './explain.js';

let state = null;
let session = null;
const $ = id => document.getElementById(id);
const fill = (id, ...kids) => $(id).replaceChildren(...kids.filter(Boolean));

export function initStory(stateRef) {
  state = stateRef;
  $('story-quit').addEventListener('click', endRun);
  $('story-tips-toggle').addEventListener('click', () => { tipsOpen = !tipsOpen; renderTips(); });
  $('story-next').addEventListener('click', () => advance());
  document.querySelectorAll('#story-actions [data-action]').forEach(b =>
    b.addEventListener('click', () => answer(b.dataset.action)));
  $('story-quiz').addEventListener('click', e => {
    const b = e.target.closest('[data-choice]');
    if (b) answer(Number(b.dataset.choice));
  });
  document.addEventListener('keydown', onKey);
}

export function storyIsActive() {
  return !!(session && session.running);
}

// debug hook (used by automated verification)
window.__storyDbg = () => session && {
  stage: session.stage.id, idx: session.idx, target: session.target, awaiting: session.awaiting,
  type: session.step?.type, expected: session.step?.expected, options: session.step?.options,
};

export function storyComplete() {
  return STAGES.every(s => starsSaved(s.id) >= 1);
}
export function chartPassed() {
  return starsSaved(PLAY_GATE) >= 1;
}

function onKey(e) {
  if (!storyIsActive() || $('screen-story').classList.contains('hidden')) return;
  if (!session.awaiting) {
    if ((e.key === 'Enter' || e.key === ' ') && session.answered) { e.preventDefault(); advance(); }
    return;
  }
  if (session.step.type === 'hand') {
    const act = { h: 'H', s: 'S', d: 'D', p: 'P', r: 'R' }[e.key.toLowerCase()];
    if (act) { e.preventDefault(); answer(act); }
  } else {
    const v = session.step.options[Number(e.key) - 1];
    if (v !== undefined) { e.preventDefault(); answer(v); }
  }
}

// ---- cumulative "what you've learned" drawer -------------------------------
let tipsOpen = typeof window !== 'undefined' && window.matchMedia('(min-width: 1100px)').matches;

function renderTips() {
  const through = Math.min(unlockedThrough(), STAGES.length - 1);
  const known = STAGES.filter((s, i) => i <= through || starsSaved(s.id));
  $('story-tips-toggle').textContent = tipsOpen ? '✕ hide tips' : `📘 Tips · ${known.length}`;
  $('story-tips').classList.toggle('hidden', !tipsOpen);
  if (!tipsOpen) return;
  $('story-tips').replaceChildren(
    el('div', { class: 'panel-title' }, 'What you’ve learned'),
    ...known.map(st => el('div', { class: `learned-stage${st === STAGES[through] ? ' current' : ''}` },
      el('div', { class: 'learned-title' }, `${st.icon} ${st.title}`,
        el('span', { class: 'stars' }, starsSaved(st.id) ? starText(starsSaved(st.id)) : '')),
      el('ul', {}, ...st.teach.map(t => el('li', {}, t))))),
  );
}

// ---- path view --------------------------------------------------------------
export function enterStory() {
  hideRun();
  $('story-stage').classList.add('hidden');
  $('story-summary').classList.add('hidden');
  renderPath();
  renderTips();
}

const starText = n => '★'.repeat(n) + '☆'.repeat(3 - n);

function starsSaved(id) {
  return (state.stats.story && state.stats.story[id]) || 0;
}

function unlockedThrough() {
  let i = 0;
  while (i < STAGES.length && starsSaved(STAGES[i].id) >= 1) i++;
  return i; // STAGES[i] is the next stage to pass
}

function isOpen(i) {
  return i === 0 || starsSaved(STAGES[i].id) > 0 || starsSaved(STAGES[i - 1].id) > 0;
}

export function storyProgress() {
  return { done: STAGES.filter(s => starsSaved(s.id)).length, total: STAGES.length };
}

function renderPath() {
  const { done, total } = storyProgress();
  const next = STAGES[unlockedThrough()];
  const totalStars = STAGES.reduce((n, s) => n + starsSaved(s.id), 0);
  $('story-list').classList.remove('hidden');
  fill('story-list',
    el('div', { class: 'menu-wrap page-head' },
      el('h1', {}, 'Story Mode'),
      el('p', { class: 'tagline' }, done >= total
        ? `You beat the Moon Table. ${totalStars} of ${total * 3} stars.`
        : `Train with the crew, then beat the Moon Table. ${done} of ${total} stages · ${totalStars} of ${total * 3} stars.`)),
    done === 0
      ? el('div', { class: 'panel scene' }, ...PROLOGUE.map(([who, line]) => speech(CAST[who], line)),
          el('button', { class: 'btn primary', onclick: () => openStage(STAGES[0]) }, 'Start training'))
      : next ? el('div', { class: 'story-resume' },
          el('button', { class: 'btn primary', onclick: () => openStage(next) }, `Continue: ${next.title}`)) : null,
    ...CHAPTERS.map((ch, n) => {
      const host = CAST[ch.host];
      return el('section', { class: 'chapter' },
        el('div', { class: 'chapter-head' },
          el('img', { class: 'portrait', src: `src/assets/anime/${host.art}.svg`, alt: '' }),
          el('div', {},
            el('h2', {}, `${n + 1}. ${ch.title}`),
            el('p', {}, `${host.name} ${host.role}. ${ch.blurb}`))),
        el('div', { class: 'story-path' }, ...STAGES.map((st, i) => {
          if (st.chapter !== ch.id) return null;
          const open = isOpen(i), stars = starsSaved(st.id);
          return el('button', { class: `stage-card${open ? '' : ' locked'}`, disabled: !open, onclick: () => openStage(st) },
            el('span', { class: 'stage-icon' }, open ? st.icon : '🔒'),
            el('span', { class: 'stage-name' }, `${i + 1}. ${st.title}`),
            el('span', { class: 'stage-blurb' }, st.blurb),
            el('span', { class: 'stars' }, open ? starText(stars) : ''));
        })));
    }),
  );
}

function describe(c) {
  switch (c.kind) {
    case 'hands': return `${c.count} hands${c.grade === 'deviations' ? ', each with a true count' : ''}`;
    case 'count': return `${c.seqs} runs of ${c.cardsPer} cards. Give the running count after each`;
    case 'decks': return `${c.count} trays to read`;
    case 'truecount': return `${c.count} divisions`;
    case 'bet': return `${c.count} bets to size`;
    case 'insurance': return `${c.count} insurance offers`;
    default: return `${c.rounds} rounds, four decisions each`;
  }
}

function openStage(st) {
  hideRun();
  $('story-list').classList.add('hidden');
  $('story-summary').classList.add('hidden');
  $('story-stage').replaceChildren(
    el('div', { class: 'panel-title' }, `${st.icon} ${st.title}`),
    ...st.scene.map(([who, line]) => speech(CAST[who], line)),
    el('ul', { class: 'teach-list' }, ...st.teach.map(t => el('li', {}, t))),
    el('p', { class: 'stage-rules' }, `${describe(st.challenge)}. Get 75% right to pass, 85% for two stars, 95% for three.`),
    el('div', { style: 'display:flex;flex-wrap:wrap;gap:10px' },
      el('button', { class: 'btn primary', onclick: () => startChallenge(st) }, 'Start'),
      el('button', { class: 'btn', onclick: enterStory }, 'Back to path')),
  );
  $('story-stage').classList.remove('hidden');
  window.scrollTo(0, 0);
  renderTips();
}

// ---- challenge runner -------------------------------------------------------
// Every question is a step: a hand to play, or a multiple-choice question that
// may start by dealing cards to watch.
function startChallenge(st) {
  const c = st.challenge;
  session = {
    running: true, awaiting: false, answered: false, stage: st, idx: 0,
    target: c.kind === 'count' ? c.seqs : c.kind === 'shoe' ? c.rounds * 4 : c.count,
    correct: 0, missed: [], retry: [], step: null, timers: [], streak: 0, bestStreak: 0,
    rounds: c.kind === 'shoe' ? makeShoeRounds(c.rounds) : null, t0: Date.now(),
  };
  $('story-list').classList.add('hidden');
  $('story-stage').classList.add('hidden');
  $('story-summary').classList.add('hidden');
  $('story-run').classList.remove('hidden');
  if (tipsOpen) { tipsOpen = false; } // no peeking at the answers mid-challenge
  renderTips();
  window.scrollTo(0, 0);
  nextStep();
}

function hideRun() {
  if (session) clearTimers();
  session = null;
  $('story-run').classList.add('hidden');
  ['story-quiz', 'story-dealer', 'story-player'].forEach(id => $(id).replaceChildren());
}

const handStep = (h, extra = {}) => ({ type: 'hand', tc: null, surrender: true, ...h, ...extra });
const ask = (q, options, expected, why, extra = {}) => ({ type: 'choice', q, options, expected, why, label: signed, ...extra });

function tcWhy(rc, decks, tc) {
  const raw = Math.round(100 * rc / decks) / 100;
  return `${signed(rc)} ÷ ${decks} = ${signed(raw)}${Number.isInteger(raw) ? '' : `, rounded down to ${signed(tc)}`}.`;
}
function betWhy(tc, units) {
  return tc === 1 ? 'You are barely ahead at +1. Not enough to raise yet, so bet one unit.'
    : tc < 1 ? 'The house is ahead at 0 or lower, so bet one unit.'
    : `${signed(tc)} calls for ${units} units. The ramp: +2 is 2, +3 is 4, +4 is 8, +5 and up is 12.`;
}
const unitLabel = v => `${v} unit${v === 1 ? '' : 's'}`;
const tagList = cards => {
  const side = want => cards.filter(c => tagFor(c.rank) === want).map(c => c.rank);
  const low = side(1), high = side(-1);
  return `Low: ${low.join(' ') || 'none'} (${signed(low.length)}). High: ${high.join(' ') || 'none'} (${signed(-high.length)})`;
};

function makeStep() {
  const { challenge: c } = session.stage;
  const i = session.idx;
  if (c.kind === 'hands') {
    const back = session.retry.findIndex(r => i - r.at >= 3);
    if (back >= 0) return handStep(session.retry.splice(back, 1)[0].hand, { again: true });
    if (c.grade === 'deviations') return handStep(makeDeviation(c.plays), { graded: 'count' });
    return handStep(genHand(c.filter), { surrender: c.surrender !== false });
  }
  if (c.kind === 'count') {
    const { cards, expected } = makeCountSequence(Math.random, c.cardsPer);
    return ask('What is the running count?', choiceSet(expected), expected, `${tagList(cards)}. Total ${signed(expected)}.`,
      { watch: cards, group: c.group, ms: c.ms, miss: 'Running count' });
  }
  if (c.kind === 'decks') {
    const { left, total } = makeTray();
    let start = left - Math.floor(Math.random() * 4);
    while (start < 0.5) start++;
    while (start + 3 > total) start--;
    const options = [0, 1, 2, 3].map(k => start + k);
    return ask(`A ${total}-deck shoe. About how many decks are left?`, options, left,
      `The stack is about ${total - left} deck${total - left === 1 ? '' : 's'} high, so ${total} − ${total - left} = ${left} left.`,
      { node: () => trayNode(left, total), label: String, miss: 'Decks left' });
  }
  if (c.kind === 'truecount') {
    const item = makeTrueCount(), exp = trueCountAnswer(item);
    return ask(`Running count ${signed(item.rc)}, ${item.decks} deck${item.decks === 1 ? '' : 's'} left. True count?`,
      choiceSet(exp), exp, tcWhy(item.rc, item.decks, exp), { miss: `${signed(item.rc)} with ${item.decks} left` });
  }
  if (c.kind === 'bet') {
    const item = makeBet(Math.random, i), exp = betAnswer(item);
    return ask(`True count ${signed(item.tc)}. How much do you bet?`, UNIT_CHOICES, exp, betWhy(item.tc, exp),
      { label: unitLabel, miss: `Bet at ${signed(item.tc)}` });
  }
  if (c.kind === 'insurance') {
    const q = makeInsurance(Math.random, i);
    return ask(`True count ${signed(q.tc)}. ${handValue(q.cards).total === 21 ? 'Take even money' : 'Take insurance'}?`,
      [1, 0], q.take ? 1 : 0,
      q.take ? `At ${signed(q.tc)}, more than a third of the cards left are tens, so the bet makes money. Your hand has nothing to do with it.`
        : `At ${signed(q.tc)}, fewer than a third of the cards left are tens, so it loses money. Your hand has nothing to do with it.`,
      { label: v => (v ? 'Yes, take it' : 'No'), hand: q, miss: `Insurance at ${signed(q.tc)}` });
  }
  // the Moon Table: count, convert, bet, play
  const r = session.rounds[Math.floor(i / 4)], part = i % 4, round = `Round ${Math.floor(i / 4) + 1}`;
  if (part === 0) {
    return ask('What is the running count now?', choiceSet(r.rc), r.rc, `${tagList(r.seen)}. From ${signed(r.start)} to ${signed(r.rc)}.`,
      { watch: r.seen, group: 2, ms: 1200, banner: `${round} · running count starts at ${signed(r.start)}`, miss: `${round}: running count` });
  }
  if (part === 1) {
    return ask(`Running count ${signed(r.rc)}. Read the tray. True count?`, choiceSet(r.tc), r.tc,
      `About ${r.left} decks left. ${tcWhy(r.rc, r.left, r.tc)}`, { node: () => trayNode(r.left), banner: round, miss: `${round}: true count` });
  }
  if (part === 2) {
    const exp = betAnswer(r);
    return ask(`True count ${signed(r.tc)}. Your bet?`, UNIT_CHOICES, exp, betWhy(r.tc, exp), { label: unitLabel, banner: round, miss: `${round}: bet` });
  }
  return handStep(r.hand, { graded: 'count', banner: `${round} · true count ${signed(r.tc)}` });
}

function genHand(filter) {
  // forgetting curve: on mixed stages, overdue hands resurface a third of the time
  if (filter.kind === 'any' && Math.random() < 0.34) {
    const due = Object.entries(state.stats.strategy).filter(([, v]) => isDue(v)).sort(([, a], [, b]) => byWeakness(a, b));
    const s = due.length && scenarioForKey(due[Math.floor(Math.random() * Math.min(5, due.length))][0]);
    if (s) return s;
  }
  return dealScenario(filter);
}

function nextStep() {
  if (!session) return;
  clearTimers();
  if (session.idx >= session.target) {
    // hands missed near the end get one ungraded second look
    if (!session.retry.length) { finish(); return; }
    session.step = handStep(session.retry.shift().hand, { again: true, practice: true });
  } else session.step = makeStep();
  const s = session.step;
  session.answered = false;
  $('story-verdict').textContent = '';
  $('story-verdict').className = '';
  $('story-why').textContent = '';
  $('story-next').style.display = 'none';
  const isHand = s.type === 'hand';
  const cards = isHand ? s : s.hand;
  $('story-actions').classList.toggle('hidden', !isHand);
  $('story-quiz').classList.toggle('hidden', isHand);
  document.querySelector('#story-run .trainer-stage').querySelectorAll('.area-label, #story-dealer, #story-player')
    .forEach(n => n.classList.toggle('hidden', !cards));
  const banner = s.again ? (s.practice ? 'You missed this one earlier. No score, just practice.' : 'You missed this one earlier. Try again.')
    : s.banner || (s.tc !== null && s.tc !== undefined ? `True count ${signed(s.tc)}` : '');
  $('story-count-banner').textContent = s.again && s.tc !== null ? `${banner} True count ${signed(s.tc)}.` : banner;
  $('story-count-banner').classList.toggle('hidden', !$('story-count-banner').textContent);
  if (cards) showHand(cards);
  if (isHand) prepareHand(s);
  else prepareChoice(s);
  renderProgress();
}

function showHand({ cards, dealerUp }) {
  const nodes = cards.map(c => cardNode(c, { faceDown: true }));
  const dealer = cardNode(dealerUp, { faceDown: true });
  $('story-dealer').replaceChildren(dealer);
  $('story-player').replaceChildren(...nodes);
  [...nodes, dealer].forEach(flipUp);
  $('story-hand-total').textContent = handLabel(cards);
}

function prepareHand(s) {
  const two = s.cards.length === 2;
  const allowed = { H: true, S: true, D: two, P: isPair(s.cards), R: two && s.surrender };
  document.querySelectorAll('#story-actions .btn.action').forEach(b => {
    b.disabled = !allowed[b.dataset.action];
    b.classList.remove('right', 'wrong');
  });
  const r = expectedPlay(s, s.graded === 'count' ? s.tc : null, { surrender: s.surrender });
  s.expected = r.action;
  s.deviation = r.deviation;
  s.basic = expectedPlay(s, null, { surrender: s.surrender }).action;
  session.awaiting = true;
}

function prepareChoice(s) {
  const quiz = $('story-quiz');
  const q = el('div', { class: 'quiz-question' }, s.watch ? 'Watch the cards…' : s.q);
  const stage = el('div', { class: 'cards-row center watch-row' });
  quiz.replaceChildren(...(s.watch ? [stage] : s.node ? [s.node()] : []), q);
  const showOptions = () => {
    q.textContent = s.q;
    quiz.append(el('div', { class: 'quiz-choices' }, ...s.options.map(v =>
      el('button', { class: 'btn action', 'data-choice': v }, s.label(v)))));
    session.awaiting = true;
  };
  if (!s.watch) { showOptions(); return; }
  const groups = [];
  for (let i = 0; i < s.watch.length; i += s.group) groups.push(s.watch.slice(i, i + s.group));
  groups.forEach((g, i) => session.timers.push(setTimeout(() => {
    stage.replaceChildren(...g.map(c => cardNode(c)));
    q.textContent = `${Math.min((i + 1) * s.group, s.watch.length)} of ${s.watch.length} cards`;
  }, 500 + i * s.ms)));
  session.timers.push(setTimeout(() => {
    stage.replaceChildren(...groups[0].map(c => cardNode(c, { faceDown: true }))); // no recounting
    showOptions();
  }, 500 + groups.length * s.ms));
}

// ---- grading ----------------------------------------------------------------
function answer(v) {
  if (!session || !session.awaiting) return;
  const s = session.step;
  const buttons = document.querySelectorAll(s.type === 'hand' ? '#story-actions .btn.action' : '#story-quiz [data-choice]');
  const valueOf = b => (s.type === 'hand' ? b.dataset.action : Number(b.dataset.choice));
  if ([...buttons].find(b => valueOf(b) === v)?.disabled) return;
  session.awaiting = false;
  session.answered = true;
  const ok = v === s.expected;
  let verdict, why;
  if (s.type === 'hand') {
    if (s.graded !== 'count') recordHand(s, ok);
    const name = ACTION_NAMES[s.expected];
    verdict = ok ? `✓ ${name}` : `✗ ${ACTION_NAMES[v]}. The right play is ${name}.`;
    why = s.deviation ? deviationText(s.deviation, s.expected, s.basic, s.tc)
      : (s.graded === 'count' ? 'The count does not change this one. ' : '') + whyText(s, s.expected);
    if (!ok && !s.practice) {
      session.missed.push({ label: `${prettyKey(scenarioKey(s.cards, s.dealerUp))}${s.graded === 'count' ? ` at ${signed(s.tc)}` : ''}`, expected: name });
      if (!s.again && !session.rounds) session.retry.push({ hand: { ...s, again: false }, at: session.idx });
    }
  } else {
    verdict = ok ? `✓ ${s.label(s.expected)}` : `✗ ${s.label(v)}. The answer is ${s.label(s.expected)}.`;
    why = s.why;
    if (!ok) session.missed.push({ label: s.miss, expected: s.label(s.expected) });
  }
  buttons.forEach(b => {
    b.disabled = true;
    if (valueOf(b) === s.expected) b.classList.add('right');
    else if (valueOf(b) === v) b.classList.add('wrong');
  });
  if (!s.practice) {
    session.idx++;
    session.streak = ok ? session.streak + 1 : 0;
    session.bestStreak = Math.max(session.bestStreak, session.streak);
    if (ok) session.correct++;
  }
  $('story-verdict').textContent = verdict;
  $('story-verdict').className = ok ? 'ok' : 'no';
  $('story-why').textContent = why;
  $('story-next').style.display = '';
  renderProgress();
  if (ok && s.type === 'hand' && !s.deviation) session.timers.push(setTimeout(advance, 1500));
}

function recordHand(s, ok) {
  const key = scenarioKey(s.cards, s.dealerUp);
  // stages without surrender grade a different answer for these hands, so skip them
  if (!s.surrender && expectedPlay(s, null).action !== s.expected) return;
  const m = grade(state.stats.strategy[key] || { seen: 0, right: 0 }, ok);
  m.seen = (m.seen || 0) + 1;
  if (ok) m.right = (m.right || 0) + 1;
  state.stats.strategy[key] = m;
  save(state);
}

function advance() {
  if (session && session.answered) nextStep();
}

// ---- finish -----------------------------------------------------------------
function finish() {
  const s = session;
  hideRun();
  const acc = s.idx ? Math.round(100 * s.correct / s.idx) : 0;
  const stars = starsFor(acc);
  const passed = stars >= 1;
  const first = passed && !starsSaved(s.stage.id);
  if (passed) {
    state.stats.story[s.stage.id] = Math.max(stars, starsSaved(s.stage.id));
    state.stats.drills.unshift({
      when: Date.now(), mode: `Story · ${s.stage.title}`, kind: 'story',
      cards: s.idx, checks: s.idx, correct: s.correct,
      bestStreak: s.bestStreak, seconds: Math.round((Date.now() - s.t0) / 1000),
    });
    state.stats.drills = state.stats.drills.slice(0, 100);
    save(state);
  }
  const idx = STAGES.indexOf(s.stage);
  const next = passed ? STAGES[idx + 1] : null;
  const [who, line] = passed ? s.stage.outro : [CHAPTERS.find(c => c.id === s.stage.chapter).host,
    s.stage.id === 'moon-table' ? 'The house wins again. It usually does. Same time tomorrow?' : 'Not yet. Look at the ones you missed, then go again. Nobody gets this on the first try.'];
  const finale = passed && s.stage.id === 'moon-table';
  fill('story-summary',
    el('div', { class: 'panel-title' }, finale ? '🌕 You beat the Moon Table' : passed ? `${s.stage.icon} Stage passed` : `${s.stage.icon} Not quite`),
    el('div', { class: 'big-stat' }, starText(stars)),
    el('p', { class: 'stage-rules' }, `${s.correct} of ${s.idx} right (${acc}%).${passed ? '' : ' You need 75%.'}`),
    speech(CAST[who], line),
    ...(finale ? [speech(CAST.kohaku, 'You did it! Did you see her face?'), speech(CAST.yoru, 'The count was clean the whole way.'),
      speech(CAST.akane, 'Now do it with a real bankroll. Ask the Bankroll Lab how big it should be first.')] : []),
    first && s.stage.id === PLAY_GATE ? el('p', { class: 'unlock-note' }, '🃏 Play is unlocked. Try your chart on a real table any time.') : null,
    s.missed.length ? el('table', { class: 'stats' },
      el('tr', {}, el('th', {}, 'Missed'), el('th', {}, 'Right answer')),
      ...s.missed.slice(0, 8).map(m => el('tr', {}, el('td', {}, m.label), el('td', {}, m.expected)))) : null,
    el('div', { style: 'margin-top:14px;display:flex;gap:10px;flex-wrap:wrap' },
      next ? el('button', { class: 'btn primary', onclick: () => openStage(next) }, `Next: ${next.title}`) : null,
      el('button', { class: `btn${next ? '' : ' primary'}`, onclick: () => openStage(s.stage) }, passed ? 'Play it again' : 'Try again'),
      el('button', { class: 'btn', onclick: enterStory }, 'Back to path')),
  );
  $('story-summary').classList.remove('hidden');
  window.scrollTo(0, 0);
  renderTips();
}

function endRun() {
  hideRun();
  enterStory();
}

// ---- helpers ----------------------------------------------------------------
function clearTimers() {
  session?.timers.forEach(clearTimeout);
}
function renderProgress() {
  $('story-progress-bar').style.width = (100 * session.idx / session.target) + '%';
}
