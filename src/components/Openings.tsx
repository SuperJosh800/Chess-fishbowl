import { useEffect, useState } from 'react'
import { fetchRecentGames } from '../lib/chesscom'
import { Engine } from '../lib/engine'
import { findLeaks, formatPath, type OpeningLeak } from '../lib/openings'
import { addOpeningDrills } from '../lib/drills'
import { ModeBadge } from './ModeBadge'

type Props = { defaultUsername: string; onPractice: () => void }

/** How many recent games to scan. More finds more repeats but takes longer. */
const GAMES = 50

/** Finds opening positions the player keeps reaching where their usual move costs them. */
export function Openings({ defaultUsername, onPractice }: Props) {
  const [username, setUsername] = useState(defaultUsername)
  const [mode, setMode] = useState('all')
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [leaks, setLeaks] = useState<OpeningLeak[] | null>(null)
  const [gamesScanned, setGamesScanned] = useState(0)
  const [error, setError] = useState('')
  const [added, setAdded] = useState<number | null>(null)
  const [engine, setEngine] = useState<Engine | null>(null)

  useEffect(() => () => engine?.terminate(), [engine])

  async function scan(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLeaks(null)
    setAdded(null)
    try {
      setProgress({ done: 0, total: 0 })
      const games = (await fetchRecentGames(username, GAMES * 2)).filter((g) => mode === 'all' || g.timeClass === mode).slice(0, GAMES)
      if (games.length === 0) throw new Error('No games found for that player and mode.')
      setGamesScanned(games.length)
      engine?.terminate()
      const next = new Engine()
      setEngine(next)
      setLeaks(await findLeaks(games, next, (done, total) => setProgress({ done, total })))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setProgress(null)
    }
  }

  return (
    <details className="panel openings">
      <summary>Find leaks in my openings</summary>
      <p className="muted small">
        Looks at your last {GAMES} games, finds positions from your first 10 moves that you reach at least twice, and
        checks the move you usually play there with Stockfish.
      </p>
      <form className="admin-form" onSubmit={scan}>
        <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="chess.com username" required autoCapitalize="off" spellCheck={false} />
        <select value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Game mode">
          <option value="all">All modes</option>
          <option value="bullet">Bullet</option>
          <option value="blitz">Blitz</option>
          <option value="rapid">Rapid</option>
          <option value="daily">Daily</option>
        </select>
        <button disabled={progress !== null}>{progress ? 'Scanning…' : 'Scan my openings'}</button>
      </form>
      {progress && progress.total > 0 && (
        <>
          <div className="progress">
            <div style={{ width: `${(progress.done / progress.total) * 100}%` }} />
          </div>
          <p className="muted small">Checking position {progress.done + 1} of {progress.total}…</p>
        </>
      )}
      {error && <p className="error">{error}</p>}

      {leaks && leaks.length === 0 && (
        <p>Nothing to fix: in your repeated opening positions from {gamesScanned} games, your usual move holds up.</p>
      )}
      {leaks && leaks.length > 0 && (
        <>
          <p>
            Found <strong>{leaks.length}</strong> opening position{leaks.length === 1 ? '' : 's'} in {gamesScanned} games
            where your usual move costs you, worst first.
          </p>
          <ul className="leaks">
            {leaks.map((l) => (
              <li key={l.fen + l.usualUci}>
                <div className="leak-path">{formatPath(l.path) || 'Starting position'}</div>
                <div>
                  As {l.color} you usually play <strong className="played">{l.usualSan}</strong> ({l.usualTimes} of {l.times}{' '}
                  times). Better: <strong>{l.bestSan}</strong>
                  <span className="muted small"> · {l.bestLineSan.join(' ')}</span>
                </div>
                <div className="muted small">
                  Your winning chances drop from {Math.round(l.winBefore)}% to {Math.round(l.winAfter)}%.
                </div>
              </li>
            ))}
          </ul>
          <div className="row">
            <button onClick={() => setAdded(addOpeningDrills(leaks))}>Add to practice</button>
            {added !== null && (
              <>
                <span className="muted small">
                  {added ? `Added ${added} new position${added === 1 ? '' : 's'}.` : 'Already in practice.'}
                </span>
                <button className="secondary" onClick={onPractice}>Go to practice</button>
              </>
            )}
          </div>
        </>
      )}
      {mode !== 'all' && <p className="muted small">Only <ModeBadge mode={mode} /> games.</p>}
    </details>
  )
}
