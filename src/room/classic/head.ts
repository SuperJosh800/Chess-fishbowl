// Heads, sculpted as signed distances in centimetres. The origin is where the skull meets the neck,
// +z is the way the face looks and +x is the person's own left.

import { BufferAttribute, BufferGeometry, Color } from 'three'
import { axis, carve, ellipsoid, intersect, limb, sculpt, sphere, union, type P3, type SculptPart } from './sdf'
import { clamp, lerp, smooth, step } from '../math'

/** How far the corners of the mouth rise, per centimetre squared from the middle. */
const MOUTH_LIFT = 0.055
const CM = 0.01

export type Face = {
  skin: number
  lips: number
  /** Overall width, jaw width and cheek fullness, 1 = average. */
  width: number
  jaw: number
  cheek: number
  noseWidth: number
  noseLength: number
  brow: number
  /** Height of the eye opening and upward slant of its outer corner. */
  eyeHeight: number
  eyeSlant: number
  beard: number
  hair: 'swept' | 'fringe' | 'cropped' | 'long'
  hairColor: number
}

export const EYE = { x: 3.15, y: 6.75, z: 6.75, radius: 1.24 }

function skinShape(f: Face) {
  return (px: number, y: number, z: number) => {
    const x = Math.abs(px) / f.width
    let d = ellipsoid(x, y, z, [0, 9.6, -0.9], [7.4, 8.9, 9.3])
    d = union(d, ellipsoid(x, y, z, [0, 3.9, 2], [6.0, 8.4, 6.6]), 2.5)
    d = union(d, limb(x, y, z, [4.6 * f.jaw, 1.9, 0.4], [1.5, -3.6, 6.2], 1.6, 1.2), 2.6)
    d = union(d, ellipsoid(x, y, z, [0, -3.4, 7], [2, 1.5, 1.7]), 1.8)
    d = union(d, ellipsoid(x, y, z, [4.1, 4, 5.3], [2.2, 1.5, 2.2]), 2.2)
    d = union(d, ellipsoid(x, y, z, [2.9, 0.7, 5.6], [2.2 * f.cheek, 2.9, 2.2 * f.cheek]), 2.4)
    // Brow, socket and the lids as a ball that the opening is cut from.
    d = union(d, limb(x, y, z, [0.7, 8.7, 8.1], [4.6, 8.9, 6.2], 0.9, 0.7), 1.8)
    d = carve(d, ellipsoid(x, y, z, [EYE.x, EYE.y + 0.25, 9.3], [2, 1.35, 1.75]), 1.5)
    d = union(d, sphere(x, y, z, [EYE.x, EYE.y, EYE.z], 1.45), 0.55)
    const ex = x - EYE.x
    const ey = y - EYE.y - ex * f.eyeSlant
    // The crease above the lid.
    d += 0.13 * Math.exp(-(((ey - 0.98 + ex * ex * 0.16) / 0.13) ** 2)) * step(6.6, 7.6, z) * step(2, 1.4, Math.abs(ex))
    const bow = Math.max(0, 1 - (ex / 1.5) ** 2)
    const open = Math.max(ey - f.eyeHeight * bow, -ey - f.eyeHeight * 0.72 * bow) * 0.85
    d = carve(d, Math.max(open, EYE.z + 0.55 - z), 0.12)
    // Nose.
    const n = f.noseWidth
    const tip = 3.2 - (f.noseLength - 1) * 2
    d = union(d, limb(x, y, z, [0, 7.7, 7.7], [0, tip + 0.6, 10], 0.68 * n, 0.85 * n), 1.3)
    d = union(d, sphere(x, y, z, [0, tip, 10.05], 1.02 * n), 0.9)
    d = union(d, ellipsoid(x, y, z, [1.12 * n, tip - 0.25, 9.1], [0.72 * n, 0.68, 0.95]), 0.55)
    d = carve(d, ellipsoid(x, y, z, [0.62 * n, tip - 0.98, 9.55], [0.4 * n, 0.42, 0.6]), 0.3)
    // Mouth.
    d = union(d, ellipsoid(x, y, z, [0, 0.1, 6.5], [3.1, 2.5, 2.2]), 2)
    d = carve(d, limb(x, y, z, [0, 1.9, 9.7], [0, 1.15, 9.65], 0.28, 0.24), 0.5)
    if (z > 4 && x < 3.4 && Math.abs(y) < 2.4) {
      // Lips follow the curve of the face: two soft rolls either side of the mouth line.
      // The corners lift a touch, or a bowed head looks sour.
      const my = y - x * x * MOUTH_LIFT
      const wide = step(2.75, 1.5, x)
      const cupid = 0.62 - 0.14 * Math.exp(-((x / 0.35) ** 2)) + 0.05 * Math.exp(-(((x - 0.6) / 0.4) ** 2)) - x * 0.13
      const upper = Math.exp(-(((my - cupid) / 0.35) ** 2)) * 0.32
      const lower = Math.exp(-(((my + 0.56 - x * 0.13) / 0.4) ** 2)) * 0.36
      const line = Math.exp(-(((my - 0.05) / 0.12) ** 2)) * 0.26 * step(3, 2.3, x)
      d += line - (upper + lower) * wide
    }
    d = carve(d, ellipsoid(x, y, z, [0, -1.6, 8.9], [1.6, 0.42, 0.55]), 0.9)
    // Ears.
    const back = z + 0.6 + (y - 5.6) * 0.18
    d = union(d, ellipsoid(x, y, back, [7.35 - (z + 0.6) * 0.22, 5.7, 0], [0.75, 3.05, 1.85]), 0.5)
    d = carve(d, ellipsoid(x, y, back, [8.15 - (z + 0.6) * 0.22, 6, 0.25], [0.7, 2, 1.05]), 0.5)
    // Neck, with the muscle that runs from behind the ear.
    d = union(d, limb(x, y, z, [0, 0.6, -2.4], [0, -17, -3.2], 4.8, 5.5), 1.8)
    d = union(d, limb(x, y, z, [4.7, 1.5, -2.8], [1.4, -13.5, 1.9], 1.2, 1.1), 1.8)
    return d
  }
}

