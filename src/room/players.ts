// The two players as actors: what each one does with body, face and hands at any point of the game.
// Everything here is a reconstruction; see "About this room" for what was reported.

import { Group, Object3D, Quaternion, Vector3 } from 'three'
import type { Assets } from './assets'
import { Figure, handTurn, mixHands, type HandName, type HandShape, type Side, type Stance, type TouchName } from './figure'
import type { MoodName } from './game'
import { BOARD, PIECE, SEAT, squareCentre, TABLE } from './layout'
import { clamp, damp, lerp, smooth, smoother } from './math'
import { DING, GUKESH } from './people'
import type { HandCue, PiecePose } from './playback'
import { PIECES } from './positions'
import { MIRRORED } from './reflection'
import { GLASS_AT } from './table'

type V3 = [number, number, number]

/** An arm at rest: wrist position, where the fingers point and the palm faces, all in one frame. */
type ArmPose = {
  /** 'seat': metres from the hips. 'head': metres from the top of the neck, moving with the head. */
  frame: 'seat' | 'head' | 'shake' | 'square'
  /** For 'square': the fingertips wait just above this square. */
  square?: string
  /** A solved touch gives the place, the turn and the fingers at once. */
  touch?: TouchName
  wrist?: V3
  fingers?: V3
  palm?: V3
  hand?: HandName | 'open'
  pole?: V3
  /** Keep the elbow at least this far above the table top. */
  elbow?: number
}

type Attitude = Partial<Omit<Stance, 'breath'>> & {
  L: ArmPose
  R: ArmPose
  look: 'board' | 'opponent' | 'down' | 'up' | 'hand'
  stand?: boolean
  holdsGlass?: boolean
}

const TOP = TABLE.top - SEAT.hipHeight
/** The chairs stand a little back, so that a jacket fits before the backrest. */
const RECLINE = 0.024
const over = (v?: V3): V3 | undefined => v && [-v[0], v[1], v[2]]
/** Mirrors a left-arm pose onto the right. */
const flip = (a: ArmPose): ArmPose => ({ ...a, wrist: over(a.wrist), fingers: over(a.fingers), palm: over(a.palm), pole: over(a.pole) })

// Forearms lie on the edge of the table, elbows a little out.
const ELBOW = 0.066
const FLAT: ArmPose = { frame: 'seat', wrist: [0.2, TOP + 0.0405, 0.284], fingers: [-0.92, -0.1, 0.36], palm: [0, -1, 0], hand: 'rest', pole: [0.9, -0.5, -0.5], elbow: ELBOW }
const FLAT_R = flip({ ...FLAT, wrist: [0.186, TOP + 0.0405, 0.29], fingers: [-0.95, -0.1, 0.3], hand: 'flat' })
// Folded hands, the right one on top because it is the one that will move.
const UNDER_L: ArmPose = { frame: 'seat', touch: 'under', pole: [0.9, -0.5, -0.5], elbow: ELBOW }
const OVER_R = flip({ frame: 'seat', touch: 'over', pole: [0.9, -0.5, -0.5], elbow: ELBOW })
/** The left hand spread wide, out of the way of a body that leans far over the table. */
const BRACE: ArmPose = { frame: 'seat', wrist: [0.33, TOP + 0.0405, 0.285], fingers: [-0.85, -0.1, 0.42], palm: [0, -1, 0], hand: 'rest', pole: [1, 0.1, -0.5], elbow: ELBOW }
const LAP: ArmPose = { frame: 'seat', wrist: [0.14, 0.115, 0.235], fingers: [-0.1, -0.1, 0.99], palm: [0, -1, -0.12], hand: 'rest', pole: [0.55, -0.4, -0.9] }
// On the way there: back off the table with the fingers turned in, then down between its edge and the body.
const OFF: ArmPose = { frame: 'seat', wrist: [0.28, TOP + 0.1, 0.145], fingers: [0.05, -0.85, 0.45], palm: [0, -0.4, -0.9], hand: 'rest', pole: [0.45, -0.3, -1], elbow: 0.02 }
const BACK: ArmPose = { frame: 'seat', wrist: [0.275, TOP + 0.09, 0.225], fingers: [0.02, -0.5, 0.83], palm: [0, -0.9, -0.5], hand: 'rest', pole: [0.45, -0.3, -1], elbow: 0.02 }
const DOWN: ArmPose = { frame: 'seat', wrist: [0.25, TOP + 0.02, 0.145], fingers: [-0.05, -0.76, 0.62], palm: [0, -0.6, -0.75], hand: 'rest', pole: [0.45, -0.3, -1] }
const CHIN_L: ArmPose = { frame: 'head', touch: 'think', pole: [0.55, -1, 0.35], elbow: ELBOW }
const PROP_L: ArmPose = { frame: 'head', touch: 'prop', pole: [0.7, -1, 0.3], elbow: ELBOW }
const BROW_L: ArmPose = { frame: 'head', touch: 'brow', pole: [0.7, -1, 0.4], elbow: ELBOW }
const FACE_L: ArmPose = { frame: 'head', touch: 'cover', pole: [0.6, -1, 0.4], elbow: ELBOW }
const RAISED: ArmPose = { frame: 'seat', wrist: [0.36, 0.9, 0.1], fingers: [0.16, 0.97, 0.06], palm: [-0.15, 0, 1], hand: 'wave', pole: [1, -0.15, -0.3] }
/** A hand that has just let go of a rook on f2. */
const LETTING_GO: ArmPose = { frame: 'square', square: 'f2', wrist: [0, 0.088, 0], hand: 'open', pole: [-1, 0.2, -0.35] }
const SHAKE_R: ArmPose = { frame: 'shake', touch: 'shake', pole: [-0.7, -1, -0.2] }
/** Where the hand takes the glass from the table: see `glassPose`. */
const GRASP = new Vector3(0, -0.047, 0.078)
const SIP_L: ArmPose = { frame: 'head', wrist: [0.085, -0.155, 0.135], fingers: [-0.6, 0.08, 0.8], palm: [-0.8, 0, -0.6], hand: 'hold', pole: [0.8, -1, 0.1] }

