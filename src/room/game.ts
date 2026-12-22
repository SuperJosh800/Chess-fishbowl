// The real game: moves, engine evaluations, the moments worth stopping at, and where the facts come from.

import type { Score } from '../lib/engine'
import evals from './evals.json'

export const PGN_MOVES = `
1.Nf3 d5 2.g3 c5 3.Bg2 Nc6 4.d4 e6 5.O-O cxd4 6.Nxd4 Nge7 7.c4 Nxd4 8.Qxd4 Nc6 9.Qd1 d4 10.e3 Bc5 11.exd4 Bxd4
12.Nc3 O-O 13.Nb5 Bb6 14.b3 a6 15.Nc3 Bd4 16.Bb2 e5 17.Qd2 Be6 18.Nd5 b5 19.cxb5 axb5 20.Nf4 exf4 21.Bxc6 Bxb2
22.Qxb2 Rb8 23.Rfd1 Qb6 24.Bf3 fxg3 25.hxg3 b4 26.a4 bxa3 27.Rxa3 g6 28.Qd4 Qb5 29.b4 Qxb4 30.Qxb4 Rxb4 31.Ra8 Rxa8
32.Bxa8 g5 33.Bd5 Bf5 34.Rc1 Kg7 35.Rc7 Bg6 36.Rc4 Rb1+ 37.Kg2 Re1 38.Rb4 h5 39.Ra4 Re5 40.Bf3 Kh6 41.Kg1 Re6 42.Rc4 g4
43.Bd5 Rd6 44.Bb7 Kg5 45.f3 f5 46.fxg4 hxg4 47.Rb4 Bf7 48.Kf2 Rd2+ 49.Kg1 Kf6 50.Rb6+ Kg5 51.Rb4 Be6 52.Ra4 Rb2
53.Ba8 Kf6 54.Rf4 Ke5 55.Rf2 Rxf2 56.Kxf2 Bd5 57.Bxd5 Kxd5 58.Ke3 Ke5`

/** The 116 half-moves in SAN. */
export const SANS = PGN_MOVES.replace(/\d+\./g, ' ').trim().split(/\s+/)
export const LAST_PLY = SANS.length

type EvalEntry = { ply: number; san: string | null; cp?: number; mate?: number; best: string[] }

/** Stockfish 19 at depth 24, one entry per position, from White's point of view. */
export const EVALS = (evals as EvalEntry[]).map((e) => ({
  score: (e.mate !== undefined ? { mate: e.mate } : { cp: e.cp ?? 0 }) as Score,
  best: e.best,
}))

/** "55.Rf2" or "55...Rxf2" for the move that led to this ply. */
export function moveLabel(ply: number, san: string) {
  return `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'}${san}`
}

export type MoodName =
  | 'still'
  | 'think'
  | 'surprise'
  | 'eyesClosed'
  | 'strike'
  | 'offer'
  | 'weary'
  | 'blunder'
  | 'realise'
  | 'noEscape'
  | 'handshake'
  | 'grief'
  | 'reset'
  | 'raised'

export type Moment = {
  ply: number
  /** Only for the scenes after the last move. */
  epilogue?: 'grief' | 'reset' | 'raised'
  short: string
  title: string
  text: string
  mood: MoodName
  /** Brightness of the room, 1 = as during play. */
  light: number
  /** Where "Play the story" and the chapter markers put the camera. */
  shot: { position: [number, number, number]; target: [number, number, number]; fov: number; drift?: number }
  /** Seconds the story stays here. */
  hold: number
}

