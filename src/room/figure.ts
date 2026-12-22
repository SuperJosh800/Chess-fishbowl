// A posable person: one skeleton driving skin, eyes, hair and clothes, with two-bone reaching for arms and
// legs, a gaze that shares itself between neck, head and eyes, lids, expressions, and hands that hold things.

import { Bone, Group, Matrix4, Quaternion, Skeleton, SkinnedMesh, Vector3, type BufferGeometry, type Object3D } from 'three'
import type { Assets, Measures } from './assets'
import { personMaterials, type PersonMaterials } from './flesh'
import { clamp, smooth } from './math'
import type { Look } from './people'

export type Side = 'L' | 'R'
const sign = (side: Side) => (side === 'L' ? 1 : -1)
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)

/**
 * Turns of the fifteen finger bones, thumb first, in hand space: wrist at the origin, fingers along +z, the back
 * of the hand up. They are for a right hand; a left hand mirrors them.
 */
export type HandShape = Quaternion[]
export type HandName = 'rest' | 'flat' | 'fist' | 'loose' | 'cup' | 'wave' | 'shake' | 'hold'
/** Hands that touch something, solved together with their place: on the face, on each other, in a handshake. */
export type TouchName = 'think' | 'prop' | 'brow' | 'cover' | 'shake' | 'under' | 'over'
export type Touch = { wrist: Vector3; turn: Quaternion; shape: HandShape }
/** Fingers round the neck of a piece, and where that neck is in hand space. */
export type Grip = { at: Vector3; openAt: Vector3; closed: HandShape; open: HandShape }

export const mixHands = (a: HandShape, b: HandShape, t: number): HandShape => (t <= 0 ? a : t >= 1 ? b : a.map((q, i) => q.clone().slerp(b[i], t)))

/** Hand orientation from where the fingers point and which way the palm faces. */
export function handTurn(fingers: Vector3, palm: Vector3) {
  const z = fingers.clone().normalize()
  const y = palm.clone().negate()
  y.addScaledVector(z, -y.dot(z)).normalize()
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3().crossVectors(y, z), y, z))
}

const frame = (dir: Vector3, normal: Vector3, out = new Quaternion()) => {
  const n = normal.clone().addScaledVector(dir, -normal.dot(dir)).normalize()
  return out.setFromRotationMatrix(new Matrix4().makeBasis(n, dir, new Vector3().crossVectors(n, dir)))
}

/** The part of a turn that goes round an axis. */
const rollOf = (q: Quaternion, axis: Vector3) => {
  const angle = 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w)
  return Math.atan2(Math.sin(angle), Math.cos(angle))
}

export type ArmTarget = { wrist: Vector3; turn: Quaternion; shape: HandShape; /** Where the elbow leans, in the figure's own axes. */ pole: Vector3; /** The elbow stays above this height, as on a table top. */ floor?: number }

export type Stance = {
  /** Radians the torso leans forward, turns to its left, and tips to its left. */
  lean: number
  twist: number
  roll: number
  /** Metres the hips move forward and up from the chair. */
  forward: number
  rise: number
  /** Extra nod and sideways tilt of the head, radians. */
  nod: number
  tilt: number
  /** 1 = follow the gaze target fully with the head. */
  follow: number
  /** 0 closed, 1 relaxed, 1.3 wide. */
  lids: number
  smile: number
  wide: number
  sorrow: number
  focus: number
  breath: number
}

/** Which of a mesh's levels to draw, 0 the finest; the render layer; whether it is the one that casts shadows. */
export type Part = { level: number; layer: number; shadow: boolean }

export class Figure {
  readonly root = new Group()
  readonly bones: Record<string, Bone> = {}
  readonly shapes: Record<HandName, HandShape>
  readonly grips: Record<string, Grip>
  private readonly touches: Record<TouchName, Touch>
  /** Bones in the order the meshes number them. */
  readonly order: Bone[]
  private readonly rest: Record<string, Vector3> = {}
  /** Knuckles, finger joints and tips of a right hand laid flat, in hand space: four to a finger, thumb first. */
  private readonly digits: Vector3[]
  private readonly canon: Record<Side, Quaternion>
  private readonly bend: Measures['bend']
  private readonly skeleton: Skeleton
  private readonly materials: PersonMaterials
  private readonly meshes: SkinnedMesh[] = []
  private readonly heads: SkinnedMesh[] = []
  /** Meshes near enough to be worth full detail, and what to draw instead on slow machines. */
  private readonly swaps: { mesh: SkinnedMesh; full: BufferGeometry; light: BufferGeometry }[] = []

