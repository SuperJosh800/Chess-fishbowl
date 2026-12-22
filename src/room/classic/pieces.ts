// The chess set: turned profiles for the bodies, plus a carved knight, bishop's mitre and king's cross.
// Profiles are in millimetres, (radius, height), from the felt up. Heights match PIECE in layout.ts.

import { BufferAttribute, BufferGeometry, ExtrudeGeometry, Matrix4, Shape, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { PieceSymbol } from 'chess.js'
import { axis, carve, ellipsoid, limb, outline, rounded, sculpt, sphere, union } from './sdf'
import { clamp, lerp } from '../math'

const MM = 0.001

/** M/L take a point, Q one control point, C two, all as radius, height. */
type Cut = ['M' | 'L' | 'Q' | 'C', ...number[]]

function turned(cuts: Cut[], around: number, shape?: (r: number, y: number, angle: number) => [number, number]) {
  // Sample the profile into runs of points; each run is shaded smoothly on its own.
  const runs: { r: number; y: number }[][] = []
  let at = { r: 0, y: 0 }
  for (const [kind, ...n] of cuts) {
    if (kind === 'M') {
      at = { r: n[0], y: n[1] }
      continue
    }
    const count = kind === 'L' ? 1 : Math.round((kind === 'Q' ? 4 : 9) * Math.min(1, around / 40))
    const run = [at]
    for (let i = 1; i <= count; i++) {
      const t = i / count
      const u = 1 - t
      const bez = (a: number, k: number) =>
        kind === 'L'
          ? u * a + t * n[k]
          : kind === 'Q'
            ? u * u * a + 2 * u * t * n[k] + t * t * n[k + 2]
            : u ** 3 * a + 3 * u * u * t * n[k] + 3 * u * t * t * n[k + 2] + t ** 3 * n[k + 4]
      run.push({ r: bez(at.r, 0), y: bez(at.y, 1) })
    }
    const previous = runs[runs.length - 1]
    // Join onto the previous run unless the outline turns sharply here.
    if (previous) {
      const [a, b] = [previous[previous.length - 2], previous[previous.length - 1]]
      const dot =
        ((b.r - a.r) * (run[1].r - b.r) + (b.y - a.y) * (run[1].y - b.y)) /
        (Math.hypot(b.r - a.r, b.y - a.y) * Math.hypot(run[1].r - b.r, run[1].y - b.y) || 1)
      if (dot > 0.8) previous.push(...run.slice(1))
      else runs.push(run)
    } else runs.push(run)
    at = run[run.length - 1]
  }

  const position: number[] = []
  const index: number[] = []
  for (const run of runs) {
    const base = position.length / 3
    for (const p of run)
      for (let s = 0; s <= around; s++) {
        const angle = (s / around) * Math.PI * 2
        const [r, y] = shape ? shape(p.r, p.y, angle) : [p.r, p.y]
        position.push(Math.cos(angle) * r * MM, y * MM, Math.sin(angle) * r * MM)
      }
    const row = around + 1
    for (let i = 0; i < run.length - 1; i++)
      for (let s = 0; s < around; s++) {
        const a = base + i * row + s
        index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1)
      }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  // Close the shading seam where the turn meets itself.
  const normal = geometry.getAttribute('normal')
  const v = new Vector3()
  for (let i = 0; i < normal.count; i += around + 1) {
    v.set(normal.getX(i) + normal.getX(i + around), normal.getY(i) + normal.getY(i + around), normal.getZ(i) + normal.getZ(i + around)).normalize()
    normal.setXYZ(i, v.x, v.y, v.z)
    normal.setXYZ(i + around, v.x, v.y, v.z)
  }
  return geometry
}

/** The foot every piece shares: felt, a rounded plinth, a step and a sweep up to the stem. */
function foot(r: number, stem: number, rise: number): Cut[] {
  return [
    ['M', 0, 0.2],
    ['L', r - 1.2, 0.2],
    ['Q', r, 0.2, r, 1.5],
    ['L', r, 4],
    ['Q', r, 5.5, r - 1.5, 5.8],
    ['L', r - 2.3, 5.9],
    ['L', r - 2.3, 6.5],
    ['Q', r - 1.7, 8.4, r - 3.6, 9.5],
    ['C', r - 7.5, 10.6, stem + 1.1, 13.5, stem, rise],
  ]
}

/** A double collar of the kind that marks Staunton pieces. */
function collar(r: number, y: number, inner: number): Cut[] {
  return [
    ['Q', inner, y - 0.6, r - 1, y],
    ['Q', r + 0.5, y + 0.9, r - 1, y + 1.9],
    ['L', inner + 1, y + 2.5],
    ['L', inner + 1, y + 3],
    ['Q', inner + 2.6, y + 3.6, inner + 1.1, y + 4.4],
  ]
}

function ball(r: number, y: number): Cut[] {
  return [
    ['C', r * 1.32, y - r * 0.6, r * 1.32, y + r, 0.01, y + r],
  ]
}

function king(fine: boolean) {
  const body = turned([
    ...foot(19, 6, 25),
    ['C', 5.2, 33, 5, 41, 5.7, 50],
    ...collar(11.2, 51, 5.7),
    ['C', 7, 61, 8.4, 70, 10.9, 76.4],
    ['Q', 11.7, 77.6, 10.6, 78.4],
    ['L', 9.9, 78.5],
    ['Q', 8.4, 81.4, 3.6, 82.4],
    ['Q', 2.4, 82.8, 2.4, 83.6],
    ['L', 0.01, 83.8],
  ], fine ? 48 : 16)
  // Cross pattée: arms that widen towards the ends.
  const s = new Shape()
  const [n, w, c] = [1.15, 2.5, 5.2]
  s.moveTo(-w * 0.8, 0)
  s.lineTo(w * 0.8, 0)
  s.quadraticCurveTo(n, 2.4, n, c)
  s.quadraticCurveTo(2.6, c + 0.2, 4.7, c - w * 0.62)
  s.lineTo(4.7, c + 2.6 + w * 0.62)
  s.quadraticCurveTo(2.6, c + 2.5, n, c + 2.7)
  s.quadraticCurveTo(n, 9.6, w * 0.8, 11.9)
  s.lineTo(-w * 0.8, 11.9)
  s.quadraticCurveTo(-n, 9.6, -n, c + 2.7)
  s.quadraticCurveTo(-2.6, c + 2.5, -4.7, c + 2.6 + w * 0.62)
  s.lineTo(-4.7, c - w * 0.62)
  s.quadraticCurveTo(-2.6, c + 0.2, -n, c)
  s.quadraticCurveTo(-n, 2.4, -w * 0.8, 0)
  const cross = new ExtrudeGeometry(s, { depth: 1.9, bevelEnabled: true, bevelSize: 0.45, bevelThickness: 0.5, bevelSegments: fine ? 2 : 1, curveSegments: fine ? 4 : 1 })
  cross.translate(0, 0, -0.95)
  cross.rotateY(Math.PI / 2)
  cross.scale(MM, MM, MM)
  cross.translate(0, 83.05 * MM, 0)
  return join([body, cross])
}

function queen(fine: boolean) {
  const points = 9
  // The coronet: the rim dips between nine points, and each dip is scooped out.
  const body = turned(
    [
      ...foot(18.2, 5.6, 24),
      ['C', 4.8, 32, 4.6, 40, 5.3, 47],
      ...collar(10.5, 48, 5.3),
      ['C', 6.4, 58, 6.8, 66, 11.4, 76],
      ['Q', 12.4, 78.6, 11.3, 78.8],
      ['L', 10.2, 78.4],
      ['Q', 9, 76.6, 7.6, 77],
      ['C', 6.4, 81, 4, 82.2, 2, 82.6],
      ...ball(2.9, 85.1),
    ],
    fine ? 54 : 18,
    (r, y, angle) => {
      const rim = clamp((y - 72) / 6.4) * clamp((r - 8.6) / 2)
      const dip = Math.pow(0.5 - 0.5 * Math.cos(angle * points), 1.4)
      return [r - rim * dip * 1.5, y - rim * dip * 2.7]
    },
  )
  return join([body])
}

function rook(fine: boolean) {
  const body = turned([
    ...foot(16.5, 7.9, 23),
    ['C', 6.9, 30, 7, 38, 8.3, 43],
    ['Q', 9.1, 44, 11, 44.2],
    ['Q', 12.4, 44.9, 11.2, 45.8],
    ['L', 10.6, 46],
    ['C', 10.8, 48, 12.2, 49.4, 12.4, 51.6],
    ['L', 12.4, 53.6],
    ['L', 8.9, 53.6],
    ['L', 8.9, 51.6],
    ['Q', 4, 52.6, 0.01, 52.8],
  ], fine ? 48 : 16)
  // Six merlons, each a bevelled slice of the ring.
  const merlons: BufferGeometry[] = []
  const half = (Math.PI / 6) * 0.66
  const slice = (angle: number) => {
    const s = new Shape()
    const [outer, inner] = [12.05, 9.25]
    s.absarc(0, 0, outer, angle - half, angle + half, false)
    s.absarc(0, 0, inner, angle + half, angle - half, true)
    const g = new ExtrudeGeometry(s, { depth: 7, bevelEnabled: true, bevelSize: 0.35, bevelThickness: 0.4, bevelSegments: fine ? 2 : 1, curveSegments: fine ? 6 : 2 })
    g.rotateX(-Math.PI / 2)
    g.scale(MM, MM, MM)
    g.translate(0, 52.6 * MM, 0)
    return g
  }
  for (let i = 0; i < 6; i++) merlons.push(slice((i * Math.PI) / 3))
  return join([body, ...merlons])
}

function bishop(fine: boolean) {
  const body = turned([
    ...foot(16.5, 4.9, 22),
    ['C', 4.1, 29, 4, 34, 4.6, 41],
    ...collar(9.4, 42, 4.6),
    ['L', 4.5, 48],
    ['L', 0.01, 48],
  ], fine ? 44 : 16)
  // The cut is slanted. Sculpting in axes turned to match it keeps its edges straight.
  const [cos, sin] = [0.8, 0.6]
  const pivot = 60
  const mitre = (u: number, v: number, z: number) => {
    const x = u * cos - v * sin
    const y = pivot + u * sin + v * cos
    // An egg, fuller below, drawn up to a point.
    const t = clamp((y - 45.5) / 26)
    const r = 9.3 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.72)), 0.62)
    let d = (Math.hypot(x, z) - Math.max(r, 0.4)) * 0.8
    d = Math.max(d, 45.6 - y, y - 71.4)
    d = carve(d, Math.max(Math.abs(u - 3.6) - 0.85, -2.6 - v), 0.35)
    return union(d, sphere(x, y, z, [0, 73.1, 0], 2.9), 0.9)
  }
  const cell = (fine ? 1.02 : 2.4) * MM
  const head = sculpt([
    {
      shape: (u, v, z) => mitre(u / MM, v / MM, z / MM) * MM,
      grid: [
        axis(-17 * MM, 16 * MM, cell, ...(fine ? [{ from: 2.3 * MM, to: 4.9 * MM, step: 0.3 * MM }] : [])),
        axis(-17 * MM, 19 * MM, cell),
        axis(-10.5 * MM, 10.5 * MM, cell),
      ],
      color: [1, 1, 1],
      crease: 0.0045,
      creaseDepth: 0.95,
    },
  ])
  head.applyMatrix4(new Matrix4().makeRotationZ(Math.atan2(sin, cos)).setPosition(0, pivot * MM, 0))
  return join([body, head])
}

