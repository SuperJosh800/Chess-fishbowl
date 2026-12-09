import { useEffect, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import { Board } from './Board'
import { dueDrills, nextDueTime, recordAnswer, type Drill } from '../lib/drills'
import { Engine } from '../lib/engine'
import { DEPTH, LABELS, winChanceFor } from '../lib/review'

type Props = { onBack: () => void }

type State =
  | { kind: 'solving' }
  | { kind: 'checking' }
  | { kind: 'right'; san: string; exact: boolean }
  | { kind: 'wrong'; san: string }

/** A move counts as correct when it keeps nearly all of the best move's winning chances. */
const TOLERANCE = 3

export function Drills({ onBack }: Props) {
  const [queue, setQueue] = useState<Drill[]>(() => dueDrills())
  const [state, setState] = useState<State>({ kind: 'solving' })
  const [fen, setFen] = useState(queue[0]?.fen ?? '')
  const engineRef = useRef<Engine | null>(null)

  useEffect(() => {
    engineRef.current = new Engine()
    return () => engineRef.current?.terminate()
  }, [])

  const drill = queue[0]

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
  }

  function retry() {
    setFen(drill.fen)
    setState({ kind: 'solving' })
  }

  const showAnswer = state.kind === 'wrong' || state.kind === 'right'
  const arrows = showAnswer
    ? [{ startSquare: drill.bestUci.slice(0, 2), endSquare: drill.bestUci.slice(2, 4), color: '#81b64ccc' }]
    : []

  return (
    <div className="review">
      <div className="review-board">
        <Board
          fen={state.kind === 'wrong' ? drill.fen : fen}
          orientation={color}
          arrows={arrows}
          onMove={state.kind === 'solving' ? onMove : undefined}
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
        {drill.gameUrl && (
          <a className="muted small" href={drill.gameUrl} target="_blank" rel="noreferrer">
            Open the original game on chess.com
          </a>
        )}
      </aside>
    </div>
  )
}