  private readonly slide: number

  constructor(assets: Assets, look: Look, parts: Part[]) {
    this.slide = look.slide ?? 0
    const { figure, meshes } = assets.person(look.name)
    this.bend = figure.bend
    this.order = figure.bones.map(({ name, parent, at }) => {
      const bone = new Bone()
      bone.name = name
      this.bones[name] = bone
      this.rest[name] = new Vector3(...at)
      bone.position.copy(this.rest[name])
      if (parent >= 0) {
        const up = figure.bones[parent].name
        bone.position.sub(this.rest[up])
        this.bones[up].add(bone)
      }
      return bone
    })
    this.root.add(this.order[0])
    this.root.updateMatrixWorld(true)
    this.skeleton = new Skeleton(this.order)

    const turns = (list: number[][]) => list.map(([x, y, z, w]) => new Quaternion(x, y, z, w).normalize())
    this.canon = { L: new Quaternion(...figure.hands.canon.L), R: new Quaternion(...figure.hands.canon.R) }
    this.shapes = Object.fromEntries(Object.entries(figure.hands.shapes).map(([k, v]) => [k, turns(v)])) as Record<HandName, HandShape>
    this.grips = Object.fromEntries(
      Object.entries(figure.hands.grips).map(([k, g]) => [k, { at: new Vector3(...g.at), openAt: new Vector3(...g.openAt), closed: turns(g.closed), open: turns(g.open) }]),
    )

    this.touches = Object.fromEntries(
      Object.entries(figure.hands.poses).map(([k, p]) => [k, { wrist: new Vector3(...p.wrist), turn: new Quaternion(...p.turn), shape: turns(p.shape) }]),
    ) as Record<TouchName, Touch>

    const flat = this.canon.R.clone().invert()
    this.digits = [0, 1, 2, 3, 4].flatMap((f) =>
      [this.rest[`fR${f}0`], this.rest[`fR${f}1`], this.rest[`fR${f}2`], new Vector3(...figure.tips[`R${f}`])].map((p) => p.clone().sub(this.rest.handR).applyQuaternion(flat)),
    )

    const m = (this.materials = personMaterials(assets, look, figure))
    const finest = (name: string, level: number): BufferGeometry => {
      for (let i = level; i >= 0; i--) {
        const g = meshes.get(`${name}${i}`)
        if (g) return g
      }
      throw new Error(`${look.name} has no ${name}`)
    }
    for (const { level, layer, shadow } of parts) {
      const hair = level === 0 ? 'hair' : 'hairLight'
      const add = (geometry: BufferGeometry, material: PersonMaterials['skin']) => {
        const mesh = new SkinnedMesh(geometry, material)
        mesh.castShadow = shadow
        mesh.receiveShadow = !shadow || parts.length === 1
        mesh.frustumCulled = false
        mesh.bind(this.skeleton, new Matrix4())
        mesh.layers.set(layer)
        this.root.add(mesh)
        this.meshes.push(mesh)
        return mesh
      }
      const near = [add(finest('skin', level), m.skin), add(finest('eyes', level), m.eyes), add(finest(hair, 0), m.hair), add(finest('cloth', level), m.cloth)]
      this.heads.push(near[1], near[2])
      if (level === 0) ['skin', 'eyes', 'hairLight', 'cloth'].forEach((name, i) => this.swaps.push({ mesh: near[i], full: near[i].geometry, light: finest(name, name === 'hairLight' ? 0 : 1) }))
    }
  }

  /** A solved touch for one hand; they are kept for the right one. */
  touch(name: TouchName, side: Side): Touch {
    const { wrist: w, turn: q, shape } = this.touches[name]
    return side === 'R' ? { wrist: w.clone(), turn: q.clone(), shape } : { wrist: new Vector3(-w.x, w.y, w.z), turn: new Quaternion(q.x, -q.y, -q.z, q.w), shape }
  }

  /** Where the knuckles, joints and tips of a hand are, given where its wrist is. */
  fingers(side: Side, wrist: Vector3, turn: Quaternion, shape: HandShape) {
    const out: Vector3[] = []
    for (let f = 0; f < 5; f++) {
      const at = this.digits[f * 4].clone()
      const way = new Quaternion()
      out.push(at.clone())
      for (let i = 0; i < 3; i++) {
        way.multiply(shape[f * 3 + i])
        at.add(this.digits[f * 4 + i + 1].clone().sub(this.digits[f * 4 + i]).applyQuaternion(way))
        out.push(at.clone())
      }
    }
    for (const p of out) {
      if (side === 'L') p.x = -p.x
      p.applyQuaternion(turn).add(wrist)
    }
    return out
  }

