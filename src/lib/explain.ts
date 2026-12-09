// Plain-language reasons for a move, read off Stockfish's line. Only facts the board can prove:
// mate, material won or lost over the next few moves, and forks. Anything subtler gets no reason.
import { Chess, type Move, type Square } from 'chess.js'
import type { Score } from './engine'

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }
const NAME: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }

/** How many plies of the line count when adding up material. */
const HORIZON = 6

/** Plays a UCI line from `fen`, stopping at the first move chess.js rejects. */
export function playLine(fen: string, uci: string[]): Move[] {
  const chess = new Chess(fen)
  const moves: Move[] = []
  for (const m of uci) {
    try {
      moves.push(chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }))
    } catch {
      break
    }
  }
  return moves
}

/** Material the side to move at the start gains (positive) or loses over the first HORIZON plies. */
function materialSwing(moves: Move[]) {
  let swing = 0
  moves.slice(0, HORIZON).forEach((m, i) => {
    const gained = (m.captured ? VALUE[m.captured] : 0) + (m.promotion ? VALUE[m.promotion] - 1 : 0)
    swing += i % 2 === 0 ? gained : -gained
  })
  return swing
}

function materialName(points: number) {
  if (points >= 9) return 'the queen'
  if (points >= 5) return 'a rook'
  if (points >= 3) return 'a piece'
  if (points >= 2) return 'two pawns'
  return 'a pawn'
}

/** Mate in N for the side to move at `fen`, from a White-relative score; null otherwise. */
function mateFor(fen: string, score: Score) {
  if (!('mate' in score)) return null
  const n = fen.split(' ')[1] === 'w' ? score.mate : -score.mate
  return n > 0 ? n : null
}

/** Opponent pieces the moved piece now attacks that are worth more than it or undefended. */
function forkTargets(move: Move) {
  const chess = new Chess(move.after)
  const attacker = VALUE[move.promotion ?? move.piece]
  const targets: string[] = []
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq || sq.color === move.color) continue
      if (!chess.attackers(sq.square, move.color).includes(move.to as Square)) continue
      const valuable = sq.type === 'k' || VALUE[sq.type] > attacker || !chess.isAttacked(sq.square, sq.color)
      if (valuable) targets.push(NAME[sq.type])
    }
  }
  return targets
}

/** Why the best move works, from `fen` with Stockfish's best line and its score. */
export function explainBest(fen: string, line: string[], score: Score): string | null {
  const moves = playLine(fen, line)
  const first = moves[0]
  if (!first) return null
  if (first.san.endsWith('#')) return `${first.san} is checkmate.`
  const mate = mateFor(fen, score)
  if (mate) return `${first.san} forces checkmate in ${mate}.`
  const forked = forkTargets(first)
  if (forked.length >= 2 && materialSwing(moves) >= 2) {
    return `${first.san} attacks the ${forked[0]} and the ${forked[1]} at once, so one of them falls.`
  }
  const swing = materialSwing(moves)
  if (swing >= 1) return `${first.san} wins ${materialName(swing)} over the next few moves.`
  if (swing <= -1) return `${first.san} gives up ${materialName(-swing)}, but gets more than enough back in position.`
  return null
}

/**
 * What goes wrong after the played move. `fenAfter` is the position after it, with the
 * opponent to move, and `line` is Stockfish's best reply line from there.
 */
export function explainMistake(playedSan: string, fenAfter: string, line: string[], score: Score): string | null {
  const moves = playLine(fenAfter, line)
  const reply = moves[0]
  if (!reply) return null
  const mate = mateFor(fenAfter, score)
  if (mate) return `After ${playedSan}, your opponent has checkmate in ${mate}, starting with ${reply.san}.`
  const swing = materialSwing(moves)
  if (swing >= 1) return `After ${playedSan}, ${reply.san} wins ${materialName(swing)} for your opponent.`
  return null
}
