// A posable figure: one skeleton driving the body and head meshes, with two-bone reaching for arms and
// legs, a gaze that shares itself between neck, head and eyes, eyelids, and finger shapes.

import { Bone, Group, Matrix4, Mesh, Object3D, Quaternion, Skeleton, SkinnedMesh, Vector3, type Material } from 'three'
import { bindFore, bindShin, bindThigh, bindUpper, bodyGeometry, boneSpecs, HEAD_AT, handChains, LENGTH } from './body'
import { EXPRESSIONS, EYE, eyeGeometry, headGeometry, lidGeometry } from './head'
import { clamp } from '../math'
import type { Person } from './people'

const CM = 0.01
export type Side = 'L' | 'R'
const sign = (side: Side) => (side === 'L' ? 1 : -1)
const vec = (p: readonly [number, number, number]) => new Vector3(p[0], p[1], p[2])
const X = new Vector3(1, 0, 0)

/** How far each joint bends, in radians: thumb [across, down, twist, bend, bend], fingers [three bends each]. */
export type HandShape = { thumb: number[]; fingers: number[][]; spread: number }

export const HANDS = {
  rest: { thumb: [0, 0.1, 0, 0.12, 0.12], fingers: [[0.12, 0.2, 0.12], [0.16, 0.24, 0.14], [0.2, 0.28, 0.16], [0.22, 0.3, 0.18]], spread: 0 },
  flat: { thumb: [-0.1, 0, 0, 0, 0], fingers: [[-0.12, -0.12, -0.16], [-0.12, -0.12, -0.16], [-0.1, -0.12, -0.16], [-0.08, -0.12, -0.16]], spread: 0.03 },
  open: { thumb: [0.18, 0.5, -0.35, 0.02, 0.1], fingers: [[0.42, 0.42, 0.3], [0.44, 0.46, 0.32], [0.62, 0.66, 0.4], [0.72, 0.7, 0.44]], spread: 0.02 },
  pinch: { thumb: [0.42, 0.62, -0.5, 0.14, 0.24], fingers: [[0.66, 0.62, 0.34], [0.7, 0.62, 0.34], [0.9, 0.82, 0.5], [1, 0.88, 0.5]], spread: 0 },
  fist: { thumb: [0.72, 0.7, -0.5, 0.42, 0.5], fingers: [[1.2, 1.35, 0.8], [1.25, 1.4, 0.8], [1.28, 1.4, 0.8], [1.3, 1.4, 0.8]], spread: -0.02 },
  cup: { thumb: [0.05, 0.25, -0.1, 0.1, 0.15], fingers: [[0.3, 0.3, 0.2], [0.32, 0.32, 0.2], [0.34, 0.34, 0.2], [0.36, 0.34, 0.2]], spread: 0 },
  hold: { thumb: [0.3, 0.75, -0.3, 0.2, 0.3], fingers: [[0.5, 0.75, 0.45], [0.52, 0.78, 0.45], [0.56, 0.8, 0.45], [0.6, 0.8, 0.45]], spread: 0 },
  shake: { thumb: [-0.05, 0.42, -0.2, 0.3, 0.35], fingers: [[0.32, 0.5, 0.3], [0.36, 0.55, 0.32], [0.42, 0.6, 0.34], [0.46, 0.62, 0.34]], spread: 0 },
  wave: { thumb: [-0.35, -0.05, 0, 0, 0], fingers: [[-0.2, -0.3, -0.3], [-0.2, -0.32, -0.32], [-0.2, -0.32, -0.32], [-0.2, -0.3, -0.3]], spread: 0.13 },
} satisfies Record<string, HandShape>
export type HandName = keyof typeof HANDS

export function mixHands(a: HandShape, b: HandShape, t: number): HandShape {
  const mix = (x: number, y: number) => x + (y - x) * t
  return {
    thumb: a.thumb.map((v, i) => mix(v, b.thumb[i])),
    fingers: a.fingers.map((f, i) => f.map((v, j) => mix(v, b.fingers[i][j]))),
    spread: mix(a.spread, b.spread),
  }
}

/** Local rotations of the 15 finger bones for a shape, thumb first. */
function digitTurns(shape: HandShape, s: number) {
  const out: Quaternion[] = []
  const t = -s
  const [across, down, twist, b1, b2] = shape.thumb
  // The thumb swings across under the palm, turning to face the fingertips.
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -t * across)
  q.multiply(new Quaternion().setFromAxisAngle(X, down)).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), t * twist))
  out.push(q)
  const bendAxis = new Vector3(0.45, -t * 0.89, 0).normalize()
  for (const b of [b1, b2]) out.push(new Quaternion().setFromAxisAngle(bendAxis, b))
  shape.fingers.forEach((bends, f) => {
    bends.forEach((bend, i) => {
      const turn = new Quaternion().setFromAxisAngle(X, bend)
      if (i === 0) turn.premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), t * shape.spread * (1.5 - f)))
      out.push(turn)
    })
  })
  return out
}

