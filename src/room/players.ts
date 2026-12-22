// The two players as actors: what each one does with body, face and hands at any point of the game.
// Everything here is a reconstruction; see "About this room" for what was reported.

import { Group, Mesh, Object3D, Quaternion, Vector3, type BufferGeometry, type Material } from 'three'
import { Figure, gripFor, HANDS, handTurn, mixHands, pinchPoint, type HandName, type HandShape, type Side, type Stance } from './figure'
import type { MoodName } from './game'
import { BOARD, PIECE, SEAT, squareCentre, TABLE } from './layout'
import { clamp, damp, lerp, smooth, smoother } from './math'
import { DING, GUKESH } from './people'
import type { HandCue } from './playback'
import { PIECES } from './positions'
import { MIRRORED } from './reflection'
import { GLASS_AT } from './table'

type V3 = [number, number, number]

/** An arm at rest: wrist position, where the fingers point and the palm faces, all in one frame. */
type ArmPose = {
  /** 'seat': metres from the hips. 'head': centimetres from the top of the neck, moving with the head. */
  frame: 'seat' | 'head' | 'shake' | 'square'
  /** For 'square': the fingertips wait just above this square. */
  square?: string
  wrist: V3
  fingers: V3
  palm: V3
  hand: HandName
  pole?: V3
  /** Keep the elbow on the table. */
  elbowOnTable?: boolean
}

type Attitude = Partial<Omit<Stance, 'breath'>> & {
  L: ArmPose
  R: ArmPose
  look: 'board' | 'opponent' | 'down' | 'up' | 'hand'
  stand?: boolean
  holdsGlass?: boolean
}

const TOP = TABLE.top - SEAT.hipHeight
/** Mirrors a left-arm pose onto the right. */
const flip = (a: ArmPose): ArmPose => ({
  ...a,
  wrist: [-a.wrist[0], a.wrist[1], a.wrist[2]],
  fingers: [-a.fingers[0], a.fingers[1], a.fingers[2]],
  palm: [-a.palm[0], a.palm[1], a.palm[2]],
  pole: a.pole && [-a.pole[0], a.pole[1], a.pole[2]],
})

const FLAT: ArmPose = { frame: 'seat', wrist: [0.17, TOP + 0.028, 0.285], fingers: [-0.86, -0.1, 0.42], palm: [0, -1, -0.05], hand: 'rest', pole: [0.9, -0.6, -0.5] }
const FLAT_R = flip({ ...FLAT, wrist: [0.155, TOP + 0.028, 0.325], fingers: [-0.9, -0.1, 0.3] })
const FIST_R = flip({ frame: 'seat', wrist: [0.088, TOP + 0.045, 0.268], fingers: [-0.5, 0.02, 0.86], palm: [-0.84, -0.18, -0.5], hand: 'fist', pole: [1, -0.6, -0.4] })
const OVER_L: ArmPose = { frame: 'seat', wrist: [0.098, TOP + 0.052, 0.282], fingers: [-0.66, 0.05, 0.75], palm: [-0.74, -0.2, -0.64], hand: 'cup', pole: [1, -0.6, -0.4] }
const LAP: ArmPose = { frame: 'seat', wrist: [0.13, 0.105, 0.16], fingers: [-0.25, -0.2, 0.94], palm: [0, -1, -0.2], hand: 'rest', pole: [0.8, -0.4, -0.8] }
const CHIN_L: ArmPose = { frame: 'head', wrist: [4.6, -12.6, 9.6], fingers: [0.16, 0.96, -0.2], palm: [-0.5, 0.2, -0.84], hand: 'hold', pole: [0.5, -1, 0.35], elbowOnTable: true }
const KNUCKLES_L: ArmPose = { frame: 'head', wrist: [3, -11.8, 13.6], fingers: [-0.22, 0.62, -0.74], palm: [-0.2, -0.76, -0.6], hand: 'fist', pole: [0.6, -1, 0.3], elbowOnTable: true }
const BROW_L: ArmPose = { frame: 'head', wrist: [7.5, -3.6, 15.1], fingers: [-0.34, 0.84, -0.4], palm: [-0.3, -0.36, -0.88], hand: 'cup', pole: [0.7, -1, 0.4], elbowOnTable: true }
const FACE_L: ArmPose = { frame: 'head', wrist: [4.7, -7.2, 12.4], fingers: [-0.12, 0.98, -0.12], palm: [-0.16, -0.1, -0.98], hand: 'rest', pole: [0.6, -1, 0.4], elbowOnTable: true }
const RAISED: ArmPose = { frame: 'seat', wrist: [0.4, 0.96, 0.1], fingers: [0.2, 0.97, 0.06], palm: [-0.15, 0, 1], hand: 'wave', pole: [1, -0.15, -0.5] }
/** A hand that has just let go of a rook on f2. */
const LETTING_GO: ArmPose = { frame: 'square', square: 'f2', wrist: [0, 0.088, 0], fingers: [0, 0, 0], palm: [0, 0, 0], hand: 'open', pole: [-1, 0.2, -0.35] }
const SHAKE_R: ArmPose = { frame: 'shake', wrist: [0, 0, 0], fingers: [0, 0.03, 1], palm: [1, 0, 0], hand: 'shake', pole: [-0.7, -1, -0.2] }
const SIP_R: ArmPose = { frame: 'head', wrist: [-10.5, -13.5, 17], fingers: [0.72, 0.18, -0.12], palm: [0.24, 0.05, -0.97], hand: 'hold', pole: [-0.8, -1, 0.1] }

