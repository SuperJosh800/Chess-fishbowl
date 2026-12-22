// The chess set. The shapes are turned and carved by scripts/room-assets/pieces.py; here they are fetched
// by kind and level of detail.

import { BufferGeometry, Matrix4 } from 'three'
import type { PieceSymbol } from 'chess.js'
import type { Assets } from './assets'

export type SetGeometry = Record<PieceSymbol, BufferGeometry>

/** Level 0 is for a visitor standing on the board, 1 for the table, 2 for shadows and far mirrors. */
export function pieceGeometries(assets: Assets, level: 0 | 1 | 2): SetGeometry {
  const get = (name: PieceSymbol) => {
    // Several batches use the same shape with their own instance data, so each gets its own wrapper.
    const source = assets.geometry('set.glb', `${name}${level}`)
    const g = new BufferGeometry()
    g.setIndex(source.index)
    for (const [key, a] of Object.entries(source.attributes)) g.setAttribute(key, a)
    // The bishop's cut reads best from the front quarter.
    if (name !== 'b') return g
    g.setAttribute('position', source.getAttribute('position').clone())
    g.setAttribute('normal', source.getAttribute('normal').clone())
    return g.applyMatrix4(new Matrix4().makeRotationY(-0.5))
  }
  return { k: get('k'), q: get('q'), r: get('r'), b: get('b'), n: get('n'), p: get('p') }
}
