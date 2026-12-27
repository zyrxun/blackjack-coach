// lessons.js — interactive lessons from the first card to a real casino table
import { HILO_TAGS } from '../engine/count.js';
import { I18, FAB4 } from '../engine/strategy.js';
import { makeCountSequence, makeTrueCount, trueCountAnswer, makeTray } from '../engine/curriculum.js';
import { EDGE_TABLE, FLAT_EDGE } from '../engine/edge-table.js';
import { cardNode, el, trayNode, signed } from './cards.js';
import { save } from './store.js';

let state = null;
let gotoFn = null;

export function initLessons(stateRef, goto) {
  state = stateRef;
  gotoFn = goto;
  renderList();
}

export function enterLessons() {
  renderList();
}

function renderList() {
  const list = document.getElementById('lessons-list');
  const view = document.getElementById('lesson-view');
  view.classList.add('hidden');
  list.classList.remove('hidden');
  list.replaceChildren(...LESSONS.map((L, i) => {
    const label = i === 0 ? 'Lesson 1 · start here' : `Lesson ${i + 1}`;
    return el('button', { class: `lesson-card ${state.stats.lessons[L.id] ? 'done' : ''}`, onclick: () => openLesson(i) },
      el('span', { class: 'num' }, `${label}${state.stats.lessons[L.id] ? ' · done ✓' : ''}`),
      el('h3', {}, L.title),
      el('p', {}, L.blurb),
    );
  }));
}

function openLesson(i) {
  const L = LESSONS[i];
  const list = document.getElementById('lessons-list');
  const view = document.getElementById('lesson-view');
  list.classList.add('hidden');
  view.classList.remove('hidden');
  view.replaceChildren(el('button', { class: 'btn small back-btn', onclick: renderList }, '‹ All lessons'), el('div', { class: 'panel' },
    el('div', { class: 'panel-title' }, `Lesson ${i + 1} of ${LESSONS.length}`),
    el('div', { class: 'lesson-body' },
      el('h2', {}, L.title),
      ...L.render(),
      quiz(L.quiz, () => {
        state.stats.lessons[L.id] = true;
        save(state);
      }),
    ),
    el('div', { class: 'lesson-nav' },
      i > 0 ? el('button', { class: 'btn', onclick: () => openLesson(i - 1) }, '← Previous') : el('span'),
      i < LESSONS.length - 1
        ? el('button', { class: 'btn primary', onclick: () => openLesson(i + 1) }, 'Next lesson →')
        : el('button', { class: 'btn primary', onclick: () => gotoFn('story') }, 'Train with the crew →'),
    ),
  ));
  window.scrollTo(0, 0);
}

// answer until every question is right; a miss explains itself and lets you retry
function quiz(questions, onPass) {
  let left = questions.length;
  const done = el('p', { class: 'quiz-done hidden', role: 'status' }, '✓ Lesson complete.');
  const wrap = el('div', { class: 'quiz' }, el('div', { class: 'panel-title' }, 'Check yourself'));
  questions.forEach((q, qi) => {
    const opts = el('div', { class: 'quiz-opts' });
    const note = el('p', { class: 'quiz-note', 'aria-live': 'polite' });
    wrap.append(el('div', { class: 'quiz-q' }, `${qi + 1}. ${q.q}`), opts, note);
    const shuffled = q.opts.map(o => [Math.random(), o]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
    shuffled.forEach(o => {
      const b = el('button', { onclick: () => {
        if (opts.dataset.done) return;
        if (o !== q.answer) {
          b.classList.add('wrong');
          b.disabled = true;
          note.textContent = `Not that one. ${q.hint || 'Try again.'}`;
          return;
        }
        opts.dataset.done = '1';
        b.classList.add('correct');
        note.textContent = q.why;
        if (--left === 0) { done.classList.remove('hidden'); onPass(); }
      } }, o);
      opts.append(b);
    });
  });
  wrap.append(done);
  return wrap;
}

// a small "answer, see why, next one" exercise that never runs out of questions
function practice(makeQuestion) {
  let right = 0, asked = 0;
  const box = el('div', { class: 'practice' });
  const next = () => {
    const q = makeQuestion();
    const note = el('p', { class: 'quiz-note', 'aria-live': 'polite' });
    const input = el('input', { type: 'number', step: q.step || 1, 'aria-label': 'Your answer', placeholder: '?' });
    const btn = el('button', { class: 'btn primary', type: 'submit' }, 'Check');
    let checked = false;
    const form = el('form', { class: 'practice-row' }, input, btn);
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (checked) { next(); box.querySelector('input').focus({ preventScroll: true }); return; }
      const v = parseFloat(input.value);
      if (Number.isNaN(v)) return;
      checked = true;
      asked++;
      const ok = q.ok ? q.ok(v) : v === q.answer;
      if (ok) right++;
      note.textContent = `${ok ? '✓ Right.' : '✗ Not quite.'} ${q.why}`;
      note.className = `quiz-note ${ok ? 'ok' : 'no'}`;
      score.textContent = `${right} of ${asked} right`;
      input.disabled = true;
      btn.textContent = 'Another';
    });
    const score = el('span', { class: 'practice-score' }, asked ? `${right} of ${asked} right` : '');
    form.append(score);
    box.replaceChildren(...[].concat(q.show || []), el('p', { class: 'practice-q' }, q.q), form, note);
  };
  next();
  return box;
}

