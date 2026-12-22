// How much of the ceiling each piece hides from the wood around its foot. The shade of one piece of each
// kind is worked out beforehand (scripts/room-assets/contact.py); here they are stamped into one map of
// the board, which the board, the table and the marks read.

import {
  Camera,
  Color,
  CustomBlending,
  DoubleSide,
  DstColorFactor,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  RedFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector3,
  WebGLRenderTarget,
  ZeroFactor,
  type Texture,
  type WebGLRenderer,
} from 'three'
import { BOARD, TABLE } from './layout'
import type { PiecePose } from './playback'
import { PIECES } from './positions'
import { shared } from './shading'

/** Width of one stamp, in metres, and the order of the kinds in the picture. */
const STAMP = 0.12
const ORDER = 'kqbnrp'
const AREA = 0.8
const UP = new Vector3(0, 1, 0)

export class Contact {
  private readonly target: WebGLRenderTarget
  private readonly scene = new Scene()
  private readonly camera = new Camera()
  private readonly stamps: InstancedMesh
  private readonly fade: InstancedBufferAttribute
  private before = ''

  constructor(stamps: Texture, size: number) {
    this.target = new WebGLRenderTarget(size, size, { format: RedFormat, type: UnsignedByteType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })
    const plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    const kind = new Float32Array(PIECES.map((p) => ORDER.indexOf(p.type)))
    this.fade = new InstancedBufferAttribute(new Float32Array(PIECES.length), 1)
    plane.setAttribute('kind', new InstancedBufferAttribute(kind, 1))
    plane.setAttribute('fade', this.fade)
    const material = new ShaderMaterial({
      uniforms: { map: { value: stamps } },
      vertexShader: /* glsl */ `
        attribute float kind; attribute float fade; varying vec2 vUv; varying float vFade; varying vec2 vIn;
        void main() {
          vIn = uv;
          vUv = vec2((clamp(uv.x, 0.01, 0.99) + kind) / 6.0, 1.0 - uv.y);
          vFade = fade;
          // Straight from above: x to the right, z upwards.
          gl_Position = vec4((instanceMatrix * vec4(position, 1.0)).xz / ${(AREA / 2).toFixed(3)}, 0.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map; varying vec2 vUv; varying float vFade; varying vec2 vIn;
        void main() {
          vec2 e = abs(vIn - 0.5) * 2.0;
          float edge = 1.0 - smoothstep(0.8, 1.0, max(e.x, e.y));
          gl_FragColor = vec4(vec3(mix(1.0, texture2D(map, vUv).r, vFade * edge)), 1.0);
        }`,
      blending: CustomBlending,
      blendSrc: DstColorFactor,
      blendDst: ZeroFactor,
      side: DoubleSide,
      depthTest: false,
      depthWrite: false,
    })
    this.stamps = new InstancedMesh(plane, material, PIECES.length)
    this.stamps.frustumCulled = false
    this.scene.add(this.stamps)
    this.scene.background = new Color(1, 1, 1)
    shared.contactMap.value = this.target.texture
    shared.contactArea.value.set(-AREA / 2, -AREA / 2, AREA)
    shared.contactOn.value = 1
  }

  /** Redraws the map when anything has moved. */
  update(renderer: WebGLRenderer, poses: PiecePose[]) {
    const now = poses.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)},${p.scale.toFixed(2)}`).join()
    if (now === this.before) return
    this.before = now
    const m = new Matrix4()
    poses.forEach((p, i) => {
      const onBoard = Math.max(Math.abs(p.x), Math.abs(p.z)) < BOARD.size / 2
      const lift = Math.max(0, p.y - (onBoard ? BOARD.top : TABLE.top))
      const near = Math.max(0, 1 - lift / 0.05) ** 2 * p.scale
      this.fade.setX(i, near)
      // The shade spreads as the piece rises.
      const size = STAMP * (1 + lift * 9)
      m.compose(new Vector3(p.x, 0, p.z), new Quaternion().setFromAxisAngle(UP, p.yaw), new Vector3(size, 1, size))
      this.stamps.setMatrixAt(i, m)
    })
    this.fade.needsUpdate = this.stamps.instanceMatrix.needsUpdate = true
    const was = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    renderer.render(this.scene, this.camera)
    renderer.setRenderTarget(was)
  }

  dispose() {
    this.target.dispose()
    this.stamps.geometry.dispose()
    ;(this.stamps.material as ShaderMaterial).dispose()
    this.stamps.dispose()
    shared.contactMap.value = null
    shared.contactOn.value = 0
  }
}
