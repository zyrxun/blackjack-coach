// friends.js — playing with friends: the page to start or join a table, and keeping everyone at it in step.
//
// Every browser runs the same table (engine/room.js) from the same list of events (net.js). There are two copies here:
// `truth` takes each event the moment it arrives, for checking moves and watching the clock, and `view` is what the
// Play screen shows. It takes them one at a time, so the cards of one move land before the next move is shown.
import { Room, SeatView, SEATS, ROOM_VERSION, START_BANK } from '../engine/room.js';
import { ONLINE } from './net-config.js';
import { isCode, openTable, joinTable, now } from './net.js';
import { sitAt, standUp, playEvent, redraw, refreshHere, setClock } from './play.js';
import { el, fmtMoney, showModal, hideModal } from './cards.js';
import { save } from './store.js';

const AWAY = 12000;     // ms without a connection before the others give up your seat
const TOO_LATE = 6000;  // events older than this are shown at once, to catch up
const LOOK = 1300;      // ms to look at the result before the next cards

let state = null;
let gotoFn = null;
let game = null;        // the table we are at
let last = null;        // the code of the table we left, to offer the way back
let busy = false;       // the page is connecting

const $ = id => document.getElementById(id);
const say = (text, bad = false) => { $('friends-status').textContent = text; $('friends-status').classList.toggle('bad', bad); };
const linkTo = code => `${location.origin}${location.pathname}#t-${code}`;
const codeInLink = () => { const code = (location.hash.match(/^#t-(\w+)$/)?.[1] || '').toUpperCase(); return isCode(code) ? code : null; };
export const invited = () => (ONLINE ? codeInLink() : null);

export function initFriends(stateRef, goto) {
  state = stateRef;
  gotoFn = goto;
  if (!ONLINE) return;
  $('friends-start').addEventListener('click', () => go(async () => {
    say('Setting up a table…');
    const code = await openTable(ROOM_VERSION);
    await sit(code);
    if (game) invite();
  }));
  $('friends-form').addEventListener('submit', e => {
    e.preventDefault();
    const code = $('friends-code').value.trim().toUpperCase();
    if (!isCode(code)) { say('A table code has 6 letters and numbers, like ABC234.', true); $('friends-code').focus(); return; }
    go(() => { say('Finding the table…'); return sit(code); });
  });
  addEventListener('hashchange', () => { if (invited() && invited() !== game?.code) gotoFn('friends'); });
}

// the way in, on the Play page
export function friendsCard() {
  if (!ONLINE) return [];
  const card = el('button', { class: 'run-card friends-card', onclick: () => gotoFn('friends') },
    el('span', { class: 'run-icon' }, '👥'), el('h3', {}, 'Play with friends'),
    el('div', { class: 'run-desc' }, `Up to ${SEATS} people at one table. Send a link and deal.`));
  const back = last && el('button', { class: 'run-card friends-card', onclick: () => { sessionStorage.setItem('bjc-at', last); location.hash = `t-${last}`; } },
    el('span', { class: 'run-icon' }, '↩️'), el('h3', {}, `Back to table ${last}`),
    el('div', { class: 'run-desc' }, 'Your chips are still there.'));
  return back ? [back, card] : [card];
}

export function enterFriends() {
  const code = invited();
  $('friends-title').textContent = code ? 'You are invited to a table' : 'Play with friends';
  $('friends-about').textContent = `Up to ${SEATS} people play the same dealer, each on their own phone or computer. Everyone starts with ${fmtMoney(START_BANK)} in play money.`;
  $('friends-new').classList.toggle('hidden', !!code);
  $('friends-join').classList.toggle('primary', !!code);
  $('friends-join').textContent = code ? 'Sit down' : 'Join';
  $('friends-code').value = code || '';
  $('friends-name').value = state.settings.nickname || '';
  if (!busy) say('');
  if (code && sessionStorage.getItem('bjc-at') === code && state.settings.nickname) { $('friends-join').click(); return; } // the page was reloaded
  if (matchMedia('(hover: hover)').matches) $(state.settings.nickname ? (code ? 'friends-join' : 'friends-start') : 'friends-name').focus();
}

const TROUBLE = {
  offline: 'Could not connect. Check your internet and try again.',
  missing: 'There is no table with that code. Check it, or ask your friend for the link again.',
  version: 'Your friend has a different version of the game. Both refresh the page, then start a new table.',
  full: `That table is full. ${SEATS} people is the most.`,
};

// run one of the two buttons
async function go(steps) {
  if (busy) return;
  const name = $('friends-name').value.trim();
  if (!name) { say('Type your name first, so your friends know who you are.', true); $('friends-name').focus(); return; }
  state.settings.nickname = name;
  save(state);
  busy = true;
  $('friends-form').querySelectorAll('button').forEach(b => { b.disabled = true; });
  try {
    await steps();
  } catch (e) {
    say(TROUBLE[e.message] || 'Something went wrong. Try again in a moment.', true);
    if (!TROUBLE[e.message]) console.error(e);
  } finally {
    busy = false;
    $('friends-form').querySelectorAll('button').forEach(b => { b.disabled = false; });
  }
}

// ---------- at the table ----------
const mySeat = () => game.truth.players.get(game.uid)?.seat ?? null;
const canSit = () => game.truth.can(game.uid, 'sit', state.settings.nickname, now());
const ask = (k, a) => { const g = game; return g.net.send(k, a, () => game === g && g.truth.can(g.uid, k, a, now())); };

async function sit(code) {
  leaveFriends();
  const g = { code, queue: [], playing: false, here: new Set(), missing: new Map(), up: true, waitTimer: 0, clock: 0, tried: 0 };
  game = g;
  const mine = f => (...a) => { if (game === g) f(...a); }; // nothing may happen after we have left
  try {
    g.net = await joinTable(code, ROOM_VERSION, ({ seed, uid }) => {
      Object.assign(g, { seed, uid, truth: new Room(seed), view: new Room(seed) });
      return {
        events: mine(take),
        restart: mine(startOver),
        here: mine(here => { g.here = here; if (g.playing) refreshHere(); }),
        link: mine(up => { g.up = up; tick(); }),
        closed: mine(() => { gotoFn('friends'); say('This table was closed. Start a new one.', true); }),
      };
    });
    if (game === g && mySeat() === null && !await ask('sit', state.settings.nickname) && game === g) throw new Error('full');
  } catch (e) {
    if (game === g) game = null;
    g.net?.leave(false);
    throw e;
  }
  if (game !== g) { g.net.leave(true); return; } // they went to another page in the meantime
  last = null;
  sessionStorage.setItem('bjc-at', code);
  history.replaceState(null, '', `#t-${code}`);
  g.playing = true;
  say('');
  gotoFn('play');
  show();
  if (innerHeight < 860) document.querySelector('.table-felt').scrollIntoView(); // a short screen has room for the table or the page header, not both
  g.clock = setInterval(tick, 250);
}

// put the table as it is now on the screen
function show() {
  sitAt(new SeatView(game.view, game.uid), { send: ask, isHere: uid => game.here.has(uid), invite });
  redraw();
  tick();
}

function take(events, from) {
  const g = game;
  events.forEach((e, i) => {
    g.truth.apply(from + i, e);
    if (g.playing) g.queue.push([from + i, e]);
    else g.view.apply(from + i, e);
  });
  if (g.playing) play();
}

// show the waiting events, leaving each one the time it needs
function play() {
  const g = game;
  if (g.waitTimer) return;
  const settled = () => (g.view.round?.phase === 'settle' ? g.view.round : null);
  let behind = false;
  while (g.queue.length) {
    const [n, e] = g.queue.shift();
    const late = document.hidden || now() - e.at > TOO_LATE;
    const before = settled();
    const ms = playEvent(e, e.u === g.uid, () => g.view.apply(n, e), !late);
    behind = late;
    const ended = settled() && settled() !== before;
    const wait = late ? 0 : ms + (ended ? LOOK : 0);
    if (wait) {
      g.waitTimer = setTimeout(() => { g.waitTimer = 0; if (game === g) play(); }, wait);
      break;
    }
  }
  if (behind) redraw();
  tick();
}

// the server corrected an event we had already used: play the whole list again
function startOver() {
  clearTimeout(game.waitTimer);
  Object.assign(game, { truth: new Room(game.seed), view: new Room(game.seed), queue: [], waitTimer: 0 });
  if (!game.playing) return;
  const g = game;
  g.playing = false;
  queueMicrotask(() => { if (game === g) { g.playing = true; show(); } });
}

// four times a second: the clock, and what somebody has to do when time is up or a player has gone.
// Everyone watches, in case one of them is not looking, but they take turns to speak up.
function tick() {
  const g = game;
  if (!g?.playing) return;
  const t = now();
  const mates = g.truth.seated().filter(p => g.here.has(p.uid)).map(p => p.uid);
  const turn = Math.max(0, mates.indexOf(g.uid)) * 500;
  if (g.up && t > g.tried) {
    const w = g.truth.waiting();
    const quiet = g.truth.seated().find(p => {
      if (p.uid === g.uid || g.here.has(p.uid)) { g.missing.delete(p.uid); return false; }
      if (!g.missing.has(p.uid)) g.missing.set(p.uid, t);
      return t > g.missing.get(p.uid) + AWAY + turn;
    });
    if (mySeat() === null) { // the others gave up on us while we were away
      g.tried = t + 3000;
      if (canSit()) ask('sit', state.settings.nickname);
      else { gotoFn('friends'); say('You were away for a while and the table filled up.', true); return; }
    } else if (w.until !== null && t > w.until + 250 + turn) { g.tried = t + 1500; ask('time'); }
    else if (quiet) { g.tried = t + 1500; ask('gone', quiet.uid); }
  }
  tellTime(t);
}

function tellTime(t) {
  const g = game;
  if (!g.up) { setClock('You are offline. Reconnecting…', true); return; }
  if (g.net.isFull()) { setClock('This table has been used a lot. Start a new one to keep playing.', true); return; }
  const { phase, uids, until } = g.view.waiting();
  const left = until === null ? null : Math.max(0, Math.ceil((until - t) / 1000));
  const others = uids.filter(uid => uid !== g.uid).map(uid => g.view.players.get(uid).name);
  const who = others.length > 2 ? `${others.length} players` : others.join(' and ');
  const mine = uids.includes(g.uid);
  let text = '';
  if (phase === 'bet') {
    const alone = left === null && g.view.seated().length < 2;
    if (mine) text = alone ? 'Bet to play now, or invite friends first' : 'Place your bet';
    else if (who) text = `Waiting for ${who} to bet`;
  } else if (!g.waitTimer) { // not while the cards are still moving
    if (phase === 'insurance') text = mine ? 'Insurance: yes or no?' : `Waiting for ${who}`;
    else text = mine ? 'Your move' : `${who} to play`;
  }
  setClock(text && left !== null ? `${text} · ${left}` : text, mine && left !== null && left <= 7);
}

export function leaveFriends() {
  const g = game;
  if (!g) return;
  game = null;
  clearInterval(g.clock);
  clearTimeout(g.waitTimer);
  if (!g.playing) return; // still on the way in: sit() tidies up
  last = g.code;
  standUp();
  hideModal();
  sessionStorage.removeItem('bjc-at');
  if (codeInLink()) history.replaceState(null, '', location.pathname + location.search);
  g.net.leave(true);
}

// the link for friends, and who is here
function invite() {
  const { code, truth, uid } = game;
  const url = linkTo(code);
  const box = el('input', { class: 'invite-link', readonly: '', value: url, 'aria-label': 'Link to this table', onclick: e => e.target.select() });
  const copy = el('button', { class: 'btn primary', onclick: async () => {
    try { await navigator.clipboard.writeText(url); } catch { box.select(); document.execCommand('copy'); }
    copy.textContent = 'Copied';
    setTimeout(() => { copy.textContent = 'Copy the link'; }, 2000);
  } }, 'Copy the link');
  const share = navigator.share && matchMedia('(pointer: coarse)').matches
    ? el('button', { class: 'btn primary', onclick: () => navigator.share({ title: 'Blackjack', text: `Play blackjack with me. Table ${code}`, url }).catch(() => {}) }, 'Share the link') : null;
  if (share) copy.classList.remove('primary');
  const people = truth.seated();
  showModal(el('div', { class: 'invite-box' },
    el('div', { class: 'panel-title' }, 'Invite your friends'),
    el('p', {}, 'Send them this link, or tell them the table code.'),
    el('div', { class: 'invite-code' }, code),
    box,
    el('div', { class: 'pick-more' }, share, copy, el('button', { class: 'btn', onclick: hideModal }, 'Close')),
    el('div', { class: 'panel-title' }, `At the table: ${people.length} of ${SEATS}`),
    el('table', { class: 'stats invite-people' }, ...people.map(p => {
      const won = p.bank - p.bought;
      return el('tr', {}, el('td', {}, p.name + (p.uid === uid ? ' (you)' : '')), el('td', {}, fmtMoney(p.bank)),
        el('td', { class: won > 0 ? 'win' : won < 0 ? 'lose' : '' }, `${won > 0 ? '+' : ''}${fmtMoney(won)}`));
    }))));
}
