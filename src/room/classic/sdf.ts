// Sculpting with signed distances. A shape is a function that says how far a point is from its surface;
// shapes blend like clay with `union`, and `sculpt` turns the result into a triangle mesh with smooth
// normals, baked shading in the creases, and skin weights for a skeleton.

import { BufferAttribute, BufferGeometry } from 'three'
import { clamp } from '../math'

export type Sdf = (x: number, y: number, z: number) => number
export type P3 = readonly [number, number, number]

/** Blends two distances with a rounded seam of about `k`. */
export function union(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}
/** Removes `b` from `a`, rounding the edge by about `k`. */
export function carve(a: number, b: number, k: number) {
  return -union(-a, b, k)
}
export function intersect(a: number, b: number, k: number) {
  return -union(-a, -b, k)
}

export function ellipsoid(x: number, y: number, z: number, c: P3, r: P3) {
  const px = (x - c[0]) / r[0]
  const py = (y - c[1]) / r[1]
  const pz = (z - c[2]) / r[2]
  const k0 = Math.hypot(px, py, pz)
  const k1 = Math.hypot(px / r[0], py / r[1], pz / r[2])
  return k1 === 0 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1
}

export function sphere(x: number, y: number, z: number, c: P3, r: number) {
  return Math.hypot(x - c[0], y - c[1], z - c[2]) - r
}

/** A capsule whose radius runs from `ra` at `a` to `rb` at `b`. */
export function limb(x: number, y: number, z: number, a: P3, b: P3, ra: number, rb: number) {
  const bx = b[0] - a[0]
  const by = b[1] - a[1]
  const bz = b[2] - a[2]
  const px = x - a[0]
  const py = y - a[1]
  const pz = z - a[2]
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz))
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t)
}

export function box(x: number, y: number, z: number, c: P3, half: P3, round: number) {
  const qx = Math.abs(x - c[0]) - half[0] + round
  const qy = Math.abs(y - c[1]) - half[1] + round
  const qz = Math.abs(z - c[2]) - half[2] + round
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - round
  )
}

/** Signed distance to a closed 2D outline given as [x0, y0, x1, y1, ...]. */
export function outline(px: number, py: number, pts: number[]) {
  const n = pts.length / 2
  let d = Infinity
  let sign = 1
  for (let i = 0, j = n - 1; i < n; j = i, i++) {
    const xi = pts[i * 2]
    const yi = pts[i * 2 + 1]
    const ex = pts[j * 2] - xi
    const ey = pts[j * 2 + 1] - yi
    const wx = px - xi
    const wy = py - yi
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1))
    const dx = wx - ex * t
    const dy = wy - ey * t
    d = Math.min(d, dx * dx + dy * dy)
    const above = py >= yi
    const below = py < pts[j * 2 + 1]
    const left = ex * wy > ey * wx
    if ((above && below && left) || (!above && !below && !left)) sign = -sign
  }
  return sign * Math.sqrt(d)
}

/** Points along a closed Catmull-Rom curve through the given outline. */
export function rounded(pts: number[], per = 6) {
  const n = pts.length / 2
  const out: number[] = []
  const at = (i: number, k: number) => pts[((i + n) % n) * 2 + k]
  for (let i = 0; i < n; i++) {
    for (let s = 0; s < per; s++) {
      const t = s / per
      for (let k = 0; k < 2; k++) {
        const p0 = at(i - 1, k)
        const p1 = at(i, k)
        const p2 = at(i + 1, k)
        const p3 = at(i + 2, k)
        out.push(
          0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3),
        )
      }
    }
  }
  return out
}

/** Evenly spaced grid lines; `fine` ranges get their own smaller step. */
export function axis(lo: number, hi: number, coarse: number, ...fine: { from: number; to: number; step: number }[]) {
  const out = [lo]
  while (out[out.length - 1] < hi) {
    const at = out[out.length - 1]
    let size = coarse
    for (const f of fine) {
      if (at >= f.from - 1e-9 && at < f.to) size = Math.min(size, f.step)
      // Ease into a fine range, so neighbouring cells never differ too much in size.
      else {
        const gap = at < f.from ? f.from - at : at - f.to
        size = Math.min(size, f.step + gap * 0.35)
      }
    }
    out.push(at + size)
  }
  return out
}

