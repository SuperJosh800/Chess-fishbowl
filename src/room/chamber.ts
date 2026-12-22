// The glass room: floor, slatted walls, title backdrop, luminous ceiling, flags and the two arbiters.

import {
  BoxGeometry,
  Color,
  DoubleSide,
  Group,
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
import { clothGeometry, flagTexture, type Country } from './flags'
import { assemble, block, painted, part, rod, slab } from './kit'
import { ROOM, SEAT } from './layout'
import { roomMaterial } from './surfaces'
import type { Assets } from './assets'
import { shared as light } from './shading'
import { ARBITERS } from './people'

/** The backdrop: plain words over a chessboard that only shows towards the edges. No logos. */
function titlePicture() {
  return painted(2048, 897, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 897)
    g.addColorStop(0, '#16224a')
    g.addColorStop(0.55, '#111a3a')
    g.addColorStop(1, '#0b1128')
    c.fillStyle = g
    c.fillRect(0, 0, 2048, 897)
    const cell = 2048 / 20
    for (let i = 0; i < 20; i++)
      for (let j = 0; j < 10; j++) {
        if ((i + j) % 2) continue
        const away = Math.hypot((i - 9.5) / 9.5, ((j - 4.5) / 4.5) * 0.45)
        c.fillStyle = `rgba(150,175,235,${(0.12 * Math.max(0, away - 0.42) ** 1.3).toFixed(3)})`
        c.fillRect(i * cell, j * cell - 63, cell, cell)
      }
    c.textAlign = 'center'
    c.fillStyle = '#efe8d8'
    const serif = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif'
    c.letterSpacing = '14px'
    c.font = `500 150px ${serif}`
    c.fillText('World Chess', 1031, 360)
    c.fillText('Championship', 1031, 530)
    c.fillStyle = '#c39a5c'
    c.fillRect(934, 600, 180, 4)
    c.letterSpacing = '22px'
    c.font = `400 58px ${serif}`
    c.fillText('SINGAPORE 2024', 1035, 700)
  }).texture
}

export class Chamber {
  readonly group = new Group()
  /** Parts between the room and the hall, left out of the reflection. */
  readonly front = new Group()
  private readonly panels: MeshBasicMaterial
  private readonly edge: MeshBasicMaterial
  private readonly owned: { dispose(): void }[] = []
  private readonly arbiters: Figure[] = []

  constructor(assets: Assets, shared: Material, chair: BufferGeometry) {
    const { halfWidth, glass, height } = ROOM
    this.group.add(this.front)

    // The shell: panelled walls, ceiling, door, carpet, rug and the arbiters' desks, with their light baked.
    const title = titlePicture()
    this.owned.push(title)
    for (const kind of ['fabric', 'walnut', 'plaster', 'bronze', 'carpet', 'rug', 'screen', 'dark'] as const)
      this.add(assets.geometry('room.glb', kind), roomMaterial(assets, kind, title)).receiveShadow = false

    // Six luminous panels, a little brighter in the middle, as opal glass is.
    const opal = painted(128, 128, (c) => {
      c.fillStyle = '#fff'
      c.fillRect(0, 0, 128, 128)
      c.filter = 'blur(9px)'
      c.strokeStyle = 'rgba(120,105,85,0.75)'
      c.lineWidth = 12
      c.strokeRect(0, 0, 128, 128)
    }).texture
    this.owned.push(opal)
    this.panels = new MeshBasicMaterial({ map: opal })
    const lights: BufferGeometry[] = []
    for (const x of [-2.2, 0, 2.2]) for (const z of [-1.8, 0.5]) lights.push(new PlaneGeometry(1.5, 1.3).rotateX(Math.PI / 2).translate(x, height - 0.11, z))
    this.add(mergeGeometries(lights), this.panels)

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
    const things: BufferGeometry[] = []
    for (const s of [-1, 1]) {
      const [x, z] = [s * 2.72, -1.5]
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
    this.add(assemble(things), shared)
  }

  level(v: number) {
    light.roomLevel.value = 0.25 + 0.75 * v
    this.panels.color.setRGB(3.4, 3.16, 2.86).multiplyScalar(0.25 + 0.75 * v)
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
