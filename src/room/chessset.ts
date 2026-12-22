// Draws the pieces and the marks on the board, and works out what a tap or click points at.

import {
  Color,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Vector3,
  type BufferGeometry,
  type Ray,
} from 'three'
import type { Assets } from './assets'
import { BOARD, PIECE, SQUARE, squareAt, squareCentre } from './layout'
import { pieceGeometries } from './pieces'
import { MIRRORED } from './reflection'
import { pieceMaterial } from './wood'
import type { PiecePose } from './playback'
import { PIECES, type PieceId } from './positions'

/** Closer than this to the eye, a piece is drawn at full detail. Metres. */
const NEAR = 0.2
const FAR = 1.5
const NEIGHBOURS = 4

type Batch = { mesh: InstancedMesh; tone: InstancedBufferAttribute; near: InstancedBufferAttribute[] }

export class ChessSet {
  readonly group = new Group()
  /** Three levels of detail for the eye, two for the board's reflection, and the lightest for shadows. */
  private readonly sets: Record<'close' | 'middle' | 'far' | 'below' | 'belowFar' | 'shade', Record<string, Batch>>
  private readonly marks: Record<'last' | 'dot' | 'ring' | 'chosen', InstancedMesh>
  private readonly owned: { dispose(): void }[] = []

  constructor(assets: Assets) {
    const polished = this.own(pieceMaterial(assets, true))
    const simple = this.own(pieceMaterial(assets, false))
    const batch = (level: 0 | 1 | 2, layer: number, shadow: boolean) => {
      const out: Record<string, Batch> = {}
      for (const [type, geometry] of Object.entries(pieceGeometries(assets, level))) {
        const count = PIECES.filter((p) => p.type === type).length
        const mesh = this.own(new InstancedMesh(this.own(geometry), layer === 2 ? polished : simple, count))
        const tone = new InstancedBufferAttribute(new Float32Array(count * 2), 2)
        geometry.setAttribute('tone', tone)
        const near = layer === 2 ? [...Array(NEIGHBOURS)].map(() => new InstancedBufferAttribute(new Float32Array(count * 4), 4)) : []
        near.forEach((a, i) => geometry.setAttribute(`near${i}`, a.setUsage(DynamicDrawUsage)))
        mesh.instanceMatrix.setUsage(DynamicDrawUsage)
        tone.setUsage(DynamicDrawUsage)
        mesh.castShadow = shadow
        mesh.receiveShadow = !shadow
        mesh.frustumCulled = false
        mesh.layers.set(layer)
        this.group.add(mesh)
        out[type] = { mesh, tone, near }
      }
      return out
    }
    this.sets = {
      close: batch(0, 2, false),
      middle: batch(1, 2, false),
      far: batch(2, 2, false),
      below: batch(1, MIRRORED, false),
      belowFar: batch(2, MIRRORED, false),
      shade: batch(2, 1, true),
    }

    const plane = this.own(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2))
    const glow = (color: number, opacity: number) => new MeshBasicMaterial({ color: new Color(color), transparent: true, opacity, depthWrite: false })
    this.marks = {
      last: this.layer(plane, glow(0xffb02e, 0.2), 2, 1),
      dot: this.layer(new RingGeometry(0.0001, 0.0075, 48).rotateX(-Math.PI / 2), glow(0x35d39a, 0.85), 32, 3),
      ring: this.layer(new RingGeometry(0.0205, 0.0235, 72).rotateX(-Math.PI / 2), glow(0x35d39a, 0.9), 32, 3),
      chosen: this.layer(new RingGeometry(0.0205, 0.024, 72).rotateX(-Math.PI / 2), glow(0xffd166, 0.95), 1, 3),
    }
    for (const m of Object.values(this.marks)) m.count = 0
  }

  private layer(geometry: BufferGeometry, material: MeshBasicMaterial, count: number, order: number) {
    const mesh = this.own(new InstancedMesh(this.own(geometry), this.own(material), count))
    mesh.frustumCulled = false
    mesh.renderOrder = order
    this.group.add(mesh)
    return mesh
  }

  /** `eye` decides which pieces deserve full detail; `fine` turns that detail off on slow machines. */
  update(poses: PiecePose[], eye: Vector3, fine: boolean) {
    const m = new Matrix4()
    const at = new Vector3()
    const turn = new Quaternion()
    const size = new Vector3()
    const euler = new Euler()
    const used = { close: {}, middle: {}, far: {}, below: {}, belowFar: {}, shade: {} } as Record<keyof ChessSet['sets'], Record<string, number>>
    const shown = poses.map((p, id) => ({ p, id })).filter(({ p }) => p.scale > 0)
    for (const { p, id } of shown) {
      const { type, color } = PIECES[id]
      turn.setFromEuler(euler.set(0, p.yaw, p.tilt, 'YZX'))
      m.compose(at.set(p.x, p.y, p.z), turn, size.setScalar(p.scale))
      // A seed so that no two pieces are cut from the same place.
      const seed = ((id * 37) % 101) / 101
      const { height } = PIECE[type]
      const away = Math.hypot(p.x - eye.x, p.z - eye.z, Math.max(0, eye.y - p.y - height))
      const seen = fine && away < NEAR ? 'close' : away < FAR ? 'middle' : 'far'
      const around = shown
        .filter((o) => o.id !== id && Math.abs(o.p.y - p.y) < 0.09)
        .map((o) => ({ o, d: (o.p.x - p.x) ** 2 + (o.p.z - p.z) ** 2 }))
        .sort((a, b) => a.d - b.d)
        .slice(0, NEIGHBOURS)
      for (const name of [seen, away < NEAR * 1.6 ? 'below' : 'belowFar', 'shade'] as const) {
        const batch = this.sets[name][type]
        const index = used[name][type] ?? 0
        used[name][type] = index + 1
        batch.mesh.setMatrixAt(index, m)
        batch.tone.setXY(index, color === 'w' ? 0 : 1, seed)
        batch.near.forEach((a, i) => {
          const o = around[i]?.o
          if (!o) return a.setXYZW(index, 9, 9, 0, 0)
          const kind = PIECES[o.id]
          const { base, height: tall } = PIECE[kind.type]
          a.setXYZW(index, o.p.x, o.p.z, (kind.color === 'w' ? base : -base) * o.p.scale, o.p.y + tall * o.p.scale)
        })
      }
    }
    for (const [name, set] of Object.entries(this.sets))
      for (const [type, { mesh, tone, near }] of Object.entries(set)) {
        mesh.count = used[name as keyof ChessSet['sets']][type] ?? 0
        mesh.instanceMatrix.needsUpdate = tone.needsUpdate = true
        for (const a of near) a.needsUpdate = true
      }
  }

  /** Marks the last move, the chosen piece and the squares it can go to. */
  mark(last: string[], chosen: string | null, quiet: string[], captures: string[]) {
    const put = (mesh: InstancedMesh, squares: string[], lift: number, size = 1) => {
      mesh.count = squares.length
      squares.forEach((s, i) => {
        const [x, y, z] = squareCentre(s)
        mesh.setMatrixAt(i, new Matrix4().makeScale(size, 1, size).setPosition(x, y + lift, z))
      })
      mesh.instanceMatrix.needsUpdate = true
    }
    put(this.marks.last, last, 0.00015, SQUARE * 0.985)
    put(this.marks.dot, quiet, 0.0004)
    put(this.marks.ring, captures, 0.0004)
    put(this.marks.chosen, chosen ? [chosen] : [], 0.0005)
  }

  /** How far a ray goes before it meets a piece or the board. */
  reach(ray: Ray, poses: PiecePose[]) {
    const ground = ray.direction.y < 0 ? (BOARD.top - ray.origin.y) / ray.direction.y : Infinity
    let best = ground
    poses.forEach((p, id) => {
      if (p.scale < 0.5) return
      const { base, height } = PIECE[PIECES[id].type]
      const [x, z] = [p.x - ray.origin.x, p.z - ray.origin.z]
      const flat = Math.hypot(ray.direction.x, ray.direction.z) || 1e-6
      const along = (x * ray.direction.x + z * ray.direction.z) / flat
      const off = Math.abs(x * ray.direction.z - z * ray.direction.x) / flat
      const y = ray.origin.y + (ray.direction.y / flat) * along
      if (along > base && off < base && y < p.y + height && y > p.y) best = Math.min(best, (along - base * 0.5) / flat)
    })
    return best
  }

  /** The piece or square a ray meets first. Pieces count as upright cylinders, which forgives near misses. */
  pick(ray: Ray, poses: PiecePose[]): { piece: PieceId | null; square: string | null } {
    let best = Infinity
    let piece: PieceId | null = null
    const { origin: o, direction: d } = ray
    poses.forEach((p, id) => {
      if (p.scale < 0.5) return
      const { height, base } = PIECE[PIECES[id].type]
      const r = base * 0.92
      const [ox, oz] = [o.x - p.x, o.z - p.z]
      const a = d.x * d.x + d.z * d.z
      const b = ox * d.x + oz * d.z
      const c = ox * ox + oz * oz - r * r
      const root = b * b - a * c
      if (root < 0) return
      let t = (-b - Math.sqrt(root)) / (a || 1e-9)
      const y = o.y + d.y * t
      if (y > p.y + height && d.y < 0) {
        // Down through the top.
        t = (p.y + height - o.y) / d.y
        if (Math.hypot(ox + d.x * t, oz + d.z * t) > r) return
      } else if (y < p.y || y > p.y + height) return
      if (t > 0.001 && t < best) {
        best = t
        piece = id
      }
    })
    const ground = (BOARD.top - o.y) / d.y
    const at = ground > 0 && ground < best ? squareAt(o.x + d.x * ground, o.z + d.z * ground) : null
    if (at) return { piece: null, square: at }
    if (piece === null) return { piece, square: null }
    const p = poses[piece]
    return { piece, square: Math.abs(p.y - BOARD.top) < 0.002 ? squareAt(p.x, p.z) : null }
  }

  private own<T extends { dispose(): void }>(thing: T) {
    this.owned.push(thing)
    return thing
  }

  dispose() {
    this.owned.forEach((o) => o.dispose())
  }
}
