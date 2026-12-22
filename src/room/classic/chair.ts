// A high-backed office chair, sculpted once and shared by everyone in the room. Faces +z, in centimetres.

import { axis, box, limb, sculpt, sphere, union, type Sdf } from './sdf'
import { clamp } from '../math'

const CM = 0.01

export function chairGeometry(cell = 2.3) {
  const pads: Sdf = (x, y, z) => {
    const ax = Math.abs(x)
    // The seat rolls off at the front and rises a little at the sides.
    const dip = 1.6 * clamp(1 - (x / 20) ** 2) - clamp((z - 14) / 12) ** 2 * 3
    let d = box(x, y + dip, z, [0, 43.6, 1], [24, 4.6, 24], 4)
    // The back leans away, hugs the sides, and pushes forward at the waist.
    const up = clamp((y - 50) / 80)
    const lean = -21 - up * 11 + (x * x) * 0.011 + 3.2 * Math.exp(-(((y - 66) / 11) ** 2))
    const half = 22.5 - up * 5 - 2.5 * Math.exp(-(((y - 104) / 7) ** 2))
    const channel = Math.sin(y * 0.62) * 0.25 * (ax < half - 4 ? 1 : 0.2)
    const back = Math.max(Math.abs(z - lean) - 3.1 + channel, 0)
    const side = Math.max(ax - half + 3, 0)
    const ends = Math.max(Math.abs(y - 90) - 39 + 3, 0)
    d = Math.min(d, Math.hypot(back, side, ends) - 2.4)
    for (const s of [-1, 1]) d = Math.min(d, box(x, y, z, [s * 29.5, 66.5, 0], [4, 1.7, 14], 1.6))
    return d * 0.8
  }
  const frame: Sdf = (x, y, z) => {
    const ax = Math.abs(x)
    let d = limb(x, y, z, [0, 10, 0], [0, 40, 0], 3.2, 2.7)
    d = union(d, box(x, y, z, [0, 38, 0], [12, 1.8, 12], 1.5), 2)
    d = Math.min(d, limb(ax, y, z, [14, 38.4, -2], [29.5, 47, -3], 2, 1.9), limb(ax, y, z, [29.5, 47, -3], [29.5, 65, -1], 1.9, 1.9))
    d = Math.min(d, limb(x, y, z, [0, 39, -14], [0, 62, -30], 3, 2.6))
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3
      const [cx, cz] = [Math.sin(a) * 30, Math.cos(a) * 30]
      d = union(d, limb(x, y, z, [0, 11.5, 0], [cx, 7.6, cz], 2.9, 1.8), 1.2)
      d = Math.min(d, sphere(x, y, z, [cx, 3.2, cz], 3.2))
    }
    return d
  }
  const m = (shape: Sdf): Sdf => (x, y, z) => shape(x / CM, y / CM, z / CM) * CM
  const range = (lo: number, hi: number, size: number) => axis(lo * CM, hi * CM, size * CM)
  return sculpt([
    { shape: m(pads), grid: [range(-36, 36, cell), range(36, 134, cell), range(-39, 28, cell)], color: [0.021, 0.023, 0.028], gloss: 0.14, crease: 5 * CM },
    { shape: m(frame), grid: [range(-36, 36, cell), range(-1, 68, cell), range(-36, 36, cell)], color: [0.05, 0.052, 0.058], gloss: 0.8, crease: 3 * CM },
  ])
}
