// The glass room: floor, slatted walls, title backdrop, luminous ceiling, flags and the two arbiters.

import {
  BoxGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { Figure, HANDS, handTurn } from './figure'
import { clothGeometry, flagTexture, type Country } from '../flags'
import { assemble, block, painted, part, rod, slab } from '../kit'
import { ROOM, SEAT } from '../layout'
import { carpetMaterial, woodMaterial } from './materials'
import { ARBITERS } from './people'

const DEPTH = ROOM.glass - ROOM.back
const MIDDLE = (ROOM.glass + ROOM.back) / 2

export class Chamber {
  readonly group = new Group()
  /** Parts between the room and the hall, left out of the reflection. */
  readonly front = new Group()
  private readonly panels: MeshBasicMaterial
  private readonly edge: MeshBasicMaterial
  private readonly owned: { dispose(): void }[] = []
  private readonly arbiters: Figure[] = []

  constructor(shared: Material, chair: BufferGeometry) {
    const { halfWidth, back, glass, height } = ROOM
    this.group.add(this.front)

    const floor = this.add(new PlaneGeometry(halfWidth * 2, DEPTH + 0.35).rotateX(-Math.PI / 2), carpetMaterial(0x1f2437), [0, 0, MIDDLE + 0.175])
    floor.receiveShadow = true

    // A rug under the table, with a brass line around it.
    const rug = painted(1024, 1024, (c) => {
      c.fillStyle = '#1c2a55'
      c.fillRect(0, 0, 1024, 1024)
      c.strokeStyle = '#b08d52'
      c.lineWidth = 7
      c.strokeRect(46, 46, 932, 932)
      c.strokeStyle = '#33467e'
      c.lineWidth = 14
      c.strokeRect(74, 74, 876, 876)
    }).texture
    this.owned.push(rug)
    this.add(new PlaneGeometry(3.7, 2.9).rotateX(-Math.PI / 2), carpetMaterial(0xffffff, rug), [0, 0.002, 0.05])

    // Walls: dark blue felt with upright slats, washed with light from above.
    const wash = painted(8, 256, (c) => {
      const g = c.createLinearGradient(0, 0, 0, 256)
      g.addColorStop(0, '#5a72ae')
      g.addColorStop(0.3, '#33467a')
      g.addColorStop(0.75, '#212d52')
      g.addColorStop(1, '#161e3a')
      c.fillStyle = g
      c.fillRect(0, 0, 8, 256)
    }).texture
    this.owned.push(wash)
    const felt = new MeshStandardMaterial({ map: wash, roughness: 0.95 })
    this.add(new PlaneGeometry(halfWidth * 2, height), felt, [0, height / 2, back])
    this.add(new PlaneGeometry(DEPTH, height).rotateY(Math.PI / 2), felt, [-halfWidth, height / 2, MIDDLE])
    this.add(new PlaneGeometry(DEPTH, height).rotateY(-Math.PI / 2), felt, [halfWidth, height / 2, MIDDLE])
    const slat = new BoxGeometry(0.035, height, 0.045)
    const at: Matrix4[] = []
    for (let x = -halfWidth + 0.09; x < halfWidth; x += 0.122) if (Math.abs(x) > 1.72) at.push(new Matrix4().makeTranslation(x, height / 2, back + 0.022))
    for (let z = back + 0.12; z < glass - 0.05; z += 0.122)
      for (const s of [-1, 1]) if (s < 0 || z < -0.35 || z > 0.72) at.push(new Matrix4().makeRotationY(Math.PI / 2).setPosition(s * (halfWidth - 0.022), height / 2, z))
    const slats = new InstancedMesh(slat, felt, at.length)
    at.forEach((m, i) => slats.setMatrixAt(i, m))
    this.group.add(slats)
    this.owned.push(slat, felt, slats)

    // The backdrop: a chessboard dissolving to the right behind the title. Plain words, no logos.
    const title = painted(2048, 1024, (c) => {
      const g = c.createLinearGradient(0, 0, 2048, 1024)
      g.addColorStop(0, '#1a2c66')
      g.addColorStop(1, '#0e1838')
      c.fillStyle = g
      c.fillRect(0, 0, 2048, 1024)
      for (let i = 0; i < 24; i++)
        for (let j = 0; j < 12; j++) {
          if ((i + j) % 2) continue
          const fade = Math.pow(Math.abs(i - 11.5) / 11.5, 2.2) * (0.6 + 0.4 * Math.sin(i * 12.9 + j * 78.2))
          c.fillStyle = `rgba(140,170,255,${(0.24 * fade).toFixed(3)})`
          c.fillRect(i * 85.4, j * 85.4, 85.4, 85.4)
        }
      c.fillStyle = '#f3efe4'
      c.textAlign = 'center'
      c.font = '600 142px Georgia, "Times New Roman", serif'
      c.fillText('World Chess', 1024, 400)
      c.fillText('Championship', 1024, 556)
      c.fillStyle = '#d9b479'
      c.fillRect(824, 632, 400, 5)
      c.font = '500 72px Georgia, "Times New Roman", serif'
      c.fillText('Singapore 2024', 1024, 742)
    }).texture
    this.owned.push(title)
    this.add(new BoxGeometry(3.36, 1.72, 0.05), new MeshStandardMaterial({ color: 0x0b1024, roughness: 0.6 }), [0, 1.62, back + 0.045])
    this.add(new PlaneGeometry(3.28, 1.64), new MeshStandardMaterial({ map: title, roughness: 0.75, emissive: 0xffffff, emissiveMap: title, emissiveIntensity: 0.22 }), [0, 1.62, back + 0.0715])

    // Ceiling: six luminous panels in a dark grid.
    const ceiling = this.add(new PlaneGeometry(halfWidth * 2, DEPTH).rotateX(Math.PI / 2), new MeshBasicMaterial({ color: 0x141a2b }), [0, height, MIDDLE])
    ceiling.receiveShadow = false
    this.panels = new MeshBasicMaterial({ color: 0xffffff })
    const lights: BufferGeometry[] = []
    const rims: BufferGeometry[] = []
    for (const x of [-2.2, 0, 2.2])
      for (const z of [-2, 0.3]) {
        lights.push(new PlaneGeometry(1.5, 1.3).rotateX(Math.PI / 2).translate(x, height - 0.028, z + 0.2))
        for (const s of [-1, 1]) {
          rims.push(block(1.56, 0.05, 0.03).translate(x, height - 0.02, z + 0.2 + s * 0.665))
          rims.push(block(0.03, 0.05, 1.36).translate(x + s * 0.765, height - 0.02, z + 0.2))
        }
      }
    this.add(mergeGeometries(lights), this.panels)
    this.add(mergeGeometries(rims), new MeshStandardMaterial({ color: 0x2a2f3c, roughness: 0.5, metalness: 0.4 }))

    // The door to the players' lounge, on the right.
    this.add(
      assemble([
        part(block(0.05, 2.16, 0.98), 0x2a2018, 0.5, [halfWidth - 0.02, 1.08, 0.185]),
        part(block(0.075, 2.22, 0.05), 0x14171f, 0.6, [halfWidth - 0.03, 1.11, -0.33]),
        part(block(0.075, 2.22, 0.05), 0x14171f, 0.6, [halfWidth - 0.03, 1.11, 0.7]),
        part(block(0.075, 0.05, 1.08), 0x14171f, 0.6, [halfWidth - 0.03, 2.2, 0.185]),
        part(rod(0.011, 0.011, 0.14, 12), 0xb9bec6, 0.9, [halfWidth - 0.085, 1.02, -0.2], [Math.PI / 2, 0, 0]),
      ]),
      shared,
    )

    // Frame of the glass, and the lit edge of the stage.
    const frame: BufferGeometry[] = []
    const metal = 0x17191f
    for (let i = 0; i <= 4; i++) frame.push(part(block(i % 4 ? 0.007 : 0.09, ROOM.paneHeight, i % 4 ? 0.014 : 0.07), i % 4 ? 0x2b3a40 : metal, 0.65, [-halfWidth + i * 1.83, ROOM.paneHeight / 2, glass]))
    frame.push(part(block(halfWidth * 2 + 0.09, 0.06, 0.08), metal, 0.65, [0, 0.03, glass]))
    frame.push(part(block(halfWidth * 2 + 0.09, height - ROOM.paneHeight, 0.08), metal, 0.65, [0, (height + ROOM.paneHeight) / 2, glass]))
    this.add(assemble(frame), shared, [0, 0, 0], this.front)
    this.edge = new MeshBasicMaterial({ color: 0xffffff })
    this.add(new BoxGeometry(halfWidth * 2 + 0.1, 0.012, 0.012), this.edge, [0, -0.03, glass + 0.355], this.front)

    this.flags()
    this.desks(shared, chair)
    this.shadows()
    this.level(1)
  }

  private flags() {
    const poles: BufferGeometry[] = []
    const cloth = clothGeometry(0.95, 0.63, 0.78, 3.2)
    const list: [Country, number][] = [['china', -3.05], ['singapore', -2.3], ['singapore', 2.3], ['india', 3.05]]
    const maps = new Map<Country, MeshStandardMaterial>()
    for (const [country, x] of list) {
      const z = ROOM.back + 0.3
      poles.push(part(rod(0.12, 0.14, 0.035, 28), 0xa98548, 0.85, [x, 0.018, z]))
      poles.push(part(rod(0.012, 0.012, 2.2, 14), 0x6a4a2a, 0.6, [x, 1.13, z]))
      poles.push(part(rod(0.0005, 0.022, 0.09, 14), 0xc9a65c, 0.9, [x, 2.28, z]))
      let material = maps.get(country)
      if (!material) {
        const map = flagTexture(country)
        this.owned.push(map)
        material = new MeshStandardMaterial({ map, side: DoubleSide, roughness: 0.8 })
        maps.set(country, material)
      }
      this.add(cloth, material, [x, 2.2, z])
    }
    this.add(assemble(poles), new MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.35 }))
  }

  private desks(shared: Material, chair: BufferGeometry) {
    const wood = woodMaterial(0x4a3428, 0x2a1c15, { rings: 40, roughness: 0.45 })
    const tops: BufferGeometry[] = []
    const things: BufferGeometry[] = []
    for (const s of [-1, 1]) {
      const [x, z] = [s * 2.72, -1.5]
      const desk: BufferGeometry[] = [
        slab(0.6, 1.05, 0.03, 0.02, 0.004).translate(0, 0.74, 0),
        block(0.025, 0.56, 0.98).translate(-s * 0.24, 0.43, 0).toNonIndexed(),
        block(0.5, 0.71, 0.025).translate(0, 0.355, 0.49).toNonIndexed(),
        block(0.5, 0.71, 0.025).translate(0, 0.355, -0.49).toNonIndexed(),
      ]
      for (const d of desk) tops.push(d.rotateY(-s * 0.3).translate(x, 0, z))
      const near = (dx: number, dz: number) => {
        const a = -s * 0.3
        return [x + dx * Math.cos(a) + dz * Math.sin(a), z - dx * Math.sin(a) + dz * Math.cos(a)]
      }
      const [px, pz] = near(-s * 0.05, 0.12)
      things.push(part(block(0.21, 0.004, 0.297), 0xe9e6dc, 0.1, [px, 0.743, pz], [0, -s * 0.3 + 0.1, 0]))
      const [lx, lz] = near(-s * 0.08, -0.26)
      things.push(part(slab(0.22, 0.32, 0.014, 0.01, 0.003), 0x3a3f49, 0.7, [lx, 0.755, lz], [0, -s * 0.3, 0]))
      things.push(part(slab(0.21, 0.32, 0.008, 0.01, 0.002), 0x3a3f49, 0.7, [lx - s * 0.13, 0.85, lz + 0.03], [0, -s * 0.3, -s * (Math.PI / 2 - 0.25)]))

      const turn = (-s * Math.PI) / 2 + s * -0.3 * -1
      const seat = new Mesh(chair, shared)
      const [cx, cz] = near(s * 0.58, 0)
      seat.position.set(cx, 0, cz)
      seat.rotation.y = turn
      this.group.add(seat)

      const figure = new Figure(ARBITERS[s < 0 ? 0 : 1], shared, [{ detail: 0.46, layer: 0, shadow: true }])
      figure.root.position.set(cx, SEAT.hipHeight, cz)
      figure.root.rotation.y = turn
      this.group.add(figure.root)
      figure.root.updateMatrixWorld(true)
      figure.torso(
        { lean: 0.2, twist: 0, roll: 0, forward: 0, rise: 0, nod: 0, tilt: 0, follow: 0.9, lids: 1, smile: 0, wide: 0, sorrow: 0, breath: 0 },
        0,
        new Vector3(0, 0.95, 0),
      )
      const world = figure.root.getWorldQuaternion(new Quaternion())
      for (const side of ['L', 'R'] as const) {
        const k = side === 'L' ? 1 : -1
        const wrist = figure.root.localToWorld(new Vector3(k * 0.15, 0.206, 0.3 + (side === 'R' ? 0.035 : 0)))
        const hand = world.clone().multiply(handTurn(new Vector3(-k * 0.84, -0.1, 0.45), new Vector3(0, -1, 0)))
        figure.arm(side, { wrist, turn: hand, shape: HANDS.rest, pole: new Vector3(k * 0.9, -0.6, -0.5) })
        figure.leg(side, new Vector3(k * 0.12, 0.088 - SEAT.hipHeight, 0.4), new Vector3(k * 0.1, 0.7, 1))
      }
      this.arbiters.push(figure)
    }
    this.add(mergeGeometries(tops), wood).castShadow = false
    this.add(assemble(things), shared)
  }

  /** Soft pools of shade where things meet the floor. */
  private shadows() {
    const map = painted(128, 128, (c) => {
      const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
      g.addColorStop(0, 'rgba(0,0,0,0.85)')
      g.addColorStop(0.45, 'rgba(0,0,0,0.45)')
      g.addColorStop(1, 'rgba(0,0,0,0)')
      c.fillStyle = g
      c.fillRect(0, 0, 128, 128)
    }).texture
    this.owned.push(map)
    const spots: [number, number, number, number][] = [
      [0, 0, 1.3, 1.7],
      [-SEAT.chair, 0, 1, 1],
      [SEAT.chair, 0, 1, 1],
      [-2.72, -1.5, 1.2, 1.6],
      [2.72, -1.5, 1.2, 1.6],
      [-3.28, -1.33, 1.1, 1.1],
      [3.28, -1.33, 1.1, 1.1],
      ...[-3.05, -2.3, 2.3, 3.05].map((x) => [x, ROOM.back + 0.3, 0.5, 0.5] as [number, number, number, number]),
    ]
    const plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    const material = new MeshBasicMaterial({ map, transparent: true, depthWrite: false, opacity: 0.6, color: 0x000000 })
    const mesh = new InstancedMesh(plane, material, spots.length)
    spots.forEach(([x, z, w, d], i) => mesh.setMatrixAt(i, new Matrix4().compose(new Vector3(x, 0.003 + i * 0.0002, z), new Quaternion(), new Vector3(w, 1, d))))
    this.group.add(mesh)
    this.owned.push(plane, material, mesh)
  }

  level(v: number) {
    this.panels.color.set(0xfff0da).multiplyScalar(0.35 + 1.25 * v)
    this.edge.color.set(new Color(0x7fa2ff)).multiplyScalar(0.6 + v * 0.7)
  }

  private add(geometry: BufferGeometry, material: Material, at: [number, number, number] = [0, 0, 0], parent: Group = this.group) {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(...at)
    mesh.receiveShadow = true
    parent.add(mesh)
    this.owned.push(geometry, material)
    return mesh
  }

  dispose() {
    this.owned.forEach((o) => o.dispose())
    this.arbiters.forEach((a) => a.dispose())
  }
}
