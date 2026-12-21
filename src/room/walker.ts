// A visitor 30 mm tall, on foot among the pieces.

import { BOARD, PIECE, WALKER } from './layout'
import { clamp, damp } from './math'
import type { HandCue, PiecePose } from './playback'
import { PIECES } from './positions'

const SPEED = 0.105
const RUN = 0.21

export class Walker {
  x = 0.025
  z = 0
  yaw = 0
  pitch = 0.05
  /** Wanted movement: strafe and forward, each -1..1, from keys and the touch stick. */
  readonly keys = { x: 0, y: 0, run: false }
  readonly stick = { x: 0, y: 0 }
  private vx = 0
  private vz = 0
  private stride = 0
  private lift = 0

  get eye() {
    return BOARD.top + WALKER.eye + this.lift
  }

  place(x: number, z: number, yaw: number, pitch = 0.05) {
    this.x = x
    this.z = z
    this.yaw = yaw
    this.pitch = pitch
    this.vx = this.vz = 0
  }

  stop() {
    this.keys.x = this.keys.y = this.stick.x = this.stick.y = 0
  }

  look(dx: number, dy: number) {
    this.yaw -= dx
    this.pitch = clamp(this.pitch - dy, -1.2, 1.45)
  }

  /** `yaw` 0 looks along -z, as three's cameras do. */
  update(dt: number, poses: PiecePose[], cue: HandCue | null, calm: boolean) {
    const mx = clamp(this.keys.x + this.stick.x, -1, 1)
    const my = clamp(this.keys.y + this.stick.y, -1, 1)
    const length = Math.max(1, Math.hypot(mx, my))
    const speed = this.keys.run || Math.hypot(this.stick.x, this.stick.y) > 0.95 ? RUN : SPEED
    const [sin, cos] = [Math.sin(this.yaw), Math.cos(this.yaw)]
    const wx = ((mx * cos - my * sin) / length) * speed
    const wz = ((-mx * sin - my * cos) / length) * speed
    const k = damp(12, dt)
    this.vx += (wx - this.vx) * k
    this.vz += (wz - this.vz) * k

    // Short steps, so nobody can pass through a thin stem at low frame rates.
    const steps = Math.max(1, Math.ceil((Math.hypot(this.vx, this.vz) * dt) / 0.003))
    for (let i = 0; i < steps; i++) {
      this.x += (this.vx * dt) / steps
      this.z += (this.vz * dt) / steps
      this.settle(poses, cue)
    }
    const pace = Math.hypot(this.vx, this.vz)
    this.stride += pace * dt * 190
    this.lift = calm ? 0 : Math.abs(Math.sin(this.stride)) * 0.0007 * clamp(pace / SPEED)
  }

  /** Radius within which a piece keeps the visitor out right now. */
  private static reach(p: PiecePose, id: number, cue: HandCue | null) {
    const { base, height } = PIECE[PIECES[id].type]
    const above = p.y - BOARD.top
    // A piece coming down starts to push before it lands; one well overhead does not.
    if (p.scale < 0.3 || above > WALKER.eye + 0.035 || above < -0.01) return 0
    const hand = cue && cue.piece === id && cue.weight > 0.9 && height < 0.08 ? 0.006 : 0
    return base + WALKER.radius + hand
  }

  /** Slides out of any piece and stays on the board. */
  private settle(poses: PiecePose[], cue: HandCue | null) {
    const clear = () => {
      let deepest = 0
      for (let pass = 0; pass < 6; pass++) {
        deepest = 0
        poses.forEach((p, id) => {
          const r = Walker.reach(p, id, cue)
          if (!r) return
          let dx = this.x - p.x
          let dz = this.z - p.z
          let d = Math.hypot(dx, dz)
          if (d >= r) return
          if (d < 1e-5) {
            // Dead centre: step back the way the visitor is facing from.
            dx = Math.sin(this.yaw)
            dz = Math.cos(this.yaw)
            d = 1
          }
          deepest = Math.max(deepest, r - Math.hypot(this.x - p.x, this.z - p.z))
          this.x = p.x + (dx / d) * r
          this.z = p.z + (dz / d) * r
        })
        this.x = clamp(this.x, -WALKER.limit, WALKER.limit)
        this.z = clamp(this.z, -WALKER.limit, WALKER.limit)
        if (deepest < 1e-5) return true
      }
      return deepest < 2e-4
    }
    if (clear()) return
    // Wedged between pieces: take the nearest free spot instead.
    const free = nearestFree(this.x, this.z, poses, cue)
    if (free) [this.x, this.z] = free
  }

  static blocked(x: number, z: number, poses: PiecePose[], cue: HandCue | null = null) {
    return poses.some((p, id) => Math.hypot(x - p.x, z - p.z) < Walker.reach(p, id, cue) - 1e-6)
  }
}

/** The closest place on the board where a visitor fits, looked for in widening rings. */
export function nearestFree(x: number, z: number, poses: PiecePose[], cue: HandCue | null = null): [number, number] | null {
  if (!Walker.blocked(x, z, poses, cue)) return [x, z]
  for (let r = 0.002; r < 0.4; r += 0.002)
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2
      const [tx, tz] = [x + Math.cos(a) * r, z + Math.sin(a) * r]
      if (Math.max(Math.abs(tx), Math.abs(tz)) > WALKER.limit) continue
      if (!Walker.blocked(tx, tz, poses, cue)) return [tx, tz]
    }
  return null
}

/** A good place to land: near the middle, nothing in your face, the other army ahead. */
export function openingSpot(poses: PiecePose[]): [x: number, z: number, yaw: number, pitch: number] {
  let best: [number, number, number, number] = [0, 0, -Math.PI / 2, 0.1]
  let most = -Infinity
  for (let i = -4; i <= 2; i++)
    for (let j = -5; j <= 5; j++) {
      const [x, z] = [i * 0.025, j * 0.025]
      if (Walker.blocked(x, z, poses)) continue
      const [ax, az] = [0.21 - x, -z * 0.7]
      const length = Math.hypot(ax, az)
      let score = -Math.hypot(x + 0.05, z) * 6
      for (const p of poses) {
        const ahead = ((p.x - x) * ax + (p.z - z) * az) / length
        const aside = Math.abs((p.x - x) * az - (p.z - z) * ax) / length
        if (ahead <= 0 || aside > 0.012 + ahead * 0.75) continue
        if (ahead < 0.075) score -= (0.09 - ahead) * 30 * (aside < 0.012 + ahead * 0.3 ? 2 : 0.6)
        else if (ahead < 0.2) score += 0.25
      }
      if (score > most) {
        most = score
        best = [x, z, Math.atan2(-ax, -az), 0.17]
      }
    }
  return best
}
