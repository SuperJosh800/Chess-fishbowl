// Popular openings to explore, each as its main line in SAN. `side` is who usually chooses it.

export type BookOpening = { name: string; side: 'white' | 'black'; moves: string[] }

const line = (name: string, side: BookOpening['side'], moves: string) => ({ name, side, moves: moves.split(' ') })

export const BOOK: BookOpening[] = [
  line('London System', 'white', 'd4 d5 Bf4 Nf6 e3 e6 Nf3 c5 c3 Nc6 Nbd2 Bd6 Bg3'),
  line('London System vs King’s Indian setup', 'white', 'd4 Nf6 Bf4 g6 e3 Bg7 Nf3 O-O Be2 d6 h3'),
  line('Jobava London', 'white', 'd4 d5 Nc3 Nf6 Bf4'),
  line('Italian Game', 'white', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3'),
  line('Two Knights: Fried Liver Attack', 'white', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7'),
  line('Ruy Lopez', 'white', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7'),
  line('Scotch Game', 'white', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4'),
  line('Vienna Game', 'white', 'e4 e5 Nc3 Nf6 f4'),
  line('King’s Gambit', 'white', 'e4 e5 f4 exf4 Nf3'),
  line('Queen’s Gambit Declined', 'white', 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7'),
  line('Queen’s Gambit Accepted', 'white', 'd4 d5 c4 dxc4 Nf3 Nf6 e3'),
  line('English Opening', 'white', 'c4 e5 Nc3 Nf6 g3'),
  line('Sicilian Najdorf', 'black', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'),
  line('Sicilian Dragon', 'black', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6'),
  line('French Defence', 'black', 'e4 e6 d4 d5 Nc3 Nf6'),
  line('Caro-Kann Defence', 'black', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5'),
  line('Scandinavian Defence', 'black', 'e4 d5 exd5 Qxd5 Nc3 Qa5'),
  line('Pirc Defence', 'black', 'e4 d6 d4 Nf6 Nc3 g6'),
  line('Slav Defence', 'black', 'd4 d5 c4 c6 Nf3 Nf6 Nc3'),
  line('King’s Indian Defence', 'black', 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O'),
  line('Nimzo-Indian Defence', 'black', 'd4 Nf6 c4 e6 Nc3 Bb4'),
  line('Dutch Defence', 'black', 'd4 f5 c4 Nf6 g3 e6'),
]

/** How many of an opening's moves must be played before it is told apart from every other line in the book. */
function definingLength(o: BookOpening) {
  let shared = 0
  for (const other of BOOK) {
    if (other === o) continue
    let n = 0
    while (n < o.moves.length && o.moves[n] === other.moves[n]) n++
    shared = Math.max(shared, n)
  }
  return Math.min(shared + 1, o.moves.length)
}

/** The name of the book opening the moves are in, once they reach the move that sets it apart; otherwise null. */
export function nameFor(sans: string[]): string | null {
  let best: { name: string; matched: number } | null = null
  for (const o of BOOK) {
    let matched = 0
    while (matched < o.moves.length && o.moves[matched] === sans[matched]) matched++
    if (matched >= definingLength(o) && (!best || matched > best.matched)) best = { name: o.name, matched }
  }
  return best?.name ?? null
}
