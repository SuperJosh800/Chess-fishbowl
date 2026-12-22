// Bodies: suit, shirt, trousers, shoes and hands, sculpted in centimetres around a half-seated bind pose
// (hips and elbows bent about half way) so that both sitting and standing deform gently.
// Origin at the hips, +z forward, +y up, +x the person's own left.

import { axis, box, carve, ellipsoid, intersect, limb, outline, rounded, sculpt, sphere, union, type P3, type Sdf, type SculptPart } from './sdf'
import { clamp, lerp, step } from '../math'
import type { Person } from './people'
import { Color } from 'three'

const CM = 0.01

export type BoneName = string
export type BoneSpec = { name: BoneName; parent: number; at: P3 }

const add = (a: P3, d: P3, k: number): P3 => [a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k]
const unit = (x: number, y: number, z: number): P3 => {
  const l = Math.hypot(x, y, z)
  return [x / l, y / l, z / l]
}

export const LENGTH = { upper: 28.5, fore: 25.5, thigh: 43, shin: 41.5, ankle: 8.5 }
export const HEAD_AT: P3 = [0, 55.6, 0.2]

/** Bind directions of the limbs for the left side (s = 1); mirrored for the right. */
export const bindUpper = (s: number) => unit(s * 0.3, -0.8, 0.5)
export const bindFore = (s: number) => unit(-s * 0.08, -0.22, 0.97)
export const bindThigh = (s: number) => unit(s * 0.1, -0.7, 0.71)
export const bindShin = unit(0, -1, 0)

/** Finger layout in hand space: +z along the fingers, palm down, `u` towards the thumb. */
const FINGERS = [
  { u: 2.85, y: 0.2, z: 8.8, lengths: [4.4, 2.7, 2.1], r: [0.94, 0.86, 0.78, 0.66] },
  { u: 0.9, y: 0.4, z: 9.2, lengths: [4.9, 3.1, 2.3], r: [0.97, 0.88, 0.8, 0.68] },
  { u: -1.05, y: 0.28, z: 8.7, lengths: [4.5, 2.9, 2.2], r: [0.92, 0.84, 0.76, 0.65] },
  { u: -2.85, y: -0.05, z: 7.7, lengths: [3.5, 2.1, 1.9], r: [0.8, 0.73, 0.66, 0.57] },
]
const THUMB = { at: [2.1, -0.7, 2] as P3, lengths: [4.2, 3.2, 2.7], r: [1.25, 1.08, 0.96, 0.78] }
const FINGER_DROP = [0.22, 0.42, 0.58]

type Chain = { joints: P3[]; end: P3; r: number[] }

/** Joint positions of the five digits in hand space, thumb first. `s` is the side. */
export function handChains(s: number): Chain[] {
  const t = -s
  const chains: Chain[] = []
  {
    const joints: P3[] = []
    let at: P3 = [THUMB.at[0] * t, THUMB.at[1], THUMB.at[2]]
    const dirs = [unit(0.6 * t, -0.2, 0.77), unit(0.48 * t, -0.22, 0.85), unit(0.34 * t, -0.24, 0.91)]
    THUMB.lengths.forEach((l, i) => {
      joints.push(at)
      at = add(at, dirs[i], l)
    })
    chains.push({ joints, end: at, r: THUMB.r })
  }
  for (const f of FINGERS) {
    const joints: P3[] = []
    let at: P3 = [f.u * t, f.y, f.z]
    f.lengths.forEach((l, i) => {
      joints.push(at)
      at = add(at, unit(f.u * t * 0.028, -FINGER_DROP[i], 1), l)
    })
    chains.push({ joints, end: at, r: f.r })
  }
  return chains
}