/** Height of the hairline at each depth, front to back, as [z, y] pairs. */
const HAIRLINE: Record<Face['hair'], [number, number][]> = {
  swept: [[-11, -2.2], [-7, -1.6], [-4.5, 1.8], [-2.6, 7.6], [-0.4, 9.2], [1, 6.6], [2, 4.6], [3, 8.8], [4.6, 11.6], [6.4, 13.3], [10, 13.9]],
  fringe: [[-11, -2.4], [-7, -1.8], [-4.5, 1.2], [-2.6, 6.6], [-0.4, 8.2], [1, 5.6], [2.2, 4], [3.2, 8], [4.6, 10.4], [6.6, 11.7], [10, 12]],
  cropped: [[-11, -1.6], [-7, -1], [-4.5, 2.6], [-2.6, 8], [-0.4, 9.4], [1, 7], [2, 5.4], [3, 9.4], [4.6, 12.6], [6, 14.6], [10, 15.2]],
  long: [[-11, -9], [-7, -9], [-4.5, -8.5], [-2.6, -7], [-0.4, -5], [1, -2], [2, 1], [3, 7], [4.6, 11], [6.4, 12.6], [10, 13]],
}

function hairline(points: [number, number][], z: number) {
  for (let i = 1; i < points.length; i++) {
    if (z <= points[i][0]) {
      const [a, b] = [points[i - 1], points[i]]
      return lerp(a[1], b[1], smooth((z - a[0]) / (b[0] - a[0])))
    }
  }
  return points[points.length - 1][1]
}

