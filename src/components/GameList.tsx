import { useState } from 'react'
import { fetchRecentGames, modeFromPgn, outcome, type GameSummary } from '../lib/chesscom'
import { ModeBadge } from './ModeBadge'
import { HiddenNote } from './ModeFilter'

type Props = { onPick: (game: GameSummary) => void; hidden: string[] }

const SAVED_NAME = 'fishbowl.username'

export function GameList({ onPick, hidden }: Props) {
  const [username, setUsername] = useState(() => localStorage.getItem(SAVED_NAME) ?? '')
  const [games, setGames] = useState<GameSummary[] | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [pgn, setPgn] = useState('')

  async function load(e: React.FormEvent) {
    e.preventDefault()
    if (!username.trim()) return
    setLoading(true)
    setError('')
    try {
      const found = await fetchRecentGames(username)
      localStorage.setItem(SAVED_NAME, username.trim())
      setGames(found)
      if (found.length === 0) setError('No standard games found in the last few months.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach chess.com.')
    } finally {
      setLoading(false)
    }
  }

  function reviewPasted() {
    if (!pgn.trim()) return
    const white = /\[White "([^"]*)"\]/.exec(pgn)?.[1] ?? 'White'
    const black = /\[Black "([^"]*)"\]/.exec(pgn)?.[1] ?? 'Black'
    const me = username.trim().toLowerCase()
    onPick({
      url: '',
      pgn,
      endTime: Date.now() / 1000,
      timeClass: modeFromPgn(pgn),
      white: { username: white, rating: 0, result: '' },
      black: { username: black, rating: 0, result: '' },
      userColor: black.toLowerCase() === me ? 'black' : 'white',
    })
  }

  return (
    <section className="panel">
      <form className="search" onSubmit={load}>
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="chess.com username"
          autoCapitalize="off"
          spellCheck={false}
        />
        <button disabled={loading}>{loading ? 'Loading…' : 'Find games'}</button>
      </form>
      {error && <p className="error">{error}</p>}

      {games && games.length > 0 && <HiddenNote total={games.length} shown={games.filter((g) => !hidden.includes(g.timeClass)).length} />}
      {games && games.length > 0 && (
        <ul className="games">
          {games.filter((g) => !hidden.includes(g.timeClass)).map((g) => {
            const result = outcome(g)
            const opp = g[g.userColor === 'white' ? 'black' : 'white']
            return (
              <li key={g.url}>
                <button className="game" onClick={() => onPick(g)}>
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
                  <span className="go">Review →</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <details className="paste">
        <summary>Or paste a PGN</summary>
        <textarea value={pgn} onChange={(e) => setPgn(e.target.value)} rows={6} placeholder="[Event ...] 1. e4 e5 ..." />
        <button onClick={reviewPasted}>Review this game</button>
      </details>
    </section>
  )
}