/** The skeleton in its bind pose; positions are absolute, in centimetres from the hips. */
export function boneSpecs(build: number): BoneSpec[] {
  const bones: BoneSpec[] = []
  const bone = (name: string, parent: string | null, at: P3) =>
    bones.push({ name, parent: parent === null ? -1 : bones.findIndex((b) => b.name === parent), at })
  bone('hips', null, [0, 0, 0])
  bone('spine', 'hips', [0, 11, -1.2])
  bone('chest', 'spine', [0, 27, -1.8])
  bone('neck', 'chest', [0, 47.5, -2])
  bone('head', 'neck', HEAD_AT)
  for (const s of [1, -1]) {
    const side = s === 1 ? 'L' : 'R'
    const shoulder: P3 = [s * 17.4 * build, 40.5, -1.5]
    const elbow = add(shoulder, bindUpper(s), LENGTH.upper)
    const wrist = add(elbow, bindFore(s), LENGTH.fore)
    bone(`clav${side}`, 'chest', [s * 3, 43, 0])
    bone(`upper${side}`, `clav${side}`, shoulder)
    bone(`fore${side}`, `upper${side}`, elbow)
    bone(`hand${side}`, `fore${side}`, wrist)
    handChains(s).forEach((chain, f) =>
      chain.joints.forEach((j, i) => bone(`f${side}${f}${i}`, i ? `f${side}${f}${i - 1}` : `hand${side}`, add(wrist, j, 1))),
    )
    const hip: P3 = [s * 9.2, -1, 0]
    const knee = add(hip, bindThigh(s), LENGTH.thigh)
    bone(`thigh${side}`, 'hips', hip)
    bone(`shin${side}`, `thigh${side}`, knee)
    bone(`foot${side}`, `shin${side}`, add(knee, bindShin, LENGTH.shin))
  }
  return bones
}

const TORSO: [number, number, number, number][] = [
  // height, half width, half depth, centre
  [-14, 18.8, 13.2, 0],
  [0, 18, 12.8, 0],
  [12, 15.8, 11.4, 0],
  [24, 16.8, 11.9, -0.4],
  [34, 17.4, 11.9, -0.9],
  [41, 15.2, 10.2, -1.4],
  [46, 9.6, 7.8, -2],
  [50, 7.4, 6.8, -2.2],
]

function torso(build: number): Sdf {
  return (x, y, z) => {
    let i = 1
    while (i < TORSO.length - 1 && y > TORSO[i][0]) i++
    const [a, b] = [TORSO[i - 1], TORSO[i]]
    const t = step(a[0], b[0], y)
    const w = lerp(a[1], b[1], t) * build
    const d = lerp(a[2], b[2], t) * (0.5 + build * 0.5)
    const q = Math.pow(Math.pow(Math.abs(x) / w, 2.4) + Math.pow(Math.abs(z - lerp(a[3], b[3], t)) / d, 2.4), 1 / 2.4)
    return (q - 1) * Math.min(w, d) * 0.92
  }
}

const V_BOTTOM = 17.5
const LAPEL = rounded([0.2, 17.5, 4.4, 23.5, 7.8, 30.5, 9.2, 34.6, 7.3, 35.2, 8.9, 38.6, 8.6, 43, 7.4, 48.5, 5.5, 48.5, 5.2, 43, 3.6, 33.5, 1.6, 24], 3)
const COLLAR_LEAF = [0.9, 47.2, 5.2, 50.2, 7.4, 46.4, 5, 41.6]

const linear = (hex: number): P3 => {
  const c = new Color(hex)
  return [c.r, c.g, c.b]
}
const scaled = (shape: Sdf): Sdf => (x, y, z) => shape(x / CM, y / CM, z / CM) * CM
const range = (lo: number, hi: number, size: number, ...fine: { from: number; to: number; step: number }[]) =>
  axis(lo * CM, hi * CM, size * CM, ...fine.map((f) => ({ from: f.from * CM, to: f.to * CM, step: f.step * CM })))