  /** A point given in hand space, in the room. */
  handPoint(side: Side, at: Vector3) {
    return at.clone().applyQuaternion(this.canon[side]).applyMatrix4(this.bones[`hand${side}`].matrixWorld)
  }

  /** Full detail, or less of it for slow machines. */
  detail(full: boolean) {
    for (const s of this.swaps) {
      const next = full ? s.full : s.light
      if (s.mesh.geometry === next) continue
      const [names, amounts] = [Object.keys(s.mesh.morphTargetDictionary ?? {}), s.mesh.morphTargetInfluences ?? []]
      s.mesh.geometry = next
      s.mesh.updateMorphTargets()
      this.set(Object.fromEntries(names.map((name, i) => [name, amounts[i]])), [s.mesh])
    }
  }

  /** Hides the head when looking out through its eyes; the hands, drawn with it, stay. */
  showHead(visible: boolean) {
    for (const mesh of this.heads) mesh.visible = visible
    this.materials.face.headless.value = visible ? 0 : 1
  }

  get eyePoint() {
    const { eyeL, eyeR, head } = this.rest
    return eyeL.clone().add(eyeR).multiplyScalar(0.5).sub(head).add(new Vector3(0, 0, 0.016)).applyMatrix4(this.bones.head.matrixWorld)
  }

  /** Sets the spine. `u` 0..1.15 adds the stretch needed to reach across the table with the right arm. */
  private spine(st: Stance, u: number) {
    const b = this.bones
    const lean = st.lean + (Math.max(1.02, st.lean) - st.lean) * u
    const twist = st.twist + 0.38 * u
    // A long reach lifts the player off the chair, as it does in life.
    b.hips.rotation.set(lean * 0.3 - 0.12, twist * 0.1, -st.roll * 0.2, 'YXZ')
    const joints = new Vector3().addVectors(this.rest.thighL, this.rest.thighR).multiplyScalar(0.5).sub(this.rest.hips)
    b.hips.position.set(0, st.rise + smooth(u / 0.85) * 0.17, st.forward + u * this.slide).sub(joints.applyQuaternion(b.hips.quaternion))
    b.spine.rotation.set(lean * 0.4 + 0.12, twist * 0.45, -st.roll * 0.4, 'YXZ')
    b.chest.rotation.set(lean * 0.3 - st.breath * 0.01, twist * 0.45, -st.roll * 0.4, 'YXZ')
    b.clavL.rotation.set(0, 0, st.breath * 0.012)
    // The reaching shoulder slides forward.
    b.clavR.rotation.set(0, u * 0.42, -st.breath * 0.012 - u * 0.05)
  }

  private length(from: string, to: string) {
    return this.rest[from].distanceTo(this.rest[to])
  }

  /** How much stretch (0..1.15) the right arm needs to put the wrist at a world point. */
  stretchFor(st: Stance, wrist: Vector3) {
    const most = (this.length('upperR', 'foreR') + this.length('foreR', 'handR')) * 0.96
    const gap = (u: number) => {
      this.spine(st, u)
      this.bones.hips.updateWorldMatrix(true, true)
      return this.bones.upperR.getWorldPosition(new Vector3()).distanceTo(wrist) - most
    }
    if (gap(0) <= 0) return 0
    // Leaning further helps only so far: past that the shoulder sinks away again.
    let hi = 1.15
    for (let u = 1.1; gap(hi) > 0 && u > 0.8; u -= 0.05) if (gap(u) < gap(hi)) hi = u
    let lo = 0
    for (let i = 0; i < 9 && gap(hi) <= 0.0005; i++) {
      const mid = (lo + hi) / 2
      if (gap(mid) > 0) lo = mid
      else hi = mid
    }
    return hi
  }