function hairShape(f: Face) {
  const line = HAIRLINE[f.hair]
  return (px: number, y: number, z: number) => {
    const x = px / f.width
    const ax = Math.abs(x)
    let d: number
    let lock: number
    let edge = hairline(line, z)
    if (f.hair === 'fringe') {
      // Straight hair falling from the crown on all sides.
      const angle = Math.atan2(x - 1.6 + clamp((16 - y) / 6) * 2.4, z + 3.4)
      lock = Math.sin(angle * 19 + Math.sin(angle * 7) * 1.4 + y * 0.12) * 0.6 + Math.sin(angle * 43 + y * 0.2) * 0.4
      d = ellipsoid(x, y, z, [0, 9.9, -1.1], [7.95, 9.6, 9.9])
      d = union(d, ellipsoid(x, y, z, [-0.3, 14, 3.4], [6.2, 4.7, 5.6]), 2)
      // The fringe sweeps across, lower on his right.
      edge += step(3.4, 6, z) * (lock * 0.6 + clamp((x + 2.6) / 6, -0.5, 1) * 2.6 - 0.6)
    } else if (f.hair === 'long') {
      const angle = Math.atan2(x, z + 3)
      lock = Math.sin(angle * 17 + y * 0.1) * 0.6 + Math.sin(angle * 37) * 0.4
      d = ellipsoid(x, y, z, [0, 9.9, -1.2], [8.5, 9.9, 10.1])
      d = union(d, ellipsoid(x, y, z, [0, 0, -5], [7.6, 9, 5]), 3)
    } else {
      // Parted on the left, combed over and back.
      const part = x - 3.1 - (z - 2) * 0.06
      const over = Math.max(0, 1 - ax / 8.4)
      lock = Math.sin((x * 1.05 - z * 0.55) * 1.9 + Math.sin(z * 0.45) * 0.8) * 0.6 + Math.sin((x - z * 0.55) * 4.3) * 0.4
      const sides = Math.sin((y * 1.1 + z * 0.75) * 2.1) * 0.7
      lock = lerp(lock, sides, step(5.2, 7, ax) * step(15, 12, y))
      const volume = f.hair === 'swept' ? 1 : 0.35
      d = ellipsoid(x, y, z, [0, 9.8, -1.3], [7.75 + volume * 0.35, 9.3 + volume * 0.5, 9.9])
      d = union(d, ellipsoid(x, y, z, [-0.9, 14.2 + volume * 0.6, 3], [6, 4.3 + volume * 0.6, 5.8]), 2.2)
      d += 0.42 * volume * Math.exp(-((part / 0.42) ** 2)) * step(12, 15, y) * step(-5, 0, z) * over
      edge += step(4.5, 6.5, z) * lock * 0.16
    }
    // Locks are cut deepest on top and nearly vanish at the short sides and back.
    d -= lock * lerp(0.05, 0.17, step(9, 14.5, y) * step(-7, 0, z)) * clamp((y - edge) / 2.2)
    return intersect(d, (edge - y) * 0.62, 0.9) * 0.9
  }
}

function browOutline(f: Face, px: number, y: number) {
  const x = Math.abs(px) / f.width
  const t = clamp((x - 1.15) / 4)
  const middle = 9 + Math.sin(t * Math.PI * 0.85) * 0.42 - t * 0.5
  const half = 0.4 * f.brow * (1 - t * 0.7) * (0.62 + 0.38 * smooth(t * 5))
  return Math.max(Math.abs(y - middle) - half, 1.25 - x, x - 5.1)
}

const linear = (hex: number): P3 => {
  const c = new Color(hex)
  return [c.r, c.g, c.b]
}
const mix = (a: P3, b: P3, t: number): P3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const blob = (dx: number, dy: number, r: number) => Math.exp(-(dx * dx + dy * dy) / (r * r))

