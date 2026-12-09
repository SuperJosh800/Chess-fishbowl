import { Chess, type Move } from 'chess.js'
import type { Engine, EngineLine, Score } from './engine.ts'

export type Label =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'excellent'
  | 'good'
  | 'forced'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder'

export type Color = 'w' | 'b'

export type MoveReview = {
  ply: number
  color: Color
  san: string
  uci: string
  fenBefore: string
  fenAfter: string
  /** Engine score of the position after the move, from White's point of view. */
  evalAfter: Score
  /** The engine's preferred move in the position before, and its line. */
  bestUci: string
  bestSan: string
  bestLineSan: string[]
  /** Engine lines in UCI, used to explain the move: the best line from before it, its score
   * (White's view), and the opponent's best reply line after it. Missing in reviews stored before
   * explanations existed. */
  bestLine?: string[]
  bestScore?: Score
  replyLine?: string[]
  /** Win chance (0-100) for the player who moved, before and after the move. */
  winBefore: number
  winAfter: number
  label: Label
  accuracy: number
}

export type GameReview = {
  startFen: string
  startEval: Score
  headers: Record<string, string>
  opening: string | null
  moves: MoveReview[]
  accuracy: { w: number; b: number }
}

export const DEPTH = 14

/** Lichess's conversion from centipawns to a win chance for White (0-100). */
export function whiteWinChance(score: Score): number {
  if ('mate' in score) return score.mate > 0 ? 100 : 0
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * score.cp)) - 1)
}

export function winChanceFor(color: Color, score: Score) {
  const w = whiteWinChance(score)
  return color === 'w' ? w : 100 - w
}

/** Lichess's per-move accuracy from the drop in win chance. */
function moveAccuracy(winLoss: number) {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * winLoss) - 3.1669))
}

/** Average of the plain and harmonic means, so a few blunders pull the score down hard. */
function sideAccuracy(values: number[]) {
  if (values.length === 0) return 100
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const harmonic = values.length / values.reduce((a, v) => a + 1 / Math.max(v, 1), 0)
  return (mean + harmonic) / 2
}

const PIECE_VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 }

/**
 * True when the move leaves the moved piece where the opponent can take it for less
 * than it is worth. Used to spot "brilliant" sacrifices.
 */
function isSacrifice(move: Move) {
  const piece = move.promotion ?? move.piece
  if (piece === 'p' || piece === 'k') return false
  const gained = move.captured ? PIECE_VALUE[move.captured] : 0
  if (PIECE_VALUE[piece] - gained < 2) return false
  const after = new Chess(move.after)
  const captures = after.moves({ verbose: true }).filter((m) => m.to === move.to)
  if (captures.length === 0) return false
  const cheapest = Math.min(...captures.map((m) => PIECE_VALUE[m.piece]))
  const defended = after.isAttacked(move.to, move.color)
  return !defended || cheapest < PIECE_VALUE[piece]
}

export function uciToSanLine(fen: string, uci: string[], max = 8): string[] {
  const chess = new Chess(fen)
  const out: string[] = []
  for (const m of uci.slice(0, max)) {
    try {
      out.push(chess.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }).san)
    } catch {
      break
    }
  }
  return out
}

/** Evaluates a position, handling finished games, which the engine can't score. */
async function evaluate(engine: Engine, fen: string, depth: number, multipv: number): Promise<EngineLine[]> {
  const chess = new Chess(fen)
  if (chess.isCheckmate()) return [{ score: { mate: chess.turn() === 'w' ? -1 : 1 }, pv: [] }]
  if (chess.isDraw() || chess.isStalemate()) return [{ score: { cp: 0 }, pv: [] }]
  return engine.analyse(fen, depth, multipv)
}

function openingName(ecoUrl: string | undefined) {
  if (!ecoUrl) return null
  const words: string[] = []
  for (const part of ecoUrl.split('/').pop()!.split('-')) {
    if (/^\d+\./.test(part)) break
    words.push(part)
  }
  return words.join(' ') || null
}