  /** Poses the spine, head and face. Arms follow in `arm`, because they may rest on the head. */
  torso(st: Stance, stretch: number, gaze: Vector3) {
    const b = this.bones
    this.spine(st, stretch)
    for (const name of ['neck', 'neck2', 'head']) b[name].rotation.set(0, 0, 0)
    b.hips.updateWorldMatrix(true, true)

    // Look: the wanted head direction, relative to the chest, shared by neck and head.
    const level = this.root.getWorldQuaternion(new Quaternion()).invert()
    const chest = b.chest.getWorldQuaternion(new Quaternion()).premultiply(level)
    const bent = new Vector3(0, 0, 1).applyQuaternion(chest)
    const to = gaze.clone().sub(this.eyePoint).applyQuaternion(level)
    // Something straight below has no left or right.
    const yaw = clamp(Math.atan2(to.x, Math.max(to.z, 0.02)) * smooth(Math.hypot(to.x, to.z) / 0.15) - Math.atan2(bent.x, bent.z), -1.2, 1.2)
    const pitch = clamp(Math.atan2(-to.y, Math.hypot(to.x, to.z)), -0.9, 1.25)
    const turnY = yaw * st.follow * 0.85
    // The eyes do a good part of looking down, so that nobody sits with their nose on the board.
    const turnX = clamp((pitch > 0 ? 0.55 : 0.8) * pitch * st.follow - Math.atan2(-bent.y, bent.z) * 0.92 + st.nod, -0.75, 0.8)
    for (const [name, x, y] of [['neck', 0.36, 0.25], ['neck2', 0.22, 0.25], ['head', 0.42, 0.5]] as const) b[name].rotation.set(turnX * x, turnY * y, -st.tilt * x, 'YXZ')
    b.neck.updateWorldMatrix(true, true)

    // Eyes take up what is left.
    const face = this.materials.face
    const head = b.head.getWorldQuaternion(new Quaternion()).invert()
    let down = 0
    ;['eyeL', 'eyeR'].forEach((name, i) => {
      const eye = b[name]
      const to = gaze.clone().sub(eye.getWorldPosition(new Vector3())).applyQuaternion(head)
      const across = clamp(Math.atan2(to.x, to.z), -0.5, 0.5)
      down = clamp(Math.atan2(-to.y, Math.hypot(to.x, to.z)), -0.35, 0.55)
      eye.rotation.set(down, across, 0, 'YXZ')
      face.eyeTo.value[i].set(0, 0, 1).applyQuaternion(eye.quaternion)
    })
    face.headBack.value.setFromMatrix4(new Matrix4().makeRotationFromQuaternion(head.multiply(this.root.getWorldQuaternion(new Quaternion()))))
    // Lids ride on the eyeballs, so looking down half closes them.
    const shut = clamp(1.1 - st.lids) + Math.max(0, down) * 1.25 * clamp(st.lids)
    face.shut.value = clamp(shut)
    const amounts: Record<string, number> = {
      blink: clamp(shut),
      smile: st.smile,
      sorrow: st.sorrow,
      focus: st.focus,
      wide: clamp(st.wide + Math.max(0, st.lids - 1) * 1.5 - Math.max(0, down) * 0.4),
    }
    this.set(amounts)
  }

  private set(amounts: Record<string, number>, meshes = this.meshes) {
    for (const mesh of meshes) {
      const names = mesh.morphTargetDictionary
      if (names) for (const name in amounts) if (name in names) mesh.morphTargetInfluences![names[name]] = amounts[name]
    }
  }

  /** Reaches with one arm. Returns how far the wrist falls short, in metres. */
  arm(side: Side, target: ArmTarget) {
    const b = this.bones
    const hand = this.canon[side].clone().invert().premultiply(target.turn)
    const pole = target.pole.clone().applyQuaternion(this.root.getWorldQuaternion(new Quaternion()))
    const reached = this.limb(`upper${side}`, `fore${side}`, `hand${side}`, target.wrist, pole, target.floor, sign(side))

    // The shoulder end of the upper arm takes up part of its roll, and the forearm shares the wrist's.
    const clav = b[`clav${side}`].getWorldQuaternion(new Quaternion())
    const upperAxis = this.rest[`fore${side}`].clone().sub(this.rest[`upper${side}`]).normalize()
    const foreAxis = this.rest[`hand${side}`].clone().sub(this.rest[`fore${side}`]).normalize()
    const about = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle)
    const roll = rollOf(clav.invert().multiply(reached.upper), upperAxis)
    setWorldTurn(b[`upper${side}`], reached.upper.clone().multiply(about(upperAxis, -roll * 0.5)))
    setWorldTurn(b[`upperTwist${side}`], reached.upper)
    const wrist = clamp(rollOf(reached.lower.clone().invert().multiply(hand), foreAxis), -2.2, 2.2)
    setWorldTurn(b[`fore${side}`], reached.lower.clone().multiply(about(foreAxis, wrist * 0.25)))
    setWorldTurn(b[`foreTwist${side}`], reached.lower.clone().multiply(about(foreAxis, wrist * 0.7)))
    setWorldTurn(b[`hand${side}`], hand)

