// dragon.js — a golden pixel-art dragon that circles the border of the table.
// The body is not a picture: every art pixel near the border knows how far along the border it is and how far
// off it, so drawing a frame is one table lookup per pixel. The head is the sprite assets/art/dragon.png.

const FPS = 20;                          // pixel art looks right in steps, and it leaves the phone time for the cards
const BAND = 25;                         // art pixels either side of the path that the dragon can touch
const NECK = { x: 13, y: 22, drop: 11 };  // where the sprite sits on the path, and how much lower its neck joins the body
const HALF = 8;                          // half the thickness of the body

const rgb = hex => { const n = parseInt(hex, 16); return (0xff000000 | (n & 255) << 16 | (n >> 8 & 255) << 8 | n >> 16) >>> 0; };
const LINE = rgb('34140a');
const GOLD = ['6b3a08', '9c5a0c', 'd08a14', 'f0b622', 'ffd84f', 'fff3b0'].map(rgb);
const BELLY = ['a8713a', 'd9a860', 'f6dba0'].map(rgb);
const FLAME = ['7a0d08', 'b81a0c', 'e8340f', 'ff7a26', 'ffc04d'].map(rgb);
const CLAW = rgb('fff6dc');

// one scale, brightest where the light hits; 0 is the gap between scales
const SCALE = ['3443200', '4543320', '3433220', '2322100'];

const LEG = [
  '...gggggGGg........',
  '..fogggGGGGgo......',
  'fff.oggGGGGGgo.....',
  '.fff.oggGGGGgo.....',
  '..ff..oggGGGgo.....',
  '...f.oggGGggo......',
  '....oggGGgo........',
  '...oggGGgo.........',
  '...oggGGggooo......',
  '...ogggGGggGggoo...',
  '....oogGgoogGGggo..',
  '.....ow.oGgo.ooggo.',
  '......w..owo...oowo',
  '..........w......w.',
];

const mod = (a, n) => ((a % n) + n) % n;

// the whole body laid out straight: u runs from the neck to the tail, v from the spine (-) to the belly (+)
function paintBody(length, step) {
  const width = BAND * 2 + 1;
  const tex = new Uint32Array(length * width);
  const put = (u, v, c) => { if (u >= 0 && u < length && v >= -BAND && v <= BAND) tex[(v + BAND) * length + u] = c; };
  const tail = 40;
  const radius = u => {
    const left = (length - tail - u) / (length - tail);
    return left <= 0 ? 0 : HALF * Math.min(1, 0.22 + 1.25 * left ** 0.8) + (u > 20 && left > 0.4 ? 1 : 0);
  };
  for (let u = 0; u < length; u++) {
    const r = Math.round(radius(u));
    if (r > 0) {
      for (let v = -r; v <= r; v++) {
        const t = v / r;
        if (Math.abs(v) === r) { put(u, v, LINE); continue; }
        if (t > 0.38) { put(u, v, u % 6 === 0 ? LINE : BELLY[t > 0.72 ? 0 : u % 6 === 1 ? 2 : 1]); continue; }
        const y = v + r;
        const shade = +SCALE[y & 3][mod(u + (y >> 2 & 1) * 3, 7)];
        const light = shade + 1.3 - Math.abs(t + 0.45) * 2.6;
        put(u, v, shade ? GOLD[Math.max(1, Math.min(5, Math.round(light)))] : GOLD[0]);
      }
      // flame-coloured fins along the spine
      const f = mod(u, 9);
      const tall = Math.round((6 - Math.abs(f - 5.5) * 1.3) * Math.min(1, r / 6));
      for (let k = 0; k < tall; k++) put(u + (k >> 1), -r - k, k === tall - 1 ? LINE : FLAME[Math.min(4, 1 + k)]);
    }
  }
  // tail: a tuft of fire
  for (const [bend, long, thick, tone] of [[-9, 30, 3.4, 1], [9, 28, 3.2, 1], [-4.5, 38, 4, 2], [4, 36, 3.8, 2], [0, tail + 4, 3.6, 3]]) {
    for (let k = 0; k < long; k++) {
      const t = k / long;
      const mid = bend * Math.sin(t * 2.2) + Math.sin(t * 7 + bend) * 1.6;
      const half = thick * Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.2)) ** 0.7;
      const top = Math.round(mid - half);
      const bottom = Math.round(mid + half);
      for (let v = top; v <= bottom; v++) {
        const edge = v === top || v === bottom;
        put(length - tail - 4 + k, v, edge && half > 1 ? (tone === 1 ? LINE : FLAME[0]) : FLAME[Math.min(4, tone + (v < mid ? 1 : 0))]);
      }
    }
  }
  // four legs, the near pair and the far pair out of step
  [0.13, 0.2, 0.52, 0.59].forEach((at, i) => {
    const u0 = Math.round(at * length) + ((i + step) % 2 ? 3 : -3);
    const lift = (i + step) % 2 ? 0 : -1;
    const r = Math.round(radius(u0));
    LEG.forEach((row, y) => [...row].forEach((ch, x) => {
      const c = { g: GOLD[2], G: GOLD[4], o: LINE, w: CLAW, f: FLAME[2] }[ch];
      if (c) put(u0 + 9 - x, r - 4 + y + lift, c);
    }));
  });
  return tex;
}

