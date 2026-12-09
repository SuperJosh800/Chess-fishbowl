import { useEffect, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Board } from './Board'
import { dueDrills, nextDueTime, recordAnswer, type Drill } from '../lib/drills'
import { Engine, type Score } from '../lib/engine'
import { DEPTH, LABELS, winChanceFor } from '../lib/review'
import { explainBest, explainMistake, playLine } from '../lib/explain'

type Props = { onBack: () => void }

type State =
  | { kind: 'solving' }
  | { kind: 'checking' }
  | { kind: 'right'; san: string; exact: boolean }
  | { kind: 'wrong'; san: string }

/** A move counts as correct when it keeps nearly all of the best move's winning chances. */
const TOLERANCE = 3
/** Plies of Stockfish's line to step through, and the quicker depth used for its eval bar and replies. */
const LINE_PLIES = 8
const QUICK_DEPTH = 12

/** What Stockfish says about the position once the player has answered. */
type Insight = {
  reasons: string[]
  /** Positions along the best line, starting with the drill position. */
  fens: string[]
  sans: string[]
  ucis: string[]
  /** Eval of each position in `fens`; filled in as they arrive. */
  evals: (Score | undefined)[]
}

/** After answering: look at the answer, step through the engine line, or play on against Stockfish. */
type Explore =
  | { mode: 'answer' }
  | { mode: 'line'; step: number }
  | { mode: 'play'; fen: string; evaluation?: Score; thinking: boolean; note: string }

