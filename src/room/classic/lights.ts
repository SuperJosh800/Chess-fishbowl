// Light for the glass room: a soft surround worked out from a model of the room itself, one lamp that
// casts shadows, and a cool fill. Moments can dim it.

import {
  BackSide,
  BoxGeometry,
  Color,
  DirectionalLight,
  FrontSide,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  type Texture,
  type WebGLRenderer,
} from 'three'
import { BOARD } from '../layout'

/** What polished surfaces and faces see around them: dark walls, a bright ceiling, a dim hall. */
export function surroundings(renderer: WebGLRenderer): Texture {
  const scene = new Scene()
  const box = new BoxGeometry(1, 1, 1)
  const used: MeshBasicMaterial[] = []
  const add = (color: number, level: number, size: [number, number, number], at: [number, number, number], inside = false) => {
    const material = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(level), side: inside ? BackSide : FrontSide })
    used.push(material)
    const mesh = new Mesh(box, material)
    mesh.scale.set(...size)
    mesh.position.set(...at)
    scene.add(mesh)
  }
  add(0x2b3550, 0.4, [7.3, 2.9, 5.6], [0, 0.55, -0.5], true)
  add(0x2a2622, 0.8, [7, 0.05, 5.4], [0, -0.85, -0.5])
  for (const x of [-2.2, 0, 2.2]) for (const z of [-2, 0.4]) add(0xfff1dc, 3.4, [1.5, 0.05, 1.3], [x, 1.94, z])
  add(0x0a0c14, 1, [7, 2.6, 0.05], [0, 0.5, 2.2])
  // A strip of brighter backdrop gives dark pieces an edge to catch.
  add(0x9db4e8, 0.9, [4.2, 0.7, 0.05], [0, 0.85, -3.2])
  const generator = new PMREMGenerator(renderer)
  const texture = generator.fromScene(scene, 0.02, 0.1, 20).texture
  generator.dispose()
  box.dispose()
  used.forEach((m) => m.dispose())
  return texture
}

export class Lights {
  readonly group = new Group()
  readonly key = new DirectionalLight(0xfff0dc, 2.5)
  private readonly fill = new DirectionalLight(0x9fb8ff, 0.5)
  private readonly sky = new HemisphereLight(0xfff4e6, 0xb09a88, 0.95)
  private near = false

  constructor(shadowSize: number) {
    this.key.castShadow = true
    // Shadows come from the simple stand-in meshes on layer 1; the detailed ones only receive them.
    this.key.shadow.camera.layers.enable(1)
    this.key.shadow.mapSize.set(shadowSize, shadowSize)
    this.key.shadow.bias = -0.00004
    this.key.shadow.normalBias = 0.0016
    this.key.position.set(-0.85, 2.7, 1.05)
    this.key.target.position.set(0, BOARD.top, 0)
    this.fill.position.set(1.6, 1.7, -2.4)
    this.fill.target.position.set(0, 0.95, 0)
    this.group.add(this.key, this.key.target, this.fill, this.fill.target, this.sky)
    this.near = true
    this.frame(false)
  }

  /** Fits the shadow to the table for close views, or to the whole playing area. */
  frame(close: boolean) {
    if (close === this.near) return
    this.near = close
    const c = this.key.shadow.camera
    const half = close ? 0.62 : 1.42
    c.left = c.bottom = -half
    c.right = c.top = half
    c.near = 0.3
    c.far = 3.6
    c.updateProjectionMatrix()
    this.key.shadow.radius = close ? 2.6 : 1.6
  }

  level(v: number) {
    this.key.intensity = 2.5 * (0.35 + 0.65 * v)
    this.fill.intensity = 0.5 * (0.5 + 0.5 * v)
    this.sky.intensity = 0.95 * (0.3 + 0.7 * v)
  }

  setShadowSize(size: number) {
    if (this.key.shadow.mapSize.x === size) return
    this.key.shadow.mapSize.set(size, size)
    this.key.shadow.map?.dispose()
    this.key.shadow.map = null
  }

  dispose() {
    this.key.dispose()
    this.fill.dispose()
  }
}
