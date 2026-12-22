// The table and everything on it: board, clock, flags, water, scoresheets.

import {
  BoxGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector2,
  type BufferGeometry,
  type Material,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { clothGeometry, flagTexture, type Country } from '../flags'
import { assemble, block, painted, part, rod, slab } from '../kit'
import { BOARD, CLOCK, SQUARE, TABLE } from '../layout'
import { boardMaterial, woodMaterial } from './materials'

/** Where Gukesh's glass stands when nobody is holding it: x, z. */
export const GLASS_AT = { w: [-0.29, -0.345], b: [0.29, 0.345] } as const

const paper = '#f7f3e8'

export class Table {
  readonly group = new Group()
  readonly glasses: Record<'w' | 'b', Mesh>
  private readonly rocker: Mesh
  private readonly sheet = painted(512, 724, () => {})
  private readonly owned: { dispose(): void }[] = [this.sheet.texture]

  constructor(shared: Material) {
    const wood = woodMaterial(0x8a5236, 0x54301f, { rings: 34, roughness: 0.34 })
    const accent = woodMaterial(0xc79055, 0x9d6a38, { rings: 60, roughness: 0.36 })
    this.add(slab(TABLE.width, TABLE.depth, TABLE.thickness, 0.035, 0.006), wood, [0, TABLE.top, 0])

    // Legs taper towards the floor; aprons run between them, set back from the players' knees.
    const frame: BufferGeometry[] = []
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        const leg = new CylinderGeometry(0.04, 0.022, TABLE.top - TABLE.thickness, 4, 6)
        leg.rotateY(Math.PI / 4)
        const p = leg.getAttribute('position')
        for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + x * 0.022 * Math.sin(((p.getY(i) + 0.35) / 0.7) * Math.PI))
        leg.translate(x * (TABLE.width / 2 - 0.062), (TABLE.top - TABLE.thickness) / 2, z * (TABLE.depth / 2 - 0.066))
        leg.computeVertexNormals()
        frame.push(leg.toNonIndexed())
      }
    const under = TABLE.top - TABLE.thickness
    const [ax, az] = [TABLE.width / 2 - 0.062, TABLE.depth / 2 - 0.066]
    for (const s of [-1, 1]) {
      frame.push(block(ax * 2, 0.05, 0.02).translate(0, under - 0.025, s * az).toNonIndexed())
      frame.push(block(0.02, 0.03, az * 2).translate(s * ax, under - 0.015, 0).toNonIndexed())
    }
    this.add(mergeGeometries(frame), wood)

    // A line of paler wood let into the top, and a border around the board.
    const inlay: BufferGeometry[] = []
    const line = (w: number, d: number, x: number, z: number) => inlay.push(block(w, 0.0006, d).translate(x, TABLE.top + 0.0001, z))
    for (const s of [-1, 1]) {
      line(TABLE.width - 0.063, 0.006, 0, s * (TABLE.depth / 2 - 0.035))
      line(0.006, TABLE.depth - 0.076, s * (TABLE.width / 2 - 0.035), 0)
    }
    this.add(mergeGeometries(inlay), accent, [0, 0, 0], false)

    // The board, with letters and numbers on its frame.
    const board = this.add(slab(BOARD.size, BOARD.size, BOARD.thickness, 0.004, 0.0018), boardMaterial(SQUARE, BOARD.play / 2), [0, BOARD.top, 0])
    board.castShadow = true
    const names = painted(2048, 2048, (c) => {
      c.fillStyle = '#d9b479'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.font = '600 52px Georgia, "Times New Roman", serif'
      const at = (m: number) => (m / BOARD.size + 0.5) * 2048
      // The texture's right is +x and its bottom is +z.
      for (let i = 0; i < 8; i++) {
        const along = (i - 3.5) * SQUARE
        for (const s of [-1, 1]) {
          c.save()
          c.translate(at(s * 0.2135), at(along))
          c.rotate(s < 0 ? Math.PI / 2 : -Math.PI / 2)
          c.fillText('abcdefgh'[i], 0, 0)
          c.restore()
          c.save()
          c.translate(at(along), at(s * 0.2135))
          c.rotate(s < 0 ? Math.PI : 0)
          c.fillText(String(i + 1), 0, 0)
          c.restore()
        }
      }
    }).texture
    const letters = new MeshStandardMaterial({ map: names, transparent: true, roughness: 0.4, depthWrite: false })
    const lettering = this.add(new PlaneGeometry(BOARD.size, BOARD.size).rotateX(-Math.PI / 2), letters, [0, BOARD.top + 0.00012, 0], false)
    lettering.renderOrder = 1
    this.owned.push(names)

    // The clock: a low wedge with two dashed displays and a rocker.
    const clock: BufferGeometry[] = [
      part(slab(0.205, 0.092, 0.034, 0.014, 0.004), 0x23262b, 0.6, [0, 0.036, 0]),
      part(slab(0.17, 0.05, 0.02, 0.012, 0.004), 0x2c3036, 0.6, [0, 0.052, -0.012]),
      part(block(0.176, 0.026, 0.003), 0x0c0e10, 0.85, [0, 0.0245, 0.0462], [-0.32, 0, 0]),
    ]
    for (let i = 0; i < 5; i++) clock.push(part(rod(0.0038, 0.0038, 0.003, 12), 0x9aa0a8, 0.5, [-0.032 + i * 0.016, 0.0372, 0.036]))
    this.add(assemble(clock), shared, [CLOCK.x, TABLE.top, CLOCK.z])
    const face = painted(704, 104, (c) => {
      c.fillStyle = '#aebba6'
      c.fillRect(0, 0, 704, 104)
      c.fillStyle = '#1c211c'
      c.font = '700 84px ui-monospace, Menlo, Consolas, monospace'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      for (const x of [170, 534]) c.fillText('-:--', x, 56)
      c.fillStyle = '#0c0e10'
      c.fillRect(342, 0, 20, 104)
    }).texture
    this.owned.push(face)
    const display = this.add(new PlaneGeometry(0.168, 0.0215), new MeshBasicMaterial({ map: face, color: 0xb9beb4 }), [CLOCK.x, TABLE.top + 0.0249, CLOCK.z + 0.0481], false)
    display.rotation.x = -0.32
    this.rocker = this.add(assemble([part(slab(0.14, 0.02, 0.008, 0.008, 0.002), 0xb9bec6, 0.7, [0, 0.004, 0])]), shared, [CLOCK.x, TABLE.top + 0.0555, CLOCK.z - 0.012])

    // Little flags at the glass side, one by each player.
    const stands: BufferGeometry[] = []
    for (const s of [-1, 1]) {
      stands.push(part(rod(0.022, 0.026, 0.008, 28), 0xb08a4a, 0.85, [s * 0.355, TABLE.top + 0.004, 0.535]))
      stands.push(part(rod(0.0018, 0.0018, 0.2, 10), 0xc9b27a, 0.85, [s * 0.355, TABLE.top + 0.105, 0.535]))
      stands.push(part(rod(0.0001, 0.0042, 0.011, 12), 0xc9b27a, 0.85, [s * 0.355, TABLE.top + 0.21, 0.535]))
    }
    this.add(assemble(stands), shared)
    const cloth = clothGeometry(0.135, 0.09, 0.22, 2)
    for (const [country, x, turn] of [['china', -0.355, 0.12], ['india', 0.355, Math.PI - 0.12]] as [Country, number, number][]) {
      const map = flagTexture(country)
      this.owned.push(map)
      const flag = this.add(cloth, new MeshStandardMaterial({ map, side: DoubleSide, roughness: 0.85 }), [x, TABLE.top + 0.2, 0.535])
      flag.rotation.y = turn
      // Seen from behind the pole the cloth would read backwards; mirror it so the hall sees it right.
      if (turn > 1) mirrorU(flag, cloth)
    }

    // Water: a bottle and a glass each.
    const bottleShape = [[0, 0], [0.031, 0], [0.033, 0.004], [0.033, 0.125], [0.03, 0.142], [0.014, 0.172], [0.0125, 0.19], [0, 0.19]]
    const clear = new MeshStandardMaterial({ color: 0xdfeef5, transparent: true, opacity: 0.34, roughness: 0.04, metalness: 0, depthWrite: false, envMapIntensity: 2.2 })
    const bottles: BufferGeometry[] = []
    const caps: BufferGeometry[] = []
    for (const [x, z] of [[-0.345, -0.43], [0.345, 0.43]]) {
      bottles.push(new LatheGeometry(bottleShape.map(([r, y]) => new Vector2(r, y)), 32).translate(x, TABLE.top + 0.0005, z))
      caps.push(part(rod(0.0145, 0.0145, 0.018, 24), 0x2a5f9e, 0.5, [x, TABLE.top + 0.199, z]))
      caps.push(part(rod(0.0333, 0.0333, 0.03, 32), 0xbfd6e6, 0.3, [x, TABLE.top + 0.085, z]))
    }
    this.add(mergeGeometries(bottles), clear, [0, 0, 0], false).renderOrder = 3
    this.add(assemble(caps), shared)
    const tumbler = mergeGeometries([
      new LatheGeometry([[0, 0], [0.0265, 0], [0.028, 0.002], [0.032, 0.088], [0.0308, 0.088], [0.0268, 0.008], [0, 0.007]].map(([r, y]) => new Vector2(r, y)), 32),
      new LatheGeometry([[0, 0.0075], [0.0266, 0.0085], [0.0296, 0.056], [0, 0.056]].map(([r, y]) => new Vector2(r, y)), 32),
    ])
    const crystal = clear.clone()
    crystal.opacity = 0.5
    const glass = (side: 'w' | 'b') => {
      const mesh = this.add(tumbler, crystal, [GLASS_AT[side][0], TABLE.top + 0.0004, GLASS_AT[side][1]], false)
      mesh.renderOrder = 3
      return mesh
    }
    this.glasses = { w: glass('w'), b: glass('b') }

    // Scoresheets that fill in as the game goes on, and pens.
    const sheets = new MeshStandardMaterial({ map: this.sheet.texture, roughness: 0.92 })
    const page = new BoxGeometry(0.148, 0.0006, 0.21)
    for (const s of [-1, 1]) {
      const mesh = this.add(page, sheets, [s * 0.27, TABLE.top + 0.0006, s * -0.45], false)
      mesh.receiveShadow = true
      mesh.rotation.y = (s < 0 ? -Math.PI / 2 : Math.PI / 2) - 0.22
    }
    const pens: BufferGeometry[] = []
    // Each pen lies along the outer edge of its sheet, out of the way of the captured pieces.
    const lean = 0.34
    for (const s of [-1, 1]) {
      const at: [number, number, number] = [s * 0.262, TABLE.top + 0.0052, s * -0.5]
      const tip: [number, number, number] = [at[0] - s * Math.cos(lean) * 0.066, at[1], at[2] + s * Math.sin(lean) * 0.066]
      pens.push(part(rod(0.0042, 0.0042, 0.12, 14), 0x14181f, 0.8, at, [0, lean, (s * Math.PI) / 2]))
      pens.push(part(rod(0.0009, 0.0042, 0.012, 14), 0xc9b27a, 0.85, tip, [0, lean, (s * Math.PI) / 2]))
    }
    this.add(assemble(pens), shared)
    this.write([])
  }

  /** Fills in the scoresheet up to the moves played. */
  write(sans: string[]) {
    this.sheet.repaint((c) => {
      c.fillStyle = paper
      c.fillRect(0, 0, 512, 724)
      c.fillStyle = '#23262b'
      c.textAlign = 'center'
      c.font = '600 21px Georgia, serif'
      c.fillText('WORLD CHAMPIONSHIP · GAME 14', 256, 36)
      c.font = '16px Georgia, serif'
      c.fillText('White  Ding Liren        Black  Gukesh D', 256, 64)
      c.strokeStyle = '#a9a294'
      c.lineWidth = 1
      const top = 84
      const row = 20.6
      c.beginPath()
      for (let i = 0; i <= 30; i++) {
        c.moveTo(24, top + i * row)
        c.lineTo(488, top + i * row)
      }
      for (const x of [24, 56, 156, 256, 288, 388, 488]) {
        c.moveTo(x, top)
        c.lineTo(x, top + 30 * row)
      }
      c.stroke()
      for (let i = 0; i < 60; i++) {
        const x = i < 30 ? 24 : 256
        const y = top + (i % 30) * row + 15
        c.fillStyle = '#7d776b'
        c.font = '12px Georgia, serif'
        c.fillText(String(i + 1), x + 16, y)
        c.fillStyle = '#1b2f7a'
        c.font = 'italic 17px "Segoe Print", "Bradley Hand", Georgia, cursive'
        const [w, b] = [sans[i * 2], sans[i * 2 + 1]]
        if (w) c.fillText(w, x + 82 + ((i * 7) % 5) - 2, y)
        if (b) c.fillText(b, x + 182 + ((i * 5) % 5) - 2, y)
      }
    })
  }

  /** The rocker sits down on the side of the player who has just moved. */
  tipClock(amount: number) {
    this.rocker.rotation.z = amount * 0.07
  }

  private add(geometry: BufferGeometry, material: Material, at: [number, number, number] = [0, 0, 0], shadow = true) {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(...at)
    mesh.castShadow = shadow
    mesh.receiveShadow = true
    this.group.add(mesh)
    this.owned.push(geometry, material)
    return mesh
  }

  dispose() {
    this.owned.forEach((o) => o.dispose())
  }
}

function mirrorU(mesh: Mesh, source: BufferGeometry) {
  const g = source.clone()
  const uv = g.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i))
  mesh.geometry = g
}