// ---------- lesson content ----------

// ---------- Lesson 0: the table tour ----------
function tableDiagram() {
  const wrap = el('div', { class: 'lesson-svg', id: 'tour-svg' });
  wrap.innerHTML = `
  <svg viewBox="0 0 800 470" role="img" aria-label="Annotated blackjack table">
    <defs>
      <marker id="arrw" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#d4af37"></path>
      </marker>
      <radialGradient id="feltG" cx="50%" cy="45%">
        <stop offset="0%" stop-color="#2a7a52"></stop><stop offset="100%" stop-color="#164b31"></stop>
      </radialGradient>
    </defs>
    <rect x="8" y="8" width="784" height="454" rx="28" fill="#4a2f16"></rect>
    <rect x="24" y="24" width="752" height="420" rx="20" fill="url(#feltG)"></rect>
    <path id="payarc" d="M 225 215 A 340 250 0 0 1 575 215" fill="none"></path>
    <g class="hotspot" data-hs="9">
      <text font-size="21" font-weight="800" fill="#d4af37" letter-spacing="3">
        <textPath href="#payarc" startOffset="50%" text-anchor="middle">BLACKJACK PAYS 3 TO 2</textPath>
      </text>
      <path id="rulearc" d="M 265 238 A 280 200 0 0 1 535 238" fill="none"></path>
      <text font-size="11" fill="#cfe3d4" letter-spacing="2">
        <textPath href="#rulearc" startOffset="50%" text-anchor="middle">DEALER MUST STAND ON 17</textPath>
      </text>
    </g>
    <!-- shoe -->
    <g class="hotspot" data-hs="1">
      <rect x="640" y="58" width="96" height="58" rx="8" fill="#26262e" stroke="#d4af37" stroke-width="2"></rect>
      <rect x="650" y="64" width="20" height="46" rx="3" fill="#fdfcf7"></rect>
      <rect x="674" y="64" width="20" height="46" rx="3" fill="#7a1f2b" stroke="#fdfcf7" stroke-width="2"></rect>
      <rect x="698" y="64" width="20" height="46" rx="3" fill="#fdfcf7"></rect>
      <text x="688" y="132" text-anchor="middle" font-size="13" font-weight="700" fill="#cfe3d4">SHOE</text>
    </g>
    <!-- discard tray -->
    <g class="hotspot" data-hs="2">
      <rect x="64" y="58" width="96" height="58" rx="8" fill="#26262e" stroke="#8a8a8a" stroke-width="2"></rect>
      <rect x="76" y="80" width="72" height="30" rx="3" fill="#fdfcf7" stroke="#b9b4a4"></rect>
      <line x1="80" y1="90" x2="144" y2="90" stroke="#b9b4a4"></line>
      <line x1="80" y1="100" x2="144" y2="100" stroke="#b9b4a4"></line>
      <text x="112" y="132" text-anchor="middle" font-size="13" font-weight="700" fill="#cfe3d4">DISCARD TRAY</text>
    </g>
    <!-- dealer -->
    <text x="400" y="52" text-anchor="middle" font-size="15" font-weight="800" fill="#cfe3d4" letter-spacing="4">DEALER</text>
    <g class="hotspot" data-hs="3">
      <rect x="352" y="62" width="60" height="84" rx="6" fill="#fdfcf7" stroke="#b9b4a4"></rect>
      <text x="382" y="110" text-anchor="middle" font-size="26" fill="#c0392b">Q&#9829;</text>
    </g>
    <g class="hotspot" data-hs="4">
      <rect x="420" y="62" width="60" height="84" rx="6" fill="#7a1f2b" stroke="#fdfcf7" stroke-width="3"></rect>
      <text x="450" y="112" text-anchor="middle" font-size="12" fill="#fdfcf7">?</text>
    </g>
    <!-- insurance line -->
    <g class="hotspot" data-hs="5">
      <rect x="316" y="252" width="168" height="16" fill="rgba(212,175,55,0.12)" stroke="#d4af37" stroke-dasharray="5 4"></rect>
      <text x="400" y="263" text-anchor="middle" font-size="9" fill="#d4af37" letter-spacing="2">INSURANCE PAYS 2 TO 1</text>
    </g>
    <!-- player hand -->
    <g class="hotspot" data-hs="6">
      <rect x="286" y="290" width="54" height="76" rx="6" fill="#fdfcf7" stroke="#b9b4a4" transform="rotate(-4 313 328)"></rect>
      <text x="313" y="336" text-anchor="middle" font-size="22" fill="#222" transform="rotate(-4 313 328)">9&#9824;</text>
      <rect x="348" y="290" width="54" height="76" rx="6" fill="#fdfcf7" stroke="#b9b4a4" transform="rotate(4 375 328)"></rect>
      <text x="375" y="336" text-anchor="middle" font-size="22" fill="#c0392b" transform="rotate(4 375 328)">A&#9829;</text>
    </g>
    <!-- betting circle -->
    <g class="hotspot" data-hs="7">
      <circle cx="470" cy="330" r="34" fill="rgba(0,0,0,0.18)" stroke="#d4af37" stroke-dasharray="6 5"></circle>
      <text x="470" y="334" text-anchor="middle" font-size="9" fill="#d4af37">BET HERE</text>
    </g>
    <!-- chip rack -->
    <g class="hotspot" data-hs="8">
      <circle cx="300" cy="424" r="15" fill="#c0392b" stroke="#fff" stroke-dasharray="3 3"></circle>
      <circle cx="350" cy="424" r="15" fill="#2e86c1" stroke="#fff" stroke-dasharray="3 3"></circle>
      <circle cx="400" cy="424" r="15" fill="#212f3d" stroke="#fff" stroke-dasharray="3 3"></circle>
      <circle cx="450" cy="424" r="15" fill="#7d3c98" stroke="#fff" stroke-dasharray="3 3"></circle>
      <circle cx="500" cy="424" r="15" fill="#b89420" stroke="#fff" stroke-dasharray="3 3"></circle>
    </g>
    <!-- numbered badges + arrows -->
    <g font-size="14" font-weight="800">
      <line x1="628" y1="92" x2="662" y2="88" stroke="#d4af37" stroke-width="2" marker-end="url(#arrw)"></line>
      <circle cx="616" cy="93" r="13" fill="#d4af37"></circle><text x="616" y="98" text-anchor="middle" fill="#241c05">1</text>
      <line x1="196" y1="92" x2="164" y2="90" stroke="#d4af37" stroke-width="2" marker-end="url(#arrw)"></line>
      <circle cx="208" cy="93" r="13" fill="#d4af37"></circle><text x="208" y="98" text-anchor="middle" fill="#241c05">2</text>
      <line x1="322" y1="42" x2="350" y2="58" stroke="#d4af37" stroke-width="2" marker-end="url(#arrw)"></line>
      <circle cx="310" cy="40" r="13" fill="#d4af37"></circle><text x="310" y="45" text-anchor="middle" fill="#241c05">3</text>
      <line x1="500" y1="42" x2="462" y2="58" stroke="#d4af37" stroke-width="2" marker-end="url(#arrw)"></line>
      <circle cx="512" cy="40" r="13" fill="#d4af37"></circle><text x="512" y="45" text-anchor="middle" fill="#241c05">4</text>
      <line x1="288" y1="260" x2="314" y2="258" stroke="#d4af37" stroke-width="2" marker-end="url(#arrw)"></line>
      <circle cx="276" cy="260" r="13" fill="#d4af37"></circle><text x="276" y="265" text-anchor="middle" fill="#241c05">5</text>
      <line x1="252" y1="328" x2="282" y2="326" stroke="#d4af37" stroke-width="2" marker-end="url(#arrw)"></line>
      <circle cx="238" cy="329" r="13" fill="#d4af37"></circle><text x="238" y="334" text-anchor="middle" fill="#241c05">6</text>
      <line x1="536" y1="372" x2="492" y2="350" stroke="#d4af37" stroke-width="2" marker-end="url(#arrw)"></line>
      <circle cx="548" cy="380" r="13" fill="#d4af37"></circle><text x="548" y="385" text-anchor="middle" fill="#241c05">7</text>
      <line x1="256" y1="420" x2="282" y2="423" stroke="#d4af37" stroke-width="2" marker-end="url(#arrw)"></line>
      <circle cx="242" cy="420" r="13" fill="#d4af37"></circle><text x="242" y="425" text-anchor="middle" fill="#241c05">8</text>
      <line x1="196" y1="176" x2="252" y2="197" stroke="#d4af37" stroke-width="2" marker-end="url(#arrw)"></line>
      <circle cx="184" cy="172" r="13" fill="#d4af37"></circle><text x="184" y="177" text-anchor="middle" fill="#241c05">9</text>
    </g>
  </svg>`;
  // click a part in the picture -> highlight its explanation below
  wrap.querySelectorAll('.hotspot').forEach(g => {
    g.style.cursor = 'pointer';
    g.addEventListener('click', () => focusHotspot(g.dataset.hs, wrap));
  });
  return wrap;
}

