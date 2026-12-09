import { useEffect, useState } from 'react'
import { fetchMyGames, type ServerGame } from '../lib/api'
import { outcome } from '../lib/chesscom'

type Props = { username: string; depth: number; onPick: (game: ServerGame) => void }

const STATUS: Record<ServerGame['status'], string> = {
  done: 'Review →',
  analysing: 'Analysing…',
  queued: 'Queued',
  failed: 'Failed',
}

/** Games the server has picked up for this user, newest first. */
export function MyGames({ username, depth, onPick }: Props) {
  const [games, setGames] = useState<ServerGame[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    const load = () =>
      fetchMyGames()
        .then((g) => alive && setGames(g))
        .catch((e) => alive && setError(e instanceof Error ? e.message : String(e)))
    void load()
    // Refresh while games are still being analysed.
    const timer = setInterval(load, 60_000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  return (
    <section className="panel my-games">
      <h2>Your games</h2>
      <p className="muted small">
        Auto-reviewed for <strong>{username}</strong> on the server at depth {depth}. New games appear within about 10 minutes.
      </p>
      {error && <p className="error">{error}</p>}
      {games && games.length === 0 && <p className="muted">No games yet. The server checks chess.com every 10 minutes.</p>}
      {games && games.length > 0 && (
        <ul className="games">
          {games.map((g) => {
            const result = outcome(g)
            const opp = g[g.userColor === 'white' ? 'black' : 'white']
            return (
              <li key={g.url}>
                <button className="game" disabled={g.status !== 'done'} onClick={() => onPick(g)}>
                  <span className={`result ${result}`}>{result[0].toUpperCase()}</span>
                  <span className="game-main">
                    <strong>
                      vs {opp.username} <small>({opp.rating})</small>
                    </strong>
                    <small>
                      {g.timeClass} · playing {g.userColor} ·{' '}
                      {new Date(g.endTime * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                    </small>
                  </span>
                  <span className={g.status === 'done' ? 'go' : 'muted'}>{STATUS[g.status]}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