export const MOMENTS: Moment[] = [
  {
    ply: 0,
    short: 'Before the first move',
    title: 'Game 14, level at 6½ each',
    text: 'Singapore, 12 December 2024. One game left, and Ding Liren has the white pieces. Whoever wins takes the title.',
    mood: 'still',
    light: 1,
    shot: { position: [1.7, 1.42, 9.4], target: [0, 1.05, 0], fov: 34, drift: -0.012 },
    hold: 9,
  },
  {
    ply: 12,
    short: 'A surprise knight',
    title: '6...Nge7, off the usual path',
    text: 'Gukesh brings his knight to e7, a rare idea. He wants to swap knights and gain time against the white queen.',
    mood: 'surprise',
    light: 1,
    shot: { position: [-0.03, 0.8, 0.066], target: [0.2, 0.872, 0.018], fov: 58 },
    hold: 8,
  },
  {
    ply: 26,
    short: 'A wobble',
    title: '13...Bb6, a first wobble',
    text: 'After about 13 minutes of thought Gukesh drops his bishop back. White is suddenly better, but Ding does not find 14.Qe2.',
    mood: 'eyesClosed',
    light: 0.94,
    shot: { position: [-0.47, 1.07, -0.3], target: [0.28, 0.93, 0.0], fov: 44 },
    hold: 9,
  },
  {
    ply: 36,
    short: 'Gukesh strikes back',
    title: '18...b5, striking back',
    text: 'The b-pawn jumps two squares into the white centre. Ding starts swapping pieces and heads for a draw.',
    mood: 'strike',
    light: 1,
    shot: { position: [-0.058, 0.797, -0.15], target: [0.2, 0.872, -0.092], fov: 60 },
    hold: 8,
  },
  {
    ply: 57,
    short: 'A pawn for peace',
    title: '29.b4, a pawn to swap queens',
    text: 'Ding gives up a pawn to take the queens off. Black is a pawn ahead now, though the ending should be a draw.',
    mood: 'offer',
    light: 1,
    shot: { position: [0.62, 1.48, 1.25], target: [-0.08, 0.88, 0], fov: 38 },
    hold: 8,
  },
  {
    ply: 63,
    short: 'The long endgame',
    title: '32.Bxa8, the long endgame',
    text: 'King, rook and bishop each. For more than twenty moves Gukesh keeps asking questions, and Ding keeps finding answers.',
    mood: 'weary',
    light: 0.9,
    shot: { position: [-0.2, 0.812, 0.21], target: [0.1, 0.81, -0.08], fov: 58 },
    hold: 9,
  },
  {
    ply: 109,
    short: 'The blunder',
    title: '55.Rf2, the blunder',
    text: 'Ding offers to swap rooks. The bishops will follow, and the king ending is lost. For a moment neither player sees it.',
    mood: 'blunder',
    light: 0.66,
    shot: { position: [-0.028, 0.797, 0.028], target: [-0.2, 0.872, 0.092], fov: 66 },
    hold: 10,
  },
  {
    ply: 110,
    short: 'He sees it',
    title: '55...Rxf2, he sees it',
    text: 'Gukesh had almost played his rook to b3. He looks again, takes a sip of water, and captures.',
    mood: 'realise',
    light: 0.74,
    shot: { position: [-0.98, 1.34, -0.44], target: [0.4, 0.98, 0], fov: 33 },
    hold: 9,
  },
  {
    ply: 112,
    short: 'No escape',
    title: '56...Bd5, no escape',
    text: 'Bishop faces bishop on the long diagonal. The white one, stuck in the corner on a8, cannot avoid the trade.',
    mood: 'noEscape',
    light: 0.7,
    shot: { position: [0.246, 0.835, -0.146], target: [-0.6, 0.93, 0.01], fov: 58 },
    hold: 8,
  },
  {
    ply: 116,
    short: 'Resignation',
    title: '58...Ke5, and a handshake',
    text: 'The black king holds its ground and White has no way through. Ding offers his hand. Gukesh, 18, is world champion.',
    mood: 'handshake',
    light: 0.95,
    shot: { position: [0.52, 1.18, 2.6], target: [0, 1.0, 0], fov: 32, drift: 0.02 },
    hold: 9,
  },
  {
    ply: 116,
    epilogue: 'grief',
    short: 'Head in hands',
    title: 'The weight of it',
    text: 'Gukesh stays in his chair with his head in his hands, in tears.',
    mood: 'grief',
    light: 0.82,
    shot: { position: [-0.32, 1.2, 0.72], target: [0.55, 0.97, 0], fov: 38, drift: 0.05 },
    hold: 8,
  },
  {
    ply: 116,
    epilogue: 'reset',
    short: 'Setting them back',
    title: 'Setting the pieces back',
    text: 'Then, slowly, he puts every piece back on its starting square.',
    mood: 'reset',
    light: 0.9,
    shot: { position: [-0.55, 1.42, 0.85], target: [0.12, 0.86, 0], fov: 42, drift: 0.06 },
    hold: 26,
  },
  {
    ply: 116,
    epilogue: 'raised',
    short: 'Arms raised',
    title: 'World champion',
    text: 'He stands and raises both arms. The youngest undisputed world champion there has been.',
    mood: 'raised',
    light: 1.08,
    shot: { position: [-0.9, 1.35, 1.75], target: [0.45, 1.25, 0], fov: 44, drift: 0.08 },
    hold: 12,
  },
]

