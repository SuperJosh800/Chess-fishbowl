// Calls to the home server. They only work behind Cloudflare Access, so every call
// tolerates the server being absent (e.g. `npm run dev`).
import type { GameSummary } from './chesscom'
import type { GameReview } from './review'

/** `approved`: the admin turned on auto review for this email. `chessUsername` is null until they add it. */
export type Me = { email: string; isAdmin: boolean; approved: boolean; chessUsername: string | null; depth: number | null }
export type ServerGame = GameSummary & { status: 'queued' | 'analysing' | 'done' | 'failed' }
export type ApprovedUser = {
  email: string
  chess_username: string
  depth: number
  done: number
  queued: number
  /** Average server time per reviewed game, or null before any timed review. */
  avg_ms: number | null
}
export type DepthTiming = { depth: number; games: number; avg_ms: number }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init)
  const type = res.headers.get('content-type') ?? ''
  if (!type.includes('application/json')) throw new Error('The server is not available.')
  const body = await res.json()
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Error ${res.status}`)
  return body as T
}

export async function fetchMe(): Promise<Me | null> {
  try {
    return await call<Me>('/api/me')
  } catch {
    return null
  }
}

export const fetchMyGames = () => call<ServerGame[]>('/api/games')
export const checkForNewGames = () => call<{ added: number }>('/api/check', { method: 'POST' })
export const fetchStoredReview = (url: string) => call<GameReview>(`/api/review?url=${encodeURIComponent(url)}`)
export const listApproved = () => call<ApprovedUser[]>('/api/admin/users')
export const fetchTiming = () => call<DepthTiming[]>('/api/admin/timing')

export const approveUser = (email: string, depth: number) =>
  call<ApprovedUser[]>('/api/admin/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, depth }),
  })

export const setMyChessUsername = (chessUsername: string) =>
  call<Me>('/api/me', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chessUsername }),
  })

export const removeApproved = (email: string) =>
  call<ApprovedUser[]>(`/api/admin/users?email=${encodeURIComponent(email)}`, { method: 'DELETE' })
