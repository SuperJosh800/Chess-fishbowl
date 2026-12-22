// The dark hall outside the glass: about 400 seats, most of them taken, and two live screens.

import {
  BoxGeometry,
  BufferAttribute,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { HALL, ROOM } from '../layout'
import { hallMaterial } from './materials'
import { random } from '../math'
import { axis, box, ellipsoid, limb, sculpt, union, type Sdf } from './sdf'
import type { Screen } from '../screen'

/** A seated spectator, simple enough to repeat hundreds of times. Faces -z, sitting on y = 0.45. */
function spectatorGeometry() {
  const body: Sdf = (x, y, z) => {
    const ax = Math.abs(x)
    let d = ellipsoid(x, y, z, [0, 0.72, 0], [0.19, 0.32, 0.13])
    d = union(d, limb(ax, y, z, [0.05, 0.93, 0], [0.15, 0.9, 0], 0.07, 0.065), 0.06)
    d = union(d, limb(ax, y, z, [0.185, 0.88, 0], [0.22, 0.64, -0.06], 0.056, 0.048), 0.03)
    d = union(d, limb(ax, y, z, [0.22, 0.64, -0.06], [0.08, 0.6, -0.27], 0.048, 0.04), 0.03)
    d = union(d, limb(ax, y, z, [0.1, 0.52, 0], [0.12, 0.51, -0.42], 0.085, 0.066), 0.06)
    return union(d, limb(ax, y, z, [0.12, 0.5, -0.42], [0.12, 0.08, -0.42], 0.062, 0.05), 0.03)
  }
  const head: Sdf = (x, y, z) => union(ellipsoid(x, y, z, [0, 1.15, -0.02], [0.08, 0.118, 0.1]), limb(x, y, z, [0, 0.95, 0], [0, 1.08, 0], 0.055, 0.05), 0.03)
  return sculpt([
    { shape: body, grid: [axis(-0.34, 0.34, 0.115), axis(0, 1.06, 0.125), axis(-0.54, 0.2, 0.12)], color: [1, 1, 1], crease: 0.1 },
    { shape: head, grid: [axis(-0.11, 0.11, 0.055), axis(0.94, 1.31, 0.06), axis(-0.15, 0.13, 0.06)], color: (_x, y, z) => (y > 1.19 || z > 0.03 ? [0.1, 0.08, 0.07] : [0.9, 0.62, 0.46]), crease: 0.05 },
  ])
}

/** A deep-buttoned leather armchair, simplified. Faces -z. */
function armchairGeometry() {
  const shape: Sdf = (x, y, z) => {
    const ax = Math.abs(x)
    let d = box(x, y, z, [0, 0.3, 0], [0.36, 0.14, 0.34], 0.07)
    d = Math.min(d, box(ax, y, z, [0.4, 0.36, 0], [0.07, 0.26, 0.38], 0.05), box(x, y, z, [0, 0.48, 0.33], [0.42, 0.36, 0.07], 0.05))
    d = Math.min(d, limb(ax, y, z, [0.42, 0.62, -0.34], [0.42, 0.64, 0.3], 0.085, 0.085))
    return Math.min(d, limb(x, y, z, [-0.4, 0.84, 0.36], [0.4, 0.84, 0.36], 0.085, 0.085))
  }
  return sculpt([{ shape, grid: [axis(-0.55, 0.55, 0.09), axis(0.04, 0.98, 0.09), axis(-0.5, 0.52, 0.09)], color: [1, 1, 1], crease: 0.09 }])
}

function chairGeometry() {
  const b = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z)
  const g = mergeGeometries([
    b(0.44, 0.07, 0.42, 0, 0.44, 0),
    b(0.42, 0.42, 0.05, 0, 0.74, 0.2),
    ...[-1, 1].flatMap((s) => [b(0.03, 0.42, 0.03, s * 0.19, 0.2, -0.18), b(0.03, 0.42, 0.03, s * 0.19, 0.2, 0.18)]),
  ])
  g.setAttribute('color', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3))
  return g
}

export class Hall {
  readonly group = new Group()
  private readonly owned: { dispose(): void }[] = []
  private readonly materials: ReturnType<typeof hallMaterial>[] = []
  private readonly crowd: InstancedMesh