/** Where thumb, index and middle fingertips meet, in hand space (metres). */
export function pinchPoint(side: Side, shape: HandShape) {
  const s = sign(side)
  const turns = digitTurns(shape, s)
  const point = new Vector3()
  handChains(s).forEach((chain, f) => {
    if (f > 2) return
    const q = new Quaternion()
    const at = vec(chain.joints[0])
    chain.joints.forEach((j, i) => {
      q.multiply(turns[f * 3 + i])
      const next = chain.joints[i + 1] ?? chain.end
      at.add(vec(next).sub(vec(j)).applyQuaternion(q))
    })
    point.addScaledVector(at, f === 0 ? 0.5 : 0.25)
  })
  return point.multiplyScalar(CM)
}

/** A hand holding something of radius `r`: the finger pads just touch it. */
export function gripFor(side: Side, r: number): HandShape {
  const gap = (shape: HandShape) => {
    const turns = digitTurns(shape, sign(side))
    const tips = handChains(sign(side)).slice(0, 3).map((chain, f) => {
      const q = new Quaternion()
      const at = vec(chain.joints[0])
      chain.joints.forEach((j, i) => {
        q.multiply(turns[f * 3 + i])
        at.add(vec(chain.joints[i + 1] ?? chain.end).sub(vec(j)).applyQuaternion(q))
      })
      return at
    })
    return tips[0].distanceTo(tips[1].add(tips[2]).multiplyScalar(0.5)) * CM
  }
  const wanted = r * 2 + 0.0125
  let [lo, hi] = [-0.4, 1.6]
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2
    if (gap(mixHands(HANDS.open, HANDS.pinch, mid)) > wanted) lo = mid
    else hi = mid
  }
  return mixHands(HANDS.open, HANDS.pinch, hi)
}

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
  breath: number
}

export class Figure {
  readonly root = new Group()
  readonly bones: Record<string, Bone> = {}
  private readonly skeleton: Skeleton
  private readonly heads: SkinnedMesh[] = []
  private readonly eyes: Mesh[] = []
  private readonly lids: Mesh[] = []

  /** One mesh per entry: how detailed, which render layer it is on, and whether it is the one that casts shadows. */
  constructor(person: Person, material: Material, meshes: { detail: number; layer: number; shadow: boolean }[]) {
    const specs = boneSpecs(person.build)
    const bones = specs.map((spec) => {
      const bone = new Bone()
      bone.name = spec.name
      this.bones[spec.name] = bone
      return bone
    })
    specs.forEach((spec, i) => {
      const parent = spec.parent < 0 ? null : specs[spec.parent]
      const at = vec(spec.at)
      if (parent) at.sub(vec(parent.at))
      bones[i].position.copy(at.multiplyScalar(CM))
      if (parent) bones[spec.parent].add(bones[i])
    })
    this.root.add(bones[0])
    this.root.updateMatrixWorld(true)
    this.skeleton = new Skeleton(bones)
    const id = (name: string) => specs.findIndex((b) => b.name === name)

    const place = (o: Object3D, layer: number) => o.layers.set(layer)
    for (const { detail, layer, shadow } of meshes) {
      const body = new SkinnedMesh(bodyGeometry(person, detail), material)
      const head = new SkinnedMesh(
        headGeometry(person.face, { chest: id('chest'), neck: id('neck'), head: id('head') }, detail).translate(HEAD_AT[0] * CM, HEAD_AT[1] * CM, HEAD_AT[2] * CM),
        material,
      )
      for (const mesh of [body, head]) {
        mesh.castShadow = shadow
        mesh.receiveShadow = !shadow
        mesh.frustumCulled = false
        mesh.bind(this.skeleton, new Matrix4())
        place(mesh, layer)
        this.root.add(mesh)
      }
      this.heads.push(head)
      if (!shadow || meshes.length === 1) {
        const [eye, lid] = [eyeGeometry(person.iris), lidGeometry(person.face.skin)]
        for (const s of [-1, 1]) {
          const at = new Vector3(s * EYE.x * person.face.width, EYE.y, EYE.z).multiplyScalar(CM)
          const ball = new Mesh(eye, material)
          const cover = new Mesh(lid, material)
          for (const part of [ball, cover]) {
            part.position.copy(at)
            part.receiveShadow = true
            place(part, layer)
            // Eyes are cheap enough to share with the reflection.
            part.layers.enable(1)
            this.bones.head.add(part)
          }
          this.eyes.push(ball)
          this.lids.push(cover)
        }
      }
    }
  }

