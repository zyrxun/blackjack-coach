// dealer.js — the pixel-art dealers: who is at the table, their mood, and what they say about what just happened.
// Each sprite sheet in assets/art has one row per mood and four frames of drifting hair per row.
// Each pose is chosen by data-mood in the DEALER block of styles.css.
import { calm } from './deal.js';

export const DEALERS = [
  {
    id: 'reika', name: 'Reika', about: 'Cool and teasing', sheet: 'dealer.png', scene: 'dealer-bg.png', tint: '#6a3fd0',
    lines: {
      hello: ['I\'m Reika. Shall we?'],
      bet: ['Place your bet.', 'Feeling lucky?', 'I don\'t bite. Much.'],
      deal: ['Good luck.', 'Here we go.', 'Eyes on the cards.'],
      ask: ['Insurance?', 'An ace. Nervous?'],
      smirk: ['House wins.', 'Too easy.', 'Better luck next hand.'],
      gasp: ['I busted?!', 'No way!'],
      pout: ['Hmph. Your hand.', 'Fine. Take it.'],
      laugh: ['Blackjack! Nice.', 'Okay, that was smooth.'],
      push: ['A tie. Again?', 'Call it even.'],
    },
  },
  {
    id: 'homura', name: 'Homura', about: 'Hot-headed, hates losing', sheet: 'dealer-homura.png', scene: 'dealer-bg-homura.png', tint: '#c4213c',
    lines: {
      hello: ['Homura. Try to keep up.'],
      bet: ['Bet big or go home.', 'Is that all?', 'Show me some nerve.'],
      deal: ['Let\'s burn.', 'Watch my hands.', 'No mercy.'],
      ask: ['Scared of my ace?', 'Insurance? Your call.'],
      smirk: ['Burned!', 'You felt that one.', 'Again. I dare you.'],
      gasp: ['What?! Too many?!', 'That card hates me!'],
      pout: ['Tch. Beginner\'s luck.', 'Don\'t get cocky.'],
      laugh: ['Ha! Now that\'s fire!', 'Blackjack! Respect.'],
      push: ['A draw? Boring.', 'We\'re not done.'],
    },
  },
  {
    id: 'shion', name: 'Shion', about: 'Calm, and knows the count', sheet: 'dealer-shion.png', scene: 'dealer-bg-shion.png', tint: '#5a2ca0',
    lines: {
      hello: ['Shion. Shall we begin?'],
      bet: ['The shoe is listening.', 'Choose carefully.', 'Do you know the count?'],
      deal: ['As fate decides.', 'Quietly now.', 'Watch closely.'],
      ask: ['Trust the count.', 'What do the cards say?'],
      smirk: ['As expected.', 'I saw that coming.', 'The night favors me.'],
      gasp: ['Impossible...', 'I miscounted?'],
      pout: ['...Well played.', 'Hm. Irritating.'],
      laugh: ['Beautiful!', 'A perfect hand.'],
      push: ['Balance.', 'Neither of us.'],
    },
  },
  {
    id: 'kiara', name: 'Kiara', about: 'Here for a good time', sheet: 'dealer-kiara.png', scene: 'dealer-bg-kiara.png', tint: '#0f7f62',
    lines: {
      hello: ['Hey, I\'m Kiara! Ready?'],
      bet: ['Chips in, superstar.', 'Make it fun.', 'What\'s the play?'],
      deal: ['Cards coming in hot!', 'Let\'s go!', 'Ooh, this one\'s good.'],
      ask: ['Ace up! Want cover?', 'Insurance, hon?'],
      smirk: ['Oof. House takes it.', 'Mine, thank you!', 'Shake it off.'],
      gasp: ['Noo, I busted!', 'Not like this!'],
      pout: ['Okay, okay. You win.', 'Rude.'],
      laugh: ['Blackjack, baby!', 'Yes! Look at you!'],
      push: ['Twins!', 'Nobody wins? Aw.'],
    },
  },
];
const FACES = { hello: 'wink', bet: 'wink', deal: 'idle', ask: 'ask', smirk: 'smirk', gasp: 'gasp', pout: 'pout', laugh: 'laugh', push: 'idle' };
const art = file => new URL(`../../assets/art/${file}`, import.meta.url).href;

// which reaction a finished round gets
export function reactionFor({ net, playerBlackjack, dealerBust }) {
  if (playerBlackjack && net > 0) return 'laugh';
  if (dealerBust && net > 0) return 'gasp';
  if (net > 0) return 'pout';
  if (net < 0) return 'smirk';
  return 'push';
}

// who deals next: the one that was picked, or somebody new when they take turns
export function nextDealer(choice, current, rng = Math.random) {
  if (DEALERS.some(d => d.id === choice)) return choice;
  const rest = DEALERS.filter(d => d.id !== current);
  return rest[Math.floor(rng() * rest.length)].id;
}

let host = null;
let bubble = null;
let now = DEALERS[0];
let moodTimer = null;
let sayTimer = null;
let typeTimer = null;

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
    <div class="dealer-hand"></div>`;
  host.dataset.mood = 'idle';
  blinkSoon();
}

export const currentDealer = () => now;
// the point cards are dealt from
export const dealerHand = () => host?.querySelector('.dealer-hand');
export const dealerArt = d => ({ '--sheet': `url("${art(d.sheet)}")`, '--scene': `url("${art(d.scene)}")` });

function dress(node, d) {
  for (const [k, v] of Object.entries(dealerArt(d))) node.style.setProperty(k, v);
}

// bring a dealer to the table; the one before slides out of the frame
export async function seatDealer(id) {
  const next = DEALERS.find(d => d.id === id) || DEALERS[0];
  const swap = next !== now && host.style.getPropertyValue('--sheet');
  now = next;
  if (swap) await Promise.all([next.sheet, next.scene].map(f => { const i = new Image(); i.src = art(f); return i.decode().catch(() => {}); }));
  if (now !== next) return; // somebody else was picked while the art loaded
  const change = () => {
    dress(host, next);
    host.dataset.dealer = next.id;
    host.closest('.dealer-booth').querySelector('.dealer-name').textContent = next.name.toUpperCase();
  };
  const sprite = host.querySelector('.dealer-sprite');
  if (!swap || calm()) { change(); return; }
  await sprite.animate([{ transform: 'none' }, { transform: 'translateX(-105%)' }], { duration: 220, easing: 'steps(8)', fill: 'forwards' }).finished;
  sprite.getAnimations().filter(a => !(a instanceof CSSAnimation)).forEach(a => a.cancel());
  change();
  sprite.animate([{ transform: 'translateX(105%)' }, { transform: 'none' }], { duration: 300, easing: 'steps(10)' });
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
    const lines = now.lines[kind];
    say(lines[Math.floor(Math.random() * lines.length)], hold);
    moodTimer = setTimeout(() => { host.dataset.mood = 'idle'; }, hold + 300);
  }, delay);
}