const brighter = tex => tex.map(c => {
  if (!c || c === LINE) return c;
  const up = (s, k) => Math.min(255, (c >>> s & 255) * 0.6 + k) << s;
  return (0xff000000 | up(16, 80) | up(8, 112) | up(0, 118)) >>> 0;
});

export function createDragon(host, { px, isVisible, still }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'dragon';
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);
  const ctx = canvas.getContext('2d');
  let head = null;       // sprite pixels
  let geo = null;        // the path, and where each nearby pixel sits on it
  let body = [];
  let shiny = [];
  let at = 0.12;         // how far round the table the neck is, 0 to 1
  let speed = 1;
  let boost = 0;         // time until which it rushes
  let glint = -1;        // a flash of light running down the body
  let last = 0;
  let running = false;
  let on = false;

  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    head = { w: img.width, h: img.height, data: new Uint32Array(g.getImageData(0, 0, img.width, img.height).data.buffer) };
    wake();
  };
  img.src = 'assets/art/dragon.png';

  // a point on the path: position, and the direction of travel (clockwise from the top left)
  function pathAt(s) {
    const { w, h, r, x0, y0, total } = geo;
    const arc = Math.PI * r / 2;
    const left = x0 + r;
    const top = y0 + r;
    s = mod(s, total);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      const len = i % 2 ? h : w;
      if (s < len) {
        return [{ x: left + s, y: y0, a }, { x: left + w + r, y: top + s, a }, { x: left + w - s, y: top + h + r, a }, { x: x0, y: top + h - s, a }][i];
      }
      s -= len;
      if (s < arc) {
        const turn = a - Math.PI / 2 + s / r;
        return { x: left + (i < 2 ? w : 0) + Math.cos(turn) * r, y: top + (i === 1 || i === 2 ? h : 0) + Math.sin(turn) * r, a: a + s / r };
      }
      s -= arc;
    }
    return { x: left, y: y0, a: 0 };
  }

  function layout() {
    const size = px();
    const box = host.getBoundingClientRect();
    if (!box.width) return false;
    const pad = Math.ceil(Math.min(BAND * size, 60) / size);
    const side = Math.min(pad, Math.floor(Math.max(0, Math.min(box.left, innerWidth - box.right)) / size)); // never widen the page
    const W = Math.round(box.width / size) + side * 2;
    const H = Math.round(box.height / size) + pad * 2;
    if (geo && geo.W === W && geo.H === H && geo.size === size) return true;
    canvas.width = W; canvas.height = H;
    const border = parseFloat(getComputedStyle(host).borderLeftWidth) || 0;
    Object.assign(canvas.style, { left: `${-side * size - border}px`, top: `${-pad * size - border}px`, width: `${W * size}px`, height: `${H * size}px` });
    const inset = Math.round(border / size / 2) + 3; // ride just inside the middle of the border
    const r = 24;
    const w = W - side * 2 - inset * 2 - r * 2;
    const h = H - pad * 2 - inset * 2 - r * 2;
    const x0 = side + inset;
    const y0 = pad + inset;
    const arc = Math.PI * r / 2;
    const total = 2 * (w + h) + 4 * arc;
    const list = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = x - x0 - r;
        const dy = y - y0 - r;
        const ox = dx < 0 ? dx : dx > w ? dx - w : 0;
        const oy = dy < 0 ? dy : dy > h ? dy - h : 0;
        let d;
        let s;
        if (ox && oy) { // a corner
          const len = Math.hypot(ox, oy);
          d = len - r;
          const c = ox > 0 ? (oy < 0 ? 0 : 1) : (oy > 0 ? 2 : 3);
          const ang = mod(Math.atan2(oy, ox) - (c - 1) * Math.PI / 2, Math.PI * 2);
          s = [w, w + h + arc, 2 * w + h + 2 * arc, 2 * (w + h) + 3 * arc][c] + ang * r;
        } else { // a straight side
          const up = -dy - r;
          const right = dx - w - r;
          const down = dy - h - r;
          const left = -dx - r;
          d = Math.max(up, right, down, left);
          s = d === up ? dx : d === right ? w + arc + dy : d === down ? w + h + 2 * arc + (w - dx) : 2 * w + h + 3 * arc + (h - dy);
        }
        if (Math.abs(d) <= BAND) list.push(y * W + x, Math.round(mod(s, total)), Math.round(d));
      }
    }
    const length = Math.min(760, Math.round(total * 0.62));
    geo = { W, H, size, w, h, r, x0, y0, total: Math.round(total), pixels: Int32Array.from(list), length, frame: new ImageData(W, H) };
    geo.out = new Uint32Array(geo.frame.data.buffer);
    body = [paintBody(length, 0), paintBody(length, 1)];
    shiny = body.map(brighter);
    return true;
  }

  function draw(now) {
    const { W, H, pixels, out, total, length } = geo;
    out.fill(0);
    const neck = Math.round(at * total);
    const step = Math.floor(now / 260) & 1;
    const plain = body[step];
    const lit = shiny[step];
    // each part of the body sways; the sway runs backwards along it
    const sway = new Int8Array(length);
    for (let u = 0; u < length; u++) {
      const ease = Math.min(1, u / 60);
      sway[u] = Math.round(NECK.drop * (1 - Math.min(1, u / 34)) - Math.sin(u / 17 - now / 420) * 5 * ease);
    }
    for (let i = 0; i < pixels.length; i += 3) {
      let u = neck - pixels[i + 1];
      if (u < 0) u += total;
      if (u >= length) continue;
      const v = -pixels[i + 2] - sway[u]; // outside the table is the spine
      if (v < -BAND || v > BAND) continue;
      const c = (glint >= 0 && Math.abs(u - glint - v) < 7 ? lit : plain)[(v + BAND) * length + u];
      if (c) out[pixels[i]] = c;
    }
    // the head, turned to face along the path
    const p = pathAt(neck);
    const nod = Math.round(Math.sin(now / 420) * 1.5);
    const cos = Math.cos(p.a);
    const sin = Math.sin(p.a);
    const reach = 48;
    for (let y = -reach; y <= reach; y++) {
      const oy = Math.round(p.y) + y;
      if (oy < 0 || oy >= H) continue;
      for (let x = -reach; x <= reach; x++) {
        const ox = Math.round(p.x) + x;
        if (ox < 0 || ox >= W) continue;
        const hx = Math.round(x * cos + y * sin) + NECK.x;
        const hy = Math.round(-x * sin + y * cos) + NECK.y + nod;
        if (hx < 0 || hy < 0 || hx >= head.w || hy >= head.h) continue;
        const c = head.data[hy * head.w + hx];
        if (c >>> 24 > 127) out[oy * W + ox] = c;
      }
    }
    ctx.putImageData(geo.frame, 0, 0);
  }

  function tick(now) {
    if (!on || !isVisible() || document.hidden) { running = false; return; }
    requestAnimationFrame(tick);
    if (now - last < 1000 / FPS - 4) return;
    const dt = Math.min(100, now - last);
    last = now;
    speed += ((now < boost ? 7 : 1) - speed) * 0.12;
    at = mod(at + 24 * speed * dt / 1000 / geo.total, 1);
    if (glint >= 0) { glint += dt * 0.7; if (glint > geo.length + 30) glint = -1; }
    else if (Math.random() < dt / 7000) glint = -10;
    draw(now);
  }

  // start again after the table was hidden, resized or redrawn
  function wake() {
    canvas.hidden = !on;
    if (!on || !head || !isVisible() || !layout()) return;
    if (still()) { draw(0); return; }
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(tick);
  }
  new ResizeObserver(() => { if (on && head && isVisible() && layout()) { if (still()) draw(0); } }).observe(host);
  document.addEventListener('visibilitychange', wake);

  return {
    wake,
    set(value) { on = value; wake(); },
    // rush round the table for a moment, with a flash of light down the body
    rush(ms = 1400) { boost = performance.now() + ms; glint = -10; },
    // where the mouth is, in page coordinates, and which way it points
    mouth() {
      if (!on || !geo) return null;
      const p = pathAt(at * geo.total);
      const box = canvas.getBoundingClientRect();
      const mx = 36;
      const my = 2;
      return { x: box.left + (p.x + Math.cos(p.a) * mx - Math.sin(p.a) * my) * geo.size, y: box.top + (p.y + Math.sin(p.a) * mx + Math.cos(p.a) * my) * geo.size, angle: p.a };
    },
  };
}
