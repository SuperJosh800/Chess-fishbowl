// All the ways of looking, and the single unbroken flight that joins any two of them.

import { Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { BOARD, HALL, PIECE, ROOM, SEAT } from './layout'
import { clamp, damp, lerp, smooth, smoother } from './math'
import type { PiecePose } from './playback'
import { PIECES, type PieceId } from './positions'
import type { Walker } from './walker'

export type ViewName = 'room' | 'hall' | 'white' | 'black' | 'overhead' | 'board' | 'ride'

type Pose = { position: Vector3; turn: Quaternion; fov: number }
export type Shot = { position: [number, number, number]; target: [number, number, number]; fov: number; drift?: number }

type Flight = { from: Pose; time: number; length: number; leave: Vector3; arrive: Vector3; small: 'in' | 'out' | null }

export type Subjects = { poses: PiecePose[]; eyes: Record<'w' | 'b', () => Vector3>; walker: Walker }

const UP = new Vector3(0, 1, 0)
const lookTurn = (from: Vector3, to: Vector3) => new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(from, to, UP))

export class Cameras {
  readonly camera = new PerspectiveCamera(40, 1, 0.002, 60)
  view: ViewName = 'room'
  /** The piece being ridden. */
  mount: PieceId = 28
  /** Calm mode cuts through a short fade instead of flying. */
  calm = false
  /** 0..1 darkness for that fade. */
  fade = 0

  // Orbit views turn around a point; the others look from a fixed place, with a free glance.
  private readonly centre = new Vector3(0, 0.88, 0)
  private readonly wantedCentre = new Vector3(0, 0.88, 0)
  private orbit = { yaw: 0.45, pitch: 0.42, radius: 2.5, fov: 40 }
  private wanted = { ...this.orbit }
  private glance = { yaw: 0, pitch: 0, zoom: 1 }
  private drift = 0
  private steadyEye = new Vector3()
  private flight: Flight | null = null
  private readonly pose: Pose = { position: new Vector3(1.1, 2, 2.4), turn: new Quaternion(), fov: 40 }
  private readonly subjects: Subjects

  constructor(subjects: Subjects) {
    this.subjects = subjects
    this.camera.layers.enable(2)
    this.wantedOrbit([1.15, 1.75, 1.95], [0, 0.88, 0], 40)
    this.settleOrbit()
  }

  /** The pieces' places are replaced, not changed, on every frame. */
  track(poses: PiecePose[]) {
    this.subjects.poses = poses
  }

  get flying() {
    return this.flight !== null
  }

  /** Whose side of the board is at the bottom of the view from above. */
  near: 'w' | 'b' = 'w'

  get small() {
    return this.view === 'board' || this.view === 'ride'
  }

  go(view: ViewName, mount?: PieceId) {
    if (mount !== undefined) this.mount = mount
    if (view === this.view && mount === undefined && view !== 'room' && view !== 'overhead') {
      this.glance = { yaw: 0, pitch: 0, zoom: 1 }
      return
    }
    const before = this.view
    this.view = view
    this.drift = 0
    this.glance = { yaw: 0, pitch: 0, zoom: 1 }
    if (view === 'room') this.wantedOrbit([1.15, 1.75, 1.95], [0, 0.88, 0], 40)
    if (view === 'overhead') this.wantedOrbit([this.near === 'w' ? -0.02 : 0.02, 1.86, 0], [0, BOARD.top, 0], 40)
    if (view === 'room' || view === 'overhead') this.settleOrbit()
    if (view === 'white' || view === 'black') this.steadyEye.copy(this.subjects.eyes[view === 'white' ? 'w' : 'b']())
    this.depart(before)
  }

  /** Flies to a composed shot, which can then be turned like the room view. */
  shoot(shot: Shot, small: boolean) {
    const before = this.view
    this.view = 'room'
    this.wantedOrbit(shot.position, shot.target, shot.fov)
    this.settleOrbit()
    this.drift = shot.drift ?? 0
    this.depart(before, small)
  }

  /** Jumps to the end of any flight. */
  settle() {
    this.flight = null
    this.fade = 0
    this.settleOrbit()
    Object.assign(this.pose, this.aim())
    this.apply()
  }

