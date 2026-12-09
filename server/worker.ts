// Background analysis: checks approved players' chess.com games and reviews new ones with native
// Stockfish, at the depth the admin set for each person. CPU use is capped by Threads here and by `cpus` in deploy/compose.yml.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { Engine, type Transport } from '../src/lib/engine.ts'
import { fetchRecentGames } from '../src/lib/chesscom.ts'
import { reviewGame } from '../src/lib/review.ts'
import { db, nextQueued, queueGame, setStatus, watchedUsernames } from './db.ts'

const THREADS = Number(process.env.THREADS ?? 1)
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
  for (const username of watchedUsernames()) {
    try {
      const games = await fetchRecentGames(username, RECENT_GAMES)
      for (const game of games) queueGame(username, game)
    } catch (err) {
      log(`could not fetch games for ${username}:`, err instanceof Error ? err.message : err)
    }
  }
}

async function main() {
  // A game left half-done by a restart goes back in the queue.
  db.prepare(`UPDATE games SET status = 'queued' WHERE status = 'analysing'`).run()
  const engine = new Engine(stockfishTransport(), [
    `setoption name Threads value ${THREADS}`,
    `setoption name Hash value ${HASH_MB}`,
  ])
  log(`worker started: ${THREADS} thread(s), checking every ${POLL_MINUTES} min`)

  let lastPoll = 0
  for (;;) {
    if (Date.now() - lastPoll >= POLL_MINUTES * 60_000) {
      await poll()
      lastPoll = Date.now()
    }
    const game = nextQueued()
    if (!game) {
      await sleep(30_000)
      continue
    }
    const { pgn } = JSON.parse(game.summary) as { pgn: string }
    const started = Date.now()
    setStatus(game.url, 'analysing')
    try {
      const review = await reviewGame(pgn, engine, () => {}, game.depth)
      setStatus(game.url, 'done', { review: JSON.stringify(review), durationMs: Date.now() - started, depth: game.depth })
      log(`reviewed ${game.url} for ${game.username} at depth ${game.depth} in ${Math.round((Date.now() - started) / 1000)}s`)
    } catch (err) {
      setStatus(game.url, 'failed', { error: err instanceof Error ? err.message : String(err) })
      log(`failed ${game.url}:`, err)
    }
  }
}

void main()