const flat = { L: FLAT, R: FLAT_R }
const clasp = { L: OVER_L, R: FIST_R }

const IDLE: Record<'w' | 'b', Attitude[]> = {
  w: [
    { ...flat, look: 'board', lean: 0.2, lids: 0.9 },
    { L: CHIN_L, R: FLAT_R, look: 'board', lean: 0.36, roll: 0.05, tilt: 0.1 },
    { L: KNUCKLES_L, R: FLAT_R, look: 'board', lean: 0.4 },
    { ...clasp, look: 'board', lean: 0.26 },
  ],
  b: [
    { ...clasp, look: 'board', lean: 0.18 },
    { ...flat, look: 'board', lean: 0.24 },
    { L: LAP, R: FLAT_R, look: 'board', lean: 0.14, nod: -0.05 },
    { L: KNUCKLES_L, R: flip(KNUCKLES_L), look: 'board', lean: 0.38 },
  ],
}

const MOODS: Record<MoodName, { w: Attitude; b: Attitude }> = {
  still: { w: { ...flat, look: 'board', lean: 0.12 }, b: { ...clasp, look: 'board', lean: 0.12 } },
  think: { w: IDLE.w[1], b: IDLE.b[0] },
  surprise: { w: { L: CHIN_L, R: FLAT_R, look: 'board', lean: 0.38, tilt: 0.12, roll: 0.04, wide: 0.35 }, b: { ...clasp, look: 'board', lean: 0.16 } },
  eyesClosed: { w: { ...flat, look: 'board', lean: 0.24 }, b: { ...clasp, look: 'board', lean: 0.1, lids: 0, follow: 0.45, nod: 0.04 } },
  strike: { w: { ...flat, look: 'board', lean: 0.2, wide: 0.3 }, b: { ...flat, look: 'board', lean: 0.5, lids: 1.1 } },
  offer: { w: { ...flat, look: 'board', lean: 0.46 }, b: { L: KNUCKLES_L, R: FLAT_R, look: 'board', lean: 0.38 } },
  weary: { w: { L: CHIN_L, R: FLAT_R, look: 'board', lean: 0.42, tilt: 0.16, roll: 0.08, lids: 0.75, sorrow: 0.35 }, b: { L: FLAT, R: flip(BROW_L), look: 'board', lean: 0.42, lids: 0.8 } },
  blunder: { w: { L: FLAT, R: LETTING_GO, look: 'board', lean: 0.3 }, b: { ...clasp, look: 'board', lean: 0.24 } },
  realise: {
    w: { ...flat, look: 'down', lean: 0.44, nod: 0.24, lids: 0.7, sorrow: 1 },
    b: { L: FLAT, R: SIP_R, look: 'board', lean: 0.1, lids: 1.35, wide: 1, smile: 0.25, holdsGlass: true },
  },
  noEscape: {
    w: { L: BROW_L, R: FLAT_R, look: 'down', lean: 0.5, nod: 0.3, lids: 0.45, sorrow: 1 },
    b: { ...flat, look: 'board', lean: 0.42, lids: 1.1, wide: 0.4 },
  },
  handshake: {
    w: { L: FLAT, R: SHAKE_R, look: 'opponent', lean: 0.42, sorrow: 0.6 },
    b: { L: FLAT, R: SHAKE_R, look: 'opponent', lean: 0.42, smile: 0.15, sorrow: 0.3 },
  },
  grief: {
    w: { ...flat, look: 'down', lean: 0.24, nod: 0.12, lids: 0.6, sorrow: 0.8 },
    b: { L: FACE_L, R: flip(FACE_L), look: 'down', lean: 0.6, nod: 0.3, lids: 0, sorrow: 1 },
  },
  reset: {
    w: { ...flat, look: 'board', lean: 0.12, lids: 0.75, sorrow: 0.5 },
    b: { ...flat, look: 'board', lean: 0.24, lids: 0.85, sorrow: 0.7, smile: 0.2 },
  },
  raised: {
    w: { ...clasp, look: 'down', lean: 0.12, lids: 0.7, sorrow: 0.4 },
    b: { L: RAISED, R: flip(RAISED), look: 'up', lean: -0.06, lids: 1, smile: 1, wide: 0.5, stand: true },
  },
}

