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
import type { PieceSymbol } from 'chess.js'
import { painted } from '../kit'
import { BOARD, PIECE, SQUARE, squareAt, squareCentre, TABLE } from '../layout'
import { pieceMaterial } from './materials'
import type { PiecePose } from '../playback'
import { PIECES, type PieceId } from '../positions'

const FLAT = new Quaternion()

export class ChessSet {
  readonly group = new Group()
  private readonly fine: Record<string, InstancedMesh> = {}
  private readonly coarse: Record<string, InstancedMesh> = {}
  private readonly slots: { type: PieceSymbol; index: number }[] = []
  private readonly blobs: InstancedMesh
  private readonly marks: Record<'last' | 'dot' | 'ring' | 'chosen', InstancedMesh>
  private readonly owned: { dispose(): void }[] = []

  constructor(fine: Record<PieceSymbol, BufferGeometry>, coarse: Record<PieceSymbol, BufferGeometry>) {
    const material = this.own(pieceMaterial())
    const count: Record<string, number> = {}
    for (const { type } of PIECES) this.slots.push({ type, index: (count[type] = (count[type] ?? 0) + 1) - 1 })
    for (const [set, source, layer] of [[this.fine, fine, 2], [this.coarse, coarse, 1]] as const)
      for (const type of Object.keys(source) as PieceSymbol[]) {
        const mesh = this.own(new InstancedMesh(this.own(source[type]), material, count[type]))
        // Black or white, and a seed so that no two pieces share the same grain.
        const tone = new Float32Array(count[type] * 2)
        PIECES.forEach((p, id) => {
          if (p.type === type) tone.set([p.color === 'w' ? 0 : 1, ((id * 37) % 101) / 101], this.slots[id].index * 2)
        })
        source[type].setAttribute('tone', new InstancedBufferAttribute(tone, 2))
        mesh.instanceMatrix.setUsage(DynamicDrawUsage)
        mesh.castShadow = layer === 1
        mesh.receiveShadow = layer === 2
        mesh.frustumCulled = false
        mesh.layers.set(layer)
        set[type] = mesh
        this.group.add(mesh)
      }

    const shade = this.own(
      painted(64, 64, (c) => {
        const g = c.createRadialGradient(32, 32, 8, 32, 32, 32)
        g.addColorStop(0, 'rgba(0,0,0,0.9)')
        g.addColorStop(0.42, 'rgba(0,0,0,0.62)')
        g.addColorStop(0.7, 'rgba(0,0,0,0.2)')
        g.addColorStop(1, 'rgba(0,0,0,0)')
        c.fillStyle = g
        c.fillRect(0, 0, 64, 64)
      }).texture,
    )
    const plane = this.own(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2))
    this.blobs = this.layer(plane, new MeshBasicMaterial({ map: shade, transparent: true, depthWrite: false, opacity: 0.62, color: 0 }), PIECES.length, 2)

    const glow = (color: number, opacity: number) => new MeshBasicMaterial({ color: new Color(color), transparent: true, opacity, depthWrite: false })
    this.marks = {
      last: this.layer(plane, glow(0xffc23d, 0.3), 2, 1),
      dot: this.layer(new RingGeometry(0.0001, 0.0075, 28).rotateX(-Math.PI / 2), glow(0x35d39a, 0.85), 32, 3),
      ring: this.layer(new RingGeometry(0.0205, 0.0235, 40).rotateX(-Math.PI / 2), glow(0x35d39a, 0.9), 32, 3),
      chosen: this.layer(new RingGeometry(0.0205, 0.024, 40).rotateX(-Math.PI / 2), glow(0xffd166, 0.95), 1, 3),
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

  update(poses: PiecePose[]) {
    const m = new Matrix4()
    const at = new Vector3()
    const turn = new Quaternion()
    const size = new Vector3()
    const euler = new Euler()
    const used: Record<string, number> = {}
    poses.forEach((p, id) => {
      const { type, index } = this.slots[id]
      if (p.scale > 0) used[type] = Math.max(used[type] ?? 0, index + 1)
      turn.setFromEuler(euler.set(0, p.yaw, p.tilt, 'YZX'))
      m.compose(at.set(p.x, p.y, p.z), turn, size.setScalar(p.scale))
      this.coarse[type].setMatrixAt(index, m)
      this.fine[type].setMatrixAt(index, m)
      // Contact shade: tight under a standing piece, gone once it is lifted.
      const onBoard = Math.max(Math.abs(p.x), Math.abs(p.z)) < BOARD.size / 2
      const ground = onBoard ? BOARD.top : TABLE.top
      const near = Math.max(0, 1 - (p.y - ground) / 0.03) * p.scale
      const width = PIECE[type].base * 3.1 * near
      this.blobs.setMatrixAt(id, m.compose(at.set(p.x, ground + 0.0002 + id * 1e-6, p.z), FLAT, size.set(width, 1, width)))
    })
    // Spare pieces for promotions come last in each batch, so they cost nothing until needed.
    for (const set of [this.fine, this.coarse]) for (const type of Object.keys(set)) set[type].count = used[type] ?? 0
    for (const mesh of [...Object.values(this.fine), ...Object.values(this.coarse), this.blobs]) mesh.instanceMatrix.needsUpdate = true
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