/** Everything but the head. `detail` 1 for the players, lower for people further away. */
export function bodyGeometry(person: Person, detail = 1) {
  const { build, outfit } = person
  const specs = boneSpecs(build)
  const id = (name: string) => specs.findIndex((b) => b.name === name)
  const at = (name: string) => specs[id(name)].at
  const g = (v: number) => v / detail
  const chest = torso(build)
  const parts: SculptPart[] = []

  // The jacket, cut open to the button.
  const [sl, sr] = [at('upperL'), at('upperR')]
  const sleeve = (x: number, y: number, z: number, s: number) => {
    const side = s > 0 ? 'L' : 'R'
    const [shoulder, elbow, wrist] = [s > 0 ? sl : sr, at(`fore${side}`), at(`hand${side}`)]
    const end = add(wrist, bindFore(s), -1.2)
    let d = union(limb(x, y, z, shoulder, elbow, 6.1, 5.1), limb(x, y, z, elbow, end, 5.1, 4), 1.5)
    // Folds gather at the elbow and shoulder.
    const near = Math.hypot(x - elbow[0], y - elbow[1], z - elbow[2])
    d += Math.sin((y - z * 0.75) * 1.25 + x * 0.3) * 0.26 * step(11, 4, near)
    d += Math.sin((y * 0.9 + z * 0.6) * 1.05) * 0.16 * step(16, 8, Math.hypot(x - shoulder[0], y - shoulder[1] + 9, z - shoulder[2] - 5))
    // Cut square at the cuff.
    const f = bindFore(s)
    const past = (x - end[0]) * f[0] + (y - end[1]) * f[1] + (z - end[2]) * f[2]
    return intersect(d, past, 0.8)
  }
  const yoke: Sdf = (x, y, z) => limb(Math.abs(x), y, z, [3, 42.6, -2], [16 * build, 40.4, -1.6], 4.6, 5)
  const shell: Sdf = (x, y, z) => {
    let d = union(chest(x, y, z), yoke(x, y, z), 4)
    // Drag lines running to the button, and the hang of the skirt.
    const front = step(2, 8, z)
    d += Math.sin((y - V_BOTTOM) * 0.85 + Math.abs(x) * 0.5) * 0.2 * front * step(13, 5, Math.hypot(x, y - V_BOTTOM))
    d += Math.sin(Math.atan2(x, z) * 9) * 0.28 * step(0, -12, y)
    d = union(d, Math.min(sleeve(x, y, z, 1), sleeve(x, y, z, -1)), 2.2)
    // Closed off under the collar, sloping down from the nape to the throat.
    return intersect(Math.max(d, -13 - y), (y - 45.2 + z * 0.16) * 0.95, 2)
  }
  const jacket: Sdf = (x, y, z) => {
    let d = shell(x, y, z)
    const v = clamp((y - V_BOTTOM) / 28) * 6.2
    d = carve(d, Math.max((Math.abs(x) - v) * 0.9, V_BOTTOM - y, 1 - z), 0.35)
    // Overlap below the button, and pocket welts.
    if (z > 0) {
      d += 0.4 * Math.exp(-(((x + 1.4 + Math.max(0, 4 - y) * 0.22) / 0.4) ** 2)) * step(V_BOTTOM + 0.5, V_BOTTOM - 1, y)
      const pocket = Math.max(Math.abs(Math.abs(x) - 10.5) - 5, Math.abs(y - 0.5) - 0.9)
      d -= 0.3 * step(0.4, -0.3, pocket)
      d -= 0.22 * step(0.4, -0.3, Math.max(Math.abs(x - 9.8) - 3.6, Math.abs(y - 28 - (x - 9.8) * 0.12) - 0.9))
    }
    return d
  }
  const slab = (lo: number, hi: number): Sdf => (x, y, z) => Math.max(chest(x, y, z), Math.max(lo - y, y - hi) * 0.3)
  const arm = (a: string, b: string, r: number): Sdf => {
    const [p, q] = [at(a), at(b)]
    return (x, y, z) => limb(x, y, z, p, q, r, r * 0.85)
  }
  const bodySkin = [
    { bone: id('hips'), shape: scaled(slab(-30, 6)) },
    { bone: id('spine'), shape: scaled(slab(6, 21)) },
    { bone: id('chest'), shape: scaled(slab(21, 60)) },
    ...['L', 'R'].flatMap((side, i) => [
      { bone: id(`clav${side}`), shape: scaled((x, y, z) => limb(x, y, z, [(1 - 2 * i) * 8, 43, -2], [(1 - 2 * i) * 14, 41, -2], 4.4, 5)) },
      { bone: id(`upper${side}`), shape: scaled(arm(`upper${side}`, `fore${side}`, 5.9)) },
      { bone: id(`fore${side}`), shape: scaled(arm(`fore${side}`, `hand${side}`, 5)) },
      { bone: id(`thigh${side}`), shape: scaled((x, y, z) => arm(`thigh${side}`, `shin${side}`, 8)(x, y, z) + 1.6) },
    ]),
  ]
  const cloth = linear(outfit.jacket)
  parts.push({
    shape: scaled(jacket),
    grid: [
      range(-34, 34, g(1.75), { from: -7, to: 7, step: g(1.05) }),
      range(-14, 50, g(1.65)),
      range(-15, 46, g(1.6), { from: 5, to: 12, step: g(1.1) }),
    ],
    color: cloth,
    skin: bodySkin,
    skinBlend: 1.7 * CM,
    crease: 3 * CM,
  })
  const lapelShape: Sdf = (x, y, z) =>
    intersect(Math.abs(shell(x, y, z) + 0.7) - 1.45, Math.max(outline(Math.abs(x), y, LAPEL), 0.5 - z), 0.7)
  if (!outfit.plainJumper)
    parts.push({
      shape: scaled((x, y, z) => {
        const behind = intersect(Math.max(Math.abs(Math.hypot(x, (z + 2.4) * 1.02) - 7.4) - 0.8, z - 3), Math.abs(y - 45 + z * 0.12) - 3, 0.7)
        return Math.min(lapelShape(x, y, z), behind) * 0.9
      }),
      grid: [range(-11.5, 11.5, g(0.72)), range(16.5, 50, g(0.85)), range(-12, 14, g(0.9), { from: 2, to: 13, step: g(0.62) })],
      color: linear(outfit.lapel),
      skin: id('chest'),
      crease: 1.2 * CM,
      creaseDepth: 0.4,
    })
  // Button.
  if (detail > 0.7)
    parts.push({
      shape: scaled((x, y, z) => ellipsoid(x, y, z, [0.4, V_BOTTOM - 1.2, 11.5], [0.95, 0.95, 0.45])),
      grid: [range(-0.8, 1.7, 0.28), range(V_BOTTOM - 2.4, V_BOTTOM, 0.28), range(10.8, 12.2, 0.2)],
      color: [0.012, 0.012, 0.014],
      gloss: 0.8,
      skin: id('spine'),
    })

  // Shirt: the front that shows, an open collar, and the cuffs.
  const white = linear(outfit.shirt)
  const band: Sdf = (x, y, z) =>
    intersect(
      Math.max(Math.abs(Math.hypot(x, z + 2.5) - 6) - 0.62, z > 0 ? 1.1 + (y - 45) * 0.25 - Math.abs(x) : -1),
      Math.abs(y - 46.6 + z * 0.22) - 3.4,
      0.6,
    )
  const leaves: Sdf = (x, y, z) => {
    const ax = Math.abs(x)
    const surface = z - (5.3 - ax * 0.42 + (47.5 - y) * 0.42)
    return intersect(Math.max(surface * 0.8 - 0.42, -surface * 0.8 - 0.8), outline(ax, y, COLLAR_LEAF), 0.6)
  }
  const front: Sdf = (x, y, z) => {
    // Tucked in at the sides of the neck, where the jacket is thin.
    const tuck = 2.2 * step(37, 42, y) * step(4.4, 7, Math.abs(x))
    let d = Math.max(chest(x, y, z) + 0.75 + tuck, 10 - y, -z, y - 45.5)
    d = union(d, Math.max(Math.abs(x) - 0.9, chest(x, y, z) + 0.6, 10 - y, y - 43, -z), 0.2)
    d += Math.sin(x * 1.2 + y * 0.35) * 0.09
    // Open at the throat.
    return carve(d, Math.max(Math.abs(x) - clamp((y - 39.5) / 7) * 3.4, 39.5 - y, 1.5 - z), 0.3)
  }
  parts.push(
    {
      shape: scaled(front),
      grid: [range(-9, 9, g(1.1)), range(9, 46, g(1.5)), range(0, 13, g(1.1))],
      color: white,
      skin: id('chest'),
      crease: 1.5 * CM,
      creaseDepth: 0.5,
    },
    {
      shape: scaled((x, y, z) => Math.min(band(x, y, z), leaves(x, y, z)) * 0.85),
      grid: [range(-8.2, 8.2, g(0.5)), range(41, 52, g(0.5)), range(-9.2, 9, g(0.8), { from: 1, to: 9, step: g(0.48) })],
      color: white,
      skin: id('chest'),
      crease: 0.8 * CM,
      creaseDepth: 0.5,
    },
  )

  // Trousers and shoes.
  const legs: Sdf = (x, y, z) => {
    const s = x >= 0 ? 'L' : 'R'
    const [hip, knee, ankle] = [at(`thigh${s}`), at(`shin${s}`), at(`foot${s}`)]
    // Narrow at the joint, so the thigh stays inside the jacket when he stands, then full.
    const thigh: P3 = [lerp(hip[0], knee[0], 0.4), lerp(hip[1], knee[1], 0.4), lerp(hip[2], knee[2], 0.4)]
    let d = union(union(limb(x, y, z, hip, thigh, 6.2, 7.9), limb(x, y, z, thigh, knee, 7.9, 6.5), 1), limb(x, y, z, knee, add(ankle, bindShin, 1), 6.4, 5), 2)
    d = union(d, ellipsoid(x, y, z, [0, -3, -0.5], [16.4, 9.5, 11.4]), 3)
    d += Math.sin((y - z) * 0.9) * 0.2 * step(12, 4, Math.hypot(x - knee[0], y - knee[1], z - knee[2]))
    return Math.max(d, ankle[1] - 1.5 - y)
  }
  const ankleY = at('footL')[1]
  parts.push({
    shape: scaled(legs),
    grid: [range(-24, 24, g(2.1)), range(ankleY - 3, 8, g(2.6)), range(-14, 42, g(2.2))],
    color: linear(outfit.trousers),
    skin: [
      { bone: id('hips'), shape: scaled((x, y, z) => ellipsoid(x, y, z, [0, -2, -1], [15.5, 8, 11])) },
      ...['L', 'R'].flatMap((s) => [
        { bone: id(`thigh${s}`), shape: scaled(arm(`thigh${s}`, `shin${s}`, 8)) },
        { bone: id(`shin${s}`), shape: scaled(arm(`shin${s}`, `foot${s}`, 6)) },
      ]),
    ],
    skinBlend: 1.8 * CM,
    crease: 3 * CM,
  })
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R'
    const a = at(`foot${side}`)
    const shoe: Sdf = (x, y, z) => {
      const [u, v, w] = [x - a[0], y - a[1], z - a[2]]
      let d = limb(u, v * 1.15, w, [0, -4.6, -3.6], [0, -5.6, 5], 3.9, 3.7)
      d = union(d, limb(u, v * 1.2, w, [0, -6, 4], [s * 0.6, -6.6, 13], 4, 3.2), 2.5)
      d = union(d, limb(u, v, w, [0, 1.5, -0.6], [0, -4, -0.6], 3.6, 3.8), 2)
      d = Math.max(d, -8.3 - v, v - 1.8)
      return union(d, box(u, v, w, [s * 0.2, -7.8, 4.2], [4, 0.65, 12], 0.5), 0.3)
    }
    parts.push({
      shape: scaled(shoe),
      grid: [range(a[0] - 5.6, a[0] + 5.6, g(1.25)), range(a[1] - 9, a[1] + 2.4, g(1)), range(a[2] - 9, a[2] + 18.5, g(1.6))],
      color: linear(outfit.shoes),
      gloss: 0.85,
      skin: id(`foot${side}`),
      crease: 1.5 * CM,
    })
  }

  // Hands and cuffs.
  const skinTone = linear(person.face.skin)
  const knuckle: P3 = [skinTone[0] * 0.92, skinTone[1] * 0.74, skinTone[2] * 0.68]
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R'
    const wrist = at(`hand${side}`)
    const t = -s
    const chains = handChains(s)
    const palm: Sdf = (x, y, z) => {
      // A flattened wrist that widens into the palm.
      const rx = lerp(2.55, 2.9, step(-2, 3, z))
      let d = (Math.hypot(x / rx, (y + 0.1) / 1.95) - 1) * 1.95
      d = Math.max(d, z - 3, -3.6 - z)
      for (let f = 1; f < 5; f++) {
        const k = chains[f].joints[0]
        d = union(d, limb(x, y, z, [k[0] * 0.55, 0, 2], k, 1.45, chains[f].r[0] * 1.04), 1.1)
      }
      d = union(d, ellipsoid(x, y, z, [t * 2.3, -0.9, 3.4], [1.6, 1.35, 3]), 1.2)
      return union(d, ellipsoid(x, y, z, [-t * 2, -0.75, 3.6], [1.4, 1.1, 3]), 1.2)
    }
    const segment = (f: number, i: number): Sdf => {
      const { joints, end, r } = chains[f]
      const [p, q] = [joints[i], joints[i + 1] ?? end]
      return (x, y, z) => limb(x, y, z, p, q, r[i], r[i + 1])
    }
    const segments = chains.map((_, f) => [0, 1, 2].map((i) => segment(f, i)))
    const hand: Sdf = (x, y, z) => {
      let d = palm(x, y, z)
      segments.forEach((seg, f) => {
        let finger = union(union(seg[0](x, y, z), seg[1](x, y, z), 0.3), seg[2](x, y, z), 0.3)
        // Knuckles stand slightly proud.
        for (let i = 0; i < 2; i++) {
          const j = chains[f].joints[i]
          finger = union(finger, sphere(x, y, z, [j[0], j[1] + 0.18, j[2]], chains[f].r[i] * 0.97), 0.3)
        }
        d = union(d, finger, f === 0 ? 0.9 : 0.4)
      })
      return d
    }
    const local = (shape: Sdf): Sdf => (x, y, z) => shape(x / CM - wrist[0], y / CM - wrist[1], z / CM - wrist[2]) * CM
    const color = (px: number, py: number, pz: number): P3 => {
      const [x, y, z] = [px / CM - wrist[0], py / CM - wrist[1], pz / CM - wrist[2]]
      let red = 0
      let nail = 0
      chains.forEach(({ joints, end, r }) => {
        for (const j of [...joints.slice(0, 3), end]) red = Math.max(red, 0.6 * Math.exp(-((x - j[0]) ** 2 + (y - j[1]) ** 2 + (z - j[2]) ** 2) / 1.3))
        const last = joints[2]
        const n: P3 = [lerp(last[0], end[0], 0.78), lerp(last[1], end[1], 0.78) + r[3] * 0.9, lerp(last[2], end[2], 0.78)]
        nail = Math.max(nail, step(0.75, 0.5, Math.hypot((x - n[0]) * 1.1, (y - n[1]) * 0.8, (z - n[2]) * 0.75)))
      })
      const c: P3 = [lerp(skinTone[0], knuckle[0], red), lerp(skinTone[1], knuckle[1], red), lerp(skinTone[2], knuckle[2], red)]
      return [c[0] * (1 + nail * 0.12), c[1] * (1 + nail * 0.16), c[2] * (1 + nail * 0.2)]
    }
    parts.push({
      shape: local((x, y, z) => hand(x, y, z) * 0.9),
      grid: [
        range(wrist[0] - 8.4, wrist[0] + 8.4, g(0.5)),
        range(wrist[1] - 9.5, wrist[1] + 2.8, g(0.46)),
        range(wrist[2] - 5.6, wrist[2] + 20.5, g(0.56)),
      ],
      color,
      gloss: 0.42,
      skin: [
        { bone: id(`hand${side}`), shape: local(palm) },
        ...segments.flatMap((seg, f) => seg.map((shape, i) => ({ bone: id(`f${side}${f}${i}`), shape: local(shape) }))),
      ],
      skinBlend: 0.3 * CM,
      crease: 1 * CM,
      creaseDepth: 0.55,
    })
    const f = bindFore(s)
    const [a, b] = [add(wrist, f, -5), add(wrist, f, 0.1)]
    parts.push({
      shape: scaled((x, y, z) => {
        const along = (x - b[0]) * f[0] + (y - b[1]) * f[1] + (z - b[2]) * f[2]
        const d = limb(x, y, z, a, b, 3.45, 3.3)
        return intersect(d, along, 0.7)
      }),
      grid: [range(wrist[0] - 4.4, wrist[0] + 4.4, g(0.62)), range(wrist[1] - 4.4, wrist[1] + 5, g(0.62)), range(wrist[2] - 6, wrist[2] + 2, g(0.5))],
      color: white,
      skin: id(`fore${side}`),
      crease: 0.6 * CM,
      creaseDepth: 0.4,
    })
  }
  return sculpt(parts)
}