/** Values that ease from one attitude to the next. */
type Blend = { stance: Stance; stand: number; glass: number; arms: Record<Side, { at: Vector3; turn: Quaternion; shape: HandShape }> }

const neutral: Stance = { lean: 0.2, twist: 0, roll: 0, forward: 0, rise: 0, nod: 0, tilt: 0, follow: 1, lids: 1, smile: 0, wide: 0, sorrow: 0, breath: 0 }
const stanceOf = (a: Attitude): Stance => {
  const out = { ...neutral }
  for (const key of Object.keys(neutral) as (keyof Stance)[]) if (key !== 'breath' && a[key] !== undefined) out[key] = a[key] as number
  return out
}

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
  private readonly grips: Record<string, HandShape> = {}
  private lastPoint = new Vector3(0, BOARD.top, 0)
  /** Worst gap between a wrist and where it was asked to be, for checks. */
  miss = 0

  constructor(side: 'w' | 'b', material: Material, chair: BufferGeometry) {
    this.side = side
    this.forward = side === 'w' ? 1 : -1
    this.figure = new Figure(side === 'w' ? DING : GUKESH, material, [
      { detail: 0.92, layer: 2, shadow: false },
      { detail: 0.5, layer: 1, shadow: true },
    ])
    // The light stand-in is also what the polished board reflects.
    this.figure.root.traverse((o) => {
      if (o.layers.isEnabled(1)) o.layers.enable(MIRRORED)
    })
    const turn = (this.forward * Math.PI) / 2
    this.figure.root.position.set(-this.forward * SEAT.hip, SEAT.hipHeight, 0)
    this.figure.root.rotation.y = turn
    const mesh = new Mesh(chair, material)
    mesh.castShadow = mesh.receiveShadow = true
    this.seat.add(mesh)
    this.seat.rotation.y = turn
    this.attitude = MOODS.still[side]
    for (const [type, size] of Object.entries(PIECE)) this.grips[type] = gripFor('R', size.neck)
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

  update(time: number, dt: number, cue: HandCue | null, calm: boolean) {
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
    this.seat.position.set(-forward * (SEAT.chair + stand * 0.42), 0, 0)
    root.updateMatrixWorld(true)

    // Stretch towards a piece.
    let stretch = 0
    let reach: { wrist: Vector3; turn: Quaternion; shape: HandShape } | null = null
    if (mine) {
      const type = PIECES[mine.piece].type
      const shape = mixHands(HANDS.open, this.grips[type], mine.closed)
      const turn = this.reachTurn(mine.point)
      const wrist = mine.point.clone().sub(pinchPoint('R', this.grips[type]).applyQuaternion(turn))
      // Come in from above on the way there and back.
      wrist.y += Math.sin(Math.PI * mine.weight) * 0.05
      reach = { wrist, turn, shape }
      stance.lean = lerp(stance.lean, Math.max(0.2, Math.min(stance.lean, 0.42)), mine.weight)
      stretch = figure.stretchFor(stance, wrist) * smooth(mine.weight * 1.4)
    }

    const target = this.lookTarget(mine)
    this.gaze.lerp(target, calm && !dt ? 1 : damp(5, dt))
    figure.torso(stance, stretch, this.gaze)

    // Arms: rest pose, eased from the previous one, then blended with the reach.
    const arms = {} as Blend['arms']
    this.miss = 0
    for (const s of ['L', 'R'] as const) {
      // A hand propping up the head comes down to the table while its owner stretches.
      const pose = attitude[s]
      const rest = this.place(pose)
      const before = this.from?.arms[s]
      if (before) {
        rest.at.lerpVectors(before.at, rest.at, ease)
        rest.at.y += Math.sin(Math.PI * ease) * Math.min(0.05, before.at.distanceTo(rest.at) * 0.3)
        rest.turn.copy(before.turn.clone().slerp(rest.turn, ease))
        rest.shape = mixHands(before.shape, rest.shape, ease)
      }
      arms[s] = { at: rest.at.clone(), turn: rest.turn.clone(), shape: rest.shape }
      const pole = new Vector3(...(pose.pole ?? [s === 'L' ? 0.6 : -0.6, -1, -0.3]))
      let floor = pose.elbowOnTable ? TABLE.top + 0.052 : undefined
      const wrist = rest.at.applyMatrix4(root.matrixWorld)
      let turn = root.getWorldQuaternion(new Quaternion()).multiply(rest.turn)
      let shape = rest.shape
      if (s === 'R' && reach && mine) {
        wrist.lerp(reach.wrist, mine.weight)
        turn = turn.slerp(reach.turn, mine.weight)
        shape = mixHands(shape, reach.shape, clamp(mine.weight * 1.6))
        pole.lerp(new Vector3(-1, 0.3, -0.35), mine.weight)
        floor = undefined
      } else if (s === 'L' && stretch > 0.02 && pose.frame === 'head') {
        const down = this.place(FLAT)
        const t = smooth(stretch * 3)
        wrist.lerp(down.at.applyMatrix4(root.matrixWorld), t)
        turn.slerp(root.getWorldQuaternion(new Quaternion()).multiply(down.turn), t)
        shape = mixHands(shape, down.shape, t)
      }
      // No hand goes through the table.
      if (Math.abs(wrist.x) < TABLE.width / 2 + 0.04 && stand < 0.5) wrist.y = Math.max(wrist.y, TABLE.top + 0.024)
      const miss = figure.arm(s, { wrist, turn, shape, pole, floor })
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

  /** How the right hand is held to pick something up at a point: fingers forward and down. */
  private reachTurn(point: Vector3) {
    const shoulder = this.figure.bones.upperR.getWorldPosition(new Vector3())
    const ahead = new Vector3(point.x - shoulder.x, 0, point.z - shoulder.z).normalize()
    ahead.lerp(new Vector3(this.forward, 0, 0), 0.35).normalize()
    const fingers = ahead.clone().multiplyScalar(0.72).add(new Vector3(0, -0.7, 0))
    const palm = ahead.multiplyScalar(-0.7).add(new Vector3(0, -0.72, 0))
    return handTurn(fingers, palm)
  }

  /** The glass sits in the right hand, or on the table. */
  carryGlass(glass: Object3D) {
    const [x, z] = GLASS_AT[this.side]
    const table = new Vector3(x, TABLE.top + 0.0004, z)
    const held = this.attitude.holdsGlass ? smooth((this.progress - 0.35) / 0.5) : 0
    if (held === 0) {
      glass.position.copy(table)
      glass.quaternion.identity()
      return
    }
    const hand = this.figure.bones.handR
    const grip = new Vector3(0.012, -0.048, 0.075).applyMatrix4(hand.matrixWorld)
    const up = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), this.forward * 0.1)
    grip.add(new Vector3(0, -0.032, 0).applyQuaternion(up))
    glass.position.lerpVectors(table, grip, held)
    glass.quaternion.slerpQuaternions(new Quaternion(), up, held)
  }

  private lookTarget(mine: HandCue | null) {
    const { look } = this.attitude
    if (mine && mine.weight > 0.1) return this.lastPoint.copy(mine.point)
    if (look === 'board') return new Vector3(this.lastPoint.x * 0.6, BOARD.top + 0.02, this.lastPoint.z * 0.6)
    if (look === 'opponent') return new Vector3(this.forward * 0.42, 1.2, 0)
    if (look === 'up') return new Vector3(this.forward * 3, 2.9, 0.6)
    return new Vector3(-this.forward * 0.3, TABLE.top, 0)
  }

  /** A rest pose worked out in the figure's own space. */
  private place(pose: ArmPose) {
    const { figure, forward } = this
    const at = new Vector3(...pose.wrist)
    const turn = handTurn(new Vector3(...pose.fingers), new Vector3(...pose.palm))
    const root = figure.root
    if (pose.frame === 'head') {
      at.multiplyScalar(0.01).applyMatrix4(figure.bones.head.matrixWorld)
      root.worldToLocal(at)
      turn.premultiply(figure.bones.head.getWorldQuaternion(new Quaternion())).premultiply(root.getWorldQuaternion(new Quaternion()).invert())
    } else if (pose.frame === 'square') {
      const [x, y, z] = squareCentre(pose.square!)
      turn.copy(this.reachTurn(new Vector3(x, y, z)))
      at.set(x, y + pose.wrist[1], z).sub(pinchPoint('R', this.grips.r).applyQuaternion(turn))
      root.worldToLocal(at)
      turn.premultiply(root.getWorldQuaternion(new Quaternion()).invert())
    } else if (pose.frame === 'shake') {
      // The handshake: the two right palms meet over the middle of the board.
      at.set(-forward * 0.092, 0.985, forward * 0.0135)
      root.worldToLocal(at)
    }
    return { at, turn, shape: HANDS[pose.hand] as HandShape }
  }
}

