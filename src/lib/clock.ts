// Reads the chess clock from a chess.com PGN. Each move carries a `{[%clk 0:02:58.7]}` comment
// with the mover's remaining time; the TimeControl header gives the start time and increment.

export type Clocks = {
  base: number
  increment: number
  /** Seconds left on the mover's clock after each ply. */
  after: number[]
  /** Seconds the mover spent on each ply. */
  spent: number[]
}

export function parseClocks(pgn: string, plies: number): Clocks | null {
  // Daily games use "1/86400" and have no move clock, so they don't match.
  const tc = /\[TimeControl "(\d+)(?:\+(\d+))?"\]/.exec(pgn)
  if (!tc) return null
  const after = [...pgn.matchAll(/\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]/g)].map(
    (m) => Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]),
  )
  if (after.length !== plies) return null
  const base = Number(tc[1])
  const increment = Number(tc[2] ?? 0)
  const spent = after.map((left, i) => Math.max(0, (i >= 2 ? after[i - 2] : base) + increment - left))
  return { base, increment, after, spent }
}

/** The clock of `color` ('w' or 'b') once ply `ply` has been played (-1 = start). */
export function clockAt(clocks: Clocks, color: 'w' | 'b', ply: number) {
  for (let i = ply; i >= 0; i--) if ((i % 2 === 0 ? 'w' : 'b') === color) return clocks.after[i]
  return clocks.base
}

/** Total seconds `color` used over the game. */
export function timeUsed(clocks: Clocks, color: 'w' | 'b') {
  return clocks.spent.filter((_, i) => (i % 2 === 0 ? 'w' : 'b') === color).reduce((a, b) => a + b, 0)
}

/** 2:41 for clocks and totals; 12.3s for short move times. */
export function formatClock(seconds: number, short = false) {
  if (short && seconds < 60) return `${seconds.toFixed(1)}s`
  const s = Math.round(seconds)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rest = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`
}

export function formatTimeControl(clocks: Clocks) {
  const minutes = clocks.base >= 60 ? `${clocks.base / 60}` : `${clocks.base}s`
  return clocks.increment ? `${minutes}+${clocks.increment}` : `${minutes} min`
}
