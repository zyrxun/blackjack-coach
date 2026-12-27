// dealer.js — Reika, the pixel-art dealer: picks a mood and a line for what just happened at the table.
// The sprite sheet assets/art/dealer.png has one row per mood and four frames of drifting hair per row.
// Each pose is chosen by data-mood in the DEALER block of styles.css.

// what the dealer says; one line is picked at random
const LINES = {
  bet: ['Place your bet.', 'Feeling lucky?', 'I don\'t bite. Much.'],
  deal: ['Good luck.', 'Here we go.', 'Eyes on the cards.'],
  ask: ['Insurance?', 'An ace. Nervous?'],
  smirk: ['House wins.', 'Too easy.', 'Better luck next hand.'],
  gasp: ['I busted?!', 'No way!'],
  pout: ['Hmph. Your hand.', 'Fine. Take it.'],
  laugh: ['Blackjack! Nice.', 'Okay, that was smooth.'],
  push: ['A tie. Again?', 'Call it even.'],
};
const FACES = { bet: 'wink', deal: 'idle', ask: 'ask', smirk: 'smirk', gasp: 'gasp', pout: 'pout', laugh: 'laugh', push: 'idle' };

// which reaction a finished round gets
export function reactionFor({ net, playerBlackjack, dealerBust }) {
  if (playerBlackjack && net > 0) return 'laugh';
  if (dealerBust && net > 0) return 'gasp';
  if (net > 0) return 'pout';
  if (net < 0) return 'smirk';
  return 'push';
}

let host = null;
let bubble = null;
let moodTimer = null;
let sayTimer = null;
let typeTimer = null;

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function mountDealer(hostEl, bubbleEl) {
  host = hostEl;
  bubble = bubbleEl;
  host.innerHTML = `
    <div class="dealer-frame"><div class="dealer-scene">
      <div class="dealer-lines"></div>
      ${'<i class="dealer-petal"></i>'.repeat(7)}
      <div class="dealer-sprite"></div>
      <div class="dealer-shine"></div>
    </div></div>
    <div class="dealer-emote"></div>
    <div class="dealer-toss"></div>`;
  host.dataset.mood = 'idle';
  blinkSoon();
}

// blink now and then, at uneven gaps, sometimes twice
function blinkSoon() {
  setTimeout(() => {
    if (!calm()) {
      blink();
      if (Math.random() < 0.25) setTimeout(blink, 260);
    }
    blinkSoon();
  }, 2200 + Math.random() * 3200);
}
function blink() {
  if (!['idle', 'ask'].includes(host.dataset.mood)) return;
  host.classList.add('blink');
  setTimeout(() => host.classList.remove('blink'), 130);
}

// type the line out letter by letter, visual-novel style
function say(text, hold) {
  clearInterval(typeTimer);
  clearTimeout(sayTimer);
  let shown = calm() ? text.length : 0;
  bubble.replaceChildren(document.createTextNode(text.slice(0, shown)), Object.assign(document.createElement('span'), { textContent: text.slice(shown) }));
  bubble.classList.add('on');
  typeTimer = setInterval(() => {
    if (shown >= text.length) { clearInterval(typeTimer); return; }
    shown++;
    bubble.firstChild.textContent = text.slice(0, shown);
    bubble.lastChild.textContent = text.slice(shown); // kept, but invisible, so the bubble does not grow
  }, 32);
  sayTimer = setTimeout(() => bubble.classList.remove('on'), hold);
}

export function dealerReact(kind, { hold = 2800, delay = 0 } = {}) {
  if (!host) return;
  clearTimeout(moodTimer);
  moodTimer = setTimeout(() => {
    host.dataset.mood = FACES[kind];
    const lines = LINES[kind];
    say(lines[Math.floor(Math.random() * lines.length)], hold);
    moodTimer = setTimeout(() => { host.dataset.mood = 'idle'; }, hold + 300);
  }, delay);
}

// toss a pixel card toward the felt for each card dealt
export function dealerDeals(cards = 1) {
  const toss = host?.querySelector('.dealer-toss');
  if (!toss) return;
  toss.style.setProperty('--cards', Math.min(cards, 4));
  toss.classList.remove('go');
  toss.getBoundingClientRect(); // restart the animation
  toss.classList.add('go');
}