export function Drills({ onBack }: Props) {
  const [queue, setQueue] = useState<Drill[]>(() => dueDrills())
  const [state, setState] = useState<State>({ kind: 'solving' })
  const [fen, setFen] = useState(queue[0]?.fen ?? '')
  const engineRef = useRef<Engine | null>(null)
  const [insight, setInsight] = useState<Insight | null>(null)
  const [explore, setExplore] = useState<Explore>({ mode: 'answer' })
  // The drill the current insight belongs to, so late engine results for an old drill are dropped.
  const insightFor = useRef('')

  useEffect(() => {
    engineRef.current = new Engine()
    return () => engineRef.current?.terminate()
  }, [])

  const drill = queue[0]
  const answered = state.kind === 'right' || state.kind === 'wrong'

  useEffect(() => {
    if (!answered || !drill || insightFor.current === drill.id) return
    insightFor.current = drill.id
    const id = drill.id
    const engine = engineRef.current!
    void (async () => {
      const [best] = await engine.analyse(drill.fen, DEPTH)
      const moves = playLine(drill.fen, best.pv.slice(0, LINE_PLIES))
      const reasons = [explainBest(drill.fen, best.pv, best.score)]
      const playedUci = id.split('|')[1]
      const [played] = playLine(drill.fen, [playedUci])
      if (played) {
        const [reply] = await engine.analyse(played.after, DEPTH)
        reasons.push(explainMistake(drill.playedSan, played.after, reply.pv, reply.score))
      }
      if (insightFor.current !== id) return
      const fens = [drill.fen, ...moves.map((m) => m.after)]
      setInsight({
        reasons: reasons.filter((r): r is string => Boolean(r)),
        fens,
        sans: moves.map((m) => m.san),
        ucis: moves.map((m) => m.from + m.to + (m.promotion ?? '')),
        evals: [best.score],
      })
      // Evals for the rest of the line, for the eval bar while stepping through it.
      for (let i = 1; i < fens.length; i++) {
        const [line] = await engine.analyse(fens[i], QUICK_DEPTH).catch(() => [])
        if (insightFor.current !== id) return
        if (line) setInsight((cur) => cur && { ...cur, evals: Object.assign([...cur.evals], { [i]: line.score }) })
      }
    })()
  }, [answered, drill])

  if (!drill) {
    const next = nextDueTime()
    return (
      <section className="panel">
        <button className="link" onClick={onBack}>← Back</button>
        <h2>Nothing to practise right now</h2>
        <p className="muted">
          {next
            ? `Your next position comes back ${new Date(next).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.`
            : 'Review some of your games and your mistakes will show up here.'}
        </p>
      </section>
    )
  }

  const color = drill.fen.split(' ')[1] === 'w' ? 'white' : 'black'
  const info = LABELS[drill.label]

  function onMove(from: string, to: string) {
    if (state.kind !== 'solving') return false
    const chess = new Chess(drill.fen)
    let move
    try {
      move = chess.move({ from, to, promotion: 'q' })
    } catch {
      return false
    }
    setFen(move.after)
    const uci = move.from + move.to + (move.promotion ?? '')
    if (uci === drill.bestUci) {
      finish(true, move.san, true)
      return true
    }
    // A different move may be just as good; ask the engine.
    setState({ kind: 'checking' })
    void (async () => {
      const [line] = chess.isCheckmate()
        ? [{ score: { mate: color === 'white' ? 1 : -1 } }]
        : await engineRef.current!.analyse(move.after, DEPTH)
      const win = winChanceFor(move.color, line.score)
      finish(win >= drill.bestWin - TOLERANCE, move.san, false)
    })()
    return true
  }

  function finish(correct: boolean, san: string, exact: boolean) {
    recordAnswer(drill.id, correct)
    setState(correct ? { kind: 'right', san, exact } : { kind: 'wrong', san })
  }

  function next() {
    const rest = dueDrills()
    setQueue(rest)
    setFen(rest[0]?.fen ?? '')
    setState({ kind: 'solving' })
    setInsight(null)
    setExplore({ mode: 'answer' })
    insightFor.current = ''
  }

  function retry() {
    setFen(drill.fen)
    setState({ kind: 'solving' })
    setExplore({ mode: 'answer' })
  }

  /** Play-it-out mode: the player moves, Stockfish answers. */
  function playOn(from: string, to: string) {
    if (explore.mode !== 'play' || explore.thinking) return false
    const chess = new Chess(explore.fen)
    let move
    try {
      move = chess.move({ from, to, promotion: 'q' })
    } catch {
      return false
    }
    const id = drill.id
    setExplore({ mode: 'play', fen: move.after, thinking: true, note: '' })
    void (async () => {
      if (chess.isGameOver()) {
        setExplore({ mode: 'play', fen: move.after, thinking: false, note: chess.isCheckmate() ? 'Checkmate!' : 'Game over.' })
        return
      }
      const [line] = await engineRef.current!.analyse(move.after, QUICK_DEPTH)
      if (insightFor.current !== id) return
      const [reply] = playLine(move.after, line.pv.slice(0, 1))
      if (!reply) return
      const after = new Chess(reply.after)
      const [evalLine] = after.isGameOver() ? [line] : await engineRef.current!.analyse(reply.after, QUICK_DEPTH)
      if (insightFor.current !== id) return
      setExplore({
        mode: 'play',
        fen: reply.after,
        evaluation: evalLine.score,
        thinking: false,
        note: after.isCheckmate() ? `Stockfish played ${reply.san}, checkmate.` : `Stockfish played ${reply.san}.`,
      })
    })()
    return true
  }

  const arrow = (uci: string) => [{ startSquare: uci.slice(0, 2), endSquare: uci.slice(2, 4), color: '#81b64ccc' }]
  let boardFen = state.kind === 'wrong' ? drill.fen : fen
  let arrows = answered ? arrow(drill.bestUci) : []
  let evaluation: Score | undefined
  if (explore.mode === 'line' && insight) {
    boardFen = insight.fens[explore.step]
    // The arrow marks the move just played, matching the highlighted move in the line.
    arrows = explore.step > 0 ? arrow(insight.ucis[explore.step - 1]) : []
    evaluation = insight.evals[explore.step] ?? insight.evals[0]
  } else if (explore.mode === 'play') {
    boardFen = explore.fen
    arrows = []
    evaluation = explore.evaluation ?? insight?.evals[0]
  }

  return (
    <div className="review">
      <div className="review-board">
        <Board
          fen={boardFen}
          orientation={color}
          arrows={arrows}
          evaluation={evaluation}
          onMove={state.kind === 'solving' ? onMove : explore.mode === 'play' && !explore.thinking ? playOn : undefined}
        />
      </div>
      <aside className="panel review-side">
        <button className="link" onClick={onBack}>← Back</button>
        <p className="muted">{queue.length} position{queue.length === 1 ? '' : 's'} to practise</p>
        <h2>{color === 'white' ? 'White' : 'Black'} to move</h2>
        <p>
          Against {drill.opponent} you played <strong>{drill.playedSan}</strong>, a{' '}
          <span style={{ color: info.color }}>{info.name.toLowerCase()}</span>. Find a better move.
        </p>

        {state.kind === 'checking' && <p className="muted">Checking your move…</p>}
        {state.kind === 'right' && (
          <div className="feedback right">
            <p>
              <strong>{state.san}</strong> is correct!
              {!state.exact && <> The engine's first choice was {drill.bestSan}, but yours is just as good.</>}
            </p>
            <button onClick={next}>Next position</button>
          </div>
        )}
        {state.kind === 'wrong' && (
          <div className="feedback wrong">
            <p>
              <strong>{state.san}</strong> isn't it. The best move was <strong>{drill.bestSan}</strong>. This position will
              come back in a few minutes.
            </p>
            <div className="row">
              <button onClick={retry}>Try again</button>
              <button className="secondary" onClick={next}>Skip</button>
            </div>
          </div>
        )}
        {answered && <Insights insight={insight} explore={explore} setExplore={setExplore} startFen={drill.fen} />}
        {drill.gameUrl && (
          <a className="muted small" href={drill.gameUrl} target="_blank" rel="noreferrer">
            Open the original game on chess.com
          </a>
        )}
      </aside>
    </div>
  )
}

function Insights({
  insight,
  explore,
  setExplore,
  startFen,
}: {
  insight: Insight | null
  explore: Explore
  setExplore: (e: Explore) => void
  startFen: string
}) {
  if (!insight) return <p className="muted small">Stockfish is looking at the position…</p>
  const step = explore.mode === 'line' ? explore.step : 0
  const last = insight.sans.length
  return (
    <div className="insight">
      {insight.reasons.length > 0 && (
        <ul className="reasons">
          {insight.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
      <div className="line">
        <span className="muted small">Stockfish's line:</span>{' '}
        {insight.sans.map((san, i) => (
          <button
            key={i}
            className={`move ${explore.mode === 'line' && step === i + 1 ? 'current' : ''}`}
            onClick={() => setExplore({ mode: 'line', step: i + 1 })}
          >
            {san}
          </button>
        ))}
      </div>
      <div className="row wrap">
        {explore.mode === 'line' ? (
          <>
            <button className="secondary" onClick={() => setExplore({ mode: 'line', step: Math.max(0, step - 1) })} aria-label="Previous move in line">◀</button>
            <button className="secondary" onClick={() => setExplore({ mode: 'line', step: Math.min(last, step + 1) })} aria-label="Next move in line">▶</button>
            <button className="secondary" onClick={() => setExplore({ mode: 'answer' })}>Back to answer</button>
          </>
        ) : (
          <button className="secondary" onClick={() => setExplore({ mode: 'line', step: 1 })}>Show the line</button>
        )}
        {explore.mode === 'play' ? (
          <button className="secondary" onClick={() => setExplore({ mode: 'play', fen: startFen, thinking: false, note: '' })}>Reset</button>
        ) : (
          <button className="secondary" onClick={() => setExplore({ mode: 'play', fen: startFen, thinking: false, note: 'Make a move; Stockfish replies.' })}>
            Play it out
          </button>
        )}
      </div>
      {explore.mode === 'play' && <p className="muted small">{explore.thinking ? 'Stockfish is thinking…' : explore.note}</p>}
    </div>
  )
}
