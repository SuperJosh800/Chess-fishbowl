// Light for the glass room. Most of it is the room itself: a probe taken at the table once everything is
// built. One lamp among the ceiling panels adds direction and casts the shadows. Moments can dim it all.

import { DirectionalLight, Group, PerspectiveCamera, PMREMGenerator, WebGLRenderTarget, type Scene, type WebGLRenderer } from 'three'
import { BOARD } from './layout'
import { keyOnBoard } from './wood'

/** Where the lamp hangs, and its brightness and colour. The baked light uses the same numbers. */
export const KEY = { position: [-0.35, 2.78, -1.5] as const, color: 0xffeedd, power: 3.6 }

/** What polished surfaces and faces see around them, taken a little above the board. */
export function probe(renderer: WebGLRenderer, scene: Scene): WebGLRenderTarget {
  const generator = new PMREMGenerator(renderer)
  const target = generator.fromScene(scene, 0, 0.05, 30, { size: 512, position: new Group().position.set(0, BOARD.top + 0.13, 0) })
  generator.dispose()
  return target
}

export class Lights {
  readonly group = new Group()
  readonly key = new DirectionalLight(KEY.color, KEY.power)
  private span = 0
  private readonly nothing = new WebGLRenderTarget(1, 1)
  private readonly nowhere = new PerspectiveCamera(1, 1, 0.01, 0.02)

  constructor(shadowSize: number) {
    this.key.castShadow = true
    // Shadows come from the simple stand-in meshes on layer 1; the detailed ones only receive them.
    this.key.shadow.camera.layers.enable(1)
    this.key.shadow.mapSize.set(shadowSize, shadowSize)
    this.key.position.set(...KEY.position)
    this.key.target.position.set(0, BOARD.top, 0)
    // Seen by every pass, the board's reflection included.
    this.key.layers.enable(3)
    this.group.add(this.key, this.key.target)
    this.nowhere.position.set(0, 60, 0)
    this.nowhere.lookAt(0, 90, 1)
    this.nowhere.layers.enable(1)
    this.nowhere.updateMatrixWorld()
    this.frame(false)
  }

  /** Fits the shadow to the board for close views, or to the whole table and its players. */
  frame(close: boolean) {
    const half = close ? 0.52 : 1.3
    if (half === this.span) return
    this.span = half
    const s = this.key.shadow
    const c = s.camera
    c.left = c.bottom = -half
    c.right = c.top = half
    c.near = 0.5
    c.far = 4
    c.updateProjectionMatrix()
    // A lamp about 25 cm wide.
    s.radius = ((close ? 0.0035 : 0.0055) / (half * 2)) * s.mapSize.x
    s.bias = close ? -0.00012 : -0.0003
    s.normalBias = close ? 0.0009 : 0.002
  }

  level(v: number) {
    const power = KEY.power * (0.25 + 0.75 * v)
    this.key.intensity = power
    const c = this.key.color
    const down = this.key.position.clone().sub(this.key.target.position).normalize().y
    keyOnBoard.value.set(c.r, c.g, c.b).multiplyScalar((power * down) / Math.PI)
  }

  /**
   * Draws the shadows. three asks the camera of the next picture which things may cast them, and no picture
   * shows the stand-ins; so this looks at an empty corner with a camera that would.
   */
  cast(renderer: WebGLRenderer, scene: Scene) {
    renderer.shadowMap.needsUpdate = true
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(this.nothing)
    renderer.render(scene, this.nowhere)
    renderer.setRenderTarget(before)
  }

  setShadowSize(size: number) {
    const s = this.key.shadow
    if (s.mapSize.x === size) return
    s.mapSize.set(size, size)
    s.map?.dispose()
    s.map = null
    this.span = 0
  }

  dispose() {
    this.key.dispose()
    this.nothing.dispose()
  }
}