/** The moment that sets the mood at a ply: an exact one, or null in between. */
export function momentAt(ply: number, epilogue?: Moment['epilogue']) {
  return MOMENTS.find((m) => m.ply === ply && m.epilogue === epilogue) ?? null
}

export const QUOTES = [
  {
    who: 'Ding Liren',
    text: 'I was totally in shock when I realized I made a blunder',
    source: 'FIDE',
    url: 'https://www.fide.com/fide-world-championship-game-14-gukesh-d-claims-title/',
  },
  {
    who: 'Gukesh D',
    text: 'It was probably the best moment of my life!',
    source: 'Chess.com',
    url: 'https://www.chess.com/news/view/fide-world-chess-championship-2024-game-14',
  },
]

export const REPORTED = [
  'The match was played in a glass box on a raised stage, with a dim hall of about 400 seats outside.',
  'Four large panes of one-way glass: the hall sees in, the players see a mirror. Spectators see them in profile.',
  'A mahogany table made in Singapore, high-backed office-style chairs, water, scoresheets, a spare queen and flags.',
  'Wooden Staunton pieces with a 95 mm king, on a 50 cm board with 5 cm squares.',
  'Gukesh in a blue blazer. His habit of thinking with his eyes shut.',
  'The end: neither saw the blunder at once, then the wide eyes and the sip of water, Ding lowering his head, the handshake, Gukesh in tears, the pieces set back, both arms raised.',
]

export const RECONSTRUCTED = [
  'The figures are stylised, not likenesses. Faces, Ding’s clothes and exact poses are our own.',
  'Which side each player sat on, the size of the table, the wall and carpet colours, the clock, and where the furniture stands.',
  'The shapes of the pieces apart from the king’s height, and the wood of the squares.',
  'The clock shows dashes, because we found no move-by-move times we could trust.',
  'Evaluations are ours: Stockfish 19 at depth 24.',
]

export const SOURCES = [
  { name: 'FIDE, game 14 report', url: 'https://www.fide.com/fide-world-championship-game-14-gukesh-d-claims-title/' },
  { name: 'Chess.com, game 14', url: 'https://www.chess.com/news/view/fide-world-chess-championship-2024-game-14' },
  {
    name: 'ESPN, a new king crowned',
    url: 'https://www.espn.com/chess/story/_/id/42932410/a-new-king-crowned-stunned-silence-chaos-tears-d-gukesh-wins-world-title-chess-champion-ding-liren',
  },
  {
    name: 'ChessBase India, Kidambi’s notes',
    url: 'https://chessbase.in/news/World-Championship-2024-diaries-Game-14-by-GM-Sundararajan-Kidambi',
  },
  {
    name: 'The Nation, inside the hall',
    url: 'https://www.thenation.com/article/society/fide-world-chess-championship-ding-liren-gukesh-dommaraju/',
  },
  { name: 'Kin, who built the glass room', url: 'https://www.kin.net/portfolio/fide-world-championship-2024' },
  { name: 'Roger&Sons, who made the table', url: 'https://rogerandsons.sg/projects/world-chess-championship-table/' },
  { name: 'World Chess, the official set', url: 'https://worldchess.com/official-world-chess-set' },
]
