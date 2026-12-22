// The table and everything on it: board, clock, flags, water, scoresheets.

import {
  BoxGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  type BufferGeometry,
  type Texture,
  type Material,
} from 'three'
import type { Assets } from './assets'
import { clothGeometry, flagTexture, type Country } from './flags'
import { painted, slab } from './kit'
import { BOARD, CLOCK, TABLE } from './layout'
import { patched } from './shading'
import { standing, type Things } from './things'
import { boardMaterial, ROOMY } from './wood'

/** Where Gukesh's glass stands when nobody is holding it: x, z. */
export const GLASS_AT = { w: [-0.225, -0.425], b: [0.225, 0.425] } as const

const paper = '#f7f3e8'

export class Table {
  readonly group = new Group()
  readonly glasses: Record<'w' | 'b', Group>
  private readonly rocker: Group
  private readonly sheet = painted(512, 724, () => {})
  private readonly owned: { dispose(): void }[] = [this.sheet.texture]

  constructor(assets: Assets, things: Things) {
    const top = TABLE.top
    this.place(things.make('table'), 0, top, 0)
    this.add(slab(BOARD.size, BOARD.size, BOARD.thickness, 0.004, 0.0018), boardMaterial(assets), [0, BOARD.top, 0])

    // The clock: a low wedge with a glass-fronted display and a rocker.
    this.place(things.make('clock'), CLOCK.x, top, CLOCK.z)
    this.rocker = this.place(things.make('rocker'), CLOCK.x, top + 0.0462, CLOCK.z - 0.003)
    const face = clockFace()
    this.owned.push(face)
    const display = this.add(new PlaneGeometry(0.1825, 0.0233), clockGlass(face), [CLOCK.x, top + 0.0236, CLOCK.z + 0.0394], false)
    display.rotation.x = -Math.atan2(15.5, 28)

    // Little flags at the glass side, one by each player.
    const cloth = clothGeometry(0.135, 0.09, 0.22, 2)
    for (const [country, x, turn] of [['china', -0.355, 0.12], ['india', 0.355, Math.PI - 0.12]] as [Country, number, number][]) {
      this.place(things.make('flagstand'), x, top, 0.535)
      const map = flagTexture(country)
      this.owned.push(map)
      const flag = this.add(cloth, new MeshStandardMaterial({ map, side: DoubleSide, roughness: 0.85 }), [x, top + 0.2, 0.535])
      flag.rotation.y = turn
      // Seen from behind the pole the cloth would read backwards; mirror it so the hall sees it right.
      if (turn > 1) mirrorU(flag, cloth)
    }

    // Water: a bottle and a glass each.
    const bottles = [[-0.262, -0.525, 0.7], [0.262, 0.525, 2.6]]
    for (const [x, z, turn] of bottles) this.place(things.make('bottle'), x, top, z).rotation.y = turn
    this.glasses = { w: this.place(things.make('tumbler'), GLASS_AT.w[0], top + 0.0004, GLASS_AT.w[1]), b: this.place(things.make('tumbler'), GLASS_AT.b[0], top + 0.0004, GLASS_AT.b[1]) }
    // Where the table top gathers shade: see things.ts.
    const spots = [...bottles.map(([x, z]) => [x, z, 0.031, 0.1]), [-0.355, 0.535, 0.027, 0.02], [0.355, 0.535, 0.027, 0.02]]
    spots.forEach((s, i) => standing.value[i].fromArray(s))
    this.shade()

    // Scoresheets that fill in as the game goes on, and pens.
    const sheets = new MeshStandardMaterial({ map: this.sheet.texture, roughness: 0.92 })
    const page = new BoxGeometry(0.148, 0.0006, 0.21)
    for (const s of [-1, 1]) {
      const mesh = this.add(page, sheets, [s * 0.27, TABLE.top + 0.0006, s * -0.45], false)
      mesh.receiveShadow = true
      mesh.rotation.y = (s < 0 ? -Math.PI / 2 : Math.PI / 2) - 0.22
    }
    // Each pen lies along the outer edge of its sheet, out of the way of the captured pieces.
    for (const side of [-1, 1]) {
      const pen = this.place(things.make('pen'), side * 0.262, top + 0.0054, side * -0.5)
      pen.rotation.y = 0.34 + (side > 0 ? Math.PI : 0)
    }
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

  /** Keeps the shade on the table under the glasses, which get picked up. */
  shade() {
    for (const [i, side] of (['w', 'b'] as const).entries()) {
      const { x, y, z } = this.glasses[side].position
      const lift = Math.max(0, y - TABLE.top)
      standing.value[4 + i].set(x, z, lift < 0.08 ? 0.026 : 0, 0.09 + lift * 2)
    }
  }

  /** The rocker sits down on the side of the player who has just moved. */
  tipClock(amount: number) {
    this.rocker.rotation.z = amount * 0.07
  }

  private place(group: Group, x: number, y: number, z: number) {
    group.position.set(x, y, z)
    this.group.add(group)
    return group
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

/** Two liquid-crystal displays. Every segment is there; the ones that are off only just show. */
function clockFace() {
  return painted(1460, 186, (c) => {
    c.fillStyle = '#07080a'
    c.fillRect(0, 0, 1460, 186)
    const glyphs: Record<string, string> = { '-': 'g', '8': 'abcdefg' }
    const bar = (x: number, y: number, w: number, h: number, upright: boolean) => {
      c.beginPath()
      const t = (upright ? w : h) / 2
      if (upright) [[x, y + t], [x + t, y], [x + w, y + t], [x + w, y + h - t], [x + t, y + h], [x, y + h - t]].forEach(([a, b]) => c.lineTo(a, b))
      else [[x + t, y], [x + w - t, y], [x + w, y + t], [x + w - t, y + h], [x + t, y + h], [x, y + t]].forEach(([a, b]) => c.lineTo(a, b))
      c.fill()
    }
    const digit = (x: number, y: number, on: string) => {
      const [w, h, t] = [56, 104, 13]
      const lit = glyphs[on] ?? ''
      const at: Record<string, [number, number, number, number, boolean]> = {
        a: [x + 5, y, w - 10, t, false],
        g: [x + 5, y + h / 2 - t / 2, w - 10, t, false],
        d: [x + 5, y + h - t, w - 10, t, false],
        f: [x, y + 5, t, h / 2 - 7, true],
        b: [x + w - t, y + 5, t, h / 2 - 7, true],
        e: [x, y + h / 2 + 2, t, h / 2 - 7, true],
        c: [x + w - t, y + h / 2 + 2, t, h / 2 - 7, true],
      }
      for (const [k, box] of Object.entries(at)) {
        c.fillStyle = lit.includes(k) ? '#171d18' : 'rgba(40,52,40,0.10)'
        bar(...box)
      }
    }
    for (const x of [58, 792]) {
      const g = c.createLinearGradient(0, 22, 0, 164)
      g.addColorStop(0, '#93a08b')
      g.addColorStop(1, '#a9b5a0')
      c.fillStyle = g
      c.beginPath()
      c.roundRect(x, 20, 610, 146, 10)
      c.fill()
      c.setTransform(1, 0, -0.08, 1, 8, 0)
      digit(x + 120, 41, '-')
      c.fillStyle = '#171d18'
      for (const y of [72, 104]) c.fillRect(x + 206, y, 13, 13)
      digit(x + 248, 41, '-')
      digit(x + 324, 41, '-')
      c.fillStyle = 'rgba(40,52,40,0.10)'
      for (const y of [72, 104]) c.fillRect(x + 410, y, 13, 13)
      digit(x + 450, 41, '')
      c.setTransform(1, 0, 0, 1, 0, 0)
    }
  }).texture
}

/** The displays sit under a pane that catches the ceiling. */
function clockGlass(map: Texture) {
  return patched(
    { map, roughness: 0.75, specularIntensity: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 },
    { key: 'clock', head: ROOMY, surround: 'return textureLod(envMap, envMapRotation * towards(from, to), roughnessToMip(roughness)).rgb * envMapIntensity;' },
  )
}
