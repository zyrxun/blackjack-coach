// What the database rules must allow, and what a nosy or unkind visitor might try.
// Needs Firebase's emulators (free, runs on your computer), started from this folder:
//   npx firebase-tools@14 emulators:exec --only auth,database --project demo-bj "node check-rules.mjs"
// Or try the real database after changing its rules (this leaves one unused table behind for a day):
//   node check-rules.mjs real
import { ONLINE } from '../../src/ui/net-config.js';

const real = process.argv[2] === 'real';
const NS = real ? '' : 'ns=demo-bj-default-rtdb';
const DB = real ? `${ONLINE.databaseURL}/` : 'http://127.0.0.1:9000/';
const AUTH = `${real ? 'https:/' : 'http://127.0.0.1:9099'}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${real ? ONLINE.apiKey : 'x'}`;
const bad = [];
let tried = 0;

async function signIn() {
  const r = await fetch(AUTH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"returnSecureToken":true}' });
  const j = await r.json();
  return { token: j.idToken, id: j.localId };
}
async function call(method, path, who, value) {
  const r = await fetch(`${DB}${path}.json?${NS}${who ? `&auth=${who.token}` : ''}`, { method, body: value === undefined ? undefined : JSON.stringify(value) });
  return r.status;
}
async function want(ok, what, ...args) {
  tried++;
  const status = await call(...args);
  if ((status === 200) !== ok) bad.push(`${ok ? 'should work' : 'should be refused'}: ${what} (${status})`);
}
const yes = (...a) => want(true, ...a);
const no = (...a) => want(false, ...a);
const owner = (path, value) => fetch(`${DB}${path}.json?${NS}`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(value) });

const [ann, ben, cat] = await Promise.all([signIn(), signIn(), signIn()]);
const NOW = { '.sv': 'timestamp' };
const table = (who, more = {}) => ({ by: who.id, at: NOW, seed: 12345, v: 1, ...more });
const ev = (who, k, a, more = {}) => ({ u: who.id, k, at: NOW, ...(a === undefined ? {} : { a }), ...more });
const code = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
const id = code();
const T = `tables/${id}`;

// starting a table
await no('start signed out', 'PUT', T, null, table(ann));
await no('start in somebody else\'s name', 'PUT', T, ann, table(ben));
await no('a short code', 'PUT', 'tables/ABC', ann, table(ann));
await no('a code in small letters', 'PUT', 'tables/abcdef', ann, table(ann));
await no('a made-up time', 'PUT', T, ann, table(ann, { at: 5 }));
await no('extra things on the table', 'PUT', T, ann, table(ann, { junk: 'x' }));
await no('no seed', 'PUT', T, ann, { by: ann.id, at: NOW, v: 1 });
await no('a text seed', 'PUT', T, ann, table(ann, { seed: 'abc' }));
await no('events at a table that is not there', 'PUT', `${T}/log/0`, ann, ev(ann, 'sit', 'Ann'));
await no('sitting online at a table that is not there', 'PUT', `${T}/on/${ann.id}`, ann, true);
await yes('start a table', 'PUT', T, ann, table(ann));

// reading
await no('read signed out', 'GET', T);
await yes('read with the code', 'GET', T, ben);
await no('list every table', 'GET', 'tables', ben);
await no('read everything', 'GET', '', ben);
await no('write at the top', 'PUT', '', ben, { a: 1 });
await no('write somewhere else', 'PUT', 'other/x', ben, 1);

// the table itself cannot be changed
await no('take the table over', 'PUT', T, ben, table(ben));
await no('restart your own table', 'PUT', T, ann, table(ann));
await no('change the seed', 'PUT', `${T}/seed`, ann, 7);
await no('delete a new table', 'DELETE', T, ann);