export async function reviewGame(
  pgn: string,
  engine: Engine,
  onProgress: (done: number, total: number) => void,
  depth = DEPTH,
): Promise<GameReview> {
  const game = new Chess()
  game.loadPgn(pgn)
  const history = game.history({ verbose: true })
  const headers = game.getHeaders()
  const startFen = history[0]?.before ?? game.fen()

  const fens = [startFen, ...history.map((m) => m.after)]
  const evals: EngineLine[][] = []
  for (let i = 0; i < fens.length; i++) {
    evals.push(await evaluate(engine, fens[i], depth, 2))
    onProgress(i + 1, fens.length)
  }

  const moves: MoveReview[] = []
  history.forEach((move, i) => {
    const before = evals[i]
    const best = before[0]
    const color = move.color
    const winBefore = winChanceFor(color, best.score)
    const winAfter = winChanceFor(color, evals[i + 1][0].score)
    const uci = move.from + move.to + (move.promotion ?? '')
    const isBest = best.pv[0] === uci
    const loss = isBest ? 0 : Math.max(0, winBefore - winAfter)

    let label: Label =
      isBest ? 'best'
      : loss < 2 ? 'excellent'
      : loss < 5 ? 'good'
      : loss < 10 ? 'inaccuracy'
      : loss < 20 ? 'mistake'
      : 'blunder'

    const prev = moves[i - 1]
    const opponentErred = prev && (prev.label === 'mistake' || prev.label === 'blunder')
    if (opponentErred && loss >= 10) label = 'miss'

    if (new Chess(move.before).moves().length === 1) {
      label = 'forced'
    } else if (loss < 2 && winAfter >= 50 && winBefore < 97 && isSacrifice(move)) {
      label = 'brilliant'
    } else if (isBest && before[1]) {
      // "Great": the only good move, where the second choice would have thrown a lot away.
      const secondWin = winChanceFor(color, before[1].score)
      const isRecapture = prev && history[i - 1].captured && history[i - 1].to === move.to
      if (winBefore - secondWin >= 15 && winAfter >= 40 && !isRecapture) label = 'great'
    }

    moves.push({
      ply: i,
      color,
      san: move.san,
      uci,
      fenBefore: move.before,
      fenAfter: move.after,
      evalAfter: evals[i + 1][0].score,
      bestUci: best.pv[0] ?? uci,
      bestSan: uciToSanLine(move.before, best.pv, 1)[0] ?? move.san,
      bestLineSan: uciToSanLine(move.before, best.pv),
      bestLine: best.pv.slice(0, 12),
      bestScore: best.score,
      replyLine: evals[i + 1][0].pv.slice(0, 12),
      winBefore,
      winAfter,
      label,
      accuracy: moveAccuracy(loss),
    })
  })

  const side = (c: Color) => sideAccuracy(moves.filter((m) => m.color === c).map((m) => m.accuracy))
  return {
    startFen,
    startEval: evals[0][0].score,
    headers: headers as Record<string, string>,
    opening: openingName(headers.ECOUrl),
    moves,
    accuracy: { w: side('w'), b: side('b') },
  }
}

export function formatScore(score: Score) {
  if ('mate' in score) return `${score.mate > 0 ? '' : '-'}M${Math.abs(score.mate)}`
  const pawns = score.cp / 100
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`
}

export const LABELS: Record<Label, { name: string; color: string; symbol: string }> = {
  brilliant: { name: 'Brilliant', color: '#1baca6', symbol: '!!' },
  great: { name: 'Great', color: '#5c8bb0', symbol: '!' },
  best: { name: 'Best', color: '#81b64c', symbol: '★' },
  excellent: { name: 'Excellent', color: '#96bc4b', symbol: '👍' },
  good: { name: 'Good', color: '#77915f', symbol: '✓' },
  forced: { name: 'Forced', color: '#97a1a8', symbol: '→' },
  inaccuracy: { name: 'Inaccuracy', color: '#f7c045', symbol: '?!' },
  mistake: { name: 'Mistake', color: '#e58f2a', symbol: '?' },
  miss: { name: 'Miss', color: '#ee6b55', symbol: '✗' },
  blunder: { name: 'Blunder', color: '#ca3431', symbol: '??' },
}