const flat = { L: FLAT, R: FLAT_R }
const folded = { L: UNDER_L, R: OVER_R }

const IDLE: Record<'w' | 'b', Attitude[]> = {
  w: [
    { ...folded, look: 'board', lean: 0.18 },
    { L: CHIN_L, R: FLAT_R, look: 'board', lean: 0.4, tilt: 0.06 },
    { ...flat, look: 'board', lean: 0.14 },
    { L: PROP_L, R: FLAT_R, look: 'board', lean: 0.42 },
    // Leaning back for a long think.
    { L: LAP, R: flip(LAP), look: 'board', lean: -0.08 },
  ],
  b: [
    { ...folded, look: 'board', lean: 0.16 },
    { ...flat, look: 'board', lean: 0.2 },
    { L: LAP, R: flip(LAP), look: 'board', lean: -0.06 },
    { L: PROP_L, R: FLAT_R, look: 'board', lean: 0.42 },
    { L: CHIN_L, R: FLAT_R, look: 'board', lean: 0.38, tilt: 0.05 },
  ],
}

const MOODS: Record<MoodName, { w: Attitude; b: Attitude }> = {
  still: { w: { ...flat, look: 'board', lean: 0.12 }, b: { ...folded, look: 'board', lean: 0.12 } },
  think: { w: IDLE.w[1], b: IDLE.b[0] },
  surprise: { w: { L: CHIN_L, R: FLAT_R, look: 'board', lean: 0.4, tilt: 0.08, wide: 0.35 }, b: { ...folded, look: 'board', lean: 0.16 } },
  eyesClosed: { w: { ...flat, look: 'board', lean: 0.18 }, b: { ...folded, look: 'board', lean: 0.02, lids: 0, follow: 0.45, nod: 0.04, focus: 0 } },
  strike: { w: { ...flat, look: 'board', lean: 0.2, wide: 0.3 }, b: { ...flat, look: 'board', lean: 0.3, lids: 1.05, focus: 0.7 } },
  offer: { w: { ...flat, look: 'board', lean: 0.26 }, b: { L: PROP_L, R: FLAT_R, look: 'board', lean: 0.42 } },
  weary: { w: { L: CHIN_L, R: FLAT_R, look: 'board', lean: 0.43, tilt: 0.1, lids: 0.75, sorrow: 0.35 }, b: { L: BROW_L, R: FLAT_R, look: 'board', lean: 0.46, lids: 0.8 } },
  blunder: { w: { L: FLAT, R: LETTING_GO, look: 'board', lean: 0.3 }, b: { ...folded, look: 'board', lean: 0.22 } },
  realise: {
    w: { ...flat, look: 'down', lean: 0.26, nod: 0.08, lids: 0.7, sorrow: 0.9, focus: 0 },
    b: { L: SIP_L, R: FLAT_R, look: 'board', lean: 0.06, lids: 1.25, wide: 0.8, smile: 0.2, focus: 0, holdsGlass: true },
  },
  noEscape: {
    w: { L: BROW_L, R: FLAT_R, look: 'down', lean: 0.46, nod: 0.1, lids: 0.45, sorrow: 0.9, focus: 0 },
    b: { ...flat, look: 'board', lean: 0.3, lids: 1.1, wide: 0.4 },
  },
  handshake: {
    w: { L: FLAT, R: SHAKE_R, look: 'opponent', lean: 0.36, sorrow: 0.5, focus: 0 },
    b: { L: FLAT, R: SHAKE_R, look: 'opponent', lean: 0.36, smile: 0.15, sorrow: 0.3, focus: 0 },
  },
  grief: {
    w: { ...folded, look: 'down', lean: 0.16, nod: 0.02, lids: 0.65, sorrow: 0.7, focus: 0 },
    b: { L: FACE_L, R: flip(FACE_L), look: 'down', lean: 0.52, nod: 0.1, lids: 0, sorrow: 1, focus: 0 },
  },
  reset: {
    w: { ...flat, look: 'board', lean: 0.12, lids: 0.8, sorrow: 0.4, focus: 0 },
    b: { ...flat, look: 'board', lean: 0.22, lids: 0.85, sorrow: 0.5, smile: 0.25, focus: 0 },
  },
  raised: {
    w: { ...folded, look: 'board', lean: 0.1, lids: 0.75, sorrow: 0.35, focus: 0 },
    b: { L: RAISED, R: flip(RAISED), look: 'up', lean: -0.04, lids: 1, smile: 1, wide: 0.4, focus: 0, stand: true },
  },
}

