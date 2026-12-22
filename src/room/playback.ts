// Moves the pieces. The state is always one exact ply; between plies a move is either acted out (a hand
// carries each piece in turn) or the pieces glide straight to where the new ply says they stand.

import { Vector3 } from 'three'
import { PIECE, spareCentre, squareCentre, trayCentre } from './layout'
import { clamp, lerp, smooth, smoother } from './math'
import { PIECES, type Carry, type Line, type PieceId, type Placement } from './positions'

export type PiecePose = { x: number; y: number; z: number; yaw: number; tilt: number; scale: number }

/** What the moving player's right hand is doing this instant. */
export type HandCue = {
  side: 'w' | 'b'
  /** Where the fingertips meet. */
  point: Vector3
  /** 0 = resting pose, 1 = fully following `point`. */
  weight: number
  /** 0 = open, 1 = closed around `piece`. */
  closed: number
  piece: PieceId
  held: boolean
  /** Where the piece stood and where it goes: the same objects for as long as one piece is moved. */
  from: PiecePose
  to: PiecePose
}

type Trip = { carry: Carry; from: PiecePose; to: PiecePose; start: number; approach: number; travel: number; lift: number; away: PieceId | null }
type Action =
  | { kind: 'hand'; side: 'w' | 'b'; trips: Trip[]; length: number; time: number; rate: number; done: Placement[] }
  | { kind: 'glide'; from: PiecePose[]; to: PiecePose[]; time: number; length: number }

const DESCEND = 0.24
const GRIP = 0.1
const RELEASE = 0.16
const HOVER = 0.062

/** Where and how a piece stands. Each has its own slight turn, as if set down by hand. */
export function standing(piece: PieceId, placement: Placement): PiecePose {
  const { color, type } = PIECES[piece]
  const facing = color === 'w' ? 0 : Math.PI
  const yaw = facing + (type === 'k' ? 0 : Math.sin(piece * 12.9) * 0.09)
  if (placement.at === 'away') return { x: 0, y: -0.2, z: 0, yaw, tilt: 0, scale: 0 }
  const [x, y, z] =
    placement.at === 'board'
      ? squareCentre(placement.square)
      : placement.at === 'tray'
        ? trayCentre(placement.taker, placement.slot)
        : spareCentre(color)
  return { x, y, z, yaw, tilt: 0, scale: 1 }
}

const mixPose = (a: PiecePose, b: PiecePose, t: number, hop: number): PiecePose => ({
  x: lerp(a.x, b.x, t),
  y: lerp(a.y, b.y, t) + Math.sin(Math.PI * t) * hop,
  z: lerp(a.z, b.z, t),
  yaw: lerp(a.yaw, b.yaw, t),
  tilt: 0,
  scale: lerp(a.scale, b.scale, t),
})

export class Playback {
  poses: PiecePose[]
  hand: HandCue | null = null
  private action: Action | null = null
  private placements: Placement[]

  constructor(start: Placement[]) {
    this.placements = start
    this.poses = start.map((p, i) => standing(i, p))
  }

  get busy() {
    return this.action !== null
  }

  /** Whether the pieces themselves have arrived, even if the hand is still on its way back. */
  get settled() {
    const a = this.action
    if (!a) return true
    if (a.kind === 'glide') return false
    const last = a.trips[a.trips.length - 1]
    return a.time >= last.start + last.approach + DESCEND + GRIP + last.travel + RELEASE
  }

  /** Where the pieces stand once everything in progress has finished. */
  get target() {
    return this.placements
  }

  /** Puts every piece where `placements` says, at once. */
  snap(placements: Placement[] = this.placements) {
    this.placements = placements
    this.action = null
    this.hand = null
    this.poses = placements.map((p, i) => standing(i, p))
  }

  /** Slides pieces straight to their new places. */
  glide(placements: Placement[], length = 0.5) {
    const from = this.poses.map((p) => ({ ...p }))
    const to = placements.map((p, i) => standing(i, p))
    // Pieces that appear or vanish grow or shrink where they are, instead of flying in from nowhere.
    to.forEach((t, i) => {
      if (placements[i].at === 'away') Object.assign(t, { ...from[i], scale: 0 })
      else if (from[i].scale === 0) Object.assign(from[i], { ...t, scale: 0 })
    })
    this.placements = placements
    this.hand = null
    this.action = { kind: 'glide', from, to, time: 0, length }
  }

  /** Acts out one move of a line by hand. */
  act(line: Line, ply: number, rate = 1) {
    const step = line.steps[ply - 1]
    this.carryAll(step.carries, step.color, line.placements[ply], rate)
  }

