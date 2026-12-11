import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Board } from './Board'
import { Engine, type EngineLine } from '../lib/engine'
import { formatScore, uciToSanLine } from '../lib/review'
import { explainBest } from '../lib/explain'
import { BOOK, nameFor } from '../lib/openingBook'
import { OpeningStats } from './OpeningStats'

/** A quick look first so suggestions show at once, then a deeper one that replaces it. */
const QUICK_DEPTH = 10
const DEPTH = 16
const TOP_MOVES = 3

/** A board to try out an opening from either side, with Stockfish's top moves at every step. */
export function OpeningExplorer() {
  const [openingIndex, setOpeningIndex] = useState(0)
  const [side, setSide] = useState<'white' | 'black'>(BOOK[0].side)
  const [moves, setMoves] = useState<string[]>(BOOK[0].moves)
  const [ply, setPly] = useState(BOOK[0].moves.length)
  const [analysis, setAnalysis] = useState<{ fen: string; depth: number; lines: EngineLine[] } | null>(null)
  const engineRef = useRef<Engine | null>(null)

  const positions = useMemo(() => {
    const chess = new Chess()
    const fens = [chess.fen()]
    const ucis: string[] = []
    for (const san of moves) {
      const m = chess.move(san)
      fens.push(chess.fen())
      ucis.push(m.from + m.to)
    }
    return { fens, ucis }
  }, [moves])
  const fen = positions.fens[ply]
  const lines = analysis?.fen === fen ? analysis.lines : []

  useEffect(() => {
    const engine = new Engine()
    engineRef.current = engine
    return () => engine.terminate()
  }, [])

  useEffect(() => {
    const engine = engineRef.current
    if (!engine) return
    engine.stop()
    if (new Chess(fen).isGameOver()) return
    for (const depth of [QUICK_DEPTH, DEPTH]) {
      void engine.analyse(fen, depth, TOP_MOVES).then((found) => {
        if (found.length) setAnalysis((a) => (a?.fen === fen && a.depth > depth ? a : { fen, depth, lines: found }))
      })
    }
  }, [fen])

  function pickOpening(index: number) {
    const opening = BOOK[index]
    setOpeningIndex(index)
    setMoves(opening?.moves ?? [])
    setPly(opening?.moves.length ?? 0)
    if (opening) setSide(opening.side)
  }

  /** Plays a move (SAN, or squares) at the shown position, dropping any moves that came after it. */
  function play(move: string | { from: string; to: string; promotion?: string }) {
    try {
      const san = new Chess(fen).move(move).san
      setMoves([...moves.slice(0, ply), san])
      setPly(ply + 1)
      return true
    } catch {
      return false
    }
  }

  const turn = fen.split(' ')[1] === 'w' ? 'white' : 'black'
  const mine = turn === side
  const name = nameFor(moves.slice(0, ply))
  const best = lines[0]
  const reason = best ? explainBest(fen, best.pv, best.score) : null
  const over = new Chess(fen).isGameOver()
  const lastUci = ply > 0 ? positions.ucis[ply - 1] : null
  const book = BOOK[openingIndex]
  // The first move that strays from the chosen opening's book line, or -1 while still on it.
  const leftBook = book ? moves.slice(0, Math.min(ply, book.moves.length)).findIndex((san, i) => san !== book.moves[i]) : -1
  const lastMove = { backgroundColor: 'color-mix(in srgb, var(--accent) 30%, transparent)' }

  return (
    <div className="review explorer">
      <div className="review-board">
        <Board
          fen={fen}
          orientation={side}
          evaluation={best?.score}
          arrows={best ? [{ startSquare: best.pv[0].slice(0, 2), endSquare: best.pv[0].slice(2, 4), color: '#81b64ccc' }] : []}
          squareStyles={lastUci ? { [lastUci.slice(0, 2)]: lastMove, [lastUci.slice(2, 4)]: lastMove } : {}}
          onMove={(from, to) => play({ from, to, promotion: 'q' })}
        />
        <div className="nav">
          <button onClick={() => setPly(0)} aria-label="Start">⏮</button>
          <button onClick={() => setPly((p) => Math.max(0, p - 1))} aria-label="Previous move">◀</button>
          <button onClick={() => setPly((p) => Math.min(moves.length, p + 1))} aria-label="Next move">▶</button>
          <button onClick={() => setPly(moves.length)} aria-label="End">⏭</button>
        </div>
      </div>

      <aside className="panel review-side">
        <h2>Opening explorer</h2>
        <div className="row wrap">
          <select value={openingIndex} onChange={(e) => pickOpening(Number(e.target.value))} aria-label="Opening">
            <option value={-1}>Starting position</option>
            <optgroup label="For White">
              {BOOK.map((o, i) => o.side === 'white' && <option key={o.name} value={i}>{o.name}</option>)}
            </optgroup>
            <optgroup label="For Black">
              {BOOK.map((o, i) => o.side === 'black' && <option key={o.name} value={i}>{o.name}</option>)}
            </optgroup>
          </select>
          <select value={side} onChange={(e) => setSide(e.target.value as 'white' | 'black')} aria-label="Your side">
            <option value="white">I play White</option>
            <option value="black">I play Black</option>
          </select>
        </div>
        <p className="muted small">
          Move pieces for either side to try ideas. Stockfish shows the best moves in every position.
          {book && ' Step back with ◀ to see the book line move by move.'}
        </p>

        <div className="line">
          {moves.length === 0 && <span className="muted small">No moves yet.</span>}
          {moves.map((san, i) => (
            <span key={i} className="line-step">
              {i % 2 === 0 && <span className="move-no">{i / 2 + 1}.</span>}
              <button className={`move ${i + 1 === ply ? 'current' : ''} ${leftBook !== -1 && i >= leftBook ? 'off-book' : ''}`} onClick={() => setPly(i + 1)}>
                {san}
              </button>
            </span>
          ))}
        </div>
        <p className="opening">
          {name ?? (ply === 0 ? 'Starting position' : 'Unnamed line')}
          {book && leftBook !== -1 && (
            <span className="muted small"> · left the {book.name} line at move {Math.floor(leftBook / 2) + 1}</span>
          )}
        </p>

        <div className="explorer-moves">
          <h3>
            {mine ? `Your move as ${side}` : `${turn === 'white' ? 'White' : 'Black'} to move: how they can reply`}
          </h3>
          {over ? (
            <p className="muted">The game is over in this position.</p>
          ) : lines.length === 0 ? (
            <p className="muted">Stockfish is thinking…</p>
          ) : (
            <ol className="top-moves">
              {lines.map((l, i) => {
                const sans = uciToSanLine(fen, l.pv, 6)
                return (
                  <li key={l.pv[0]}>
                    <button className="top-move" onClick={() => play({ from: l.pv[0].slice(0, 2), to: l.pv[0].slice(2, 4), promotion: l.pv[0][4] })}>
                      <strong>{sans[0]}</strong>
                      <span className="score">{formatScore(l.score)}</span>
                      <span className="muted small">{sans.slice(1).join(' ')}</span>
                    </button>
                    {i === 0 && reason && <p className="muted small reason">{reason}</p>}
                  </li>
                )
              })}
            </ol>
          )}
          {analysis?.fen === fen && <p className="muted small">Depth {analysis.depth}{analysis.depth < DEPTH ? ', going deeper…' : ''} · click a move to play it.</p>}
        </div>
        {!over && <OpeningStats fen={fen} onPlay={play} />}
      </aside>
    </div>
  )
}
