import { Chessboard, type Arrow, type PieceDropHandlerArgs } from 'react-chessboard'
import { useState, type CSSProperties } from 'react'
import { Chess, type Square } from 'chess.js'
import { formatScore, whiteWinChance } from '../lib/review'
import type { Score } from '../lib/engine'

type Props = {
  fen: string
  orientation: 'white' | 'black'
  evaluation?: Score
  arrows?: Arrow[]
  squareStyles?: Record<string, CSSProperties>
  onMove?: (from: string, to: string) => boolean
}

export function Board({ fen, orientation, evaluation, arrows = [], squareStyles = {}, onMove }: Props) {
  const white = evaluation ? whiteWinChance(evaluation) : 50
  // The piece the player picked up or clicked, while they can move; its legal squares get dots.
  const [selected, setSelected] = useState<{ fen: string; square: string } | null>(null)
  const from = onMove && selected?.fen === fen ? selected.square : null
  const targets = from ? legalTargets(fen, from) : []

  function select(square: string) {
    setSelected(legalTargets(fen, square).length ? { fen, square } : null)
  }

  function clickSquare(square: string) {
    if (!onMove) return
    if (from && targets.includes(square)) {
      setSelected(null)
      onMove(from, square)
    } else if (square === from) {
      setSelected(null)
    } else {
      select(square)
    }
  }

  const hints: Record<string, CSSProperties> = {}
  if (from) hints[from] = { boxShadow: 'inset 0 0 0 4px var(--accent)' }
  for (const t of targets) {
    const capture = new Chess(fen).get(t as Square)
    hints[t] = {
      background: capture
        ? 'radial-gradient(circle, transparent 58%, var(--arrow) 60%)'
        : 'radial-gradient(circle, var(--arrow) 22%, transparent 24%)',
    }
  }
  return (
    <div className="board-wrap">
      {evaluation && (
        <div className={`eval-bar ${orientation === 'black' ? 'flipped' : ''}`} title="Engine evaluation">
          <div className="eval-white" style={{ height: `${white}%` }} />
          <span className={`eval-text ${white >= 50 ? 'on-white' : 'on-black'}`}>{formatScore(evaluation)}</span>
        </div>
      )}
      <div className="board">
        <Chessboard
          options={{
            position: fen,
            boardOrientation: orientation,
            // Arrows are drawn as SVG attributes, which can't read CSS variables, so resolve the theme colour here.
            arrows: arrows.map((a) => ({ ...a, color: themeColor('--arrow') || a.color })),
            squareStyles: { ...squareStyles, ...hints },
            allowDragging: Boolean(onMove),
            allowDrawingArrows: true,
            animationDurationInMs: 150,
            darkSquareStyle: { backgroundColor: 'var(--sq-dark)' },
            lightSquareStyle: { backgroundColor: 'var(--sq-light)' },
            onPieceDrag: ({ square }) => square && onMove && select(square),
            onSquareClick: ({ square }) => clickSquare(square),
            onPieceDrop: ({ sourceSquare, targetSquare }: PieceDropHandlerArgs) => {
              setSelected(null)
              return targetSquare && onMove ? onMove(sourceSquare, targetSquare) : false
            },
          }}
        />
      </div>
    </div>
  )
}

function themeColor(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

/** Squares the piece on `square` can legally move to; empty if it is not that side's turn. */
function legalTargets(fen: string, square: string) {
  try {
    return new Chess(fen).moves({ square: square as Square, verbose: true }).map((m) => m.to as string)
  } catch {
    return []
  }
}