    const back = this.canon[side].clone().invert()
    target.shape.forEach((q, i) => {
      const turn = side === 'R' ? q.clone() : new Quaternion(q.x, -q.y, -q.z, q.w)
      b[`f${side}${Math.floor(i / 3)}${i % 3}`].quaternion.copy(turn.premultiply(this.canon[side]).multiply(back))
    })

    // Sleeves were draped with the arm folded up and stretched out as well.
    const { seated, folded, reaching } = this.bend
    this.set({ [`fold${side}`]: clamp((reached.bend - seated) / (folded - seated || 1)), [`reach${side}`]: clamp((seated - reached.bend) / (seated - reaching || 1)) })
    return reached.miss
  }

  /** Puts a foot down, given in the root's own space. */
  leg(side: Side, ankle: Vector3, knee: Vector3) {
    const world = this.root.getWorldQuaternion(new Quaternion())
    const at = ankle.clone().applyMatrix4(this.root.matrixWorld)
    const { upper, lower, bend } = this.limb(`thigh${side}`, `shin${side}`, `foot${side}`, at, knee.clone().applyQuaternion(world))
    // Clothes were draped for sitting; they hang straight again on straight legs.
    if (side === 'L') this.set({ stand: smooth(1.15 - bend) })
    setWorldTurn(this.bones[`thigh${side}`], upper)
    setWorldTurn(this.bones[`shin${side}`], lower)
    setWorldTurn(this.bones[`foot${side}`], world.multiply(new Quaternion().setFromAxisAngle(Y, sign(side) * 0.15)))
  }

  /** Two-bone reach: turns that end the chain at `target`, bulging towards `pole`. */
  private limb(upper: string, lower: string, end: string, target: Vector3, pole: Vector3, floor?: number, outward = 1) {
    const bindA = this.rest[lower].clone().sub(this.rest[upper])
    const bindB = this.rest[end].clone().sub(this.rest[lower])
    const [a, b] = [bindA.length(), bindB.length()]
    const start = this.bones[upper].getWorldPosition(new Vector3())
    const axis = target.clone().sub(start)
    const distance = axis.length()
    const d = clamp(distance, Math.abs(a - b) + 0.01, (a + b) * 0.998)
    axis.normalize()
    const along = (a * a - b * b + d * d) / (2 * d)
    const out = pole.clone().addScaledVector(axis, -pole.dot(axis)).normalize()
    const bulge = Math.sqrt(Math.max(0, a * a - along * along))
    if (floor !== undefined) {
      // Swing the elbow outwards until it rests on the table instead of passing through it.
      const height = start.y + axis.y * along
      const side = new Vector3().crossVectors(axis, out)
      const most = Math.hypot(out.y, side.y)
      const need = clamp((floor - height) / (bulge * most || 1), -1, 1)
      if (out.y * bulge + height < floor) {
        const top = Math.atan2(side.y, out.y)
        const off = Math.acos(need)
        // Of the two ways up, the one met first when swinging outwards.
        const turn = Math.min(...[top - off, top + off].map((x) => (outward * x + 4 * Math.PI) % (2 * Math.PI)))
        out.applyQuaternion(new Quaternion().setFromAxisAngle(axis, outward * turn))
      }
    }
    const elbow = start.clone().addScaledVector(axis, along).addScaledVector(out, bulge)
    const tip = start.clone().addScaledVector(axis, d)
    const dirA = elbow.clone().sub(start).normalize()
    const dirB = tip.sub(elbow).normalize()
    const bindNormal = new Vector3().crossVectors(bindA, bindB)
    const normal = new Vector3().crossVectors(dirA, dirB)
    if (normal.lengthSq() < 1e-6) normal.crossVectors(dirA, X)
    return {
      upper: frame(dirA, normal).multiply(frame(bindA.normalize(), bindNormal).invert()),
      lower: frame(dirB, normal).multiply(frame(bindB.normalize(), bindNormal).invert()),
      bend: Math.acos(clamp(dirA.dot(dirB), -1, 1)),
      miss: Math.max(0, distance - d),
    }
  }

  dispose() {
    this.skeleton.dispose()
    for (const key of ['skin', 'eyes', 'hair', 'cloth'] as const) this.materials[key].dispose()
  }
}

function setWorldTurn(bone: Object3D, turn: Quaternion) {
  bone.parent!.updateWorldMatrix(true, false)
  bone.quaternion.copy(bone.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(turn))
  bone.updateWorldMatrix(false, true)
}
