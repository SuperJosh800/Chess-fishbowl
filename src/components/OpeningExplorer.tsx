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
const SAVED_TAB = 'fishbowl.explorerTab'
type Tab = 'engine' | 'db'

/** A board to try out an opening from either side, with Stockfish's top moves at every step. */
export function OpeningExplorer() {
  const [openingIndex, setOpeningIndex] = useState(0)
  const [side, setSide] = useState<'white' | 'black'>(BOOK[0].side)
  const [moves, setMoves] = useState<string[]>(BOOK[0].moves)
  const [ply, setPly] = useState(BOOK[0].moves.length)
  const [analysis, setAnalysis] = useState<{ fen: string; depth: number; lines: EngineLine[] } | null>(null)
  const engineRef = useRef<Engine | null>(null)
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem(SAVED_TAB) === 'db' ? 'db' : 'engine'))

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

  // Arrow keys step through the line, like on the Review page.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return
      if (e.key === 'ArrowLeft') setPly((p) => Math.max(0, p - 1))
      if (e.key === 'ArrowRight') setPly((p) => Math.min(moves.length, p + 1))
      if (e.key === 'Home') setPly(0)
      if (e.key === 'End') setPly(moves.length)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [moves.length])

  function pickTab(next: Tab) {
    localStorage.setItem(SAVED_TAB, next)
    setTab(next)
  }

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
  // Keep showing the last score while Stockfish works on a new position, so the eval bar (and the
  // board beside it) never disappears and the board keeps its size.
  const shownEval = best?.score ?? analysis?.lines[0]?.score ?? { cp: 0 }
  const mover = turn === 'white' ? 'White' : 'Black'

  return (
    <div className="review explorer">
      <div className="review-board">
        <Board
          fen={fen}
          orientation={side}
          evaluation={shownEval}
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
        <select className="explorer-opening" value={openingIndex} onChange={(e) => pickOpening(Number(e.target.value))} aria-label="Opening">
          <option value={-1}>Empty board (starting position)</option>
          <optgroup label="Openings for White">
            {BOOK.map((o, i) => o.side === 'white' && <option key={o.name} value={i}>{o.name}</option>)}
          </optgroup>
          <optgroup label="Defences for Black">
            {BOOK.map((o, i) => o.side === 'black' && <option key={o.name} value={i}>{o.name}</option>)}
          </optgroup>
        </select>
        <div className="row">
          <div className="segmented" role="group" aria-label="Your side">
            {(['white', 'black'] as const).map((c) => (
              <button key={c} className={side === c ? 'on' : ''} aria-pressed={side === c} onClick={() => setSide(c)}>
                I'm {c === 'white' ? 'White' : 'Black'}
              </button>
            ))}
          </div>
          <button className="secondary" onClick={() => pickOpening(openingIndex)}>Reset</button>
        </div>

        <div className="line explorer-line">
          {moves.length === 0 && <span className="muted small">Move a piece to start.</span>}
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
          {name ?? (ply === 0 ? 'Starting position' : 'Your own line')}
          {book && leftBook !== -1 && <span className="muted small"> · you left the {book.name} at move {Math.floor(leftBook / 2) + 1}</span>}
        </p>

        <div className="turn-banner">
          {over ? 'The game is over here.' : mine ? `Your move (${mover})` : `${mover} to move: see how they can answer you`}
        </div>

        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'engine'} className={tab === 'engine' ? 'on' : ''} onClick={() => pickTab('engine')}>Stockfish</button>
          <button role="tab" aria-selected={tab === 'db'} className={tab === 'db' ? 'on' : ''} onClick={() => pickTab('db')}>Popular moves</button>
        </div>

        <div className="tab-body">
          {tab === 'engine' && !over && (
            <>
              <ol className="top-moves">
                {[0, 1, 2].map((i) => {
                  const l = lines[i]
                  if (!l) return <li key={i}><div className="top-move placeholder">{i === 0 && lines.length === 0 ? 'Thinking…' : '\u00a0'}</div></li>
                  const sans = uciToSanLine(fen, l.pv, 6)
                  return (
                    <li key={l.pv[0]}>
                      <button className="top-move" onClick={() => play({ from: l.pv[0].slice(0, 2), to: l.pv[0].slice(2, 4), promotion: l.pv[0][4] })}>
                        <strong>{sans[0]}</strong>
                        <span className="score">{formatScore(l.score)}</span>
                        <span className="muted small">{sans.slice(1).join(' ')}</span>
                      </button>
                    </li>
                  )
                })}
              </ol>
              <p className="muted small reason">{reason ?? '\u00a0'}</p>
              <p className="muted small">
                {analysis?.fen === fen ? `Depth ${analysis.depth}${analysis.depth < DEPTH ? ' (going deeper)' : ''}. ` : ''}Tap a move to play it.
              </p>
            </>
          )}
          {tab === 'db' && !over && <OpeningStats fen={fen} onPlay={play} />}
        </div>
      </aside>
    </div>
  )
}