  private depart(before: ViewName, smallShot = false) {
    const wasSmall = this.pose.position.y < BOARD.top + 0.13 && Math.max(Math.abs(this.pose.position.x), Math.abs(this.pose.position.z)) < 0.3
    const toSmall = this.small || smallShot
    const end = this.aim()
    const distance = end.position.distanceTo(this.pose.position)
    const ahead = new Vector3(0, 0, -1)
    const leave = new Vector3(0, wasSmall ? 0.3 : 0.12, 0)
    if (before === 'white' || before === 'black') leave.add(ahead.clone().applyQuaternion(this.pose.turn).multiplyScalar(0.25))
    const arrive = new Vector3(0, toSmall ? 0.34 : 0.1, 0)
    if (toSmall) arrive.add(ahead.clone().applyQuaternion(end.turn).setY(0).multiplyScalar(-0.16))
    if (this.view === 'white' || this.view === 'black') arrive.add(ahead.clone().applyQuaternion(end.turn).multiplyScalar(0.28))
    if (wasSmall && toSmall) {
      leave.multiplyScalar(0.35)
      arrive.multiplyScalar(0.35)
    }
    this.flight = {
      from: { position: this.pose.position.clone(), turn: this.pose.turn.clone(), fov: this.pose.fov },
      time: 0,
      length: this.calm ? 0.5 : toSmall && !wasSmall ? 3.1 : clamp(1.3 + distance * 0.32, 1.4, 3.2),
      leave,
      arrive,
      small: toSmall && !wasSmall ? 'in' : wasSmall && !toSmall ? 'out' : null,
    }
  }

  private wantedOrbit(position: readonly number[], target: readonly number[], fov: number) {
    this.wantedCentre.set(target[0], target[1], target[2])
    const d = new Vector3(position[0], position[1], position[2]).sub(this.wantedCentre)
    const radius = d.length()
    this.wanted = { yaw: Math.atan2(d.x, d.z), pitch: Math.asin(clamp(d.y / radius, -1, 1)), radius, fov }
  }

  private settleOrbit() {
    this.centre.copy(this.wantedCentre)
    this.orbit = { ...this.wanted }
  }

  /** Drag, in fractions of the screen height. */
  turn(dx: number, dy: number) {
    if (this.view === 'board') this.subjects.walker.look(dx * 2.4, dy * 2.4)
    else if (this.view === 'room' || this.view === 'overhead') {
      this.drift = 0
      this.wanted.yaw -= dx * 3.4
      this.wanted.pitch = clamp(this.wanted.pitch + dy * 2.6, -0.2, 1.53)
    } else {
      const wide = this.view === 'ride' ? Infinity : this.view === 'hall' ? 1.5 : 1.3
      this.glance.yaw = clamp(this.glance.yaw + dx * 2.2, -wide, wide)
      this.glance.pitch = clamp(this.glance.pitch + dy * 2.2, -1, 1.2)
    }
  }

  /** Wheel or pinch: above 1 moves away. */
  zoom(factor: number) {
    if (this.view === 'room' || this.view === 'overhead') this.wanted.radius = clamp(this.wanted.radius * factor, 0.045, 9)
    else this.glance.zoom = clamp(this.glance.zoom * factor, 0.45, 1.25)
  }

  update(dt: number) {
    const k = damp(9, dt)
    for (const key of ['yaw', 'pitch', 'radius', 'fov'] as const) this.orbit[key] = lerp(this.orbit[key], this.wanted[key], k)
    this.centre.lerp(this.wantedCentre, k)
    if (this.drift && !this.calm) this.wanted.yaw += this.drift * dt
    if (this.view === 'white' || this.view === 'black') this.steadyEye.lerp(this.subjects.eyes[this.view === 'white' ? 'w' : 'b'](), damp(4, dt))

    const end = this.aim()
    const f = this.flight
    if (!f) {
      Object.assign(this.pose, end)
      this.apply()
      return
    }
    f.time += dt
    const t = clamp(f.time / f.length)
    if (this.calm) {
      this.fade = 1 - Math.abs(t - 0.5) * 2
      const at = t < 0.5 ? f.from : end
      this.pose.position.copy(at.position)
      this.pose.turn.copy(at.turn)
      this.pose.fov = at.fov
    } else {
      // Going small, the last stretch slows to walking pace while the pieces grow around you.
      let u = smoother(t)
      if (f.small === 'in') u = 1 - Math.pow(1 - smooth(t), 2.1)
      if (f.small === 'out') u = Math.pow(smooth(t), 2.1)
      const [a, d] = [f.from.position, end.position]
      const b = a.clone().add(f.leave)
      const c = d.clone().add(f.arrive)
      const v = 1 - u
      const p = this.pose.position
        .set(0, 0, 0)
        .addScaledVector(a, v ** 3)
        .addScaledVector(b, 3 * v * v * u)
        .addScaledVector(c, 3 * v * u * u)
        .addScaledVector(d, u ** 3)
      this.avoidPeople(p, Math.min(1, u * v * 9))
      // Watch the place you are heading for, then settle into its own view.
      const focus = f.small === 'in' ? d.clone().lerp(new Vector3(0, BOARD.top, 0), 0.4) : new Vector3(0, BOARD.top + 0.06, 0)
      if (p.distanceTo(focus) > 0.03 && f.small) {
        const watch = lookTurn(p, focus)
        const first = f.from.turn.clone().slerp(watch, smooth(t / 0.4))
        this.pose.turn.copy(first.slerp(end.turn, smooth((t - 0.5) / 0.5)))
      } else this.pose.turn.copy(f.from.turn.clone().slerp(end.turn, smoother(t)))
      this.pose.fov = lerp(f.from.fov, end.fov, smooth(t))
    }
    if (t >= 1) {
      this.flight = null
      this.fade = 0
    }
    this.apply()
  }