function pawn(fine: boolean) {
  return join([
    turned([
      ...foot(14.8, 4.4, 19),
      ['C', 3.7, 23, 3.6, 28, 4.5, 31],
      ['Q', 5, 31.8, 8, 32.1],
      ['Q', 9.7, 33, 8, 34],
      ['L', 5.2, 34.5],
      ['C', 11.6, 37.6, 11.2, 49.9, 0.01, 50],
    ], fine ? 40 : 14),
  ])
}

/** Side view of the knight, nose towards +x, in millimetres. */
const KNIGHT = rounded(
  [
    -9.5, 9, -11.2, 18, -11.8, 28, -10.6, 39, -7.6, 49, -3.6, 57, 0.4, 62.5, 1.3, 70.2, 4.4, 65.6, 7.2, 62.2, 10.8, 56.5, 15.2,
    49.4, 18.2, 44.2, 18.6, 40.4, 16.2, 37.6, 12.6, 38.2, 9.6, 40.6, 6.2, 41.6, 3.6, 40.4, 4.2, 36.6, 8.4, 31.2, 11.4, 24.6, 12.2,
    17.4, 10.8, 9,
  ],
  4,
)

function knight(fine: boolean) {
  const horse = (x: number, y: number, zed: number) => {
    const z = Math.abs(zed)
    // Thickness: broad chest and cheek, narrow crest and muzzle.
    const up = clamp((y - 9) / 50)
    const nose = clamp((x - 5) / 12) * clamp((y - 34) / 6)
    const crest = clamp((-x - 1 + up * 3) / 9)
    const half = lerp(lerp(10.6, 7.2, Math.pow(up, 0.75)), 4.9, nose) - crest * 3.4
    const side = outline(x, y, KNIGHT)
    const r = Math.min(half * 0.82, 6)
    const [a, b] = [side + r, z - half + r]
    let d = Math.min(Math.max(a, b), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0)) - r
    // Cheek and jaw, brow, eye, nostril, mouth.
    d = union(d, ellipsoid(x, y, z, [5.6, 48.5, 4.2], [6.6, 7.4, 3.9]), 2)
    d = union(d, limb(x, y, z, [6.2, 58.4, 4.9], [10.6, 53.8, 4.5], 1.7, 1.2), 1.6)
    d = carve(d, sphere(x, y, z, [9.1, 53.6, 7.4], 2.3), 0.8)
    d = union(d, sphere(x, y, z, [8.7, 54, 4.6], 1.9), 0.25)
    d = carve(d, ellipsoid(x, y, z, [16.4, 43.8, 5.2], [1.5, 1.2, 1.7]), 0.9)
    d = carve(d, limb(x, y, z, [19, 40.9, 5.4], [12.6, 42.4, 6], 0.75, 0.5), 1)
    // Ears, split by the forelock.
    d = union(d, limb(x, y, z, [0.8, 62, 3.4], [1.8, 70.2, 3], 2.4, 0.7), 1.2)
    d = carve(d, limb(x, y, z, [3.1, 63.4, 3.7], [2.8, 69.2, 3.3], 1, 0.3), 0.6)
    // Mane: a raised band along the crest, cut into locks.
    const inside = -side
    const mane = clamp(1 - Math.abs(inside - 2.6) / 4.2) * clamp((4 - x + (y - 40) * 0.12) / 5) * clamp((y - 15) / 7) * clamp((66 - y) / 5)
    // Seen from behind the two sides part along the crest, so the locks fall away from the middle.
    const locks = 0.5 + 0.5 * Math.sin(y * 0.92 + inside * 0.75 + z * 1.1 + Math.sin(y * 0.21) * 1.2)
    d -= mane * (1.15 * Math.pow(locks, 0.6) - 0.25) * clamp(z / 2.4, 0.15, 1)
    // A shallow line where the neck meets the chest.
    d += 0.55 * Math.exp(-(((x - 4 + (y - 24) * 0.55) / 2.1) ** 2)) * clamp((36 - y) / 8) * clamp((y - 11) / 6)
    // The neck spreads into its turned base.
    d = union(d, ellipsoid(x, y, z, [0, 10.8, 0], [12.4, 3, 12]), 5)
    return d * 0.8
  }
  const k = fine ? MM : 3 * MM
  const head = sculpt([
    {
      shape: (x, y, z) => horse(x / MM, y / MM, z / MM) * MM,
      grid: [
        axis(-14.5 * MM, 21 * MM, 1.25 * k, ...(fine ? [{ from: 5 * MM, to: 18 * MM, step: 0.95 * MM }] : [])),
        axis(8 * MM, 73.5 * MM, 1.25 * k, ...(fine ? [{ from: 40 * MM, to: 66 * MM, step: 0.95 * MM }] : [])),
        axis(-12 * MM, 12 * MM, 1.15 * k),
      ],
      color: [1, 1, 1],
      crease: 0.0025,
    },
  ])
  const base = turned([
    ['M', 0, 0.2],
    ['L', 15.3, 0.2],
    ['Q', 16.5, 0.2, 16.5, 1.5],
    ['L', 16.5, 4],
    ['Q', 16.5, 5.5, 15, 5.8],
    ['L', 14.2, 5.9],
    ['L', 14.2, 6.5],
    ['Q', 15, 8.6, 13.4, 9.4],
    ['L', 0.01, 9.4],
  ], fine ? 44 : 16)
  return join([base, head])
}

