// fx.js — sparks, coins, petals and fire over the table, and the blackjack cut-in.
// Everything small is drawn on one low-resolution canvas that only runs while something is moving.
import { calm } from './deal.js';

const LIMIT = 260;

export function createFx(host, px) {
  const canvas = document.createElement('canvas');
  canvas.className = 'fx';
  canvas.setAttribute('aria-hidden', 'true');
  host.append(canvas);
  const ctx = canvas.getContext('2d');
  let bits = [];
  let last = 0;
  let size = 2;
  let on = true;

  function fit() {
    size = px();
    const w = Math.round(canvas.clientWidth / size);
    const h = Math.round(canvas.clientHeight / size);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  function frame(now) {
    const dt = Math.min(40, now - last) / 1000;
    last = now;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    bits = bits.filter(b => (b.age += dt) < b.life);
    for (const b of bits) {
      if (b.age < 0) continue;
      b.vy += b.fall * dt;
      b.vx *= 1 - b.drag * dt;
      b.x += (b.vx + (b.drift ? Math.sin(b.age * 4 + b.drift) * 14 : 0)) * dt;
      b.y += b.vy * dt;
      const t = b.age / b.life;
      ctx.fillStyle = b.colors[Math.min(b.colors.length - 1, Math.floor(t * b.colors.length))];
      const s = b.shrink ? Math.max(1, Math.round(b.size * (1 - t))) : b.size;
      const w = b.spin ? Math.max(1, Math.round(s * Math.abs(Math.cos(b.age * b.spin)))) : s; // a turning coin
      ctx.fillRect(Math.round(b.x - w / 2), Math.round(b.y - s / 2), w, s);
      if (b.star && t < 0.6) { // a little cross-shaped twinkle
        ctx.fillRect(Math.round(b.x) - 2, Math.round(b.y), 5, 1);
        ctx.fillRect(Math.round(b.x), Math.round(b.y) - 2, 1, 5);
      }
    }
    if (bits.length) requestAnimationFrame(frame);
  }

  function add(list) {
    if (!on || calm()) return;
    const idle = !bits.length;
    bits.push(...list.slice(0, LIMIT - bits.length));
    if (idle && bits.length) { fit(); last = performance.now(); requestAnimationFrame(frame); }
  }

  const local = p => {
    const box = canvas.getBoundingClientRect();
    return { x: (p.x - box.left) / px(), y: (p.y - box.top) / px() };
  };
  const many = (n, make) => Array.from({ length: n }, (_, i) => ({ age: 0, life: 0.6, vx: 0, vy: 0, fall: 0, drag: 0, size: 2, ...make(i) }));
  const rnd = (a, b) => a + Math.random() * (b - a);

  return {
    set(value) { on = value; },
    // dust and glints where a card lands
    land(at, fancy) {
      const p = local(at);
      add(many(fancy ? 9 : 5, i => {
        const a = rnd(0, Math.PI * 2);
        const v = rnd(18, fancy ? 58 : 40);
        return { x: p.x + Math.cos(a) * 14, y: p.y + Math.sin(a) * 18, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 3, life: rnd(0.25, 0.5), size: fancy ? 2 : 1, shrink: true, star: fancy && i < 3, colors: fancy ? ['#fff7d0', '#ffd84f', '#e88a1a'] : ['#ffffff', '#cfe9ff'] };
      }));
    },
    coins(at, n) {
      const p = local(at);
      add(many(n, () => {
        const a = rnd(-Math.PI * 0.85, -Math.PI * 0.15);
        const v = rnd(70, 170);
        return { x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, fall: 260, life: rnd(0.7, 1.2), size: 4, spin: rnd(8, 16), colors: ['#fff3b0', '#ffd84f', '#f0b622', '#d08a14'] };
      }));
    },
    // a ring of sparks, like a small firework
    ring(at, colors = ['#fff7d0', '#ffd77a', '#ff8a63']) {
      const p = local(at);
      add(many(28, i => {
        const a = i / 28 * Math.PI * 2;
        const v = i % 2 ? 95 : 70;
        return { x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 2.2, fall: 40, life: rnd(0.5, 0.75), size: 2, colors };
      }));
    },
    petals(n = 60) {
      fit();
      const kinds = [['#ff9dc4', '#e0609a'], ['#ffd84f', '#d08a14'], ['#fff3b0', '#f0b622']];
      add(many(n, i => ({ x: rnd(0, canvas.width), y: rnd(-40, -2), vy: rnd(50, 105), vx: rnd(-14, 6), drift: rnd(0.1, 6), age: -rnd(0, 0.7), life: rnd(1.8, 3), size: i % 4 ? 2 : 3, colors: kinds[i % 3] })));
    },
    // a breath of fire; `where` is asked again for every puff, because the dragon keeps moving
    fire(where, puffs = 12) {
      for (let k = 0; k < puffs; k++) {
        setTimeout(() => {
          const m = where();
          if (!m) return;
          const p = local(m);
          add(many(9, () => {
            const a = m.angle + rnd(-0.32, 0.42);
            const v = rnd(60, 150);
            return { x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: 1.6, life: rnd(0.3, 0.6), size: Math.round(rnd(3, 6)), shrink: true, colors: ['#fff7d0', '#ffd84f', '#ff7a26', '#e8340f', '#7a0d08'] };
          }));
        }, k * 45);
      }
    },
  };
}

// an anime cut-in: the dealer's face slides across the table behind big letters
export function cutIn(layer, { text, face, tint = '#c4213c' }) {
  if (calm()) return;
  layer.querySelector('.cutin')?.remove();
  const band = document.createElement('div');
  band.className = 'cutin';
  band.style.setProperty('--tint', tint);
  band.innerHTML = '<div class="cutin-lines"></div><div class="cutin-face"></div><div class="cutin-text"></div>';
  band.lastChild.textContent = text;
  Object.entries(face).forEach(([k, v]) => band.style.setProperty(k, v));
  layer.append(band);
  const [lines, portrait, words] = band.children;
  const time = 1500;
  band.animate([
    { transform: 'scaleY(0)', opacity: 1 }, { transform: 'scaleY(1)', offset: 0.09 },
    { transform: 'scaleY(1)', offset: 0.86, opacity: 1 }, { transform: 'scaleY(0)', opacity: 1 },
  ], { duration: time, easing: 'ease-out' }).onfinish = () => band.remove();
  lines.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-240px)' }], { duration: time });
  portrait.animate([
    { transform: 'translateX(-130%)' }, { transform: 'translateX(0)', offset: 0.2 }, { transform: 'translateX(4%)', offset: 0.84 }, { transform: 'translateX(140%)' },
  ], { duration: time, easing: 'ease-out' });
  words.animate([
    { transform: 'translateX(120%) skewX(-12deg)' }, { transform: 'translateX(0) skewX(-12deg)', offset: 0.24 },
    { transform: 'translateX(-3%) skewX(-12deg)', offset: 0.84 }, { transform: 'translateX(-160%) skewX(-12deg)' },
  ], { duration: time, easing: 'ease-out' });
}
