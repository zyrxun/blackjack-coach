# Blackjack Coach

Learn to count cards (Hi-Lo) and play perfect basic strategy in your browser:
a story mode, lessons, drills, a bankroll simulator, and a full casino table.

## Play online

No install, no clone: **https://zyrxun.github.io/blackjack-coach/**

(Progress is stored per browser, so your stats stay your own.)

## Run it

Any static file server from this directory, e.g.:

    python3 -m http.server 8123

Then open http://127.0.0.1:8123 — no build step, no dependencies, works
offline. Progress (settings, drill stats, lesson completion) is stored in
your browser's localStorage.

## Tests

    npm test          # or: node --test tests/

The tests cover the table rules, the count, the strategy chart and count plays
(checked against exact expected value), every Story stage, and the Bankroll Lab
maths, including that the engine still matches the measured edge table.

## What's inside

- **Story Mode**: a crew of card counters trains you over 19 stages in five
  chapters, then you take on the Moon Table. Each stage explains a few plays,
  tests exactly those, and brings back the hands you missed.
- **Play**: a six-deck table with a bankroll that lasts between sessions. Opens
  after Story chapters 1 and 2. Grades your plays and your bet sizes against the
  count, can hide the count and quiz you on it, and can seat one or two other
  players so there are more cards to count.
  Reika, a pixel-art dealer, tosses out the cards and reacts to how each hand ends.
- **Lessons**: eight lessons from the table layout to playing in a real casino,
  each with practice and a short check.
- **Count Drill**: one, two or three cards at a time, timed per deck, with the
  discard tray to read for the true count.
- **Perfect Strategy**: chart practice that returns to the hands you miss.
- **Bankroll Lab**: average win, swings and risk of ruin for your bets, plus
  what each true count earns.
- **Stats**: count accuracy, best clean deck, chart mastery and results.

Rules throughout: 6 decks, 75% dealt, dealer stands on soft 17, double after
split, late surrender, blackjack pays 3 to 2. Counting is Hi-Lo with the true
count rounded down.

## How the numbers are made

- `src/engine/ev.js` works out the expected value of every play at any count.
- `src/engine/edge-table.js` holds the edge at each true count, measured over 200
  million rounds on this engine. If you change the rules or the strategy, measure
  it again with `node tools/build-edge-table.mjs 100`.

The engine (`src/engine/`) never touches the page, so all of it can be tested.

For entertainment and skill training. Card counting is legal, but casinos
may refuse service to anyone.