/** Merges parts, keeping only what the piece material reads. */
function join(parts: BufferGeometry[]) {
  const ready = parts.map((part) => {
    const g = part.index ? part.toNonIndexed() : part
    const out = new BufferGeometry()
    for (const name of ['position', 'normal']) out.setAttribute(name, g.getAttribute(name))
    // Baked crease shading from the sculpted parts travels in the colour's first channel.
    const color = g.getAttribute('color')
    const shade = new Float32Array(out.getAttribute('position').count).fill(1)
    if (color) for (let i = 0; i < shade.length; i++) shade[i] = color.getX(i)
    out.setAttribute('shade', new BufferAttribute(shade, 1))
    return out
  })
  return weld(mergeGeometries(ready))
}

/** Puts shared vertices back together after merging, to keep the vertex count down. */
function weld(geometry: BufferGeometry) {
  const names = Object.keys(geometry.attributes)
  const arrays = names.map((n) => geometry.getAttribute(n))
  const seen = new Map<string, number>()
  const keep: number[] = []
  const index: number[] = []
  for (let i = 0; i < arrays[0].count; i++) {
    let key = ''
    for (const a of arrays) for (let c = 0; c < a.itemSize; c++) key += `${Math.round(a.getComponent(i, c) * 2e5)},`
    let at = seen.get(key)
    if (at === undefined) {
      at = keep.length
      seen.set(key, at)
      keep.push(i)
    }
    index.push(at)
  }
  const out = new BufferGeometry()
  names.forEach((name, n) => {
    const a = arrays[n]
    const data = new Float32Array(keep.length * a.itemSize)
    keep.forEach((from, to) => {
      for (let c = 0; c < a.itemSize; c++) data[to * a.itemSize + c] = a.getComponent(from, c)
    })
    out.setAttribute(name, new BufferAttribute(data, a.itemSize))
  })
  out.setIndex(index)
  return out
}

/** One geometry per kind of piece, standing on y = 0 and facing +x. The coarse set is for shadows and reflections. */
export function pieceGeometries(fine: boolean): Record<PieceSymbol, BufferGeometry> {
  const all = { k: king(fine), q: queen(fine), r: rook(fine), b: bishop(fine), n: knight(fine), p: pawn(fine) }
  // The bishop's cut reads best from the front quarter.
  all.b.applyMatrix4(new Matrix4().makeRotationY(-0.5))
  return all
}
