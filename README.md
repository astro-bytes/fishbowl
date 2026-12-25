# Fishbowl

The party guessing game: everyone adds secret words, then teams describe them, act them out and say just one word. Your phones are the bowl, the timer and the scoreboard.

Players add secret words, then teams describe them, act them out and say just one word. The host picks the timing, word limits, teams, and whether to use everyone's phones, pass one phone or print a paper bowl.

The host's phone runs the game and saves it. Other phones connect straight to it using WebRTC. PeerJS's free public server introduces them, so everyone needs internet to load the page and join.

- `index.html`: the page
- `game.js`: the rules and scoring
- `app.js`: this game's screens
- `core.js` and `style.css`: the connections, saved games, common screens and styles shared by Astrobytes games
- `peerjs.min.js` and `qrcode.js`: MIT-licensed libraries, listed in `THIRD-PARTY.txt`

There is no build step. Host these files on any static HTTPS site, such as GitHub Pages.

© 2026 Astrobytes. All rights reserved.
