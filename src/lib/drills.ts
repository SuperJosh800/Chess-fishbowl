// Turns mistakes from reviewed games into practice positions, scheduled like flashcards:
// each correct answer pushes the next showing further out, a wrong one brings it back soon.

import type { GameReview, Label } from './review.ts'

export type Drill = {
  id: string
  fen: string
  /** The move actually played in the game, which the player should improve on. */
  playedSan: string
  label: Label
  bestUci: string
  bestSan: string
  /** Win chance for the side to move after the best move, used to accept equally good moves. */
  bestWin: number
  gameUrl: string
  opponent: string
  /** Index into INTERVAL_DAYS: how many times in a row it has been solved. */
  streak: number
  due: number
}

const KEY = 'fishbowl.drills'
const INTERVAL_DAYS = [1, 3, 7, 14, 30]
const DAY = 24 * 60 * 60 * 1000
const RETRY_AFTER = 10 * 60 * 1000

export function loadDrills(): Drill[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Drill[]
  } catch {
    return []
  }
}

function save(drills: Drill[]) {
  localStorage.setItem(KEY, JSON.stringify(drills))
}

// Inaccuracies are usually too subtle to drill; only keep clear errors.
const DRILL_LABELS: Label[] = ['mistake', 'miss', 'blunder']

/** Adds the player's own mistakes from a review. Returns how many were new. */
export function addDrillsFromReview(review: GameReview, userColor: 'white' | 'black', gameUrl: string) {
  const drills = loadDrills()
  const known = new Set(drills.map((d) => d.id))
  const color = userColor === 'white' ? 'w' : 'b'
  const opponent = review.headers[userColor === 'white' ? 'Black' : 'White'] ?? 'opponent'
  let added = 0
  for (const m of review.moves) {
    if (m.color !== color || !DRILL_LABELS.includes(m.label)) continue
    const id = `${m.fenBefore}|${m.uci}`
    if (known.has(id)) continue
    drills.push({
      id,
      fen: m.fenBefore,
      playedSan: m.san,
      label: m.label,
      bestUci: m.bestUci,
      bestSan: m.bestSan,
      bestWin: m.winBefore,
      gameUrl,
      opponent,
      streak: 0,
      due: Date.now(),
    })
    known.add(id)
    added++
  }
  save(drills)
  return added
}

export function dueDrills(now = Date.now()) {
  return loadDrills()
    .filter((d) => d.due <= now)
    .sort((a, b) => a.due - b.due)
}

export function recordAnswer(id: string, correct: boolean) {
  const drills = loadDrills()
  const drill = drills.find((d) => d.id === id)
  if (!drill) return
  if (correct) {
    drill.due = Date.now() + INTERVAL_DAYS[Math.min(drill.streak, INTERVAL_DAYS.length - 1)] * DAY
    drill.streak++
  } else {
    drill.streak = 0
    drill.due = Date.now() + RETRY_AFTER
  }
  save(drills)
}

export function nextDueTime() {
  const later = loadDrills().map((d) => d.due).filter((t) => t > Date.now())
  return later.length ? Math.min(...later) : null
}