// playing
await yes('come online', 'PUT', `${T}/on/${ann.id}`, ann, true);
await yes('sit down', 'PUT', `${T}/log/0`, ann, ev(ann, 'sit', 'Ann'));
await no('write over an event', 'PUT', `${T}/log/0`, ben, ev(ben, 'sit', 'Ben'));
await no('change your own event', 'PUT', `${T}/log/0`, ann, ev(ann, 'sit', 'Anna'));
await no('delete an event', 'DELETE', `${T}/log/0`, ann);
await no('change part of an event', 'PUT', `${T}/log/0/a`, ann, 'Anna');
await no('delete the whole log', 'DELETE', `${T}/log`, ann);
await no('play as somebody else', 'PUT', `${T}/log/1`, ben, ev(ann, 'bet', 1000));
await no('a made-up time on an event', 'PUT', `${T}/log/1`, ann, ev(ann, 'bet', 10, { at: Date.now() - 60000 }));
await no('no time on an event', 'PUT', `${T}/log/1`, ann, { u: ann.id, k: 'bet', a: 10 });
await no('a kind of event that is not a short word', 'PUT', `${T}/log/1`, ann, ev(ann, '<b>win</b>', 1000));
await no('extra things in an event', 'PUT', `${T}/log/1`, ann, ev(ann, 'bet', 10, { cards: 'AK' }));
await no('a very long name', 'PUT', `${T}/log/1`, ben, ev(ben, 'sit', 'x'.repeat(41)));
await no('a list instead of a detail', 'PUT', `${T}/log/1`, ben, ev(ben, 'sit', [1, 2]));
await no('a bet below zero', 'PUT', `${T}/log/1`, ann, ev(ann, 'bet', -5));
await no('an event signed out', 'PUT', `${T}/log/1`, null, ev(ann, 'bet', 10));
await no('an event number that is a word', 'PUT', `${T}/log/abc`, ann, ev(ann, 'bet', 10));
await no('an event number starting with 0', 'PUT', `${T}/log/01`, ann, ev(ann, 'bet', 10));
await no('an event number that is too big', 'PUT', `${T}/log/10000`, ann, ev(ann, 'bet', 10));
await yes('bet', 'PUT', `${T}/log/1`, ann, ev(ann, 'bet', 10));
await yes('hit', 'PUT', `${T}/log/2`, ann, ev(ann, 'act', 'H'));
await yes('answer the insurance question', 'PUT', `${T}/log/3`, ann, ev(ann, 'ins', 0));
await yes('time is up', 'PUT', `${T}/log/4`, ben, ev(ben, 'time'));
await yes('leave', 'PUT', `${T}/log/5`, ann, ev(ann, 'leave'));

// who is online
await no('put somebody else online', 'PUT', `${T}/on/${ben.id}`, ann, true);
await no('take somebody else offline', 'DELETE', `${T}/on/${ann.id}`, ben);
await no('something else instead of online', 'PUT', `${T}/on/${ben.id}`, ben, 'x'.repeat(1000));
await no('say that somebody who is online has gone', 'PUT', `${T}/log/6`, ben, ev(ben, 'gone', ann.id));
await no('say that nobody in particular has gone', 'PUT', `${T}/log/6`, ben, ev(ben, 'gone'));
await yes('go offline', 'DELETE', `${T}/on/${ann.id}`, ann);
await yes('say that somebody who is offline has gone', 'PUT', `${T}/log/6`, ben, ev(ben, 'gone', ann.id));

// two people at once: exactly one gets the place, every time
for (let n = 7; n < 27; n++) {
  const got = await Promise.all([ann, ben, cat].map(w => call('PUT', `${T}/log/${n}`, w, ev(w, 'bet', 10))));
  tried++;
  if (got.filter(s => s === 200).length !== 1) bad.push(`event ${n} was written ${got.filter(s => s === 200).length} times`);
}

// old tables can be cleared away (this part needs the emulator's owner key)
const old = code();
if (!real && (await owner(`tables/${old}`, table(ann, { at: Date.now() - 2 * 86400000 }))).status === 200) {
  await no('clear an old table signed out', 'DELETE', `tables/${old}`);
  await yes('clear an old table', 'DELETE', `tables/${old}`, ben);
}

console.log(`${tried} tried, ${bad.length} wrong`);
for (const b of bad) console.log(`  ${b}`);
process.exitCode = bad.length ? 1 : 0;