/** Values that ease from one attitude to the next. */
type Blend = { stance: Stance; stand: number; glass: number; arms: Record<Side, Held> }

/** An arm at some instant, in the figure's own space. */
type Held = { at: Vector3; turn: Quaternion; shape: HandShape; pole: Vector3; floor: number; frame: ArmPose['frame']; /** The upper of two folded hands. */ over?: boolean }

/** Below the table top, on the body's side of its edge. */
const under = (h: Held) => h.at.y < TOP + 0.01 && h.at.z < 0.24

const mix = (a: Held, b: Held, t: number): Held => ({
  at: a.at.clone().lerp(b.at, t),
  turn: a.turn.clone().slerp(b.turn, t),
  shape: mixHands(a.shape, b.shape, t),
  pole: a.pole.clone().lerp(b.pole, t),
  floor: lerp(a.floor, b.floor, t),
  frame: t < 0.5 ? a.frame : b.frame,
  over: t < 0.5 ? a.over : b.over,
})

/** Follows a string of poses, each due at its own time, on a smooth path. */
function along(stops: [number, Held][], t: number): Held {
  let i = 0
  while (i < stops.length - 2 && t > stops[i + 1][0]) i++
  const [[t0, a], [t1, b]] = [stops[i], stops[i + 1]]
  const u = clamp((t - t0) / (t1 - t0))
  const out = mix(a, b, u)
  // Slopes from the neighbours keep the hand moving through each stop, without swinging past it.
  const slope = (j: number) => {
    const out = new Vector3()
    if (j === 0 || j === stops.length - 1) return out
    const [p, o, q] = [stops[j - 1], stops[j], stops[j + 1]]
    for (const k of ['x', 'y', 'z'] as const) {
      const [a, b] = [(o[1].at[k] - p[1].at[k]) / (o[0] - p[0]), (q[1].at[k] - o[1].at[k]) / (q[0] - o[0])]
      if (a * b > 0) out[k] = ((2 * a * b) / (a + b)) * (t1 - t0)
    }
    return out
  }
  const [u2, u3] = [u * u, u * u * u]
  out.at
    .copy(a.at).multiplyScalar(2 * u3 - 3 * u2 + 1)
    .addScaledVector(b.at, 3 * u2 - 2 * u3)
    .addScaledVector(slope(i), u3 - 2 * u2 + u)
    .addScaledVector(slope(i + 1), u3 - u2)
  return out
}

const neutral: Stance = { lean: 0.2, twist: 0, roll: 0, forward: 0, rise: 0, nod: 0, tilt: 0, follow: 1, lids: 1, smile: 0, wide: 0, sorrow: 0, focus: 0.35, breath: 0 }
const stanceOf = (a: Attitude): Stance => {
  const out = { ...neutral }
  for (const key of Object.keys(neutral) as (keyof Stance)[]) if (key !== 'breath' && a[key] !== undefined) out[key] = a[key] as number
  return out
}

/** A knight is not round. The fingers fit it when they come from these sides, radians from where it faces. */
const KNIGHT = [1.41, 2.72, -1.73, -0.44]
/** Turns of the wrist about a held piece, radians. */
const TURNS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1].flatMap((a) => [a, -a])

