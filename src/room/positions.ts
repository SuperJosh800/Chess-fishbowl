// Follows the physical pieces through a line of moves, so that any ply can be shown at once and every
// move can be acted out by hand: which piece is lifted, in what order, and where it is put down.

import { Chess, type Color, type Move, type PieceSymbol } from 'chess.js'

export type PieceId = number

export type PieceInfo = { id: PieceId; color: Color; type: PieceSymbol }

export type Placement =
  | { at: 'board'; square: string }
  /** Captured, standing beside the player who took it. */
  | { at: 'tray'; taker: Color; slot: number }
  /** A spare queen waiting on the table. */
  | { at: 'spare' }
  | { at: 'away' }

/** One trip of the hand: pick up a piece, put it down somewhere else. */
export type Carry = { piece: PieceId; to: Placement }

export type Step = {
  ply: number
  color: Color
  san: string
  uci: string
  from: string
  to: string
  carries: Carry[]
  fen: string
}

export type Line = {
  startFen: string
  steps: Step[]
  /** placements[ply][pieceId]; index 0 is the start. */
  placements: Placement[][]
}

const HOME: PieceSymbol[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r']
/** A piece of each kind for every pawn that could promote. The first two queens stand ready on the table. */
const EXTRAS: PieceSymbol[] = ['q', 'r', 'n', 'b'].flatMap((type) => Array<PieceSymbol>(8).fill(type as PieceSymbol))

export const PIECES: PieceInfo[] = []
export const SPARE_QUEEN = { w: 32, b: 33 }

for (const color of ['w', 'b'] as const) {
  for (let f = 0; f < 8; f++) PIECES.push({ id: PIECES.length, color, type: HOME[f] })
  for (let f = 0; f < 8; f++) PIECES.push({ id: PIECES.length, color, type: 'p' })
}
for (const type of EXTRAS) for (const color of ['w', 'b'] as const) PIECES.push({ id: PIECES.length, color, type })

export function startPlacements(): Placement[] {
  return PIECES.map(({ id, color }) => {
    if (id < 32) {
      const file = 'abcdefgh'[id % 8]
      const pawn = id % 16 >= 8
      const rank = color === 'w' ? (pawn ? 2 : 1) : pawn ? 7 : 8
      return { at: 'board', square: `${file}${rank}` }
    }
    return id === SPARE_QUEEN[color] ? { at: 'spare' } : { at: 'away' }
  })
}

export function emptyLine(): Line {
  return { startFen: new Chess().fen(), steps: [], placements: [startPlacements()] }
}

export function pieceOn(placements: Placement[], square: string): PieceId | null {
  const id = placements.findIndex((p) => p.at === 'board' && p.square === square)
  return id < 0 ? null : id
}

/** Adds one move, returning a new line that shares everything before it. */
export function extend(line: Line, move: Move): Line {
  const before = line.placements[line.placements.length - 1]
  const after = [...before]
  const carries: Carry[] = []
  const carry = (piece: PieceId | null, to: Placement) => {
    if (piece === null) throw new Error(`No piece to move for ${move.san}`)
    carries.push({ piece, to })
    after[piece] = to
  }
  const nextSlot = () => after.filter((p) => p.at === 'tray' && p.taker === move.color).length

  if (move.isCapture() || move.isEnPassant()) {
    const square = move.isEnPassant() ? `${move.to[0]}${move.from[1]}` : move.to
    carry(pieceOn(after, square), { at: 'tray', taker: move.color, slot: nextSlot() })
  }
  const mover = pieceOn(after, move.from)
  carry(mover, { at: 'board', square: move.to })
  if (move.isKingsideCastle() || move.isQueensideCastle()) {
    const rank = move.from[1]
    const short = move.isKingsideCastle()
    carry(pieceOn(after, `${short ? 'h' : 'a'}${rank}`), { at: 'board', square: `${short ? 'f' : 'd'}${rank}` })
  }
  if (move.promotion && mover !== null) {
    const ready = (at: Placement['at']) =>
      PIECES.find((p) => p.id >= 32 && p.color === move.color && p.type === move.promotion && after[p.id].at === at)
    const fresh = ready('spare') ?? ready('away')
    // The pawn leaves the board and the new piece takes its place.
    if (fresh) {
      after[mover] = { at: 'away' }
      carry(fresh.id, { at: 'board', square: move.to })
    }
  }

  const step: Step = {
    ply: line.steps.length + 1,
    color: move.color,
    san: move.san,
    uci: move.from + move.to + (move.promotion ?? ''),
    from: move.from,
    to: move.to,
    carries,
    fen: move.after,
  }
  return { startFen: line.startFen, steps: [...line.steps, step], placements: [...line.placements, after] }
}

export function lineFromSans(sans: string[]): Line {
  const chess = new Chess()
  return sans.reduce((line, san) => extend(line, chess.move(san)), emptyLine())
}

/** The first `ply` moves of a line, to branch off from. */
export function truncate(line: Line, ply: number): Line {
  return { ...line, steps: line.steps.slice(0, ply), placements: line.placements.slice(0, ply + 1) }
}

export function fenAt(line: Line, ply: number) {
  return ply === 0 ? line.startFen : line.steps[ply - 1].fen
}
