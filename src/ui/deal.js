// deal.js — moves cards and chips around the table.
// Only transform and opacity are animated, so the browser can hand the work to the graphics chip and it stays smooth.
import { sfx } from './sound.js';

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const FLY = 380;        // ms a card spends in the air
const FLIP_AT = 0.55;   // it starts turning over this far into the flight
const FLIP = 300;
const STEP = 115;       // gap between cards when a round is dealt
const DRAW_STEP = 380;  // the dealer's own draws go one at a time

const centre = node => {
  const b = node.getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
};

function turnOver(card, delay) {
  const timing = { duration: FLIP, delay, easing: 'cubic-bezier(0.4, 0, 0.3, 1)', fill: 'backwards' };
  card.querySelector('.front').animate([{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0deg)' }], timing);
  card.querySelector('.back').animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }], timing);
}

// where every card on the table is right now, so the ones that shift can glide to their new place
export function measure(cards) {
  return new Map([...cards].filter(c => c.isConnected).map(c => [c, centre(c)]));
}

// Animate one redraw of the table.
//   before: positions from measure(), taken before the redraw
//   dealt:  cards that are new, in dealing order; then reveal: hidden cards that were just turned over;
//   draws:  then the cards the dealer takes, slowly enough to follow each one
//   from:   the element cards are dealt from
// Returns how long it takes until the dealt cards are face up, and until everything is.
export function animateCards({ before, dealt, reveal, draws, from, onLand }) {
  if (calm()) return { dealtBy: 0, doneBy: 0 };
  const origin = from ? centre(from) : { x: innerWidth, y: 0 };
  const flying = [...dealt, ...draws];
  const targets = flying.map(centre); // read every position first, then write, so the page is laid out once
  const shifts = [...before].filter(([c]) => c.isConnected).map(([c, was]) => {
    const now = centre(c);
    return [c, was.x - now.x, was.y - now.y];
  });
  for (const [card, dx, dy] of shifts) {
    if (Math.abs(dx) + Math.abs(dy) < 1) continue;
    card.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' });
  }
  const fly = (card, i, delay) => {
    const dx = origin.x - targets[i].x;
    const dy = origin.y - targets[i].y;
    card.animate([
      { transform: `translate(${dx}px, ${dy}px) rotate(-150deg) scale(0.35)`, opacity: 0 },
      { opacity: 1, offset: 0.12 },
      { transform: 'none', opacity: 1 },
    ], { duration: FLY, delay, easing: 'cubic-bezier(0.22, 0.7, 0.25, 1)', fill: 'backwards' });
    const up = card.classList.contains('up');
    if (up) turnOver(card, delay + FLY * FLIP_AT);
    setTimeout(() => sfx('card'), delay);
    if (onLand) setTimeout(() => { if (card.isConnected) onLand(card); }, delay + FLY * 0.8);
    return delay + (up ? FLY * FLIP_AT + FLIP * 0.7 : FLY);
  };
  let dealtBy = 0;
  dealt.forEach((card, i) => { dealtBy = Math.max(dealtBy, fly(card, i, i * STEP)); });
  let doneBy = dealtBy;
  for (const card of reveal) {
    const delay = dealtBy + 60;
    turnOver(card, delay);
    card.animate([{ transform: 'none' }, { transform: 'translateY(-10px) scale(1.06)' }, { transform: 'none' }], { duration: FLIP + 80, delay });
    setTimeout(() => sfx('flip'), delay);
    doneBy = delay + FLIP;
  }
  const start = doneBy;
  draws.forEach((card, i) => { doneBy = fly(card, dealt.length + i, start + i * DRAW_STEP); });
  return { dealtBy: Math.round(dealtBy), doneBy: Math.round(doneBy) };
}

const CHIP_COLORS = ['#c0392b', '#2e86c1', '#212f3d', '#7d3c98', '#b89420', '#1e8449'];
export const chipColor = i => CHIP_COLORS[i % CHIP_COLORS.length];

// slide chips across the felt, for example from the tray to the bet, or from the dealer to a winning hand
export function slideChips(layer, from, to, count, { delay = 0, gap = 55 } = {}) {
  if (calm() || !from || !to) return;
  const host = layer.getBoundingClientRect();
  const a = centre(from);
  const b = centre(to);
  for (let i = 0; i < count; i++) {
    const chip = document.createElement('div');
    chip.className = 'chip-coin fly';
    chip.style.background = chipColor(i);
    chip.style.left = `${b.x - host.left - 20}px`;
    chip.style.top = `${b.y - host.top - 6}px`;
    layer.append(chip);
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    chip.animate([
      { transform: `translate(${dx}px, ${dy}px)`, opacity: 0 },
      { opacity: 1, offset: 0.15 },
      { transform: `translate(${dx * 0.4}px, ${dy * 0.4 - 26}px)`, offset: 0.6 },
      { transform: 'none', opacity: 1 },
    ], { duration: 420, delay: delay + i * gap, easing: 'cubic-bezier(0.3, 0.6, 0.3, 1)', fill: 'backwards' }).onfinish = () => chip.remove();
  }
}

// clear a finished round: the cards slide off to the discard tray at the top right
export function sweepCards(layer, cards) {
  if (calm()) return;
  const host = layer.getBoundingClientRect();
  const spots = cards.map(c => c.getBoundingClientRect());
  cards.forEach((card, i) => {
    const b = spots[i];
    if (!b.width) return;
    Object.assign(card.style, { position: 'absolute', margin: 0, left: `${b.left - host.left}px`, top: `${b.top - host.top}px` });
    layer.append(card);
    card.animate([
      { transform: 'none', opacity: 1 },
      { transform: `translate(${host.right - b.left}px, ${host.top - b.top - b.height}px) rotate(40deg) scale(0.6)`, opacity: 0 },
    ], { duration: 260, delay: i * 14, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)', fill: 'both' }).onfinish = () => card.remove();
  });
}
