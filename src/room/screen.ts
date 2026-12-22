// The picture on the hall screens: the position from above, the last move and the evaluation.

import type { BufferGeometry } from 'three'
import type { PieceSymbol } from 'chess.js'
import { painted } from './kit'

const W = 1024
const H = 640
const BOARD = 560
const CELL = BOARD / 8

export type ScreenState = { fen: string; from?: string; to?: string; move: string; score: string; chance: number }

export class Screen {
  private readonly canvas = painted(W, H, () => {})
  private readonly shapes: Record<string, Path2D> = {}

  /** Piece pictures are the side views of the real pieces on the table. */
  constructor(geometries: Record<PieceSymbol, BufferGeometry>) {
    for (const [type, g] of Object.entries(geometries)) this.shapes[type] = silhouette(g, type === 'n')
  }

  get texture() {
    return this.canvas.texture
  }

  show({ fen, from, to, move, score, chance }: ScreenState) {
    this.canvas.repaint((c) => {
      c.fillStyle = '#0d1430'
      c.fillRect(0, 0, W, H)
      const [ox, oy] = [40, 40]
      for (let r = 0; r < 8; r++)
        for (let f = 0; f < 8; f++) {
          const name = `${'abcdefgh'[f]}${8 - r}`
          c.fillStyle = name === from || name === to ? '#d9b04c' : (r + f) % 2 ? '#7b5a42' : '#e6d3ae'
          c.fillRect(ox + f * CELL, oy + r * CELL, CELL, CELL)
        }
      fen.split(' ')[0].split('/').forEach((row, r) => {
        let f = 0
        for (const ch of row) {
          if (/\d/.test(ch)) {
            f += Number(ch)
            continue
          }
          const white = ch === ch.toUpperCase()
          c.save()
          c.translate(ox + (f + 0.5) * CELL, oy + (r + 0.9) * CELL)
          c.scale(CELL * 9.2, -CELL * 9.2)
          c.fillStyle = white ? '#fffaf0' : '#1b1512'
          c.strokeStyle = white ? '#4a3626' : '#e6d3ae'
          c.lineWidth = 0.0032
          c.stroke(this.shapes[ch.toLowerCase()])
          c.fill(this.shapes[ch.toLowerCase()])
          c.restore()
          f++
        }
      })
      // Evaluation bar.
      c.fillStyle = '#1b1512'
      c.fillRect(624, 40, 26, BOARD)
      c.fillStyle = '#f3efe4'
      c.fillRect(624, 40 + BOARD * (1 - chance / 100), 26, (BOARD * chance) / 100)
      c.fillStyle = '#f3efe4'
      c.textAlign = 'left'
      c.font = '600 40px Georgia, serif'
      c.fillText('Gukesh D', 688, 78)
      c.fillText('Ding Liren', 688, 596)
      c.font = '600 66px Georgia, serif'
      c.fillText(move, 688, 314)
      c.fillStyle = '#d9b479'
      c.font = '600 54px Georgia, serif'
      c.fillText(score, 688, 390)
    })
  }

  dispose() {
    this.texture.dispose()
  }
}

/** Outline of a piece seen from the side: widest point at each height. */
function silhouette(geometry: BufferGeometry, facing: boolean) {
  const p = geometry.getAttribute('position')
  const bins = 90
  const right = new Float32Array(bins).fill(-1)
  const left = new Float32Array(bins).fill(-1)
  const index = geometry.index!
  const put = (x: number, y: number) => {
    const b = Math.min(bins - 1, Math.max(0, Math.floor((y / 0.1) * bins)))
    right[b] = Math.max(right[b], x)
    left[b] = Math.max(left[b], -x)
  }
  // Walk the triangle edges so that no height is missed.
  for (let i = 0; i < index.count; i++) {
    const a = index.getX(i)
    const b = index.getX(i % 3 === 2 ? i - 2 : i + 1)
    for (let s = 0; s <= 4; s++) {
      const t = s / 4
      put(p.getX(a) + (p.getX(b) - p.getX(a)) * t, p.getY(a) + (p.getY(b) - p.getY(a)) * t)
    }
  }
  const path = new Path2D()
  const rows = [...Array(bins).keys()].filter((b) => right[b] >= 0)
  rows.forEach((b, i) => path[i ? 'lineTo' : 'moveTo'](facing ? right[b] : Math.max(right[b], left[b]), (b / bins) * 0.1))
  rows.reverse().forEach((b) => path.lineTo(-(facing ? left[b] : Math.max(right[b], left[b])), (b / bins) * 0.1))
  path.closePath()
  return path
}
