// lab.js — Bankroll Lab screen: change a number, see what it does to your bankroll
import { analyse, riskOfRuin, bankrollFor, simulatePaths, FLAT_EDGE } from '../engine/lab.js';
import { el, fmtMoney, signed } from './cards.js';

let state = null;
const $ = id => document.getElementById(id);
const FIELDS = ['lab-bankroll', 'lab-unit', 'lab-spread', 'lab-hph', 'lab-hours', 'lab-leave'];
const money = n => fmtMoney(Math.abs(n) >= 20 ? Math.round(n) : Math.round(n * 100) / 100);
const pct = (x, d = 0) => (x > 0 && x < 0.01 ? 'under 1%' : `${(100 * x).toFixed(d)}%`);

export function initLab(stateRef) {
  state = stateRef;
  FIELDS.forEach(id => $(id).addEventListener('input', render));
}

export function enterLab() {
  const prof = state.activeProfile && state.profiles[state.activeProfile];
  if (prof && !prof.busted && !$('lab-bankroll').dataset.set) {
    $('lab-bankroll').value = Math.max(100, Math.round(prof.bankroll));
    $('lab-bankroll').dataset.set = '1';
  }
  render();
}

function verdict(risk, ev, maxUnits, need) {
  if (ev <= 0) {
    return ['bad', maxUnits === 1 ? 'You will lose slowly. Counting without raising your bets does not beat the house.'
      : 'This spread does not beat the house. Raise the biggest bet, or sit out the bad counts.'];
  }
  if (risk > 0.4) return ['bad', `Too risky. Keep these bets up and you go broke ${pct(risk)} of the time, even with the edge on your side. About ${money(need)} would bring that down to 5%.`];
  if (risk > 0.1) return ['mid', `Playable, but bumpy. There is a ${pct(risk)} chance of losing it all before the edge pays off. About ${money(need)} would bring that down to 5%.`];
  return ['good', `Solid. The chance of ever losing it all with these bets is ${pct(risk)}.`];
}

function render() {
  const num = (id, min, fallback) => Math.max(min, parseFloat($(id).value) || fallback);
  const bankroll = num('lab-bankroll', 1, 5000), unit = num('lab-unit', 1, 5);
  const maxUnits = Number($('lab-spread').value), hph = Number($('lab-hph').value), hours = Number($('lab-hours').value);
  const a = analyse({ unit, maxUnits, leave: $('lab-leave').value === 'leave' });
  const risk = riskOfRuin(bankroll, a.ev, a.variance), need = bankrollFor(0.05, a.ev, a.variance);
  const sim = simulatePaths({ bankroll, ev: a.ev, sd: a.sd, handsPerHour: hph, hours, unit });
  const [tone, text] = verdict(risk, a.ev, maxUnits, need);
  const evHour = a.ev * hph, sdHour = a.sd * Math.sqrt(hph);
  const stat = (k, v, note) => el('div', { class: 'lab-stat' }, el('span', {}, k), el('b', {}, v), el('small', {}, note));
  $('lab-results').replaceChildren(
    el('p', { class: `lab-verdict ${tone}` }, text),
    el('div', { class: 'lab-stats' },
      stat('Average per hour', `${evHour >= 0 ? '+' : '−'}${money(Math.abs(evHour))}`, 'over the long run'),
      stat('A normal hour', `${money(evHour - sdHour)} to ${money(evHour + sdHour)}`, 'about two hours in three'),
      stat(`Ahead after ${hours} h`, pct(sim.ahead), `${sim.paths.length} simulated players`),
      stat(`Broke within ${hours} h`, sim.busted ? pct(sim.busted) : '0%', 'same players')),
    el('h3', {}, `Where ${money(bankroll)} could go in ${hours} hours`),
    chart(sim, bankroll, hours),
    el('p', { class: 'stage-rules' }, `Each thin line is one player making the same bets. Half of them finish above ${money(sim.mid)}. One in ten finishes below ${money(sim.low)}, one in ten above ${money(sim.high)}.`),
    el('h3', {}, 'Where the money comes from'),
    byCount(a),
    el('p', { class: 'stage-rules' }, `Measured over 200 million hands on this app’s own table: 6 decks, 75% dealt, perfect play. Without counting, perfect basic strategy loses ${(-100 * FLAT_EDGE).toFixed(2)}% of every bet. Real tables are harder: mistakes, tips and slow dealers all come out of your side.`),
  );
}

