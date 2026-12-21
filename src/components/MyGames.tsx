import { useEffect, useState } from 'react'
import { checkForNewGames, fetchMyGames, type ServerGame } from '../lib/api'
import { outcome } from '../lib/chesscom'
import { ModeBadge } from './ModeBadge'
import { HiddenNote } from './ModeFilter'

type Props = {
  username: string
  depth: number
  /** `stored` is true when the server's review is ready; otherwise the browser analyses the game. */
  onPick: (game: ServerGame, stored: boolean) => void
  onChangeAccount: () => void
  hidden: string[]
}

const SERVER_STATUS: Record<ServerGame['status'], string> = {
  done: '',
  analysing: 'Server analysing',
  queued: 'Server queued',
  failed: 'Server failed',
}

/** Games the server has picked up for this user, newest first. */
export function MyGames({ username, depth, onPick, onChangeAccount, hidden }: Props) {
  const [games, setGames] = useState<ServerGame[] | null>(null)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [checkNote, setCheckNote] = useState('')

  async function checkNow() {
    setChecking(true)
    setCheckNote('')
    try {
      const { added } = await checkForNewGames()
      setCheckNote(added ? `Found ${added} new game${added === 1 ? '' : 's'}; queued for the server.` : 'No new games.')
      setGames(await fetchMyGames())
    } catch (e) {
      setCheckNote(e instanceof Error ? e.message : String(e))
    } finally {
      setChecking(false)
    }
  }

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
      <div className="my-games-head">
        <h2>Your games</h2>
        <button className="secondary" onClick={checkNow} disabled={checking}>
          {checking ? 'Checking…' : 'Check for new games'}
        </button>
      </div>
      {checkNote && <p className="muted small">{checkNote}</p>}
      <p className="muted small">
        Auto-reviewed for <strong>{username}</strong> on the server at depth {depth}. Bullet games are skipped. Games from the last 3 days appear within about
        10 minutes. Open one before the server gets to it and your browser reviews it instead.{' '}
        <button className="link inline" onClick={onChangeAccount}>Change account</button>
      </p>
      {error && <p className="error">{error}</p>}
      {games && games.length === 0 && <p className="muted">No games yet. The server checks chess.com every 10 minutes.</p>}
      {games && games.length > 0 && <HiddenNote total={games.length} shown={games.filter((g) => !hidden.includes(g.timeClass)).length} />}
      {games && games.length > 0 && (
        <ul className="games">
          {games.filter((g) => !hidden.includes(g.timeClass)).map((g) => {
            const result = outcome(g)
            const opp = g[g.userColor === 'white' ? 'black' : 'white']
            return (
              <li key={g.url}>
                <button className="game" onClick={() => onPick(g, g.status === 'done')}>
                  <span className={`result ${result}`}>{result[0].toUpperCase()}</span>
                  <span className="game-main">
                    <strong>
                      vs {opp.username} <small>({opp.rating})</small>
                    </strong>
                    <small>
                      <ModeBadge mode={g.timeClass} /> playing {g.userColor} ·{' '}
                      {new Date(g.endTime * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                    </small>
                  </span>
                  <span className="go">
                    {g.status !== 'done' && <small className="muted">{SERVER_STATUS[g.status]} · </small>}
                    Review →
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