class Actor {
  readonly figure: Figure
  readonly seat = new Group()
  private readonly side: 'w' | 'b'
  private readonly forward: number
  private attitude: Attitude
  private from: Blend | null = null
  private now: Blend | null = null
  private progress = 1
  private readonly pace = 1.15
  private blink = 2
  private readonly gaze = new Vector3(0, BOARD.top, 0)
  /** The heading of the reaching hand, the one it should have, and the move that is for. */
  private swing = 0
  private course = 0
  private move: PiecePose | null = null
  private lastPoint = new Vector3(0, BOARD.top, 0)
  /** Worst gap between a wrist and where it was asked to be, for checks. */
  miss = 0

  constructor(side: 'w' | 'b', assets: Assets, chair: Object3D) {
    this.side = side
    this.forward = side === 'w' ? 1 : -1
    this.figure = new Figure(assets, side === 'w' ? DING : GUKESH, [
      { level: 0, layer: 2, shadow: false },
      { level: 2, layer: 1, shadow: true },
    ])
    // The light stand-in is also what the polished board reflects.
    this.figure.root.traverse((o) => {
      if (o.layers.isEnabled(1)) o.layers.enable(MIRRORED)
    })
    const turn = (this.forward * Math.PI) / 2
    this.figure.root.position.set(-this.forward * SEAT.hip, SEAT.hipHeight, 0)
    this.figure.root.rotation.y = turn
    this.seat.add(chair)
    this.seat.rotation.y = turn
    this.attitude = MOODS.still[side]
  }

  /** Chooses what to do next; the change eases in over about a second. */
  take(attitude: Attitude) {
    if (attitude === this.attitude) return
    this.attitude = attitude
    this.from = this.now
    this.progress = 0
  }

  settle() {
    this.progress = 1
    this.from = null
    this.gaze.copy(this.lookTarget(null))
  }

  update(time: number, dt: number, cue: HandCue | null, calm: boolean, poses: PiecePose[]) {
    this.progress = Math.min(1, this.progress + dt * this.pace)
    const ease = smoother(this.progress)
    const { figure, attitude, side, forward } = this
    const mine = cue && cue.side === side ? cue : null

    // Overall stance, eased, with breath and a blink now and then.
    const wanted = stanceOf(attitude)
    const stance = { ...wanted }
    const old = this.from?.stance
    if (old) for (const key of Object.keys(stance) as (keyof Stance)[]) stance[key] = lerp(old[key], wanted[key], ease)
    const stand = lerp(this.from?.stand ?? (attitude.stand ? 1 : 0), attitude.stand ? 1 : 0, ease)
    const kept = { ...stance }
    const phase = time * (side === 'w' ? 1.35 : 1.18) + (side === 'w' ? 0 : 1.4)
    stance.breath = calm ? 0 : Math.sin(phase)
    if (!calm) {
      stance.roll += Math.sin(time * 0.37 + forward) * 0.012
      stance.nod += Math.sin(time * 0.53 + forward * 2) * 0.012
      this.blink -= dt
      if (this.blink < 0.16 && stance.lids > 0.5) stance.lids *= Math.abs(this.blink - 0.08) / 0.08
      if (this.blink < 0) this.blink = 2.4 + ((time * 7.3) % 3.2)
    }

    // Standing: up out of the chair, which rolls back.
    const root = figure.root
    root.position.set(-forward * lerp(SEAT.hip, SEAT.hip + 0.005, stand), lerp(SEAT.hipHeight, 0.925, stand), 0)
    this.seat.position.set(-forward * (SEAT.chair + RECLINE + stand * 0.42), 0, 0)
    root.updateMatrixWorld(true)

    // Stretch towards a piece. Hands in the lap come up over the edge of the table first.
    const late = !mine ? 0 : attitude.R.frame === 'seat' && under(this.place(attitude.R, 'R')) ? smooth((mine.weight - 0.3) / 0.7) : mine.weight
    let stretch = 0
    let wholly = 0
    let reach: Held | null = null
    if (mine) {
      const grip = figure.grips[PIECES[mine.piece].type]
      if (this.move !== mine.from) this.course = this.heading(mine, poses)
      this.move = mine.from
      this.swing = mine.weight < 0.35 || !dt ? this.course : lerp(this.swing, this.course, damp(9, dt))
      const turn = this.handAt(this.swing)
      // A carried piece leans a little; the hand leans with it.
      const { x, y, z, yaw, tilt } = poses[mine.piece]
      const point = mine.point.clone()
      if (mine.held) {
        const lean = new Quaternion().setFromAxisAngle(new Vector3(Math.sin(yaw), 0, Math.cos(yaw)), tilt)
        point.set(0, PIECE[PIECES[mine.piece].type].grip, 0).applyQuaternion(lean).add(new Vector3(x, y, z))
        turn.premultiply(lean)
      }
      const wrist = point.sub(grip.openAt.clone().lerp(grip.at, mine.closed).applyQuaternion(turn))
      stance.lean = lerp(stance.lean, Math.max(0.2, Math.min(stance.lean, 0.42)), late)
      wholly = figure.stretchFor(stance, wrist)
      stretch = wholly * smooth((late - 0.14) * 1.35)
      reach = {
        at: root.worldToLocal(wrist),
        turn: turn.premultiply(root.getWorldQuaternion(new Quaternion()).invert()),
        shape: mixHands(grip.open, grip.closed, mine.closed),
        pole: new Vector3(-1, 0.3, -0.35),
        floor: TABLE.top + 0.05,
        frame: 'square',
      }
    }

    const target = this.lookTarget(mine)
    this.gaze.lerp(target, calm && !dt ? 1 : damp(5, dt))
    figure.torso(stance, stretch, this.gaze)

    // Arms: rest pose, eased from the previous one, then blended with the reach.
    const arms = {} as Blend['arms']
    this.miss = 0
    for (const s of ['L', 'R'] as const) {
      const rest = this.place(attitude[s], s)
      const before = this.from?.arms[s]
      let arm = before && this.progress < 1 ? this.change(before, rest, s, this.progress, ...this.order(s)) : rest
      arms[s] = arm
      if (mine && reach) {
        if (s === 'R') arm = this.reach(arm, reach, mine.weight)
        else {
          // A hand propping up the head comes down to the table while its owner stretches, and one on the table
          // makes room for a body that leans far over it.
          const free = arm.frame === 'head' || under(arm) ? clamp(wholly * 4) : smooth((wholly - 0.12) * 3)
          arm = this.change(arm, this.place(BRACE, 'L'), 'L', free * clamp(mine.weight * 1.7), attitude.R.touch === 'over' ? 0.35 : 0)
        }
      }
      const wrist = arm.at.clone().applyMatrix4(root.matrixWorld)
      const turn = root.getWorldQuaternion(new Quaternion()).multiply(arm.turn)
      const miss = figure.arm(s, { wrist, turn, shape: arm.shape, pole: arm.pole, floor: arm.floor })
      if (s === 'R' && mine && mine.weight > 0.98) this.miss = miss
    }
    this.now = { stance: kept, stand, glass: attitude.holdsGlass ? 1 : 0, arms }

    for (const s of ['L', 'R'] as const) {
      const k = s === 'L' ? 1 : -1
      const [y, z] = [0.088 - root.position.y, lerp(0.42, 0.02, stand)]
      figure.leg(s, new Vector3(k * lerp(0.125, 0.1, stand), y, z - (s === 'L' ? 0 : 0.03 * (1 - stand))), new Vector3(k * 0.12, lerp(0.7, 0, stand), 1))
    }
    root.updateMatrixWorld(true)
  }

