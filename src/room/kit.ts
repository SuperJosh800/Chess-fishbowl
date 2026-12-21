// Small helpers for building props out of simple shapes, merged so that a whole object is one draw call.

import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Matrix4,
  Quaternion,
  Shape,
  SRGBColorSpace,
  Vector3,
  Euler,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

type V3 = [number, number, number]

/** Gives a shape a colour and finish, and puts it in place, ready for `assemble`. */
export function part(geometry: BufferGeometry, color: number, gloss: number, at: V3 = [0, 0, 0], turn: V3 = [0, 0, 0], scale: V3 | number = 1) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry
  const size = typeof scale === 'number' ? ([scale, scale, scale] as V3) : scale
  g.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(...size)))
  const c = new Color(color)
  const count = g.getAttribute('position').count
  const colors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b], i * 3)
  g.setAttribute('color', new BufferAttribute(colors, 3))
  g.setAttribute('gloss', new BufferAttribute(new Float32Array(count).fill(gloss), 1))
  g.deleteAttribute('uv')
  return g
}

export function assemble(parts: BufferGeometry[]) {
  const merged = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  return merged
}

export function roundedRect(width: number, height: number, radius: number) {
  const s = new Shape()
  const [w, h, r] = [width / 2, height / 2, radius]
  s.moveTo(-w + r, -h)
  s.lineTo(w - r, -h)
  s.absarc(w - r, -h + r, r, -Math.PI / 2, 0, false)
  s.lineTo(w, h - r)
  s.absarc(w - r, h - r, r, 0, Math.PI / 2, false)
  s.lineTo(-w + r, h)
  s.absarc(-w + r, h - r, r, Math.PI / 2, Math.PI, false)
  s.lineTo(-w, -h + r)
  s.absarc(-w + r, -h + r, r, Math.PI, Math.PI * 1.5, false)
  return s
}

/** A flat slab with rounded corners and softened edges; its top is at y = 0. */
export function slab(width: number, depth: number, thickness: number, corner: number, bevel: number) {
  const g = new ExtrudeGeometry(roundedRect(width - bevel * 2, depth - bevel * 2, Math.max(corner - bevel, 0.0005)), {
    depth: thickness - bevel * 2,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 3,
    curveSegments: 6,
  })
  g.rotateX(-Math.PI / 2)
  g.translate(0, -thickness + bevel, 0)
  return g
}

export const block = (w: number, h: number, d: number) => new BoxGeometry(w, h, d)
export const rod = (top: number, bottom: number, height: number, sides = 20) => new CylinderGeometry(top, bottom, height, sides)

/** A texture painted with ordinary canvas drawing. */
export function painted(width: number, height: number, paint: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  paint(context)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return {
    texture,
    repaint(next: (c: CanvasRenderingContext2D) => void) {
      next(context)
      texture.needsUpdate = true
    },
  }
}
