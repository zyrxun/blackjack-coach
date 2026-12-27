// net.js — the connection behind a shared table. No blackjack here: it creates tables, passes events both ways
// in one agreed order, and says who is online.
//
// A table is tables/<code> in a Firebase Realtime Database: a seed, a numbered list of events (log) and the people
// who are connected (on). Each number can be written once, so two people who act at the same moment can never both
// get it: the second one is refused and tries the next number. The Firebase files load when somebody first plays online.
import { ONLINE } from './net-config.js';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0 or 1: they look alike
const LAST = 9999;          // the highest event number the rules allow
const DAY = 86400000;
const PATIENCE = 12000;     // ms before a connection counts as failed
const MEMORY = 'bjc-tables'; // the tables this browser has used, so old ones can be cleared away

export const isCode = text => new RegExp(`^[${LETTERS}]{6}$`).test(text);
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => LETTERS[b % 32]).join('');

let opening = null;  // the promise of a connection
let gap = 0;         // server clock minus this one
let current = null;  // the table we are at
export const now = () => Date.now() + gap;

const pause = ms => new Promise(done => setTimeout(done, ms));
function inTime(promise) {
  let timer;
  const limit = new Promise((_, fail) => { timer = setTimeout(() => fail(new Error('offline')), PATIENCE); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

// The first tab keeps who you are, so your chips are still there tomorrow. Another tab in the same browser is a
// different player, which lets two people share a computer (or one person try it out).
async function isSecondTab() {
  if (sessionStorage.getItem('bjc-tab')) return true;
  if (!navigator.locks) return false;
  const first = await new Promise(done => {
    const giveUp = new AbortController();
    setTimeout(() => giveUp.abort(), 500); // after a reload the old page needs a moment to let go
    navigator.locks.request('bjc-first-tab', { signal: giveUp.signal }, () => { done(true); return new Promise(() => {}); }).catch(() => done(false));
  });
  if (!first) sessionStorage.setItem('bjc-tab', '2');
  return !first;
}

async function open() {
  const [appKit, authKit, api] = await Promise.all(['app', 'auth', 'database'].map(n => import(`../vendor/firebase-${n}.js`)));
  const second = await isSecondTab();
  const app = appKit.initializeApp(ONLINE, second ? 'second' : 'first');
  const auth = authKit.initializeAuth(app, { persistence: second ? authKit.browserSessionPersistence : authKit.browserLocalPersistence });
  const db = api.getDatabase(app);
  if (ONLINE.emulator) { // for tests: a pretend database on this computer
    authKit.connectAuthEmulator(auth, ONLINE.emulator.auth, { disableWarnings: true });
    api.connectDatabaseEmulator(db, ...ONLINE.emulator.database);
  }
  await auth.authStateReady();
  const { uid } = auth.currentUser || (await authKit.signInAnonymously(auth)).user;
  api.onValue(api.ref(db, '.info/serverTimeOffset'), s => { gap = s.val() || 0; });
  api.onValue(api.ref(db, '.info/connected'), s => current?.connected(!!s.val()));
  return { api, db, uid };
}

async function connect() {
  opening ??= open();
  opening.catch(() => { opening = null; });
  const net = await inTime(opening);
  net.api.goOnline(net.db);
  return net;
}

// drop the connection between tables, because the free database allows 100 at once
async function hangUp() {
  const net = await opening;
  if (net && !current) net.api.goOffline(net.db);
}

const readOnce = (api, ref) => inTime(new Promise((done, fail) => api.onValue(ref, s => done(s.val()), fail, { onlyOnce: true })));

function remember(code) {
  const list = recall().filter(([c]) => c !== code);
  localStorage.setItem(MEMORY, JSON.stringify([...list, [code, Date.now()]].slice(-60)));
}
function recall() {
  try { return (JSON.parse(localStorage.getItem(MEMORY)) || []).filter(x => isCode(x[0])); } catch { return []; }
}

// delete tables that this browser used more than a day ago, unless somebody is still there
async function tidy({ api, db }) {
  const old = recall().filter(([, at]) => Date.now() - at > DAY + 600000);
  for (const [code] of old) {
    const busy = await readOnce(api, api.ref(db, `tables/${code}/on`)).catch(() => true);
    if (!busy) await api.remove(api.ref(db, `tables/${code}`)).catch(() => {}); // already gone
    localStorage.setItem(MEMORY, JSON.stringify(recall().filter(([c]) => c !== code)));
  }
}

// make a new table and return its code
export async function openTable(version) {
  const { api, db, uid } = await connect();
  const [seed] = crypto.getRandomValues(new Uint32Array(1));
  for (let tries = 0; tries < 3; tries++) {
    const code = newCode();
    const made = await inTime(api.set(api.ref(db, `tables/${code}`), { by: uid, at: api.serverTimestamp(), seed, v: version })
      .then(() => true, () => false)); // refused: somebody else has this code
    if (made) return code;
  }
  throw new Error('refused');
}

// Go to a table. begin({seed, uid}) returns what to call when something happens:
//   events(list, n)  new events, starting at number n     restart()  forget every event, they are coming again
//   here(set)        who is online                        link(up)   our own connection came back or dropped
//   closed()         the table was deleted
export async function joinTable(code, version, begin) {
  const net = await connect();
  const { api, db, uid } = net;
  const at = path => api.ref(db, `tables/${code}/${path}`);
  const [seed, v] = await Promise.all([readOnce(api, at('seed')), readOnce(api, at('v'))]);
  if (seed === null) throw new Error('missing');
  if (v !== version) throw new Error('version');

  const tell = begin({ seed, uid });
  const log = [];
  let next = 0;   // the first event that has not been passed on
  let held = -1;  // our own event while the server has not said yes. Its time is only a guess until then
  let up = true;
  const pass = () => {
    const from = next;
    while (next !== held && log[next]) next++;
    if (next > from) tell.events(log.slice(from, next), from);
  };
  const put = s => {
    const n = Number(s.key);
    log[n] = s.val();
    if (n < next) { next = 0; tell.restart(); }
    pass();
  };
  const sayHello = () => {
    api.onDisconnect(at(`on/${uid}`)).remove();
    api.set(at(`on/${uid}`), true).catch(() => {}); // the table was deleted
  };
  const me = {
    code,
    connected(yes) {
      if (yes) sayHello();
      if (yes !== up) { up = yes; tell.link(yes); }
    },
  };
  const stops = [
    api.onChildAdded(at('log'), put),
    api.onChildChanged(at('log'), put),
    api.onChildRemoved(at('log'), s => {
      delete log[Number(s.key)];
      if (Number(s.key) < next) tell.closed();
    }),
  ];
  await readOnce(api, at('log')); // by now every event so far has been passed on
  current = me;
  sayHello();
  stops.push(api.onValue(at('on'), s => {
    const here = new Set(Object.keys(s.val() || {}));
    if (up && current === me && !here.has(uid)) sayHello(); // another tab with the same name on it has closed
    tell.here(here);
  }));
  remember(code);
  tidy(net);

  // one event at a time, in order. stillFine() is asked again before every try, because the table may have moved on
  let queue = Promise.resolve();
  const trySend = async (k, a, stillFine) => {
    for (let tries = 0; tries < 12 && next <= LAST; tries++) {
      if (!stillFine()) return false;
      const n = next;
      held = n;
      const event = { u: uid, k, at: api.serverTimestamp() };
      if (a !== undefined) event.a = a;
      const taken = await api.set(at(`log/${n}`), event).then(() => false, () => true);
      held = -1;
      pass();
      if (!taken) return true;
      await pause(40 + Math.random() * 160);
    }
    return false;
  };
  const send = (k, a, stillFine = () => true) => (queue = queue.then(() => trySend(k, a, stillFine)));

  return {
    send,
    isFull: () => next > LAST,
    async leave(seated) {
      if (current === me) current = null;
      if (seated) await Promise.race([send('leave'), pause(3000)]);
      stops.forEach(stop => stop());
      if (current?.code === code) return; // back already
      api.onDisconnect(at(`on/${uid}`)).cancel();
      await Promise.race([api.remove(at(`on/${uid}`)).catch(() => {}), pause(2000)]);
      hangUp();
    },
  };
}