  /** When each hand moves in a change of pose: the upper of two folded hands leaves first and comes last. */
  private order(side: Side): [number, number] {
    const [parting, folding] = [this.from?.arms.R.over, this.attitude.R.touch === 'over']
    // Out of the lap together, the left one up to the face: the right one goes ahead.
    if (side === 'L' && this.attitude.L.frame === 'head' && this.from && under(this.from.arms.L) && under(this.from.arms.R)) return [0.2, 1]
    return side === 'R' ? [folding ? 0.3 : 0, 1] : [parting ? 0.12 : 0, folding ? 0.7 : parting ? 0.8 : 1]
  }

  /** Where to come from, and to leave to, when a hand settles on the face or on the other hand. */
  private before(held: Held, side: Side): Held | null {
    const shift: V3 | null = held.over ? [0, 0.07, -0.02] : held.frame === 'head' ? [side === 'L' ? 0.02 : -0.02, -0.045, 0.095] : null
    return shift && { ...held, at: held.at.clone().add(new Vector3(...shift)) }
  }

  /** The way from one resting pose to another, clear of the table, the face and the other hand. */
  private change(from: Held, to: Held, side: Side, t: number, begin = 0, end = 1): Held {
    // Only the lean has changed.
    if (from.frame === to.frame && from.at.distanceTo(to.at) < 0.03) return mix(from, to, smoother(t))
    if (t <= begin) return from
    if (t >= end) return to
    if (from.frame === 'square') return this.reach(to, from, 1 - t)
    if (to.frame === 'square') return this.reach(from, to, t)
    const stop = (pose: ArmPose) => this.place(side === 'L' ? pose : flip(pose), side)
    if (under(from) !== under(to)) {
      const u = smooth((t - begin) / (end - begin))
      const before = this.before(to, side)
      const [off, stops]: [number, [number, Held][]] = under(to)
        ? [0.48, [[0, from], [0.26, stop(BACK)], [0.48, stop(OFF)], [0.68, stop(DOWN)], [1, to]]]
        : [0.5, [[0, from], [0.3, stop(DOWN)], [0.5, stop(OFF)], [0.68, stop(BACK)], ...(before ? [[0.86, before] as [number, Held]] : []), [1, to]]]
      return this.clear(along(stops, u), side, (under(to) ? u < off : u > off) ? 'up' : 'back', 0.5)
    }
    if (side === 'L' && (this.from?.glass ?? 0) !== (this.attitude.holdsGlass ? 1 : 0)) {
      // Even on both sides of the middle, when the glass is taken or let go: see `carryGlass`.
      const wait = Math.max(begin, 1 - end)
      return this.clear(along([[0, from], [0.5, this.atGlass()], [1, to]], smooth((t - wait) / (1 - 2 * wait))), side, 'up', t)
    }
    const ease = smoother((t - begin) / (end - begin))
    let out: Held
    const [head, tail] = [from.frame === 'head', to.frame === 'head']
    if (head || tail) {
      // To the face from the front, and away from it the same way.
      const stops: [number, Held][] = [[0, from]]
      if (head) stops.push([tail ? 0.35 : 0.3, this.before(from, side)!])
      if (tail) stops.push([head ? 0.65 : 0.7, this.before(to, side)!])
      out = along([...stops, [1, to]], ease)
      const arc = Math.sin(Math.PI * ease)
      // On the way to the wide brace the body is far over the board: higher then, to pass above the pieces.
      const wide = Math.abs(to.at.x) > 0.3
      out.at.y += wide ? arc * 0.025 : 0
      out.at.z += arc * (wide ? 0.02 : 0.03)
    } else {
      out = mix(from, to, ease)
      out.at.y += smooth(Math.min(ease, 1 - ease) * 7) * (from.over || to.over ? 0.105 : Math.min(1, from.at.distanceTo(to.at) / 0.12) * 0.03)
    }
    if (to.frame === 'shake' || from.frame === 'shake') {
      // Two hands about to meet pass beside each other first, open, and close at the last moment.
      const coming = to.frame === 'shake'
      const near = smooth(((coming ? ease : 1 - ease) - 0.72) / 0.28)
      out.at.x -= 0.045 * (1 - near) * smooth((coming ? ease : 1 - ease) * 3)
      out.shape = mixHands(mixHands((coming ? from : to).shape, this.figure.shapes.flat, smooth((coming ? ease : 1 - ease) * 2)), (coming ? to : from).shape, near)
    }
    return this.clear(out, side, 'up', t)
  }