function focusHotspot(n) {
  const wrap = document.getElementById('tour-svg');
  if (!wrap) return;
  const item = document.getElementById('hs-' + n);
  if (!item) return;
  wrap.querySelectorAll('.hotspot.on').forEach(x => x.classList.remove('on'));
  wrap.querySelector(`.hotspot[data-hs="${n}"]`)?.classList.add('on');
  wrap.querySelectorAll('.hs-item.on').forEach(x => x.classList.remove('on'));
  item.classList.add('on');
  item.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

const TOUR = {
  id: 'tour',
  title: 'Take a seat: tour of the table',
  blurb: 'What everything is called — shoe, discard tray, betting circle — and how a round flows.',
  render: () => [
    el('p', {}, 'This is the whole table. Tap a numbered part, or its line below, to match them up.'),
    tableDiagram(),
    (() => {
      const items = [
        ['1', 'Shoe', 'The box holding every shuffled deck (here: 6 decks = 312 cards). All cards are dealt out of the shoe.'],
        ['2', 'Discard tray', 'Where cards go after each round. The fuller it is, the fewer decks are left. Counters read it every hand.'],
        ['3', 'Dealer', 'Follows fixed rules: draw until 17, then stop. The dealer never gets to choose, so you always know what she will do.'],
        ['4', 'Hole card', "The dealer's face-down card, revealed when the round ends. You cannot see it, so do not count it until it turns over."],
        ['5', 'Insurance line', 'A side-bet spot, only used when the dealer shows an ace. You are betting the dealer has blackjack. Normally a bad bet. The count tells you when it is a good one.'],
        ['6', 'Your hand', 'Two cards, both face up. You act on them: Hit, Stand, Double, Split or Surrender.'],
        ['7', 'Betting circle', 'Your chips go in the circle before the cards are dealt. No chips = no cards.'],
        ['8', 'Chip rack', 'Your money, in chips. Each color is a different value.'],
        ['9', 'Rules on the felt', 'Read them before you sit. "Blackjack pays 3 to 2" is what you want. If it says 6 to 5, walk away: that rule alone costs more than counting can win back.'],
      ];
      const list = el('div', { class: 'hs-list' });
      for (const [n, term, plain] of items) {
        const item = el('div', { class: 'hs-item', id: 'hs-' + n },
          el('span', { class: 'hs-num' }, n),
          el('span', {}, el('b', {}, term + ' — '), plain));
        item.addEventListener('click', () => focusHotspot(n));
        list.append(item);
      }
      return list;
    })(),
    el('h3', { style: 'margin-top:22px' }, 'How a round works'),
    el('ol', { class: 'round-steps' },
      el('li', {}, el('b', {}, 'Bet — '), 'chips in the circle. In the app: click chips, then Deal.'),
      el('li', {}, el('b', {}, 'Deal — '), 'you get two face-up cards. The dealer gets one face-up card and one face-down "hole card".'),
      el('li', {}, el('b', {}, 'Your turn — '), 'Hit (take a card), Stand (stop), Double (double the bet for one card), Split (a pair becomes two hands), or Surrender (quit for half your bet).'),
      el('li', {}, el('b', {}, 'Dealer plays — '), 'the hole card flips over and the dealer draws until reaching 17 or more. No strategy — the rules force every move.'),
      el('li', {}, el('b', {}, 'Payout — '), 'the higher total wins, as long as it is not over 21. An ace + ten on your first two cards is a blackjack and pays 3 to 2. A tie is a "push" and your bet comes back.'),
      el('li', {}, el('b', {}, 'Repeat — '), 'used cards go to the discard tray. Your count keeps running until the dealer shuffles.')),
  ],
  quiz: [
    { q: 'How can you tell how many decks are left?', answer: 'Look at how full the discard tray is', opts: ['Look at how full the discard tray is', 'The dealer says so each hand', 'Count the players', 'You cannot tell'], why: 'Whatever is in the tray is no longer in the shoe.', hint: 'Think about where used cards go.' },
    { q: 'When do you count the hole card?', answer: 'When it is turned over', opts: ['When it is dealt', 'When it is turned over', 'Never', 'Only if it is an ace'], why: 'You count what you see, when you see it.', hint: 'It is face down at first.' },
    { q: 'The felt says "Blackjack pays 6 to 5". What do you do?', answer: 'Find another table', opts: ['Find another table', 'Sit down, 6 is more than 3', 'Bet bigger to make up for it', 'It makes no difference'], why: 'On a $10 bet, 3 to 2 pays $15 and 6 to 5 pays $12. That adds about 1.4% to the house edge.', hint: 'Work out what a $10 blackjack pays each way.' },
  ],
};

const p = (...kids) => el('p', {}, ...kids);
const b = text => el('b', {}, text);
const li = (...kids) => el('li', {}, ...kids);
const edgeAt = tc => EDGE_TABLE.find(r => r.tc === tc).edge;
const pct = x => `${x >= 0 ? '+' : '−'}${Math.abs(100 * x).toFixed(1)}%`;

// slide the true count and watch who has the edge
function edgeSlider() {
  const out = el('div', { class: 'edge-out', 'aria-live': 'polite' });
  const bar = el('div', { class: 'edge-bar' }, el('div', {}));
  const input = el('input', { type: 'range', min: -5, max: 6, step: 1, value: 0, 'aria-label': 'True count' });
  const draw = () => {
    const tc = Number(input.value), row = EDGE_TABLE.find(r => r.tc === tc), e = row.edge;
    out.replaceChildren(b(`True count ${signed(tc)}: ${pct(e)}`),
      ` ${Math.abs(e) < 0.002 ? 'Close to even.' : e > 0 ? 'The edge is yours.' : 'The edge is the house’s.'} Comes up about ${(100 * row.share).toFixed(row.share < 0.02 ? 1 : 0)} hands in 100.`);
    const w = Math.min(50, Math.abs(e) * 100 * 14);
    bar.firstChild.style.cssText = `width:${w}%;${e >= 0 ? 'left:50%' : `left:${50 - w}%`};background:var(--${e >= 0 ? 'good' : 'bad'})`;
  };
  input.addEventListener('input', draw);
  draw();
  return el('div', { class: 'practice' }, el('p', { class: 'practice-q' }, 'Slide the count:'), input, bar, out);
}

// name the value of each card against the clock
function tagSprint() {
  const box = el('div', { class: 'practice' });
  const start = () => {
    const { cards } = makeCountSequence(Math.random, 20);
    let i = 0, wrong = 0;
    const t0 = Date.now();
    const slot = el('div', { class: 'cards-row center' });
    const note = el('p', { class: 'quiz-note', 'aria-live': 'polite' });
    const buttons = el('div', { class: 'quiz-choices' }, ...[1, 0, -1].map(v => el('button', { class: 'btn action', onclick: () => {
      const c = cards[i], tag = HILO_TAGS[c.rank];
      if (v !== tag) { wrong++; note.textContent = `${c.rank} is ${signed(tag)}.`; note.className = 'quiz-note no'; return; }
      note.textContent = '';
      if (++i < cards.length) { show(); return; }
      const s = ((Date.now() - t0) / 1000).toFixed(1);
      box.replaceChildren(el('p', { class: 'practice-q' }, `20 cards in ${s} seconds, ${wrong ? `${wrong} slip${wrong > 1 ? 's' : ''}` : 'no slips'}.`),
        p(wrong ? 'Go again until there are none.' : s > 20 ? 'Clean. Now get it under 20 seconds.' : 'You know them. On to the running count.'),
        el('button', { class: 'btn primary', onclick: start }, 'Go again'));
    } }, signed(v))));
    const show = () => slot.replaceChildren(cardNode(cards[i]));
    show();
    box.replaceChildren(el('p', { class: 'practice-q' }, 'Plus one, zero or minus one?'), slot, buttons, note);
  };
  box.append(el('p', { class: 'practice-q' }, '20 cards against the clock'), el('button', { class: 'btn primary', onclick: start }, 'Start'));
  return box;
}

const PLAY_WORD = { S: 'stand', D: 'double', P: 'split', R: 'surrender', take: 'take it' };
function indexTable(rows, below = false) {
  return el('table', { class: 'stats' },
    el('tr', {}, el('th', {}, 'Your hand'), el('th', {}, 'Do this'), el('th', {}, 'When the true count is')),
    ...rows.map(d => el('tr', {}, el('td', {}, d.name),
      el('td', {}, below ? 'hit' : PLAY_WORD[d.a]), el('td', {}, below ? `below ${signed(d.i)}` : `${signed(d.i)} or higher`))));
}

const LESSONS = [TOUR,
  {
    id: 'why', title: 'Why counting works', blurb: 'The cards that are gone change what is left.',
    render: () => [
      p('A roulette wheel has no memory. A shoe does. Once a card is dealt it is gone until the shuffle, so what has been dealt tells you about what is left.'),
      p(b('Tens and aces left in the shoe help you. '), 'They make blackjacks, which pay you 3 to 2 but only cost you 1 to 1 when the dealer gets one. They land on your doubles. And they bust the dealer, who has to draw on 12 to 16 when you can choose to stand.'),
      p(b('Small cards left in the shoe help the dealer. '), 'A dealer stuck on 15 or 16 needs exactly those cards.'),
      p('So you do not need to remember any cards. You only need to know whether more small cards or more big cards have gone. When the small ones have gone, the shoe is rich and you bet more. When it is poor, you bet the minimum.'),
      p(`Here is what that is worth in this game. Without counting, perfect play loses about ${(-100 * FLAT_EDGE).toFixed(2)}% of each bet:`),
      edgeSlider(),
      p('Two things to notice. The edge is small even when it is yours, so you will still lose close to half your hands. And good counts are rare, so most of the job is waiting.'),
    ],
    quiz: [
      { q: 'Lots of small cards have just been dealt. What does that mean?', answer: 'The shoe is now better for you', opts: ['The shoe is now better for you', 'The shoe is now better for the dealer', 'Small cards are due again', 'Nothing, each hand is separate'], why: 'Small cards gone means more tens and aces left.', hint: 'Think about what is left, not what was dealt.' },
      { q: 'Why do tens left in the shoe hurt the dealer more than you?', answer: 'She must draw on 12 to 16, you can stand', opts: ['She must draw on 12 to 16, you can stand', 'Dealers get paid less for tens', 'You see your cards first', 'They do not, it is even'], why: 'Same cards, different rules. You have a choice and she does not.', hint: 'Who gets to choose?' },
      { q: 'The count is high. What will the next card be?', answer: 'Nobody knows', opts: ['Nobody knows', 'A ten', 'An ace', 'A small card'], why: 'Counting shifts the odds a little over many hands. It never predicts one card.', hint: 'The edge at a high count is still only a few percent.' },
    ],
  },
  {
    id: 'values', title: 'What each card is worth', blurb: 'Plus one, zero, minus one. Learn it until it is automatic.',
    render: () => [
      p('The system is called Hi-Lo. Every card you see is one of three things:'),
      el('div', { class: 'example' }, b('+1'), '  2, 3, 4, 5, 6. A bad card has left the shoe.', el('br'),
        b('0'), '  7, 8, 9. Ignore these.', el('br'), b('−1'), '  10, J, Q, K, A. A good card has left the shoe.'),
      p('A deck has 20 low cards and 20 high cards, so a full deck always adds up to 0. That is handy: count down a whole deck, and if you do not end on 0, you slipped somewhere.'),
      p('The signs feel backwards at first, because the bad cards score plus. You are scoring what is left behind, not the card itself.'),
      tagSprint(),
    ],
    quiz: [
      { q: 'What is a 6 worth?', answer: '+1', opts: ['+1', '0', '−1'], why: '2 to 6 are all +1.', hint: 'Low cards are the ones you want gone.' },
      { q: 'What is an ace worth?', answer: '−1', opts: ['+1', '0', '−1'], why: 'Aces count with the tens. Losing one costs you blackjacks.', hint: 'Do you want aces to leave the shoe?' },
      { q: 'You count a full deck and finish on +2. What happened?', answer: 'You made a mistake', opts: ['You made a mistake', 'It was a good deck', 'The deck was shuffled badly', 'You are ahead'], why: 'A full deck always comes to 0.', hint: 'How many high and low cards are in a deck?' },
    ],
  },
  {
    id: 'running', title: 'The running count', blurb: 'One number, kept in your head from shuffle to shuffle.',
    render: () => [
      p('Start at 0 after a shuffle. Add the value of every card you see: yours, the dealer’s, and everyone else’s. Keep the same number going from hand to hand until the next shuffle.'),
      p(b('Do not count cards one by one. '), 'Look for a high and a low together, call them nothing, and only add what is left:'),
      el('div', { class: 'example' }, 'K 5 is 0. 3 6 is +2. Q 8 is −1.', el('br'), 'K 5 3 6 Q 8 together: ', b('+1'), '.'),
      p(b('Pick a moment. '), 'Cards arrive fast during the deal. Many counters wait until everyone has two cards, count those in pairs, then add each hit card as it lands and the dealer’s cards at the end.'),
      p(b('Say “minus” as one short sound '), 'like “M four”, so +4 and −4 never get mixed up.'),
      p('If you lose the count, do not guess. Bet the minimum until the shuffle and start again.'),
      practice(() => {
        const { cards, expected } = makeCountSequence(Math.random, 8);
        return { q: 'What do these add up to? Cancel the pairs first.', answer: expected,
          show: el('div', { class: 'cards-row center mini' }, ...cards.map(c => cardNode(c, { small: true }))),
          why: `${cards.filter(c => HILO_TAGS[c.rank] > 0).length} low, ${cards.filter(c => HILO_TAGS[c.rank] < 0).length} high: ${signed(expected)}.` };
      }),
    ],
    quiz: [
      { q: 'You see K, 5, 9, Q, 2. The count changes by…', answer: '0', opts: ['0', '+1', '−1', '+2'], why: 'K and 5 cancel, Q and 2 cancel, 9 is nothing.', hint: 'Cancel a high with a low.' },
      { q: 'A new hand starts and nobody has shuffled. Your count…', answer: 'Carries on from where it was', opts: ['Carries on from where it was', 'Goes back to 0', 'Gets halved', 'Only counts your own cards'], why: 'It only resets at the shuffle, because that is when the cards go back.', hint: 'When do the used cards return to the shoe?' },
      { q: 'You lost the count halfway through the shoe. Best move?', answer: 'Bet the minimum until the shuffle', opts: ['Bet the minimum until the shuffle', 'Guess and carry on', 'Restart from 0 now', 'Bet big to make up for it'], why: 'A wrong count is worse than none, because you would bet on it.', hint: 'Which choice cannot cost you much?' },
    ],
  },
  {
    id: 'true', title: 'The true count', blurb: 'What the running count means with this many decks left.',
    render: () => [
      p('A running count of +6 means six extra high cards somewhere in what is left. Spread over six decks you would hardly notice. Packed into one deck it is huge. So divide:'),
      el('div', { class: 'example', style: 'text-align:center;font-size:1.15em' }, 'true count = running count ÷ decks left'),
      p('Read the decks left from the discard tray. The nearest half deck is close enough.'),
      p(b('Always round down. '), '+3.5 becomes +3. Below zero, down means further from zero: −1.5 becomes −2. All the numbers in this app assume that.'),
      p('To divide by a half deck, double both sides. 9 ÷ 1.5 is the same as 18 ÷ 3, which is 6.'),
      practice(() => {
        const { left } = makeTray();
        return { q: 'A six-deck shoe. How many decks are left?', step: 0.5, answer: left, ok: v => Math.abs(v - left) <= 0.5, show: trayNode(left),
          why: `The tray holds ${6 - left}, so ${left} are left. Within half a deck is fine.` };
      }),
      practice(() => {
        const q = makeTrueCount(), tc = trueCountAnswer(q), raw = Math.round(100 * q.rc / q.decks) / 100;
        return { q: `Running count ${signed(q.rc)}, ${q.decks} deck${q.decks === 1 ? '' : 's'} left. True count?`, answer: tc,
          why: `${signed(q.rc)} ÷ ${q.decks} = ${signed(raw)}${Number.isInteger(raw) ? '' : `, down to ${signed(tc)}`}.` };
      }),
    ],
    quiz: [
      { q: 'Running count +10, 2.5 decks left. True count?', answer: '+4', opts: ['+4', '+5', '+2', '+10'], why: 'Double both: 20 ÷ 5 = 4.', hint: 'Double both numbers first.' },
      { q: 'Running count −5, 2 decks left. True count?', answer: '−3', opts: ['−3', '−2', '−5', '+3'], why: '−2.5 rounds down to −3.', hint: 'Down means further below zero.' },
      { q: 'Which is the better shoe for you?', answer: '+4 with 1 deck left', opts: ['+4 with 1 deck left', '+8 with 4 decks left', '+10 with 5 decks left', 'They are the same'], why: 'Those are true counts of +4, +2 and +2.', hint: 'Work out the true count of each.' },
    ],
  },
  {
    id: 'betting', title: 'Betting the count', blurb: 'This is where the money comes from.',
    render: () => [
      p('Counting on its own wins nothing. You play most hands at a small disadvantage and a few at an advantage, so you win by having much more money out on the few.'),
      p('Pick a unit, the smallest bet you will make. Then follow the count and nothing else:'),
      el('table', { class: 'stats' },
        el('tr', {}, el('th', {}, 'True count'), el('th', {}, 'Your edge'), el('th', {}, 'Bet')),
        ...[[0, '1 unit'], [1, '1 unit'], [2, '2 units'], [3, '4 units'], [4, '8 units'], [5, '12 units']].map(([tc, bet]) =>
          el('tr', {}, el('td', {}, tc === 0 ? '0 or lower' : tc === 5 ? '+5 or higher' : signed(tc)),
            el('td', {}, tc === 0 ? `${pct(edgeAt(0))} or worse` : pct(edgeAt(tc)) + (tc === 5 ? ' or better' : '')), el('td', {}, bet)))),
      p(b('Do not chase. '), 'Losing three big bets in a row at a high count is normal. The next bet is still decided by the count.'),
      p(b('Your bankroll has to survive the swings. '), 'With this ramp, plan on roughly 1,000 units: $5,000 for a $5 unit. With 200 units you can play perfectly and still go broke about half the time. Try both in the Bankroll Lab.'),
      p(b('Only use money you can afford to lose. '), 'Even good counters have losing months.'),
    ],
    quiz: [
      { q: 'You have lost five hands in a row. The true count is 0. You bet…', answer: '1 unit', opts: ['1 unit', '2 units, a win is due', '12 units to get it back', '8 units'], why: 'At 0 the house is still ahead. Past losses change nothing.', hint: 'Only one thing decides the bet.' },
      { q: 'You have lost three big bets. The true count is now +4. You bet…', answer: '8 units', opts: ['8 units', '1 unit, it is a bad run', 'Nothing, leave', '4 units to be safe'], why: 'This is exactly the spot you waited for. If 8 units feels like too much, your unit is too big.', hint: 'Check the ramp.' },
      { q: 'You have $1,000. Which unit fits this ramp?', answer: 'About $1', opts: ['About $1', '$5', '$10', '$25'], why: 'About 1,000 units. At a $5 table, $1,000 is only 200 units.', hint: 'Aim for around 1,000 units.' },
    ],
  },
  {
    id: 'i18', title: 'Breaking the chart', blurb: 'The hands where the count changes the right play.',
    render: () => [
      p('The chart is right for an average shoe. At some counts a few plays flip. There are hundreds, but 18 of them give you most of the value, so counters learn those. They are known as the ', b('Illustrious 18'), '.'),
      p(b('Learn insurance first. '), 'It is worth more than any other. It pays 2 to 1, so it makes money once more than a third of the cards left are tens, which happens at +3.'),
      el('h3', {}, 'When the count is high'),
      p('More tens means the dealer busts more and so do you. Stand more, double more. The plays with 15 and 16 are for when it is too late to surrender.'),
      indexTable(I18.filter(d => d.i >= 0 && d.name !== '12 v 4')),
      el('h3', {}, 'When the count is low'),
      p('Fewer tens, so the dealer survives more often. Stop waiting for her to bust:'),
      indexTable(I18.filter(d => d.a === 'S' && (d.i < 0 || d.name === '12 v 4')), true),
      el('h3', {}, 'Extra surrenders'),
      p('Where surrender is offered, four more hands. 15 v 10 is already on the chart, but below 0 you hit it instead.'),
      indexTable(FAB4),
      p('Splitting tens is on the list, but it makes you stand out more than almost anything else. Many counters skip it on purpose.'),
    ],
    quiz: [
      { q: 'Your first two cards make 16 against a 10. The true count is +2. Surrender is allowed.', answer: 'Surrender', opts: ['Surrender', 'Stand', 'Hit', 'Double'], why: 'Surrender beats both standing and hitting here at any normal count. Standing at 0 or more is for when surrender is gone.', hint: 'Which option is only there on the first two cards?' },
      { q: 'You have three cards making 16 against a 10. The true count is +2.', answer: 'Stand', opts: ['Stand', 'Hit', 'Surrender', 'Split'], why: 'Too late to surrender, and at 0 or higher standing beats hitting.', hint: 'Look at the first table.' },
      { q: 'You have 12 against a 4 and the true count is −2.', answer: 'Hit', opts: ['Hit', 'Stand', 'Double', 'Surrender'], why: 'Fewer tens means she busts less and you are safer hitting.', hint: 'Low counts mean fewer tens.' },
      { q: 'You have a blackjack, the dealer shows an ace, and the true count is +1. Even money?', answer: 'No', opts: ['No', 'Yes, it is guaranteed'], why: 'Even money is insurance under another name. Below +3, saying no earns more over time.', hint: 'It is the same bet as insurance.' },
    ],
  },
  {
    id: 'casino', title: 'At a real table', blurb: 'What the app cannot show you.',
    render: () => [
      p(b('Is it legal? '), 'Counting in your head is legal in the US and most other places. Using a phone or any device to do it is a crime in some, including Nevada. Casinos are usually private businesses, so in many places they can tell you to stop playing blackjack or ask you to leave. Check the rules where you are.'),
      p(b('Pick the game before the seat. '), 'In order of importance:'),
      el('ul', {}, li('Blackjack pays 3 to 2, never 6 to 5.'), li('The dealer deals at least 4½ of 6 decks before shuffling.'), li('No machine that shuffles after every hand. There is nothing to count.'),
        li('The dealer stands on soft 17, you can double after splitting, and surrender is offered.')),
      p(b('It is louder and faster than this. '), 'People talk to you, drinks arrive, and the dealer sweeps the cards away. Before you risk money you should be able to count down a deck in about 30 seconds without a mistake, and play the chart without thinking.'),
      p(b('What gives counters away '), 'is a bet that jumps from small to big as the count rises. That is also the part that makes money, so nobody hides it perfectly. Raise it in steps, and do not stay for hours.'),
      p(b('If they ask you to stop, '), 'be polite, take your chips and go.'),
      p(b('Be honest about the pay. '), 'At a $5 unit, perfect counting earns a few dollars an hour on average and can swing by a hundred or more. Do it because it is a satisfying skill.'),
      p(b('Know when to stop. '), 'If you are hiding losses, borrowing to play, or chasing, take a break and talk to someone. Most countries have a free, private gambling helpline.'),
    ],
    quiz: [
      { q: 'Which table is best for a counter?', answer: '6 decks, 3 to 2, deals 4½ decks', opts: ['6 decks, 3 to 2, deals 4½ decks', 'Single deck, 6 to 5', '6 decks, 3 to 2, shuffles every hand', '8 decks, 6 to 5'], why: 'Fair pay and deep dealing matter more than fewer decks.', hint: 'Check the payout first.' },
      { q: 'Can you use an app on your phone to count at the table?', answer: 'No, never', opts: ['No, never', 'Yes, counting is legal', 'Only on breaks', 'Only for the true count'], why: 'Devices are banned at the table, and in some places using one is a crime. This app is for practice at home.', hint: 'Your head is allowed. What about a device?' },
      { q: 'When are you ready to play for real?', answer: 'A deck in 30 seconds, no mistakes, chart by heart', opts: ['A deck in 30 seconds, no mistakes, chart by heart', 'After one good session', 'Once you finish these lessons', 'When you feel lucky'], why: 'And a bankroll you can afford to lose. All three.', hint: 'Which one can you measure?' },
    ],
  },
];
