// SQLite database shared by the web server and the analysis worker (both mount the same /data).
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import type { GameSummary } from '../src/lib/chesscom.ts'

const dir = process.env.DATA_DIR ?? 'data'
mkdirSync(dir, { recursive: true })

export const db = new DatabaseSync(`${dir}/fishbowl.db`)
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;
  CREATE TABLE IF NOT EXISTS users (
    email TEXT PRIMARY KEY,
    chess_username TEXT NOT NULL,  -- '' until the user adds their chess.com account
    added_at INTEGER NOT NULL,
    depth INTEGER NOT NULL DEFAULT 22
  );
  CREATE TABLE IF NOT EXISTS games (
    url TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    end_time INTEGER NOT NULL,
    summary TEXT NOT NULL,
    status TEXT NOT NULL,      -- queued | analysing | done | failed
    review TEXT,
    error TEXT
  );
  CREATE INDEX IF NOT EXISTS games_by_user ON games (username, end_time);
`)

// Older databases get columns added as features arrive; each ALTER fails harmlessly once it exists.
for (const column of ['duration_ms INTEGER', 'depth INTEGER']) {
  try {
    db.exec(`ALTER TABLE games ADD COLUMN ${column}`)
  } catch {
    // Column already exists.
  }
}

// Databases created before per-person depth existed get the column added.
try {
  db.exec('ALTER TABLE users ADD COLUMN depth INTEGER NOT NULL DEFAULT 22')
} catch {
  // Column already exists.
}

/** Depths the admin can pick; each step of 2 roughly doubles the time per game. */
export const DEPTHS = [18, 20, 22, 24, 26]
export const DEFAULT_DEPTH = 22

export type User = { email: string; chess_username: string; added_at: number; depth: number }
export type GameRow = {
  url: string
  username: string
  end_time: number
  summary: string
  status: 'queued' | 'analysing' | 'done' | 'failed'
  review: string | null
  error: string | null
}

export const ADMIN_EMAIL = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase()

export function getUser(email: string) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(email) as User | undefined
}

export function listUsers() {
  return db
    .prepare(
      `SELECT u.email, u.chess_username, u.depth,
         (SELECT COUNT(*) FROM games g WHERE g.username = u.chess_username AND g.status = 'done') AS done,
         (SELECT COUNT(*) FROM games g WHERE g.username = u.chess_username AND g.status IN ('queued', 'analysing')) AS queued,
         (SELECT AVG(g.duration_ms) FROM games g WHERE g.username = u.chess_username AND g.status = 'done'
            AND g.duration_ms IS NOT NULL) AS avg_ms
       FROM users u ORDER BY u.added_at`,
    )
    .all() as { email: string; chess_username: string; depth: number; done: number; queued: number; avg_ms: number | null }[]
}

/**
 * Approves an email (or changes its depth). The chess.com username is left as it is unless one is
 * given; a new user starts with none and adds their own.
 */
export function saveUser(email: string, depth: number, chessUsername?: string) {
  db.prepare(
    `INSERT INTO users (email, chess_username, added_at, depth) VALUES (?, '', ?, ?)
     ON CONFLICT (email) DO UPDATE SET depth = excluded.depth`,
  ).run(email, Date.now(), depth)
  if (chessUsername !== undefined) setChessUsername(email, chessUsername)
}

/** '' means the user has not added their chess.com account yet. */
export function setChessUsername(email: string, chessUsername: string) {
  db.prepare('UPDATE users SET chess_username = ? WHERE email = ?').run(chessUsername, email)
}

export function removeUser(email: string) {
  db.prepare('DELETE FROM users WHERE email = ?').run(email)
}

/** Usernames that at least one approved user has; only these get analysed. */
export function watchedUsernames() {
  return (db.prepare(`SELECT DISTINCT chess_username FROM users WHERE chess_username != ''`).all() as { chess_username: string }[]).map(
    (r) => r.chess_username,
  )
}

/** Only games that ended within this many days get auto-reviewed by the server. */
export const MAX_AGE_DAYS = Number(process.env.MAX_AGE_DAYS ?? 3)
/** Unix seconds; games that ended before this are too old for the server. */
const cutoff = () => Math.floor(Date.now() / 1000) - MAX_AGE_DAYS * 86_400

/** Game modes the server never auto-reviews, e.g. SKIP_MODES=bullet,daily. They can still be reviewed in the browser. */
export const SKIP_MODES = (process.env.SKIP_MODES ?? 'bullet').split(',').map((m) => m.trim().toLowerCase()).filter(Boolean)

/**
 * Queues a game unless it is already known, too old or in a skipped mode. Returns true when it was new.
 * Older games can still be reviewed in the browser from the normal game search.
 */
export function queueGame(username: string, game: GameSummary) {
  if (game.endTime < cutoff() || SKIP_MODES.includes(game.timeClass)) return false
  const result = db
    .prepare(`INSERT OR IGNORE INTO games (url, username, end_time, summary, status) VALUES (?, ?, ?, ?, 'queued')`)
    .run(game.url, username, game.endTime, JSON.stringify(game))
  return result.changes > 0
}

/** Stored reviews of games that ended more than this many days ago are deleted. */
export const KEEP_DAYS = Number(process.env.KEEP_DAYS ?? 7)

/**
 * Drops queued games that aged past MAX_AGE_DAYS before the server reached them, and every
 * game older than KEEP_DAYS. Deleted games are not re-queued, since they are past the age limit.
 */
export function dropOldGames() {
  db.prepare(`DELETE FROM games WHERE status = 'queued' AND end_time < ?`).run(cutoff())
  // Games queued before their mode was skipped.
  for (const mode of SKIP_MODES) {
    db.prepare(`DELETE FROM games WHERE status = 'queued' AND json_extract(summary, '$.timeClass') = ?`).run(mode)
  }
  const keepFrom = Math.floor(Date.now() / 1000) - KEEP_DAYS * 86_400
  return Number(db.prepare(`DELETE FROM games WHERE status != 'analysing' AND end_time < ?`).run(keepFrom).changes)
}

export function gamesFor(username: string) {
  return db
    .prepare('SELECT url, summary, status FROM games WHERE username = ? ORDER BY end_time DESC LIMIT 50')
    .all(username) as Pick<GameRow, 'url' | 'summary' | 'status'>[]
}

export function getGame(url: string) {
  return db.prepare('SELECT * FROM games WHERE url = ?').get(url) as GameRow | undefined
}

/**
 * Newest queued game belonging to someone still approved, with the depth to analyse it at.
 * If two approved people share a chess.com account, the deeper setting wins.
 */
export function nextQueued() {
  return db
    .prepare(
      `SELECT g.*, (SELECT MAX(u.depth) FROM users u WHERE u.chess_username = g.username) AS depth
       FROM games g WHERE g.status = 'queued' AND g.end_time >= ?
         AND g.username IN (SELECT chess_username FROM users)
       ORDER BY g.end_time DESC LIMIT 1`,
    )
    .get(cutoff()) as (GameRow & { depth: number }) | undefined
}

export function setStatus(
  url: string,
  status: GameRow['status'],
  fields: { review?: string; error?: string; durationMs?: number; depth?: number } = {},
) {
  db.prepare('UPDATE games SET status = ?, review = ?, error = ?, duration_ms = ?, depth = ? WHERE url = ?').run(
    status,
    fields.review ?? null,
    fields.error ?? null,
    fields.durationMs ?? null,
    fields.depth ?? null,
    url,
  )
}

/** Average server review time per depth, over every finished game that was timed. */
export function timingByDepth() {
  return db
    .prepare(
      `SELECT depth, COUNT(*) AS games, AVG(duration_ms) AS avg_ms FROM games
       WHERE status = 'done' AND duration_ms IS NOT NULL GROUP BY depth ORDER BY depth`,
    )
    .all() as { depth: number; games: number; avg_ms: number }[]
}