  /** Lifts a moving hand so that no finger drags through the table or the board, or draws it back from the edge. */
  private clear(held: Held, side: Side, way: 'up' | 'back', t: number): Held {
    const share = way === 'up' ? smooth(Math.min(t, 1 - t) * 10) : 1
    const edge = SEAT.hip - TABLE.width / 2
    const board = SEAT.hip - BOARD.size / 2
    const room = 0.013
    let need = 0
    for (const p of this.figure.fingers(side, held.at, held.turn, held.shape)) {
      if (p.z < edge - 0.018) continue
      const [top, bottom] = [p.z > board - room && Math.abs(p.x) < BOARD.size / 2 + room ? TOP + BOARD.thickness : TOP, TOP - TABLE.thickness]
      if (way === 'up') need = Math.max(need, top + room - p.y)
      else if (p.y > bottom - 0.02 && p.y < top + room) need = Math.max(need, p.z - edge + 0.018)
    }
    if (way === 'up') held.at.y += need * share
    else held.at.z -= need
    return held
  }

  /** The way from rest to a piece: up first, then across above the other pieces, then down. */
  private reach(rest: Held, reach: Held, weight: number): Held {
    let from = rest
    let w = weight
    if (under(rest)) {
      const off = this.place(flip(OFF), 'R')
      if (w < 0.4) return this.change(rest, off, 'R', w / 0.4)
      from = off
      w = (w - 0.4) / 0.6
    }
    if (w <= 0) return from
    const out = mix(from, reach, smooth((w - 0.12) / 0.74))
    const over = lerp(Math.max(reach.at.y, TOP + 0.24), reach.at.y, smooth((w - 0.62) / 0.38))
    out.at.y = lerp(from.at.y, over, smooth(w * 2.1))
    out.turn = from.turn.clone().slerp(reach.turn, smooth((w - 0.1) / 0.7))
    out.shape = mixHands(from.shape, reach.shape, smooth(w * 1.6))
    return this.clear(out, 'R', 'up', w)
  }

