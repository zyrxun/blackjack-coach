# Blackjack Coach

Learn to count cards (Hi-Lo) and play perfect basic strategy in your browser:
a story mode, lessons, drills, a bankroll simulator, and a full casino table.

## Play online

No install, no clone: **https://zyrxun.github.io/blackjack-coach/**

(Progress is stored per browser, so your stats stay your own.)

## Run it

Any static file server from this directory, e.g.:

    python3 -m http.server 8123

Then open http://127.0.0.1:8123 — no build step, nothing to install, works
offline (except playing with friends). Progress (settings, drill stats, lesson completion) is stored in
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
- **Play**: a six-deck table with a bankroll that lasts between sessions.
  Open from the start. After each move it shows the correct one and why, and
  keeps the list beside the table until the next deal. It checks your bet
  sizes against the count, can hide the count and quiz you on it, and can seat
  one or two other players so there are more cards to count.
  Four pixel-art dealers (Reika, Homura, Shion and Kiara) take turns, deal the
  cards and react to how each hand ends. A golden dragon circles the table. You
  can pick one dealer, or switch the dealers, dragon and effects off in Settings.
- **Play with friends**: up to seven people at one table, each on their own
  phone or computer. Choose Play, then Play with friends, start a table and send
  the link. No accounts. Everyone gets $1,000 in play money and 30 seconds a move.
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

## Playing with friends

- The table's rules are in `src/engine/room.js`. Every browser plays through the
  same list of bets and moves, so everyone sees the same cards and no server has
  to run the game.
- The list is kept in a free Firebase database (`src/ui/net.js`). Its settings are
  in `src/ui/net-config.js`. They are meant to be public: `tools/firebase/rules.json`
  decides what a visitor may read and write. Setting `ONLINE` to `null` switches
  the feature off.
- If you change the rules file, publish it in the Firebase console too, then try it
  with `tools/firebase/check-rules.mjs`.
- It's made for friends, with play money. Each browser works out the whole table, so
  somebody who reads code could look up the dealer's hidden card.

## How the numbers are made

- `src/engine/ev.js` works out the expected value of every play at any count.
- `src/engine/edge-table.js` holds the edge at each true count, measured over 200
  million rounds on this engine. If you change the rules or the strategy, measure
  it again with `node tools/build-edge-table.mjs 100`.

The engine (`src/engine/`) never touches the page, so all of it can be tested.

For entertainment and skill training. Card counting is legal, but casinos
may refuse service to anyone.
