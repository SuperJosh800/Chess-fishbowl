// National flags, drawn by hand on canvas, and a cloth shape for them to hang from.

import { BufferGeometry, PlaneGeometry } from 'three'
import { painted } from './kit'

export type Country = 'china' | 'india' | 'singapore'

function star(c: CanvasRenderingContext2D, x: number, y: number, r: number, turn: number, points = 5, inner = 0.382) {
  c.beginPath()
  for (let i = 0; i < points * 2; i++) {
    const a = turn - Math.PI / 2 + (i * Math.PI) / points
    const d = i % 2 ? r * inner : r
    c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d)
  }
  c.fill()
}

export function flagTexture(country: Country) {
  const [w, h] = [480, 320]
  return painted(w, h, (c) => {
    if (country === 'china') {
      c.fillStyle = '#c8202b'
      c.fillRect(0, 0, w, h)
      c.fillStyle = '#f6d23c'
      const u = w / 30
      star(c, 5 * u, 5 * u, 3 * u, 0)
      for (const [x, y] of [[10, 2], [12, 4], [12, 7], [10, 9]]) star(c, x * u, y * u, u, Math.atan2(5 - y, 5 - x) + Math.PI / 2)
    } else if (country === 'india') {
      c.fillStyle = '#f08c34'
      c.fillRect(0, 0, w, h / 3)
      c.fillStyle = '#f5f3ee'
      c.fillRect(0, h / 3, w, h / 3)
      c.fillStyle = '#1d7a3a'
      c.fillRect(0, (h * 2) / 3, w, h / 3)
      c.strokeStyle = c.fillStyle = '#1d2f7c'
      const r = h * 0.14
      c.lineWidth = 4
      c.beginPath()
      c.arc(w / 2, h / 2, r, 0, Math.PI * 2)
      c.stroke()
      c.lineWidth = 1.6
      for (let i = 0; i < 24; i++) {
        const a = (i * Math.PI) / 12
        c.beginPath()
        c.moveTo(w / 2, h / 2)
        c.lineTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r)
        c.stroke()
      }
      c.beginPath()
      c.arc(w / 2, h / 2, 5, 0, Math.PI * 2)
      c.fill()
    } else {
      c.fillStyle = '#d5303a'
      c.fillRect(0, 0, w, h / 2)
      c.fillStyle = '#f7f5f1'
      c.fillRect(0, h / 2, w, h / 2)
      const [x, y, r] = [w * 0.2, h * 0.25, h * 0.19]
      c.beginPath()
      c.arc(x, y, r, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = '#d5303a'
      c.beginPath()
      c.arc(x + r * 0.42, y, r * 0.96, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = '#f7f5f1'
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5
        star(c, x + r * 0.78 + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, r * 0.19, 0)
      }
    }
  }).texture
}

/** Cloth hanging from a pole at x = 0, falling in folds towards +x. `droop` 0 = flown flat, 1 = hanging. */
export function clothGeometry(width: number, height: number, droop: number, folds: number): BufferGeometry {
  const g = new PlaneGeometry(1, 1, 36, 18)
  const p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5
    const v = p.getY(i) + 0.5
    const reach = width * (1 - droop * 0.62)
    const wave = Math.sin(u * Math.PI * folds + v * 0.8) * (0.02 + droop * 0.16) * width * Math.min(1, u * 3) * (0.55 + 0.45 * (1 - v))
    p.setXYZ(i, u * reach * (1 - droop * 0.18 * (1 - v)), (v - 1) * height - u * droop * height * 0.42 - u * u * height * 0.04, wave)
  }
  g.computeVertexNormals()
  return g
}