  constructor(screens: Screen) {
    const { halfWidth, end, floor, height } = HALL
    const top = floor + height
    const start = ROOM.glass + 0.35
    const depth = end - start
    const middle = (end + start) / 2

    this.add(new PlaneGeometry(halfWidth * 2, depth).rotateX(-Math.PI / 2), this.dark(0x3b2f3a), [0, floor, middle])
    this.add(new PlaneGeometry(halfWidth * 2, depth).rotateX(Math.PI / 2), this.dark(0x20222c), [0, top, middle])
    this.add(new BoxGeometry(ROOM.halfWidth * 2 + 0.1, -floor, 0.02), this.dark(0x23262f), [0, floor / 2, start])

    // Drapes: long folds down every wall.
    const drape = (width: number) => {
      const g = new PlaneGeometry(width, height, Math.round(width * 9), 1)
      const p = g.getAttribute('position')
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 11) * 0.05 + Math.sin(p.getX(i) * 4.3) * 0.03)
      g.computeVertexNormals()
      return g
    }
    const velvet = this.dark(0x33283a)
    const y = floor + height / 2
    this.add(drape(depth).rotateY(Math.PI / 2), velvet, [-halfWidth, y, middle])
    this.add(drape(depth).rotateY(-Math.PI / 2), velvet, [halfWidth, y, middle])
    this.add(drape(halfWidth * 2).rotateY(Math.PI), velvet, [0, y, end])
    const side = halfWidth - ROOM.halfWidth
    for (const s of [-1, 1]) this.add(drape(side), velvet, [s * (ROOM.halfWidth + side / 2), y, ROOM.glass + 0.12])
    this.add(new BoxGeometry(ROOM.halfWidth * 2 + 0.1, top - ROOM.height, 0.3), this.dark(0x1b1d26), [0, (top + ROOM.height) / 2, ROOM.glass + 0.1])

    // Small lights: a few in the ceiling, and along the aisle.
    const dots: BufferGeometry[] = []
    for (let x = -7; x <= 7; x += 3.5) for (let z = 5; z <= 19; z += 3.5) dots.push(new PlaneGeometry(0.09, 0.09).rotateX(Math.PI / 2).translate(x, top - 0.01, z))
    for (let z = 7.6; z <= 19; z += 1.6) for (const s of [-1, 1]) dots.push(new PlaneGeometry(0.05, 0.012).rotateX(-Math.PI / 2).translate(s * 0.72, floor + 0.006, z))
    this.add(mergeGeometries(dots), this.own(new MeshBasicMaterial({ color: new Color(0xffc98a).multiplyScalar(0.75) })), [0, 0, 0])

    // Seats: two rows of armchairs in front, dining chairs behind, an aisle down the middle.
    const rnd = random(14)
    const armchairs: Vector3[] = []
    const chairs: Vector3[] = []
    for (const z of [5.1, 6.5]) for (let i = 0; i < 6; i++) for (const s of [-1, 1]) armchairs.push(new Vector3(s * (1.15 + i * 1.12), floor, z))
    for (let row = 0; row < 15; row++) for (let i = 0; i < 13; i++) for (const s of [-1, 1]) chairs.push(new Vector3(s * (1.05 + i * 0.57), floor, 8.2 + row * 0.78))
    this.seats(armchairGeometry(), armchairs, 0x6e4430)
    this.seats(chairGeometry(), chairs, 0x554a52)

    const people: Matrix4[] = []
    const colors: Color[] = []
    for (const [list, chance, lift] of [[armchairs, 0.92, -0.03], [chairs, 0.62, 0]] as const)
      for (const at of list) {
        if (rnd() > chance) continue
        const facing = Math.atan2(at.x, at.z - 1) * 0.8 + (rnd() - 0.5) * 0.3
        const size = 0.94 + rnd() * 0.12
        people.push(
          new Matrix4().compose(
            new Vector3(at.x + (rnd() - 0.5) * 0.06, at.y + lift, at.z - 0.03),
            new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), facing).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), (rnd() - 0.55) * 0.16)),
            new Vector3(size, size, size),
          ),
        )
        colors.push(new Color().setHSL(rnd(), 0.18 * rnd(), 0.2 + rnd() * rnd() * 0.6))
      }
    const spectator = this.own(spectatorGeometry())
    this.crowd = new InstancedMesh(spectator, this.dark(0xb0a8a4, true), people.length)
    people.forEach((m, i) => {
      this.crowd.setMatrixAt(i, m)
      this.crowd.setColorAt(i, colors[i])
    })
    this.group.add(this.own(this.crowd))

    // Two screens, one each side of the stage.
    const panel = this.own(new PlaneGeometry(2.2, 1.375))
    const picture = this.own(new MeshBasicMaterial({ map: screens.texture, color: 0xd8d8d8 }))
    for (const s of [-1, 1]) {
      const tilt = -s * 0.16
      const frame = this.add(new BoxGeometry(2.28, 1.455, 0.06), this.dark(0x14151a), [s * 5.05, 1.45, ROOM.glass + 0.42])
      frame.rotation.y = tilt
      const mesh = new Mesh(panel, picture)
      mesh.position.set(s * 5.05 + Math.sin(tilt) * 0.032, 1.45, ROOM.glass + 0.42 + Math.cos(tilt) * 0.032)
      mesh.rotation.y = tilt
      this.group.add(mesh)
    }
  }

  level(v: number) {
    for (const m of this.materials) m.uniforms.glow.value = 0.5 + 0.9 * v
  }

  /** Fewer people on slow machines. */
  thin(share: number) {
    this.crowd.count = Math.round((this.crowd.instanceMatrix.count as number) * share)
  }

  private seats(geometry: BufferGeometry, at: Vector3[], color: number) {
    const mesh = new InstancedMesh(this.own(geometry), this.dark(color, true), at.length)
    at.forEach((p, i) => mesh.setMatrixAt(i, new Matrix4().makeRotationY(Math.atan2(p.x, p.z) * 0.5).setPosition(p)))
    this.group.add(this.own(mesh))
  }

  private dark(color: number, tinted = false) {
    const m = this.own(hallMaterial(color, tinted))
    this.materials.push(m)
    return m
  }

  private own<T extends { dispose(): void }>(thing: T) {
    this.owned.push(thing)
    return thing
  }

  private add(geometry: BufferGeometry, material: Material, at: [number, number, number]) {
    const mesh = new Mesh(this.own(geometry), material)
    mesh.position.set(...at)
    this.group.add(mesh)
    return mesh
  }

  dispose() {
    this.owned.forEach((o) => o.dispose())
  }
}
