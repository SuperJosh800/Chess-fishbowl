// Finds the opening positions a player keeps reaching, checks their usual move in each with
// Stockfish, and turns the costly ones into practice positions.
import { Chess } from 'chess.js'
import type { GameSummary } from './chesscom.ts'
import type { Engine } from './engine.ts'
import { uciToSanLine, winChanceFor } from './review.ts'

/** Only the first this-many moves per side count as the opening. */
const OPENING_MOVES = 10
/** A position must come up at least this often to be worth training. */
const MIN_TIMES = 2
/** Win chance a move must lose to count as an opening mistake. */
const MIN_LOSS = 6
const DEPTH = 14

export type OpeningLeak = {
  /** Position before the player's move, with only board, side, castling and en passant. */
  fen: string
  /** Moves from the start that first led here, e.g. ["e4", "c5", "Nf3"]. */
  path: string[]
  times: number
  /** The move the player chose most often here, and how often. */
  usualSan: string
  usualUci: string
  usualTimes: number
  bestSan: string
  bestUci: string
  bestLineSan: string[]
  /** Win chance for the player, before and after their usual move. */
  winBefore: number
  winAfter: number
  color: 'white' | 'black'
}

/** FEN without move counters, so the same position reached by different move orders matches. */
const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ')

type Seen = { fen: string; path: string[]; times: number; moves: Map<string, { san: string; times: number }> }

/** Counts the player's own opening positions and the moves they chose in each. */
export function collectPositions(games: GameSummary[]) {
  const seen = new Map<string, Seen>()
  for (const game of games) {
    const chess = new Chess()
    try {
      chess.loadPgn(game.pgn)
    } catch {
      continue
    }
    const mine = game.userColor === 'white' ? 'w' : 'b'
    const history = chess.history({ verbose: true }).slice(0, OPENING_MOVES * 2)
    history.forEach((move, i) => {
      if (move.color !== mine) return
      const k = key(move.before)
      const entry = seen.get(k) ?? {
        fen: move.before,
        path: history.slice(0, i).map((m) => m.san),
        times: 0,
        moves: new Map(),
      }
      entry.times++
      const uci = move.from + move.to + (move.promotion ?? '')
      const choice = entry.moves.get(uci) ?? { san: move.san, times: 0 }
      choice.times++
      entry.moves.set(uci, choice)
      seen.set(k, entry)
    })
  }
  return [...seen.values()].filter((s) => s.times >= MIN_TIMES)
}

/** Checks the player's usual move in each repeated position; returns the costly ones, worst first. */
export async function findLeaks(
  games: GameSummary[],
  engine: Engine,
  onProgress: (done: number, total: number) => void,
): Promise<OpeningLeak[]> {
  const positions = collectPositions(games)
  const leaks: OpeningLeak[] = []
  for (const [i, pos] of positions.entries()) {
    onProgress(i, positions.length)
    const [usualUci, usual] = [...pos.moves.entries()].sort((a, b) => b[1].times - a[1].times)[0]
    const color = pos.fen.split(' ')[1] === 'w' ? 'w' : 'b'
    const [best] = await engine.analyse(pos.fen, DEPTH)
    if (!best || best.pv[0] === usualUci) continue
    const after = new Chess(pos.fen)
    after.move({ from: usualUci.slice(0, 2), to: usualUci.slice(2, 4), promotion: usualUci[4] })
    const [reply] = await engine.analyse(after.fen(), DEPTH)
    if (!reply) continue
    const winBefore = winChanceFor(color, best.score)
    const winAfter = winChanceFor(color, reply.score)
    if (winBefore - winAfter < MIN_LOSS) continue
    leaks.push({
      fen: pos.fen,
      path: pos.path,
      times: pos.times,
      usualSan: usual.san,
      usualUci,
      usualTimes: usual.times,
      bestSan: uciToSanLine(pos.fen, best.pv, 1)[0],
      bestUci: best.pv[0],
      bestLineSan: uciToSanLine(pos.fen, best.pv, 6),
      winBefore,
      winAfter,
      color: color === 'w' ? 'white' : 'black',
    })
  }
  onProgress(positions.length, positions.length)
  // Most costly first, weighted by how often it comes up.
  return leaks.sort((a, b) => (b.winBefore - b.winAfter) * b.times - (a.winBefore - a.winAfter) * a.times)
}

/** "1. e4 c5 2. Nf3" from a list of SAN moves starting with White. */
export function formatPath(path: string[]) {
  return path.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(' ')
}