  private apply() {
    const c = this.camera
    c.position.copy(this.pose.position)
    c.quaternion.copy(this.pose.turn)
    // On tall screens, widen so that the subject still fits across.
    const narrow = clamp(1.25 / c.aspect, 1, 1.75)
    const fov = (Math.atan(Math.tan((this.pose.fov * Math.PI) / 360) * narrow) * 360) / Math.PI
    if (Math.abs(c.fov - fov) > 0.001) {
      c.fov = fov
      c.updateProjectionMatrix()
    }
    c.updateMatrixWorld()
  }

  /** Where the current view wants the camera, right now. */
  private aim(): Pose {
    const { view, glance } = this
    if (view === 'room' || view === 'overhead') {
      const { yaw, pitch, fov } = this.orbit
      const out = new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      const position = this.centre.clone().addScaledVector(out, this.limit(this.centre, out, this.orbit.radius))
      this.avoidPeople(position, 1)
      const turn = view === 'overhead' && pitch > 1.5 ? this.straightDown(yaw) : lookTurn(position, this.centre)
      return { position, turn, fov }
    }
    if (view === 'board') {
      const w = this.subjects.walker
      return { position: new Vector3(w.x, w.eye, w.z), turn: yawPitch(w.yaw, w.pitch), fov: 66 }
    }
    if (view === 'hall') {
      return { position: new Vector3(0, HALL.floor + 2.05, 13.9), turn: yawPitch(glance.yaw, -0.035 + glance.pitch), fov: 41 * glance.zoom }
    }
    if (view === 'ride') {
      const p = this.subjects.poses[this.mount]
      const { color, type } = PIECES[this.mount]
      const position = new Vector3(p.x, p.y + PIECE[type].height + 0.009, p.z)
      return { position, turn: yawPitch((color === 'w' ? -1 : 1) * (Math.PI / 2) + glance.yaw, -0.2 + glance.pitch), fov: 64 * glance.zoom }
    }
    const forward = view === 'white' ? 1 : -1
    const position = this.steadyEye.clone()
    const down = Math.atan2(position.y - BOARD.top, Math.abs(position.x) + 0.12)
    // On a tall screen the controls cover the near edge of the board, so look further down.
    const tilt = 0.62 + 0.22 * clamp((1 - this.camera.aspect) / 0.5)
    return { position, turn: yawPitch((-forward * Math.PI) / 2 + glance.yaw, -down * tilt + glance.pitch), fov: 60 * glance.zoom }
  }

  /** The last few degrees before straight down, where "up" on the screen has to be chosen. */
  private straightDown(yaw: number) {
    const up = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3().crossVectors(up, UP), up, UP))
  }

  /** How far out an orbit can go before it meets a wall. The glass lets you through. */
  private limit(from: Vector3, out: Vector3, radius: number) {
    const gap = 0.14
    const hit = (o: number, d: number, lo: number, hi: number) => (d > 1e-6 ? (hi - o) / d : d < -1e-6 ? (lo - o) / d : Infinity)
    const half = ROOM.halfWidth - gap
    const toGlass = out.z > 0 ? (ROOM.glass - from.z) / out.z : Infinity
    const sides = hit(from.x, out.x, -half, half)
    const inRoom = Math.min(sides, hit(from.y, out.y, 0.12, ROOM.height - gap), hit(from.z, out.z, ROOM.back + gap, Infinity))
    if (inRoom < toGlass || radius < toGlass) return Math.min(radius, inRoom)
    const across = from.y + out.y * toGlass
    if (across > ROOM.paneHeight - 0.05) return Math.min(radius, toGlass - 0.05)
    const wide = HALL.halfWidth - gap
    return Math.min(radius, hit(from.x, out.x, -wide, wide), hit(from.y, out.y, HALL.floor + 0.3, HALL.floor + HALL.height - gap), (HALL.end - gap - from.z) / out.z)
  }

  /** Keeps the camera out of the players' heads and chests. */
  private avoidPeople(p: Vector3, amount: number) {
    for (const s of [-1, 1]) {
      const [x, y] = [s * (SEAT.hip - 0.06), clamp(p.y, 0.62, 1.2)]
      const d = new Vector3(p.x - x, p.y - y, p.z)
      const r = 0.31
      if (d.length() < r && d.length() > 1e-4) p.lerp(new Vector3(x, y, 0).add(d.setLength(r)), amount)
    }
  }
}

function yawPitch(yaw: number, pitch: number) {
  return new Quaternion().setFromAxisAngle(UP, yaw).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), pitch))
}