  carryAll(carries: Carry[], side: 'w' | 'b', done: Placement[], rate: number, brisk = 1) {
    this.snap()
    const now = this.poses.map((p) => ({ ...p }))
    const trips: Trip[] = []
    let time = 0
    for (const carry of carries) {
      const from = { ...now[carry.piece] }
      if (from.scale === 0) Object.assign(from, standing(carry.piece, { at: 'spare' }))
      const to = standing(carry.piece, carry.to)
      const distance = Math.hypot(to.x - from.x, to.z - from.z)
      const approach = (trips.length ? 0.5 : 0.8) * brisk
      const travel = (0.42 + distance * 1.3) * brisk
      // A pawn that promotes shrinks away as its replacement comes down.
      const away = PIECES.findIndex((_, i) => i !== carry.piece && done[i].at === 'away' && now[i].scale > 0 && sameSpot(now[i], to))
      trips.push({ carry, from, to, start: time, approach, travel, lift: clearance(now, carry.piece, from, to), away: away < 0 ? null : away })
      time += approach + DESCEND + GRIP + travel + RELEASE
      now[carry.piece] = to
    }
    this.placements = done
    this.action = { kind: 'hand', side, trips, length: time + 0.7 * brisk, time: 0, rate, done }
  }

  update(dt: number) {
    const a = this.action
    if (!a) return
    if (a.kind === 'glide') {
      a.time += dt
      const t = smoother(a.time / a.length)
      this.poses = a.to.map((to, i) => {
        const from = a.from[i]
        const distance = Math.hypot(to.x - from.x, to.z - from.z)
        return distance < 1e-5 && from.scale === to.scale ? to : mixPose(from, to, t, Math.min(0.05, distance * 0.35))
      })
      if (a.time >= a.length) this.snap()
      return
    }
    a.time += dt * a.rate
    if (a.time >= a.length) {
      this.snap(a.done)
      return
    }
    let previous: Trip | null = null
    for (const trip of a.trips) {
      const local = a.time - trip.start
      const last = trip === a.trips[a.trips.length - 1]
      const total = trip.approach + DESCEND + GRIP + trip.travel + RELEASE
      if (local >= total && !last) {
        this.poses[trip.carry.piece] = trip.to
        previous = trip
        continue
      }
      this.pose(a.side, trip, previous, local)
      break
    }
  }

  private pose(side: 'w' | 'b', trip: Trip, previous: Trip | null, local: number) {
    const { from, to, carry } = trip
    const grip = PIECE[PIECES[carry.piece].type].grip
    const above = (p: PiecePose, extra: number) => new Vector3(p.x, p.y + grip + extra, p.z)
    const t1 = trip.approach
    const t2 = t1 + DESCEND
    const t3 = t2 + GRIP
    const t4 = t3 + trip.travel
    const t5 = t4 + RELEASE
    const cue: HandCue = { side, point: above(from, HOVER), weight: 1, closed: 0, piece: carry.piece, held: false, from, to }
    let pose = from
    if (local < t1) {
      const t = smooth(local / t1)
      if (previous) {
        const start = above(previous.to, HOVER * 0.5)
        cue.point.lerpVectors(start, above(from, HOVER), t)
        cue.point.y += Math.sin(Math.PI * t) * 0.04
      } else cue.weight = t
    } else if (local < t2) {
      cue.point = above(from, HOVER * (1 - smooth((local - t1) / DESCEND)))
    } else if (local < t3) {
      cue.point = above(from, 0)
      cue.closed = smooth((local - t2) / GRIP)
    } else if (local < t4) {
      const t = clamp((local - t3) / trip.travel)
      // Up, across, down: the piece clears whatever stands in its way.
      const flat = smoother((t - 0.1) / 0.8)
      const up = smooth(t / 0.34) * smooth((1 - t) / 0.34)
      pose = {
        ...to,
        x: lerp(from.x, to.x, flat),
        y: lerp(from.y, to.y, flat) + up * trip.lift,
        z: lerp(from.z, to.z, flat),
        yaw: lerp(from.yaw, to.yaw, flat),
        tilt: up * 0.1,
      }
      cue.point = above(pose, 0)
      cue.closed = 1
      cue.held = true
    } else if (local < t5) {
      const t = smooth((local - t4) / RELEASE)
      pose = to
      cue.closed = 1 - t
      cue.point = above(to, HOVER * 0.5 * t)
    } else {
      pose = to
      const t = smooth((local - t5) / 0.7)
      cue.point = above(to, HOVER * (0.5 + t))
      cue.weight = 1 - t
    }
    this.poses[carry.piece] = pose
    if (trip.away !== null) {
      const old = this.poses[trip.away]
      this.poses[trip.away] = { ...old, scale: 1 - smooth((local - t3 - trip.travel * 0.55) / (trip.travel * 0.35)) }
    }
    this.hand = cue
  }
}

const sameSpot = (a: PiecePose, b: PiecePose) => Math.hypot(a.x - b.x, a.z - b.z) < 0.004

/** How high a piece must be lifted to pass over everything between two places. */
function clearance(poses: PiecePose[], moving: PieceId, from: PiecePose, to: PiecePose) {
  let lift = 0.028
  const length = Math.hypot(to.x - from.x, to.z - from.z) || 1
  poses.forEach((p, i) => {
    if (i === moving || p.scale === 0) return
    const along = clamp(((p.x - from.x) * (to.x - from.x) + (p.z - from.z) * (to.z - from.z)) / length ** 2)
    const gap = Math.hypot(from.x + (to.x - from.x) * along - p.x, from.z + (to.z - from.z) * along - p.z)
    if (gap < 0.031 && along > 0.02 && along < 0.98) lift = Math.max(lift, PIECE[PIECES[i].type].height + 0.012 + (p.y - Math.max(from.y, to.y)))
  })
  return lift
}
