import { useEffect, useMemo, useRef, useState } from 'react'
import { Board } from './Board'
import { EvalGraph } from './EvalGraph'
import type { GameSummary } from '../lib/chesscom'
import { Engine } from '../lib/engine'
import { LABELS, reviewGame, type GameReview, type Label } from '../lib/review'
import { addDrillsFromReview } from '../lib/drills'
import { fetchStoredReview } from '../lib/api'
import { explainMove } from '../lib/explain'
import { modeFromPgn } from '../lib/chesscom'
import { ModeBadge } from './ModeBadge'
import { clockAt, formatClock, formatTimeControl, parseClocks, timeUsed } from '../lib/clock'

/** `stored` loads the server's deep review instead of running Stockfish in the browser. */
type Props = { game: GameSummary; stored?: boolean; onBack: () => void; onPractice: () => void }

/** Depths the browser can review at, with a rough time for a 40-move game on a laptop. */
const BROWSER_DEPTHS: Record<number, string> = { 14: 'Quick, about 30s', 18: 'Normal, 1–2 min', 20: 'Deep, 2–4 min', 22: 'Deepest, 5+ min' }
const SAVED_DEPTH = 'fishbowl.browserDepth'

const SUMMARY_LABELS: Label[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder']

export function Review({ game, stored = false, onBack, onPractice }: Props) {
  const [review, setReview] = useState<GameReview | null>(null)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [ply, setPly] = useState(-1)
  const [added, setAdded] = useState<number | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [depth, setDepth] = useState(() => {
    const saved = Number(localStorage.getItem(SAVED_DEPTH))
    return saved in BROWSER_DEPTHS ? saved : 18
  })

  useEffect(() => {
    const engine = stored ? null : new Engine()
    let cancelled = false
    const job = engine
      ? reviewGame(game.pgn, engine, (done, total) => !cancelled && setProgress(done / total), depth)
      : fetchStoredReview(game.url)
    job
      .then((r) => {
        if (cancelled) return
        setReview(r)
        setAdded(addDrillsFromReview(r, game.userColor, game.url))
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
    return () => {
      cancelled = true
      engine?.terminate()
    }
  }, [game, stored, depth])

  useEffect(() => {
    if (!review) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setPly((p) => Math.max(-1, p - 1))
      if (e.key === 'ArrowRight') setPly((p) => Math.min(review.moves.length - 1, p + 1))
      if (e.key === 'Home') setPly(-1)
      if (e.key === 'End') setPly(review.moves.length - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [review])

  useEffect(() => {
    // Scroll only the move list; scrollIntoView would also scroll the page away from the board.
    const list = listRef.current
    const current = list?.querySelector('.current')
    if (!list || !current) return
    const box = list.getBoundingClientRect()
    const row = current.getBoundingClientRect()
    if (row.top < box.top) list.scrollTop -= box.top - row.top
    else if (row.bottom > box.bottom) list.scrollTop += row.bottom - box.bottom
  }, [ply])

  const counts = useMemo(() => {
    const c = { w: {} as Record<string, number>, b: {} as Record<string, number> }
    for (const m of review?.moves ?? []) c[m.color][m.label] = (c[m.color][m.label] ?? 0) + 1
    return c
  }, [review])

  const white = game.white.username
  const black = game.black.username

  if (error) {
    return (
      <section className="panel">
        <p className="error">Could not review this game: {error}</p>
        <button onClick={onBack}>← Back</button>
      </section>
    )
  }

  if (!review) {
    return (
      <section className="panel loading">
        <h2>
          Analysing {white} vs {black}
        </h2>
        <div className="progress">
          <div style={{ width: `${progress * 100}%` }} />
        </div>
        <p className="muted">Stockfish is running in your browser at depth {depth}. Deeper finds more but takes longer.</p>
        <select
          value={depth}
          aria-label="Review depth"
          onChange={(e) => {
            const next = Number(e.target.value)
            localStorage.setItem(SAVED_DEPTH, String(next))
            setProgress(0)
            setDepth(next)
          }}
        >
          {Object.entries(BROWSER_DEPTHS).map(([d, note]) => (
            <option key={d} value={d}>Depth {d} ({note})</option>
          ))}
        </select>
        <button onClick={onBack}>Cancel</button>
      </section>
    )
  }

  const move = ply >= 0 ? review.moves[ply] : null
  const clocks = parseClocks(game.pgn, review.moves.length)
  const top = game.userColor === 'white' ? 'b' : 'w'
  const bottom = top === 'w' ? 'b' : 'w'
  const fen = move ? move.fenAfter : review.startFen
  const info = move ? LABELS[move.label] : null
  const showBest = move && !['best', 'brilliant', 'great', 'forced', 'book'].includes(move.label)

  const squareStyles = move
    ? {
        [move.uci.slice(0, 2)]: { backgroundColor: `${info!.color}88` },
        [move.uci.slice(2, 4)]: { backgroundColor: `${info!.color}bb` },
      }
    : {}
  const arrows =
    showBest && move
      ? [{ startSquare: move.bestUci.slice(0, 2), endSquare: move.bestUci.slice(2, 4), color: '#81b64ccc' }]
      : []

  return (
    <div className="review">
      <div className="review-board">
        <PlayerBar name={game.userColor === 'white' ? black : white} rating={game.userColor === 'white' ? game.black.rating : game.white.rating} clock={clocks ? clockAt(clocks, top, ply) : undefined} />
        <Board
          fen={fen}
          orientation={game.userColor}
          evaluation={move ? move.evalAfter : review.startEval}
          arrows={arrows}
          squareStyles={squareStyles}
        />
        <PlayerBar name={game.userColor === 'white' ? white : black} rating={game.userColor === 'white' ? game.white.rating : game.black.rating} clock={clocks ? clockAt(clocks, bottom, ply) : undefined} />
        <div className="nav">
          <button onClick={() => setPly(-1)} aria-label="Start">⏮</button>
          <button onClick={() => setPly((p) => Math.max(-1, p - 1))} aria-label="Previous move">◀</button>
          <button onClick={() => setPly((p) => Math.min(review.moves.length - 1, p + 1))} aria-label="Next move">▶</button>
          <button onClick={() => setPly(review.moves.length - 1)} aria-label="End">⏭</button>
        </div>
      </div>

      <aside className="panel review-side">
        <button className="link" onClick={onBack}>← All games</button>
        <div className="game-info">
          <ModeBadge mode={game.timeClass || modeFromPgn(game.pgn)} large />
          {review.opening && <p className="opening">{review.opening}</p>}
        </div>
        {!stored && <p className="muted small">Reviewed in your browser at depth {depth}.</p>}
        {clocks && (
          <p className="opening">
            {formatTimeControl(clocks)} · game took {formatClock(clocks.spent.reduce((a, b) => a + b, 0))} · {white}{' '}
            used {formatClock(timeUsed(clocks, 'w'))}, {black} used {formatClock(timeUsed(clocks, 'b'))}
          </p>
        )}

        <div className="accuracy">
          <div>
            <span className="acc-name">{white}</span>
            <span className="acc-value white">{review.accuracy.w.toFixed(1)}</span>
          </div>
          <span className="acc-label">Accuracy</span>
          <div>
            <span className="acc-name">{black}</span>
            <span className="acc-value black">{review.accuracy.b.toFixed(1)}</span>
          </div>
        </div>

        <EvalGraph moves={review.moves} current={ply} onPick={setPly} />

        <div className={`explain ${move ? '' : 'empty'}`}>
          {move && info ? (
            <>
              <p>
                <span className="badge" style={{ background: info.color }}>{info.symbol}</span>
                <strong>{move.san}</strong> is {info.name.toLowerCase() === 'excellent' ? 'an' : 'a'}{' '}
                <span style={{ color: info.color }}>{info.name.toLowerCase()}</span> move
                {clocks && <span className="muted"> · took {formatClock(clocks.spent[ply], true)}</span>}
              </p>
              {explainMove(move, review.moves[ply - 1]).length > 0 && (
                <ul className="reasons">
                  {explainMove(move, review.moves[ply - 1]).map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              )}
              {showBest && (
                <p className="muted">
                  Best was <strong>{move.bestSan}</strong>: {move.bestLineSan.join(' ')}
                </p>
              )}
            </>
          ) : (
            <p className="muted">Use ◀ ▶ or your arrow keys to step through the game.</p>
          )}
        </div>

        <table className="counts">
          <tbody>
            {SUMMARY_LABELS.map((l) => (
              <tr key={l}>
                <td>{counts.w[l] ?? 0}</td>
                <td>
                  <span className="badge small" style={{ background: LABELS[l].color }}>{LABELS[l].symbol}</span>
                  {LABELS[l].name}
                </td>
                <td>{counts.b[l] ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="moves" ref={listRef}>
          {pairs(review.moves.length).map((i) => (
            <div className="move-row" key={i}>
              <span className="move-no">{i / 2 + 1}.</span>
              {[i, i + 1].map((p) =>
                review.moves[p] ? (
                  <button key={p} className={`move ${p === ply ? 'current' : ''}`} onClick={() => setPly(p)}>
                    {review.moves[p].san}
                    {!['best', 'excellent', 'good', 'forced'].includes(review.moves[p].label) && (
                      <span style={{ color: LABELS[review.moves[p].label].color }}> {LABELS[review.moves[p].label].symbol}</span>
                    )}
                    {clocks && <small className="move-time">{formatClock(clocks.spent[p], true)}</small>}
                  </button>
                ) : (
                  <span key={p} />
                ),
              )}
            </div>
          ))}
        </div>

        <div className="practice-cta">
          <p>
            {added
              ? `Added ${added} of your mistakes from this game to practice.`
              : 'No new mistakes of yours to practice from this game.'}
          </p>
          <button onClick={onPractice}>Practise mistakes</button>
        </div>
      </aside>
    </div>
  )
}

function PlayerBar({ name, rating, clock }: { name: string; rating: number; clock?: number }) {
  return (
    <div className="player">
      <span>
        <strong>{name}</strong> {rating > 0 && <span className="muted">({rating})</span>}
      </span>
      {clock !== undefined && <span className="clock">{formatClock(clock)}</span>}
    </div>
  )
}

function pairs(n: number) {
  const out: number[] = []
  for (let i = 0; i < n; i += 2) out.push(i)
  return out
}
