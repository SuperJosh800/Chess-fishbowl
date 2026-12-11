// How often people play each move, from Lichess's opening explorer. The masters database is open,
// so the browser asks it directly; the Lichess players database needs a token, which the home
// server holds (see /api/explorer in server/index.ts).

export type DbMove = { uci: string; san: string; white: number; draws: number; black: number; averageRating: number }
export type DbResult = { white: number; draws: number; black: number; moves: DbMove[] }

/** Where the numbers come from. Player bands list Lichess's rating buckets (each a lower bound). */
export const SOURCES = {
  masters: { name: 'Masters', ratings: null },
  low: { name: 'Lichess <1400', ratings: '400,1000,1200' },
  mid: { name: 'Lichess 1400–1800', ratings: '1400,1600' },
  high: { name: 'Lichess 1800–2200', ratings: '1800,2000' },
  top: { name: 'Lichess 2200+', ratings: '2200,2500' },
} as const
export type Source = keyof typeof SOURCES

const cache = new Map<string, Promise<DbResult>>()

export function fetchStats(fen: string, source: Source): Promise<DbResult> {
  const ratings = SOURCES[source].ratings
  const url = ratings
    ? `/api/explorer?${new URLSearchParams({ fen, ratings })}`
    : `https://explorer.lichess.ovh/masters?${new URLSearchParams({ fen, moves: '10', topGames: '0' })}`
  let result = cache.get(url)
  if (!result) {
    result = load(url)
    cache.set(url, result)
    // A failed answer may work next time, so don't keep it.
    result.catch(() => cache.delete(url))
  }
  return result
}

async function load(url: string): Promise<DbResult> {
  const res = await fetch(url)
  if (!(res.headers.get('content-type') ?? '').includes('application/json')) throw new Error('The server is not available.')
  const body = (await res.json()) as DbResult & { error?: string }
  if (!res.ok) throw new Error(body.error ?? `Error ${res.status}`)
  return body
}

export const total = (r: { white: number; draws: number; black: number }) => r.white + r.draws + r.black