export type SculptPart = {
  shape: Sdf
  /** Grid lines along x, y and z. They set the level of detail. */
  grid: [number[], number[], number[]]
  /** Linear RGB, constant or by position. */
  color: P3 | ((x: number, y: number, z: number) => P3)
  /** Surface finish by part: 0 = cloth, 1 = polished. */
  gloss?: number
  /** Skin weights: distance to each bone's own volume. Near distances share a vertex. */
  skin?: { bone: number; shape: Sdf }[] | number
  /** How far apart two bones' volumes can be and still share a vertex. */
  skinBlend?: number
  /** How far the crease shading looks for nearby surfaces. */
  crease?: number
  /** How dark the creases get, 0..1. */
  creaseDepth?: number
}

type Mesh = { position: number[]; index: number[] }

const BLOCK = 4

/** Naive surface nets on a rectilinear grid, skipping blocks that are far from the surface. */
function surfaceNets(shape: Sdf, [xs, ys, zs]: SculptPart['grid']): Mesh {
  const nx = xs.length
  const ny = ys.length
  const nz = zs.length
  const field = new Float32Array(nx * ny * nz).fill(NaN)
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k)
  const active: number[] = []
  for (let k = 0; k < nz - 1; k += BLOCK)
    for (let j = 0; j < ny - 1; j += BLOCK)
      for (let i = 0; i < nx - 1; i += BLOCK) {
        const i1 = Math.min(i + BLOCK, nx - 1)
        const j1 = Math.min(j + BLOCK, ny - 1)
        const k1 = Math.min(k + BLOCK, nz - 1)
        const hx = (xs[i1] - xs[i]) / 2
        const hy = (ys[j1] - ys[j]) / 2
        const hz = (zs[k1] - zs[k]) / 2
        const far = shape(xs[i] + hx, ys[j] + hy, zs[k] + hz)
        if (Math.abs(far) > Math.hypot(hx, hy, hz) * 1.7) continue
        active.push(i, j, k)
        for (let c = k; c <= k1; c++)
          for (let b = j; b <= j1; b++)
            for (let a = i; a <= i1; a++) {
              const n = at(a, b, c)
              if (Number.isNaN(field[n])) field[n] = shape(xs[a], ys[b], zs[c])
            }
      }

  const position: number[] = []
  const index: number[] = []
  const vertex = new Map<number, number>()
  const corners = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1]
  const forCells = (visit: (i: number, j: number, k: number) => void) => {
    for (let n = 0; n < active.length; n += 3) {
      const [bi, bj, bk] = [active[n], active[n + 1], active[n + 2]]
      for (let k = bk; k < Math.min(bk + BLOCK, nz - 1); k++)
        for (let j = bj; j < Math.min(bj + BLOCK, ny - 1); j++)
          for (let i = bi; i < Math.min(bi + BLOCK, nx - 1); i++) visit(i, j, k)
    }
  }
  forCells((i, j, k) => {
    const base = at(i, j, k)
    let inside = 0
    for (let c = 0; c < 8; c++) if (field[base + corners[c]] < 0) inside++
    if (inside === 0 || inside === 8) return
    let sx = 0
    let sy = 0
    let sz = 0
    let count = 0
    for (let c = 0; c < 8; c++)
      for (const bit of [1, 2, 4]) {
        if (c & bit) continue
        const a = field[base + corners[c]]
        const b = field[base + corners[c | bit]]
        if (a < 0 === b < 0) continue
        const t = a / (a - b)
        sx += (c & 1) + (bit === 1 ? t : 0)
        sy += ((c >> 1) & 1) + (bit === 2 ? t : 0)
        sz += ((c >> 2) & 1) + (bit === 4 ? t : 0)
        count++
      }
    vertex.set(base, position.length / 3)
    position.push(
      xs[i] + (xs[i + 1] - xs[i]) * (sx / count),
      ys[j] + (ys[j + 1] - ys[j]) * (sy / count),
      zs[k] + (zs[k + 1] - zs[k]) * (sz / count),
    )
  })
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    const [v0, v1, v2, v3] = [vertex.get(a), vertex.get(b), vertex.get(c), vertex.get(d)]
    if (v0 === undefined || v1 === undefined || v2 === undefined || v3 === undefined) return
    if (flip) index.push(v0, v2, v1, v0, v3, v2)
    else index.push(v0, v1, v2, v0, v2, v3)
  }
  const [dx, dy, dz] = [1, nx, nx * ny]
  forCells((i, j, k) => {
    const n = at(i, j, k)
    const inside = field[n] < 0
    if (j > 0 && k > 0 && inside !== field[n + dx] < 0) quad(n - dy - dz, n - dz, n, n - dy, !inside)
    if (i > 0 && k > 0 && inside !== field[n + dy] < 0) quad(n - dx - dz, n - dx, n, n - dz, !inside)
    if (i > 0 && j > 0 && inside !== field[n + dz] < 0) quad(n - dx - dy, n - dy, n, n - dx, !inside)
  })
  return { position, index }
}