  /** Hides the face when looking out through its eyes. */
  showHead(visible: boolean) {
    for (const part of [...this.heads, ...this.eyes, ...this.lids]) part.visible = visible
  }

  get eyePoint() {
    return new Vector3(0, EYE.y * CM, (EYE.z + 2.2) * CM).applyMatrix4(this.bones.head.matrixWorld)
  }

  /** Sets the spine. `u` 0..1 adds the stretch needed to reach across the table with the right arm. */
  private spine(st: Stance, u: number) {
    const b = this.bones
    const lean = st.lean + (1.02 - st.lean) * u
    const twist = st.twist + 0.42 * u
    b.hips.position.set(0, st.rise + u * 0.035, st.forward + u * 0.07)
    const e = (bone: Bone, share: number, turn: number, tip: number) => {
      bone.rotation.set(lean * share, twist * turn, -st.roll * tip, 'YXZ')
    }
    e(b.hips, 0.3, 0.1, 0.2)
    e(b.spine, 0.42, 0.45, 0.4)
    e(b.chest, 0.28, 0.45, 0.4)
    b.chest.rotation.x -= st.breath * 0.012
    b.clavL.rotation.set(0, 0, st.breath * 0.02)
    // The reaching shoulder slides forward.
    b.clavR.rotation.set(0, u * 0.42, -st.breath * 0.02 - u * 0.06)
  }

  private shoulderAt(side: Side) {
    const b = this.bones
    b.hips.updateWorldMatrix(true, true)
    return b[`upper${side}`].getWorldPosition(new Vector3())
  }

  /** How much stretch (0..1) the right arm needs to put the wrist at a world point. */
  stretchFor(st: Stance, wrist: Vector3) {
    const far = (u: number) => {
      this.spine(st, u)
      return this.shoulderAt('R').distanceTo(wrist) > (LENGTH.upper + LENGTH.fore) * CM * 0.965
    }
    if (!far(0)) return 0
    let [lo, hi] = [0, 1]
    for (let i = 0; i < 9; i++) {
      const mid = (lo + hi) / 2
      if (far(mid)) lo = mid
      else hi = mid
    }
    return hi
  }

  /** Poses the spine, head and legs. Arms follow in `arm`, because they may rest on the head. */
  torso(st: Stance, stretch: number, gaze: Vector3) {
    const b = this.bones
    this.spine(st, stretch)
    b.neck.rotation.set(0, 0, 0)
    b.head.rotation.set(0, 0, 0)
    b.hips.updateWorldMatrix(true, true)

    // Look: the wanted head direction, relative to the chest, shared by neck and head.
    const chest = b.chest.getWorldQuaternion(new Quaternion())
    const from = this.eyePoint
    const local = gaze.clone().sub(from).applyQuaternion(chest.invert())
    const yaw = clamp(Math.atan2(local.x, local.z), -1.2, 1.2)
    const pitch = clamp(Math.atan2(-local.y, Math.hypot(local.x, local.z)), -0.9, 1.25)
    const turnY = yaw * st.follow * 0.92
    const turnX = clamp(pitch * st.follow * 0.72 + st.nod, -0.75, 0.95)
    b.neck.rotation.set(turnX * 0.45, turnY * 0.4, -st.tilt * 0.4, 'YXZ')
    b.head.rotation.set(turnX * 0.55, turnY * 0.6, -st.tilt * 0.6, 'YXZ')
    b.neck.updateWorldMatrix(true, true)

    // Eyes take up what is left.
    const head = b.head.getWorldQuaternion(new Quaternion()).invert()
    let down = 0
    for (const eye of this.eyes) {
      const to = gaze.clone().sub(eye.getWorldPosition(new Vector3())).applyQuaternion(head)
      const ey = clamp(Math.atan2(to.x, to.z), -0.5, 0.5)
      down = clamp(Math.atan2(-to.y, Math.hypot(to.x, to.z)), -0.35, 0.5)
      eye.rotation.set(down, ey, 0, 'YXZ')
    }
    // Lids ride on the eyeballs, so looking down half closes them.
    const open = -0.3 * st.lids + Math.max(0, down) * 0.62
    const angle = st.lids < 0.5 ? 0.44 + (open - 0.44) * clamp(st.lids * 2) : open
    for (const lid of this.lids) lid.rotation.x = clamp(angle, -0.6, 0.44)
    const amounts = { smile: st.smile, wide: st.wide, sorrow: st.sorrow }
    for (const mesh of this.heads) EXPRESSIONS.forEach((name, i) => (mesh.morphTargetInfluences![i] = amounts[name]))
  }

