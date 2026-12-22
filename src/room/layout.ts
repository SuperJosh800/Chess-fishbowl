// Every measurement of the scene, in metres. The plan is docs/3d-room-plan.md.
// +x is right as the spectators see it, +y up, -z towards the back wall, +z towards the glass.
// White (Ding) sits at -x facing +x. The a-file is nearest the back wall, the h-file nearest the glass.

export const SQUARE = 0.05
export const BOARD = { size: 0.5, play: 0.4, top: 0.77, thickness: 0.02 }
/** `width` is across the board, player to player; `depth` runs along the glass. */
export const TABLE = { width: 0.86, depth: 1.2, top: 0.75, thickness: 0.038 }

export const ROOM = { halfWidth: 3.66, back: -3.3, glass: 2.2, height: 2.9, paneHeight: 2.74 }
export const HALL = { halfWidth: 9, end: 21, floor: -0.3, height: 5 }

/** Hip joint of a seated player: distance from the board centre, and height. */
export const SEAT = { hip: 0.665, hipHeight: 0.565, chair: 0.66, height: 0.48 }

export const CLOCK = { x: 0, z: -0.47 }

/** Piece sizes in metres: height, base radius, and where fingers take hold (height and radius there). */
export const PIECE = {
  k: { height: 0.095, base: 0.019, grip: 0.069, neck: 0.0085 },
  q: { height: 0.088, base: 0.0182, grip: 0.066, neck: 0.008 },
  b: { height: 0.076, base: 0.0165, grip: 0.057, neck: 0.0088 },
  n: { height: 0.072, base: 0.0165, grip: 0.053, neck: 0.0078 },
  r: { height: 0.06, base: 0.0165, grip: 0.05, neck: 0.0122 },
  p: { height: 0.05, base: 0.0148, grip: 0.041, neck: 0.0086 },
} as const

/** Eye height of a visitor standing on the board. */
export const WALKER = { eye: 0.03, radius: 0.0055, limit: BOARD.size / 2 - 0.006 }

export type Vec3 = [number, number, number]

const FILES = 'abcdefgh'

/** Centre of a square on the board's surface. */
export function squareCentre(square: string): Vec3 {
  return [(Number(square[1]) - 4.5) * SQUARE, BOARD.top, (FILES.indexOf(square[0]) - 3.5) * SQUARE]
}

/** The square under a point, or null when it is off the 64 squares. */
export function squareAt(x: number, z: number): string | null {
  const rank = Math.floor(x / SQUARE + 4) + 1
  const file = Math.floor(z / SQUARE + 4)
  return rank >= 1 && rank <= 8 && file >= 0 && file <= 7 ? `${FILES[file]}${rank}` : null
}

/** Where captured pieces stand: two rows at the right hand of the player who took them. */
export function trayCentre(taker: 'w' | 'b', slot: number): Vec3 {
  const side = taker === 'w' ? 1 : -1
  const x = -0.154 + (slot % 8) * 0.044
  const z = 0.303 + Math.floor(slot / 8) * 0.045
  return [side * x, TABLE.top, side * z]
}

/** Each side's spare queen waits at the near end of that row. */
export function spareCentre(color: 'w' | 'b'): Vec3 {
  const side = color === 'w' ? -1 : 1
  return [side * 0.215, TABLE.top, -side * 0.303]
}
