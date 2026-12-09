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
      games.push(toSummary(g, name))
    }
    if (games.length >= limit) break
  }
  return games.sort((a, b) => b.endTime - a.endTime).slice(0, limit)
}

function toSummary(g: ApiGame, me: string): GameSummary {
  return {
    url: g.url,
    pgn: g.pgn ?? '',
    endTime: g.end_time,
    timeClass: g.time_class,
    white: g.white,
    black: g.black,
    // Someone who didn't play in the game sees it from White's side.
    userColor: g.black.username.toLowerCase() === me ? 'black' : 'white',
    chessComAccuracy: g.accuracies,
  }
}

type Month = [year: string, month: string]
const monthOf = (d: Date): Month => [String(d.getUTCFullYear()), String(d.getUTCMonth() + 1).padStart(2, '0')]

/**
 * Finds one finished game from its chess.com link (as sent by the browser extension) by looking
 * through the players' monthly archives. `date` is the PGN date, e.g. "2026.12.09".
 */
export async function findGame(gameUrl: string, players: string[], date: string | null, me: string): Promise<GameSummary> {
  const id = /(\d+)\/?$/.exec(gameUrl)?.[1]
  if (!id) throw new Error('That is not a chess.com game link.')
  const d = date && /^(\d{4})\.(\d{2})/.exec(date)
  // A game can end in the month after it started; without a date, look at this month and last.
  const months: Month[] = d
    ? [monthOf(new Date(Date.UTC(+d[1], +d[2] - 1, 1))), monthOf(new Date(Date.UTC(+d[1], +d[2], 1)))]
    : [monthOf(new Date()), monthOf(new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1)))]
  const self = me.trim().toLowerCase()
  const names = [...new Set([...players, me].map((n) => n.trim().toLowerCase()).filter(Boolean))]
  for (const name of names) {
    for (const [year, month] of months) {
      const res = await fetch(`${API}/${encodeURIComponent(name)}/games/${year}/${month}`)
      if (!res.ok) continue
      const { games } = (await res.json()) as { games: ApiGame[] }
      const game = games.find((g) => g.url.endsWith(`/${id}`) && g.pgn)
      if (game) return toSummary(game, self)
    }
  }
  throw new Error("Couldn't find that game. chess.com adds finished games to its archive within a minute or two, so try again shortly.")
}

/** "win" | "loss" | "draw" from the searched-for player's point of view. */
export function outcome(game: GameSummary): 'win' | 'loss' | 'draw' {
  const me = game[game.userColor].result
  const them = game[game.userColor === 'white' ? 'black' : 'white'].result
  if (me === 'win') return 'win'
  if (them === 'win') return 'loss'
  return 'draw'
}

/** chess.com's game modes, with the badge colour each one gets. */
export const MODES: Record<string, { name: string; icon: string; color: string }> = {
  bullet: { name: 'Bullet', icon: '⁍', color: '#e0a526' },
  blitz: { name: 'Blitz', icon: '⚡', color: '#f2c94c' },
  rapid: { name: 'Rapid', icon: '⏱', color: '#5fbf6f' },
  daily: { name: 'Daily', icon: '☀', color: '#e9a23b' },
}

/**
 * The game mode from a PGN's TimeControl, for pasted games that don't come with chess.com's label.
 * Uses chess.com's rule: estimated length = start time + 40 × increment.
 */
export function modeFromPgn(pgn: string): string {
  const tc = /\[TimeControl "([^"]+)"\]/.exec(pgn)?.[1]
  if (!tc || tc === '-') return ''
  if (tc.includes('/')) return 'daily'
  const [base, inc = '0'] = tc.split('+')
  const length = Number(base) + 40 * Number(inc)
  return length < 180 ? 'bullet' : length < 600 ? 'blitz' : 'rapid'
}