  /** Reaches with one arm. Returns how far the wrist falls short, in metres. */
  arm(side: Side, target: ArmTarget) {
    const s = sign(side)
    const b = this.bones
    const world = this.root.getWorldQuaternion(new Quaternion())
    const pole = target.pole.clone().applyQuaternion(world)
    const miss = limbTo(b[`upper${side}`], b[`fore${side}`], target.wrist, pole, LENGTH.upper * CM, LENGTH.fore * CM, vec(bindUpper(s)), vec(bindFore(s)), target.turn, target.floor, s)
    setWorldTurn(b[`hand${side}`], target.turn)
    digitTurns(target.shape, s).forEach((q, i) => b[`f${side}${Math.floor(i / 3)}${i % 3}`].quaternion.copy(q))
    return miss
  }

  /** Puts a foot down, given in the root's own space. */
  leg(side: Side, ankle: Vector3, knee: Vector3) {
    const s = sign(side)
    const b = this.bones
    const world = this.root.getWorldQuaternion(new Quaternion())
    const at = ankle.clone().applyMatrix4(this.root.matrixWorld)
    limbTo(b[`thigh${side}`], b[`shin${side}`], at, knee.clone().applyQuaternion(world), LENGTH.thigh * CM, LENGTH.shin * CM, vec(bindThigh(s)), vec(bindShin))
    setWorldTurn(b[`foot${side}`], world.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), s * 0.14)))
  }

  dispose() {
    this.skeleton.dispose()
    this.root.traverse((o) => {
      if (o instanceof Mesh) o.geometry.dispose()
    })
  }
}

function setWorldTurn(bone: Object3D, turn: Quaternion) {
  bone.parent!.updateWorldMatrix(true, false)
  bone.quaternion.copy(bone.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(turn))
  bone.updateWorldMatrix(false, true)
}

/** Two-bone reach: bends `upper` and `lower` so the chain ends at `target`, bulging towards `pole`. */
function limbTo(
  upper: Bone,
  lower: Bone,
  target: Vector3,
  pole: Vector3,
  a: number,
  b: number,
  bindA: Vector3,
  bindB: Vector3,
  endTurn?: Quaternion,
  floor?: number,
  outward = 1,
) {
  const start = upper.getWorldPosition(new Vector3())
  const axis = target.clone().sub(start)
  const distance = axis.length()
  const d = clamp(distance, Math.abs(a - b) + 0.01, (a + b) * 0.998)
  axis.normalize()
  const along = (a * a - b * b + d * d) / (2 * d)
  const out = pole.clone().addScaledVector(axis, -pole.dot(axis)).normalize()
  const bulge = Math.sqrt(Math.max(0, a * a - along * along))
  if (floor !== undefined) {
    // Swing the elbow outwards until it rests on the table instead of passing through it.
    const swing = new Quaternion().setFromAxisAngle(axis, outward * 0.07)
    const height = start.y + axis.y * along
    for (let i = 0; i < 36 && height + out.y * bulge < floor; i++) out.applyQuaternion(swing)
  }
  const elbow = start.clone().addScaledVector(axis, along).addScaledVector(out, bulge)
  const end = start.clone().addScaledVector(axis, d)
  const dirA = elbow.clone().sub(start).normalize()
  const dirB = end.clone().sub(elbow).normalize()
  const bindNormal = new Vector3().crossVectors(bindA, bindB)
  const normal = new Vector3().crossVectors(dirA, dirB)
  if (normal.lengthSq() < 1e-6) normal.crossVectors(dirA, out)
  const turnA = frame(dirA, normal).multiply(frame(bindA, bindNormal).invert())
  const turnB = frame(dirB, normal).multiply(frame(bindB, bindNormal).invert())
  if (endTurn) {
    // The forearm takes up part of the wrist's roll, as real ones do.
    const mine = X.clone().applyQuaternion(turnB)
    const wanted = X.clone().applyQuaternion(endTurn)
    for (const v of [mine, wanted]) v.addScaledVector(dirB, -v.dot(dirB)).normalize()
    const roll = Math.atan2(new Vector3().crossVectors(mine, wanted).dot(dirB), mine.dot(wanted))
    turnB.premultiply(new Quaternion().setFromAxisAngle(dirB, clamp(roll, -1.9, 1.9) * 0.55))
  }
  setWorldTurn(upper, turnA)
  setWorldTurn(lower, turnB)
  return Math.max(0, distance - d)
}
