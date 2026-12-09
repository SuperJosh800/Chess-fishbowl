# Chess Fishbowl

Review your chess.com games with Stockfish, then practise the positions where you went wrong.

- Enter a chess.com username to list recent games, or paste a PGN.
- Stockfish 19 (lite, WebAssembly) analyses every move in your browser: accuracy, move labels, an evaluation graph, and the best line after each mistake.
- Your mistakes, misses, and blunders become practice positions that come back after 1, 3, 7, 14, then 30 days. They are saved in the browser.

## Running it

```sh
npm install   # also copies the Stockfish engine into public/stockfish
npm run dev
```

`npm run build` writes a static site to `dist/` that any web server can host.

Accuracy and the move labels follow Lichess's published win-chance formulas. Stockfish is GPL-3.0, so this project is too.