/** Meshes every part and merges them into one geometry with colour, gloss and skin attributes. */
export function sculpt(parts: SculptPart[]) {
  const position: number[] = []
  const normal: number[] = []
  const color: number[] = []
  const gloss: number[] = []
  const skinIndex: number[] = []
  const skinWeight: number[] = []
  const index: number[] = []
  const skinned = parts.some((p) => p.skin !== undefined)

  for (const part of parts) {
    const { shape } = part
    const mesh = surfaceNets(shape, part.grid)
    const offset = position.length / 3
    const e = (part.grid[0][1] - part.grid[0][0]) * 0.35
    const reach = part.crease ?? 0.03
    for (let v = 0; v < mesh.position.length; v += 3) {
      let x = mesh.position[v]
      let y = mesh.position[v + 1]
      let z = mesh.position[v + 2]
      let nx = 0
      let ny = 0
      let nz = 0
      // Pull the vertex onto the surface; surface nets leave it a fraction of a cell off.
      // The second pull matters along cut edges, which would otherwise come out ragged.
      for (let pull = 0; pull < 3; pull++) {
        nx = shape(x + e, y, z) - shape(x - e, y, z)
        ny = shape(x, y + e, z) - shape(x, y - e, z)
        nz = shape(x, y, z + e) - shape(x, y, z - e)
        const length = Math.hypot(nx, ny, nz) || 1
        nx /= length
        ny /= length
        nz /= length
        if (pull === 2) break
        const off = clamp(shape(x, y, z), -e, e)
        x -= nx * off
        y -= ny * off
        z -= nz * off
      }
      let shade = 0
      for (let s = 1; s <= 4; s++) {
        const h = (reach * s) / 4
        shade += Math.max(0, h - shape(x + nx * h, y + ny * h, z + nz * h)) / h / 4
      }
      const light = 1 - clamp(shade) * (part.creaseDepth ?? 0.75)
      const c = typeof part.color === 'function' ? part.color(x, y, z) : part.color
      position.push(x, y, z)
      normal.push(nx, ny, nz)
      color.push(c[0] * light, c[1] * light, c[2] * light)
      gloss.push(part.gloss ?? 0)
      if (skinned) {
        const weights: [number, number][] = []
        if (Array.isArray(part.skin)) {
          const distances = part.skin.map((s) => [s.bone, s.shape(x, y, z)] as [number, number])
          const nearest = Math.min(...distances.map((d) => d[1]))
          for (const [bone, d] of distances) {
            const w = Math.exp(-(d - nearest) / (part.skinBlend ?? 0.014))
            if (w > 0.02) weights.push([bone, w])
          }
          weights.sort((a, b) => b[1] - a[1])
          weights.length = Math.min(weights.length, 4)
        } else weights.push([part.skin ?? 0, 1])
        const total = weights.reduce((sum, w) => sum + w[1], 0)
        for (let s = 0; s < 4; s++) {
          skinIndex.push(weights[s]?.[0] ?? 0)
          skinWeight.push((weights[s]?.[1] ?? 0) / total)
        }
      }
    }
    for (const i of mesh.index) index.push(i + offset)
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3))
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(color), 3))
  geometry.setAttribute('gloss', new BufferAttribute(new Float32Array(gloss), 1))
  if (skinned) {
    geometry.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(skinIndex), 4))
    geometry.setAttribute('skinWeight', new BufferAttribute(new Float32Array(skinWeight), 4))
  }
  geometry.setIndex(index)
  return geometry
}
