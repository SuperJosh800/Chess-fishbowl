# Chess Fishbowl

Review your chess.com games with Stockfish, then practise the positions where you went wrong.

- Enter a chess.com username to list recent games, or paste a PGN.
- Stockfish 19 (lite, WebAssembly) analyses every move in your browser: accuracy, move labels, an evaluation graph, and the best line after each mistake.
- Your mistakes, misses, and blunders become practice positions that come back after 1, 3, 7, 14, then 30 days. They are saved in the browser.

## 3D game

Press **3D game** to step inside the glass room where Gukesh beat Ding in the last game of the 2024 World Championship.

- Look from the room, the hall, either player's eyes, above, or the top of a piece. **On the board** shrinks you to 3 cm so you can walk among the pieces (W A S D, arrows, or the touch stick).
- Step, scrub or play through all 58 moves, or press **Play the story** for the key moments, acted out by the players.
- **Play from here** takes over either side at any position, against Stockfish.
- Links open at an exact spot: `/?room=1&ply=109&cam=board`. `cam` is `room`, `board`, `ding`, `gukesh`, `hall`, `above` or `ride`.

It is drawn with three.js, and its files (about 4.5 MB, all [made for this project](docs/room-credits.md)) only load when you open it. The figures are stylised, and the *About* panel says what was reported and what we made up. The layout is in [docs/3d-room-plan.md](docs/3d-room-plan.md).

## Running it

```sh
npm install   # also copies the Stockfish engine into public/stockfish
npm run dev
```

`npm run build` writes a static site to `dist/` that any web server can host.

Accuracy and the move labels follow Lichess's published win-chance formulas. Stockfish is GPL-3.0, so this project is too.