export class Players {
  readonly group = new Group()
  readonly white: Actor
  readonly black: Actor
  private readonly glasses: Record<'w' | 'b', Object3D>

  constructor(material: Material, chair: BufferGeometry, glasses: Record<'w' | 'b', Object3D>) {
    this.white = new Actor('w', material, chair)
    this.black = new Actor('b', material, chair)
    this.glasses = glasses
    for (const a of [this.white, this.black]) this.group.add(a.figure.root, a.seat)
  }

  /** Picks poses for a named moment, or everyday ones that vary with the ply. */
  mood(name: MoodName | null, ply: number) {
    const pick = (side: 'w' | 'b', salt: number) => IDLE[side][Math.floor((ply + salt) / 5) % IDLE[side].length]
    this.white.take(name ? MOODS[name].w : pick('w', 1))
    this.black.take(name ? MOODS[name].b : pick('b', 3))
  }

  settle() {
    this.white.settle()
    this.black.settle()
  }

  update(time: number, dt: number, cue: HandCue | null, calm: boolean) {
    this.white.update(time, dt, cue, calm)
    this.black.update(time, dt, cue, calm)
    this.white.carryGlass(this.glasses.w)
    this.black.carryGlass(this.glasses.b)
  }

  dispose() {
    this.white.figure.dispose()
    this.black.figure.dispose()
  }
}
