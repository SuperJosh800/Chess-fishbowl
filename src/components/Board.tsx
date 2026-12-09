import { Chessboard, type Arrow, type PieceDropHandlerArgs } from 'react-chessboard'
import type { CSSProperties } from 'react'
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
            squareStyles,
            allowDragging: Boolean(onMove),
            allowDrawingArrows: true,
            animationDurationInMs: 150,
            darkSquareStyle: { backgroundColor: 'var(--sq-dark)' },
            lightSquareStyle: { backgroundColor: 'var(--sq-light)' },
            onPieceDrop: ({ sourceSquare, targetSquare }: PieceDropHandlerArgs) =>
              targetSquare && onMove ? onMove(sourceSquare, targetSquare) : false,
          }}
        />
      </div>
    </div>
  )
}

function themeColor(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}