/** Head, neck, hair and brows in one geometry, skinned to the chest, neck and head bones. */
export function headGeometry(f: Face, bones: { chest: number; neck: number; head: number }, detail = 1) {
  const skin = skinShape(f)
  const hair = hairShape(f)
  const base = linear(f.skin)
  const lips = linear(f.lips)
  const dark = linear(f.hairColor)
  const blood: P3 = [base[0] * 1.02, base[1] * 0.72, base[2] * 0.66]
  const m = (shape: (x: number, y: number, z: number) => number) => (x: number, y: number, z: number) =>
    shape(x / CM, y / CM, z / CM) * CM
  const c = (v: number) => v * CM
  const bend: SculptPart['skin'] = [
    { bone: bones.head, shape: (_x, y, z) => c(-2.5) - y - z * 0.35 },
    { bone: bones.neck, shape: (_x, y, z) => Math.max(y + z * 0.35 - c(-3.5), c(-10.5) - y) },
    { bone: bones.chest, shape: (_x, y) => y - c(-11.5) },
  ]
  const color = (px: number, py: number, pz: number): P3 => {
    const [x, y, z] = [Math.abs(px) / CM / f.width, py / CM, pz / CM]
    let k = base
    if (z > 3) {
      const warm = blob(x - 4.2, y - 2.8, 2) * 0.35 + blob(x, y - 3, 1.5) * 0.35 + blob(x, y + 3.4, 1.8) * 0.15
      k = mix(k, blood, clamp(warm))
      // Shadowed socket and the dark line of lashes along the opening.
      const ex = x - EYE.x
      const ey = y - EYE.y - ex * f.eyeSlant
      k = mix(k, blood, blob(ex * 0.75, ey - 0.4, 1.7) * 0.4)
      const bow = Math.max(0, 1 - (ex / 1.62) ** 2)
      const lash = Math.abs(ey - f.eyeHeight * bow)
      if (Math.abs(ex) < 1.75 && z > 6.6) k = mix(k, dark, step(0.17, 0.05, lash) * 0.75)
      const my = y - x * x * MOUTH_LIFT
      const upper = Math.exp(-(((my - 0.52 + x * 0.14) / 0.36) ** 2))
      const lower = Math.exp(-(((my + 0.52 - x * 0.13) / 0.44) ** 2))
      k = mix(k, lips, clamp((upper + lower) * step(2.9, 2.1, x) * step(6.4, 7.2, z)) * 0.8)
      if (f.beard > 0) {
        const grain = 0.75 + 0.25 * Math.sin(px * 9000 + py * 5000) * Math.sin(py * 7000 - px * 3000)
        const moustache = blob((x - 1.5) * 0.62, (y - 1.42 + x * 0.12) * 1.9, 1.1)
        const chin = blob(x * 0.7, (y + 3.1) * 0.9, 1.6)
        const jaw = blob((x - 4.6) * 0.8, (y + 0.4 - (x - 4) * 0.9) * 0.6, 1.4) * 0.5
        k = mix(k, dark, clamp(moustache + chin * 0.7 + jaw) * f.beard * grain * step(2.6, 3.6, z + x))
      }
    }
    if (x > 6.8 && y > 1 && y < 10) k = mix(k, blood, 0.35)
    return k
  }
  const g = (v: number) => (v / detail) * CM
  const w = f.width
  const parts: SculptPart[] = [
    {
      shape: m(skin),
      grid: [
        axis(c(-9.4 * w), c(9.4 * w), g(0.8), { from: c(-4.7 * w), to: c(-1.6 * w), step: g(0.25) }, { from: c(-1.6 * w), to: c(1.6 * w), step: g(0.31) }, { from: c(1.6 * w), to: c(4.7 * w), step: g(0.25) }),
        axis(c(-15), c(13.5), g(0.95), { from: c(-1.2), to: c(3.2), step: g(0.3) }, { from: c(5.9), to: c(7.9), step: g(0.19) }),
        axis(c(-10.5), c(11.6), g(0.95), { from: c(6.8), to: c(11.6), step: g(0.32) }),
      ],
      color,
      gloss: 0.5,
      skin: bend,
      skinBlend: c(1.6),
      crease: c(0.8),
      creaseDepth: 0.55,
    },
    {
      shape: m(hair),
      grid: [
        axis(c(-10 * w), c(10 * w), g(0.6)),
        axis(c(f.hair === 'long' ? -11 : -4), c(21), g(0.6)),
        axis(c(-13), c(10.5), g(0.6)),
      ],
      color: dark,
      gloss: 0.62,
      skin: bones.head,
      crease: c(0.6),
    },
  ]
  if (detail > 0.5)
    parts.push({
      shape: m((x, y, z) => intersect(skin(x, y, z) - 0.17, Math.max(browOutline(f, x, y), 4.5 - z), 0.22) * 0.8),
      grid: [axis(c(-5.6 * w), c(5.6 * w), g(0.24)), axis(c(7.7), c(10.3), g(0.16)), axis(c(5), c(10), g(0.24))],
      color: mix(dark, base, 0.2),
      gloss: 0.3,
      skin: bones.head,
      crease: c(0.2),
    })
  const geometry = sculpt(parts)
  addExpressions(geometry, f)
  return geometry
}

export const EXPRESSIONS = ['smile', 'wide', 'sorrow'] as const

