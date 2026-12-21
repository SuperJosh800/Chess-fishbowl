// Background analysis: checks approved players' chess.com games and reviews new ones with native
// Stockfish, at the depth the admin set for each person. CPU use is CONCURRENCY × THREADS here, capped by `cpus` in
// deploy/compose.yml.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { Engine, type Transport } from '../src/lib/engine.ts'
import { fetchRecentGames } from '../src/lib/chesscom.ts'
import { reviewGame } from '../src/lib/review.ts'
import { db, dropOldGames, KEEP_DAYS, MAX_AGE_DAYS, nextQueued, queueGame, setStatus, SKIP_MODES, watchedUsernames } from './db.ts'

const THREADS = Number(process.env.THREADS ?? 1)
/** How many games to analyse at the same time, each with its own Stockfish. */
const CONCURRENCY = Math.max(1, Number(process.env.CONCURRENCY ?? 1))
const HASH_MB = Number(process.env.HASH_MB ?? 128)
const POLL_MINUTES = Number(process.env.POLL_MINUTES ?? 10)
/** How many recent games to pick up per player, including when a player is first added. */
const RECENT_GAMES = Number(process.env.RECENT_GAMES ?? 20)
const STOCKFISH = process.env.STOCKFISH_PATH ?? 'stockfish'

function stockfishTransport(): Transport {
  // Lowest scheduling priority, so other apps on the box always come first.
  const child = spawn('nice', ['-n', '19', STOCKFISH], { stdio: ['pipe', 'pipe', 'inherit'] })
  const lines = createInterface({ input: child.stdout })
  return {
    post: (command) => child.stdin.write(`${command}\n`),
    onLine: (listener) => lines.on('line', listener),
    terminate: () => child.kill(),
  }
}

const log = (...args: unknown[]) => console.log(new Date().toISOString(), ...args)
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function poll() {
  const removed = dropOldGames()
  if (removed) log(`deleted ${removed} game(s) older than ${KEEP_DAYS} days`)
  for (const username of watchedUsernames()) {
    try {
      const games = await fetchRecentGames(username, RECENT_GAMES)
      for (const game of games) queueGame(username, game)
    } catch (err) {
      log(`could not fetch games for ${username}:`, err instanceof Error ? err.message : err)
    }
  }
}

/** One analysis slot: its own Stockfish process, reviewing queued games one after another. */
async function analyse(slot: number) {
  const engine = new Engine(stockfishTransport(), [
    `setoption name Threads value ${THREADS}`,
    `setoption name Hash value ${HASH_MB}`,
  ])
  for (;;) {
    // Picking and claiming a game has no await in between, so two slots never take the same game.
    const game = nextQueued()
    if (!game) {
      await sleep(30_000)
      continue
    }
    setStatus(game.url, 'analysing')
    const { pgn } = JSON.parse(game.summary) as { pgn: string }
    const started = Date.now()
    try {
      const review = await reviewGame(pgn, engine, () => {}, game.depth)
      setStatus(game.url, 'done', { review: JSON.stringify(review), durationMs: Date.now() - started, depth: game.depth })
      log(`[${slot}] reviewed ${game.url} for ${game.username} at depth ${game.depth} in ${Math.round((Date.now() - started) / 1000)}s`)
    } catch (err) {
      setStatus(game.url, 'failed', { error: err instanceof Error ? err.message : String(err) })
      log(`[${slot}] failed ${game.url}:`, err)
    }
  }
}

async function main() {
  // A game left half-done by a restart goes back in the queue.
  db.prepare(`UPDATE games SET status = 'queued' WHERE status = 'analysing'`).run()
  log(`worker started: ${CONCURRENCY} game(s) at once, ${THREADS} thread(s) each, checking every ${POLL_MINUTES} min, games from the last ${MAX_AGE_DAYS} days, keeping reviews ${KEEP_DAYS} days, skipping ${SKIP_MODES.join(', ') || 'nothing'}`)
  for (let slot = 1; slot <= CONCURRENCY; slot++) void analyse(slot)
  for (;;) {
    await poll()
    await sleep(POLL_MINUTES * 60_000)
  }
}

void main()
