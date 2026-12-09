// Reads games from chess.com's free public API (no login needed).
// Docs: https://www.chess.com/news/view/published-data-api

type ApiPlayer = { username: string; rating: number; result: string }

type ApiGame = {
  url: string
  pgn?: string
  end_time: number
  time_class: string
  rules: string
  accuracies?: { white: number; black: number }
  white: ApiPlayer
  black: ApiPlayer
}

export type GameSummary = {
  url: string
  pgn: string
  endTime: number
  timeClass: string
  white: ApiPlayer
  black: ApiPlayer
  /** Which side the searched-for player had. */
  userColor: 'white' | 'black'
  /** chess.com's own accuracy scores, when the game was reviewed there. */
  chessComAccuracy?: { white: number; black: number }
}

const API = 'https://api.chess.com/pub/player'

/** Returns the player's most recent standard games, newest first. */
export async function fetchRecentGames(username: string, limit = 40): Promise<GameSummary[]> {
  const name = username.trim().toLowerCase()
  const archivesRes = await fetch(`${API}/${encodeURIComponent(name)}/games/archives`)
  if (archivesRes.status === 404) throw new Error(`No chess.com player called "${username}".`)
  if (!archivesRes.ok) throw new Error(`chess.com returned an error (${archivesRes.status}). Try again in a moment.`)
  const { archives } = (await archivesRes.json()) as { archives: string[] }

  const games: GameSummary[] = []
  // Archives are monthly and oldest first; walk back until we have enough games.
  for (const archiveUrl of archives.slice().reverse().slice(0, 6)) {
    const res = await fetch(archiveUrl)
    if (!res.ok) continue
    const month = (await res.json()) as { games: ApiGame[] }
    for (const g of month.games) {
      if (g.rules !== 'chess' || !g.pgn) continue
      games.push({
        url: g.url,
        pgn: g.pgn,
        endTime: g.end_time,
        timeClass: g.time_class,
        white: g.white,
        black: g.black,
        userColor: g.white.username.toLowerCase() === name ? 'white' : 'black',
        chessComAccuracy: g.accuracies,
      })
    }
    if (games.length >= limit) break
  }
  return games.sort((a, b) => b.endTime - a.endTime).slice(0, limit)
}

/** "win" | "loss" | "draw" from the searched-for player's point of view. */
export function outcome(game: GameSummary): 'win' | 'loss' | 'draw' {
  const me = game[game.userColor].result
  const them = game[game.userColor === 'white' ? 'black' : 'white'].result
  if (me === 'win') return 'win'
  if (them === 'win') return 'loss'
  return 'draw'
}