  /** The easy heading for the right hand at a place: an angle about the vertical, 0 along +x and rising towards +z. */
  private towards(point: { x: number; z: number }) {
    const ahead = new Vector3(point.x + this.forward * 0.44, 0, point.z - this.forward * 0.17).normalize()
    ahead.lerp(new Vector3(this.forward, 0, 0), 0.35)
    const angle = Math.atan2(ahead.z, ahead.x)
    return this.forward < 0 && angle < 0 ? angle + 2 * Math.PI : angle
  }

  /** How the right hand is held to pick something up: fingers down and along a heading. */
  private handAt(heading: number) {
    const [x, z] = [Math.cos(heading), Math.sin(heading)]
    return handTurn(new Vector3(x * 0.72, -0.7, z * 0.72), new Vector3(-x * 0.7, -0.72, -z * 0.7))
  }

  /**
   * The heading of the hand for a whole move, so that its fingers never slide round the piece. It has to keep the
   * other fingers off the pieces around both squares, without twisting the wrist more than it must.
   */
  private heading({ piece, from, to }: HandCue, poses: PiecePose[]) {
    const { type } = PIECES[piece]
    const grip = this.figure.grips[type]
    // Open to take it and to let go, closed in between: there has to be room for both.
    const turn = this.handAt(0)
    const fingers = [
      ...this.figure.fingers('R', grip.openAt.clone().negate().applyQuaternion(turn), turn, grip.open),
      ...this.figure.fingers('R', grip.at.clone().negate().applyQuaternion(turn), turn, grip.closed),
    ]
    // The joints are far apart: half way between them counts as well.
    for (let i = fingers.length - 1; i > 0; i--) if (i % 4) fingers.push(fingers[i].clone().lerp(fingers[i - 1], 0.5))
    const ends = [from, to].map((end) => ({
      end,
      easy: this.towards(end),
      near: poses.flatMap((p, i) => {
        const kind = PIECE[PIECES[i].type]
        const far = Math.hypot(p.x - end.x, p.z - end.z)
        return i !== piece && p.scale > 0.5 && far < 0.13 && far > 0.02 ? [{ x: p.x, z: p.z, foot: p.y, top: p.y + kind.height + 0.005, base: kind.base + 0.008 }] : []
      }),
    }))
    const middle = (ends[0].easy + ends[1].easy) / 2
    let best = middle
    let least = Infinity
    for (const angle of TURNS) {
      const h = middle + angle
      const [c, s] = [Math.cos(h), Math.sin(h)]
      let cost = type === 'n' ? Math.min(...KNIGHT.map((a) => Math.acos(Math.cos(h + from.yaw - a)))) * 0.02 : 0
      for (const { end, easy, near } of ends) {
        cost += Math.abs(h - easy) * 0.002 + Math.max(0, Math.abs(h - easy) - 0.9) * 0.05
        for (const p of fingers) {
          const [x, y, z] = [end.x + p.x * c - p.z * s, end.y + PIECE[type].grip + p.y, end.z + p.x * s + p.z * c]
          for (const n of near) if (y < n.top) cost += Math.max(0, (y > n.foot + 0.024 ? 0.0195 : n.base) - Math.hypot(x - n.x, z - n.z)) ** 2 * 200
        }
      }
      if (cost < least) [best, least] = [h, cost]
    }
    return best
  }

  /** The left hand round the glass where it stands. */
  private atGlass(): Held {
    const [x, z] = GLASS_AT[this.side]
    const { root } = this.figure
    const held = this.place({ ...SIP_L, frame: 'seat', fingers: [0.35, -0.06, 0.94], palm: [-0.94, 0, 0.35], elbow: ELBOW }, 'L')
    held.at.copy(root.worldToLocal(new Vector3(x, TABLE.top + 0.05, z))).sub(this.grasp('L').applyQuaternion(held.turn))
    return held
  }

  /** Where the middle of a glass sits in hand space. */
  private grasp(side: Side) {
    return new Vector3(side === 'L' ? -GRASP.x : GRASP.x, GRASP.y, GRASP.z)
  }