function chart(sim, bankroll, hours) {
  const W = 640, H = 240, L = 56, B = 24, T = 8, R = 8;
  const finals = sim.paths.flat().sort((x, y) => x - y);
  const top = Math.max(bankroll * 1.2, finals[Math.floor(finals.length * 0.985)]);
  const x = i => L + (W - L - R) * i / sim.steps, y = v => H - B - (H - B - T) * Math.min(v, top) / top;
  const line = p => p.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const mid = Array.from({ length: sim.steps + 1 }, (_, i) => sim.paths.map(p => p[i]).sort((m, n) => m - n)[sim.paths.length >> 1]);
  const raw = top / 4, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
  const ticks = []; for (let v = 0; v <= top; v += step) ticks.push(v);
  const box = el('div', { class: 'lab-chart' });
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Simulated bankrolls over ${hours} hours">
    ${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v >= 1000 ? '$' + +(v / 1000).toFixed(1) + 'k' : '$' + Math.round(v)}</text>`).join('')}
    <text x="${L}" y="${H - 6}">0 h</text><text x="${W - R}" y="${H - 6}" text-anchor="end">${hours} h</text>
    ${sim.paths.slice(0, 40).map(p => `<polyline points="${line(p)}" class="${p[sim.steps] === 0 ? 'path broke' : 'path'}"/>`).join('')}
    <line x1="${L}" x2="${W - R}" y1="${y(bankroll)}" y2="${y(bankroll)}" class="start"/>
    <polyline points="${line(mid)}" class="mid"/></svg>
    <div class="lab-key"><span class="k-mid">middle player</span><span class="k-path">other players</span><span class="k-broke">went broke</span><span class="k-start">where you started</span></div>`;
  return box;
}

function byCount(a) {
  const rows = a.rows.filter(r => r.tc >= -3 && r.tc <= 6);
  const lump = (r, list) => list.reduce((n, q) => ({ ...n, share: n.share + q.share, ev: n.ev + q.ev, w: n.w + q.share * q.edge }), { ...r, share: 0, ev: 0, w: 0 });
  const low = lump(rows[0], a.rows.filter(r => r.tc <= -3)), high = lump(rows.at(-1), a.rows.filter(r => r.tc >= 6));
  low.edge = low.w / low.share; high.edge = high.w / high.share;
  const all = [low, ...rows.slice(1, -1), high];
  return el('div', { class: 'table-scroll' }, el('table', { class: 'stats lab-table' },
    el('tr', {}, el('th', {}, 'True count'), el('th', {}, 'How often'), el('th', {}, 'Your edge'), el('th', {}, 'Your bet'), el('th', {}, 'Per 100 hands')),
    ...all.map((r, i) => el('tr', { class: r.edge > 0 ? 'plus' : '' },
      el('td', {}, signed(r.tc) + (i === 0 ? ' or less' : i === all.length - 1 ? ' or more' : '')),
      el('td', {}, `${(100 * r.share).toFixed(1)}%`),
      el('td', {}, `${r.edge > 0 ? '+' : '−'}${Math.abs(100 * r.edge).toFixed(1)}%`),
      el('td', {}, r.units ? money(r.bet) : 'sit out'),
      el('td', {}, `${r.ev >= 0 ? '+' : '−'}${money(Math.abs(100 * r.ev))}`)))));
}
