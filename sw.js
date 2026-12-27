// Blackjack Coach service worker — offline support for the installed app.
// strategy: navigation = network-first (deploys propagate), assets = cache-first.
const VERSION = 'v9'; // bump whenever any cached file changes
const CACHE = `bjc-${VERSION}`;
const PRECACHE = [
  './', 'index.html', 'manifest.webmanifest?v=2', 'icons/icon-192.png?v=2', 'icons/apple-touch-icon.png?v=2', 'src/styles.css?v=11',
  // anime deck
  ...['J', 'Q', 'K', 'A'].flatMap(r => ['S', 'H', 'D', 'C'].map(s => `src/assets/anime/${r}${s}.svg`)),
  'src/assets/anime/back.svg',
  'assets/art/dealer.png',
  'assets/art/dealer-bg.png',
  'assets/art/dealer-emotes.png',
  ...['homura', 'shion', 'kiara'].flatMap(d => [`assets/art/dealer-${d}.png`, `assets/art/dealer-bg-${d}.png`]),
  'assets/art/dragon.png',
  'src/engine/blackjack.js',
  'src/engine/count.js',
  'src/engine/curriculum.js',
  'src/engine/edge-table.js',
  'src/engine/ev.js',
  'src/engine/hand.js',
  'src/engine/lab.js',
  'src/engine/room.js',
  'src/engine/shoe.js',
  'src/engine/spaced.js',
  'src/engine/strategy.js',
  'src/ui/app.js?v=2',
  'src/ui/cards.js',
  'src/ui/deal.js',
  'src/ui/dealer.js',
  'src/ui/dragon.js',
  'src/ui/drill.js',
  'src/ui/explain.js',
  'src/ui/friends.js',
  'src/ui/fx.js',
  'src/ui/glossary.js',
  'src/ui/lab.js',
  'src/ui/lessons.js',
  'src/ui/net-config.js',
  'src/ui/net.js',
  'src/ui/play.js',
  'src/ui/review.js',
  'src/ui/sound.js',
  'src/ui/store.js',
  'src/ui/story.js',
  'src/ui/trainer.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  // page loads: try network so new deploys land, fall back to cache offline
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put('./', copy));
          return res;
        })
        .catch(() => caches.match('./').then(hit => hit || caches.match('index.html')))
    );
    return;
  }

  // static assets: cache-first
  e.respondWith(
    caches.match(req).then(hit => {
      if (hit) return hit;
      return fetch(req).then(res => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