  /** The glass sits in the left hand, or on the table. */
  carryGlass(glass: Object3D) {
    const [x, z] = GLASS_AT[this.side]
    const was = this.from?.glass ?? 0
    const is = this.attitude.holdsGlass ? 1 : 0
    // It changes hands, so to speak, half way through the change.
    const half = smooth(this.progress) >= 0.5
    if ((half || !this.from ? is : was) === 0) {
      glass.position.set(x, TABLE.top + 0.0004, z)
      glass.quaternion.identity()
      return
    }
    const away = smooth(Math.abs(smooth(this.progress) - 0.5) * 2)
    glass.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), this.forward * 0.1 * away)
    glass.position.copy(this.figure.handPoint('L', this.grasp('L'))).add(new Vector3(0, -0.0496, 0).applyQuaternion(glass.quaternion))
  }

  private lookTarget(mine: HandCue | null) {
    const { look } = this.attitude
    if (mine && mine.weight > 0.1) return this.lastPoint.copy(mine.point)
    if (look === 'board') return new Vector3(this.lastPoint.x * 0.6, BOARD.top + 0.02, this.lastPoint.z * 0.6)
    if (look === 'opponent') return new Vector3(this.forward * 0.42, 1.2, 0)
    if (look === 'up') return new Vector3(this.forward * 3, 2.9, 0.6)
    return new Vector3(-this.forward * 0.17, TABLE.top, 0)
  }

  /** A rest pose worked out in the figure's own space. */
  private place(pose: ArmPose, side: Side): Held {
    const { figure } = this
    const root = figure.root
    const level = root.getWorldQuaternion(new Quaternion()).invert()
    let at: Vector3
    let turn: Quaternion
    let shape: HandShape
    if (pose.touch) ({ wrist: at, turn, shape } = figure.touch(pose.touch, side))
    else {
      at = new Vector3(...(pose.wrist ?? [0, 0, 0]))
      turn = handTurn(new Vector3(...(pose.fingers ?? [0, 0, 1])), new Vector3(...(pose.palm ?? [0, -1, 0])))
      shape = pose.hand === 'open' ? figure.grips.r.open : figure.shapes[pose.hand ?? 'rest']
    }
    if (pose.frame === 'head') {
      const { head } = figure.bones
      root.worldToLocal(at.applyMatrix4(head.matrixWorld))
      turn.premultiply(head.getWorldQuaternion(new Quaternion())).premultiply(level)
    } else if (pose.frame === 'square') {
      const [x, y, z] = squareCentre(pose.square!)
      turn.copy(this.handAt(this.towards({ x, z })))
      at.set(x, y + at.y, z).sub(figure.grips.r.openAt.clone().applyQuaternion(turn))
      root.worldToLocal(at)
      turn.premultiply(level)
    } else if (pose.frame === 'shake') {
      // The handshake: the two right palms meet over the middle of the board.
      at.applyQuaternion(level.clone().invert()).add(new Vector3(0, 0.985, 0))
      root.worldToLocal(at)
    }
    const pole = new Vector3(...(pose.pole ?? [side === 'L' ? 0.6 : -0.6, -1, -0.3]))
    return { at, turn, shape, pole, floor: TABLE.top + (pose.elbow ?? -0.6), frame: pose.frame, over: pose.touch === 'over' }
  }
}

export class Players {
  readonly group = new Group()
  readonly white: Actor
  readonly black: Actor
  private readonly glasses: Record<'w' | 'b', Object3D>
  private next = { w: MOODS.still.w, b: MOODS.still.b }

  constructor(assets: Assets, chair: () => Object3D, glasses: Record<'w' | 'b', Object3D>) {
    this.white = new Actor('w', assets, chair())
    this.black = new Actor('b', assets, chair())
    this.glasses = glasses
    for (const a of [this.white, this.black]) this.group.add(a.figure.root, a.seat)
  }

  /** Picks poses for a named moment, or everyday ones that vary with the ply. */
  mood(name: MoodName | null, ply: number) {
    const pick = (side: 'w' | 'b', salt: number) => IDLE[side][Math.floor((ply + salt) / 5) % IDLE[side].length]
    this.next = { w: name ? MOODS[name].w : pick('w', 1), b: name ? MOODS[name].b : pick('b', 3) }
  }

  /** Whoever is moving a piece finishes that first, unless the hand is to stay where it is. */
  private take(cue: HandCue | null = null) {
    if (cue?.side !== 'w' || this.next.w.R.frame === 'square') this.white.take(this.next.w)
    if (cue?.side !== 'b' || this.next.b.R.frame === 'square') this.black.take(this.next.b)
  }

  settle() {
    this.take()
    this.white.settle()
    this.black.settle()
  }

  update(time: number, dt: number, cue: HandCue | null, calm: boolean, poses: PiecePose[]) {
    // Nobody holds out a hand while a move is still being made.
    if (!cue || this.next.w !== MOODS.handshake.w) this.take(cue)
    this.white.update(time, dt, cue, calm, poses)
    this.black.update(time, dt, cue, calm, poses)
    this.white.carryGlass(this.glasses.w)
    this.black.carryGlass(this.glasses.b)
  }

  detail(full: boolean) {
    this.white.figure.detail(full)
    this.black.figure.detail(full)
  }

  dispose() {
    this.white.figure.dispose()
    this.black.figure.dispose()
  }
}