/** Three small, analytic expressions as morph targets. */
function addExpressions(geometry: BufferGeometry, f: Face) {
  const at = geometry.getAttribute('position')
  const targets = EXPRESSIONS.map(() => new Float32Array(at.count * 3))
  for (let i = 0; i < at.count; i++) {
    const px = at.getX(i) / CM / f.width
    const side = Math.sign(px)
    const [x, y, z] = [Math.abs(px), at.getY(i) / CM, at.getZ(i) / CM]
    if (z < 3 || y > 13 || y < -5) continue
    const corner = blob(x - 2.3, y - 0, 1.35)
    const cheek = blob(x - 3.9, y - 2.6, 1.7)
    const brow = blob((x - 2.8) * 0.45, y - 9, 1.3)
    const inner = blob(x - 1.3, y - 8.9, 1.4)
    const [smile, wide, sorrow] = targets
    smile[i * 3] = side * (corner * 0.5 + cheek * 0.12) * CM
    smile[i * 3 + 1] = (corner * 0.55 + cheek * 0.25) * CM
    smile[i * 3 + 2] = (corner * -0.28 + cheek * 0.28) * CM
    wide[i * 3 + 1] = brow * 0.5 * CM
    sorrow[i * 3] = -side * inner * 0.18 * CM
    sorrow[i * 3 + 1] = (inner * 0.38 - brow * 0.12 - corner * 0.32) * CM
  }
  geometry.morphTargetsRelative = true
  geometry.morphAttributes.position = targets.map((t, i) => {
    const attribute = new BufferAttribute(t, 3)
    attribute.name = EXPRESSIONS[i]
    return attribute
  })
}

/** An eyeball looking along +z, with crisp edges between white, iris and pupil. */
export function eyeGeometry(iris: number) {
  const white = linear(0xcfc5b8)
  const ring = linear(iris)
  const edge = mix(ring, [0.005, 0.004, 0.003], 0.75)
  const pupil: P3 = [0.004, 0.003, 0.003]
  const rings: [number, P3][] = [[0, pupil], [0.25, pupil], [0.27, mix(ring, pupil, 0.3)], [0.42, ring], [0.55, edge], [0.6, mix(edge, white, 0.4)], [0.65, white], [0.9, white], [1.4, mix(white, [0.6, 0.3, 0.25], 0.35)], [1.9, white]]
  const around = 24
  const position: number[] = []
  const color: number[] = []
  const index: number[] = []
  for (const [angle, tint] of rings)
    for (let s = 0; s < around; s++) {
      const a = (s / around) * Math.PI * 2
      position.push(Math.sin(angle) * Math.cos(a), Math.sin(angle) * Math.sin(a), Math.cos(angle))
      color.push(...tint)
    }
  for (let r = 0; r < rings.length - 1; r++)
    for (let s = 0; s < around; s++) {
      const n = (s + 1) % around
      const [a, b] = [r * around, (r + 1) * around]
      index.push(a + s, b + s, a + n, a + n, b + s, b + n)
    }
  return shell(position, color, index, EYE.radius * CM, 0.95)
}

/** The moving upper lid: a half shell just outside the eyeball, with a dark lash edge. */
export function lidGeometry(skin: number) {
  const base = linear(skin)
  const lash: P3 = [0.012, 0.008, 0.007]
  const position: number[] = []
  const color: number[] = []
  const index: number[] = []
  const rows = [0, 0.05, 0.12, 0.3, 0.7, 1.2, Math.PI / 2]
  const around = 28
  rows.forEach((lift, r) => {
    for (let s = 0; s <= around; s++) {
      const a = (s / around) * Math.PI - Math.PI / 2
      position.push(Math.sin(a) * Math.cos(lift), Math.sin(lift), Math.cos(a) * Math.cos(lift))
      color.push(...(r < 2 ? lash : mix(base, [base[0], base[1] * 0.7, base[2] * 0.66], 0.25)))
    }
  })
  for (let r = 0; r < rows.length - 1; r++)
    for (let s = 0; s < around; s++) {
      const [a, b] = [r * (around + 1) + s, (r + 1) * (around + 1) + s]
      index.push(a, a + 1, b, a + 1, b + 1, b)
    }
  return shell(position, color, index, (EYE.radius + 0.1) * CM, 0.5)
}

/** Points on a unit sphere made into a geometry the figure material can draw. */
function shell(unit: number[], color: number[], index: number[], radius: number, gloss: number) {
  const g = new BufferGeometry()
  g.setAttribute('normal', new BufferAttribute(new Float32Array(unit), 3))
  g.setAttribute('position', new BufferAttribute(new Float32Array(unit.map((v) => v * radius)), 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(color), 3))
  g.setAttribute('gloss', new BufferAttribute(new Float32Array(unit.length / 3).fill(gloss), 1))
  g.setIndex(index)
  return g
}
