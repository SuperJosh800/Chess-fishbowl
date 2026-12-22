// The board's soft reflection. The pieces, hands and faces are drawn once more from below the board, along
// with how far beyond the surface each point lies; the board then blurs by that distance, so a pawn is
// sharp at its foot and melts away towards its head.

import {
  Color,
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  RGFormat,
  Scene,
  ShaderMaterial,
  UnsignedIntType,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three'
import { BOARD } from './layout'
import { mirror } from './wood'

/** Things the board can mirror are on this layer. */
export const MIRRORED = 3

export class Reflection {
  private readonly picture: WebGLRenderTarget
  private readonly reach: WebGLRenderTarget
  private readonly camera = new PerspectiveCamera()
  private readonly flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly pass: Mesh<PlaneGeometry, ShaderMaterial>

  constructor() {
    this.camera.layers.set(MIRRORED)
    this.picture = new WebGLRenderTarget(4, 4, { type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter })
    this.picture.depthTexture = new DepthTexture(4, 4, UnsignedIntType)
    this.picture.depthTexture.minFilter = this.picture.depthTexture.magFilter = NearestFilter
    this.reach = new WebGLRenderTarget(4, 4, { type: HalfFloatType, format: RGFormat, depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter })
    this.pass = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        uniforms: {
          color: { value: this.picture.texture },
          depth: { value: this.picture.depthTexture },
          back: { value: new Matrix4() },
          eye: { value: new Vector3() },
        },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: /* glsl */ `
          uniform sampler2D color; uniform sampler2D depth; uniform mat4 back; uniform vec3 eye; varying vec2 vUv;
          void main() {
            float a = min(texture2D(color, vUv).a, 1.0);
            vec4 q = back * vec4(vec3(vUv, texture2D(depth, vUv).r) * 2.0 - 1.0, 1.0);
            vec3 way = q.xyz / q.w - eye;
            float part = clamp((${BOARD.top.toFixed(3)} - eye.y) / max(way.y, 1e-4), 0.0, 1.0);
            gl_FragColor = vec4(length(way) * (1.0 - part) * a, a, 0.0, 1.0);
          }`,
        depthTest: false,
        depthWrite: false,
      }),
    )
    this.pass.frustumCulled = false
  }

  /** `height` 0 turns it off. */
  draw(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, height: number) {
    const top = BOARD.top
    if (!height || camera.position.y <= top + 0.001) {
      mirror.mirrorOn.value = 0
      return
    }
    const width = Math.round(height * camera.aspect)
    if (this.picture.width !== width || this.picture.height !== height) {
      this.picture.setSize(width, height)
      this.reach.setSize(width, height)
    }
    const c = this.camera
    const flip = (v: Vector3) => v.setY(-v.y)
    c.position.set(camera.position.x, 2 * top - camera.position.y, camera.position.z)
    c.up.copy(flip(new Vector3(0, 1, 0).applyQuaternion(camera.quaternion)))
    c.lookAt(c.position.clone().add(flip(new Vector3(0, 0, -1).applyQuaternion(camera.quaternion))))
    c.near = camera.near
    c.far = 6
    c.fov = camera.fov
    c.aspect = camera.aspect
    c.updateProjectionMatrix()
    c.updateMatrixWorld()
    // Lean the near plane onto the board, so that nothing below it gets into the picture.
    const plane = new Plane(new Vector3(0, 1, 0), -top).applyMatrix4(c.matrixWorldInverse)
    const cut = new Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant)
    const p = c.projectionMatrix.elements
    const corner = new Vector4((Math.sign(cut.x) + p[8]) / p[0], (Math.sign(cut.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14])
    cut.multiplyScalar(2 / cut.dot(corner))
    ;[p[2], p[6], p[10], p[14]] = [cut.x, cut.y, cut.z + 1, cut.w]
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert()

    const background = scene.background
    const target = renderer.getRenderTarget()
    const auto = renderer.shadowMap.autoUpdate
    const clear = renderer.getClearColor(new Color())
    const alpha = renderer.getClearAlpha()
    scene.background = null
    renderer.shadowMap.autoUpdate = false
    renderer.setClearColor(0x000000, 0)
    renderer.setRenderTarget(this.picture)
    renderer.clear()
    renderer.render(scene, c)
    const view = new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)
    const u = this.pass.material.uniforms
    u.back.value.copy(view).invert()
    u.eye.value.copy(c.position)
    renderer.setRenderTarget(this.reach)
    renderer.render(this.pass, this.flat)
    renderer.setRenderTarget(target)
    renderer.setClearColor(clear, alpha)
    renderer.shadowMap.autoUpdate = auto
    scene.background = background

    mirror.mirrorView.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(view)
    mirror.mirrorColor.value = this.picture.texture
    mirror.mirrorReach.value = this.reach.texture
    // Blur is measured in pixels of the reflection at one metre.
    mirror.mirrorSize.value.set(width, height / 2 / Math.tan((c.fov * Math.PI) / 360))
    mirror.mirrorOn.value = 1
  }

  dispose() {
    this.picture.depthTexture?.dispose()
    this.picture.dispose()
    this.reach.dispose()
    this.pass.geometry.dispose()
    this.pass.material.dispose()
    mirror.mirrorColor.value = mirror.mirrorReach.value = null
    mirror.mirrorOn.value = 0
  }
}
