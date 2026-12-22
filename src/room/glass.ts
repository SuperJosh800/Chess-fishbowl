// The one-way glass. From the hall it is nearly clear. From inside, the bright room sees itself:
// the reflection is a second, simpler view of the room drawn from behind the pane.

import {
  Color,
  DoubleSide,
  Frustum,
  HalfFloatType,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  WebGLRenderTarget,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { ROOM } from './layout'

export class Glass {
  readonly mesh: Mesh
  private readonly target = new WebGLRenderTarget(4, 4, { type: HalfFloatType })
  private readonly camera = new PerspectiveCamera()
  private readonly material: ShaderMaterial
  private readonly project = new Matrix4()
  private readonly frustum = new Frustum()

  constructor() {
    this.camera.layers.set(0)
    this.camera.layers.enable(1)
    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms: {
        mirror: { value: this.target.texture },
        project: { value: this.project },
        strength: { value: 0 },
        tint: { value: new Color(0x9fb4c4) },
        dim: { value: new Color(0x06080d) },
      },
      vertexShader: /* glsl */ `
        #include <common>
        uniform mat4 project;
        varying vec4 vMirror; varying vec3 vWorld;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          vMirror = project * w;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        uniform sampler2D mirror; uniform float strength; uniform vec3 tint; uniform vec3 dim;
        varying vec4 vMirror; varying vec3 vWorld;
        vec3 plainRoom(vec3 from, vec3 way) {
          float far = (from.z - ${ROOM.back.toFixed(2)}) / max(-way.z, 1e-3);
          float side = (${ROOM.halfWidth.toFixed(2)} - from.x * sign(way.x)) / max(abs(way.x), 1e-3);
          vec3 at = from + way * min(far, side);
          float along = side < far ? at.z : at.x;
          vec3 wood = vec3(0.028, 0.015, 0.010) * (0.85 + 0.3 * smoothstep(0.47, 0.5, abs(fract(along / 0.92) - 0.5)));
          vec3 cloth = vec3(0.012, 0.020, 0.044) * (1.0 - 0.6 * smoothstep(0.485, 0.495, abs(fract(along / 1.22) - 0.5)));
          vec3 c = mix(wood, cloth, smoothstep(0.96, 1.0, at.y));
          c = mix(c, vec3(0.075), smoothstep(${(ROOM.height - 0.35).toFixed(2)}, ${(ROOM.height - 0.2).toFixed(2)}, at.y));
          return mix(vec3(0.016, 0.018, 0.024), c, smoothstep(-0.02, 0.06, at.y));
        }
        void main() {
          vec3 to = normalize(cameraPosition - vWorld);
          float edge = pow(1.0 - abs(to.z), 4.0);
          if (cameraPosition.z < vWorld.z) {
            // Inside: a dark mirror. Without the reflection pass it shows the far wall as plain bands of colour.
            vec3 seen = strength > 0.5 ? texture2DProj(mirror, vMirror).rgb * tint : plainRoom(vWorld, vec3(-to.xy, to.z));
            gl_FragColor = vec4(seen * (0.6 + 0.3 * edge) + dim, 1.0);
          } else {
            // From the hall: a trace of green at the edges and one soft streak of light.
            float streak = smoothstep(0.16, 0.0, abs(fract((vWorld.x + vWorld.y * 0.55) / 1.83 + 0.2) - 0.5) - 0.02) * 0.02;
            gl_FragColor = vec4(vec3(0.5, 0.62, 0.68) * (0.05 + edge * 0.6) + streak, 0.035 + edge * 0.35 + streak);
          }
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    this.mesh = new Mesh(new PlaneGeometry(ROOM.halfWidth * 2, ROOM.paneHeight), this.material)
    this.mesh.position.set(0, ROOM.paneHeight / 2, ROOM.glass)
  }

  /** Draws the room as the pane sees it. `hidden` is left out: the hall, and the frame itself. */
  reflect(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, hidden: Object3D[], height: number) {
    const inside = camera.position.z < ROOM.glass - 0.001
    // Drawn before other see-through things when it is behind them, and after them when it is in front.
    this.mesh.renderOrder = inside ? -1 : 5
    this.mesh.updateMatrixWorld()
    this.frustum.setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    if (height === 0 || !inside || !this.frustum.intersectsObject(this.mesh)) {
      this.material.uniforms.strength.value = 0
      return
    }
    const width = Math.round(height * camera.aspect)
    if (this.target.width !== width || this.target.height !== height) this.target.setSize(width, height)
    const c = this.camera
    const flip = (v: Vector3) => v.setZ(-v.z)
    const look = flip(new Vector3(0, 0, -1).applyQuaternion(camera.quaternion))
    c.position.set(camera.position.x, camera.position.y, 2 * ROOM.glass - camera.position.z)
    c.up.copy(flip(new Vector3(0, 1, 0).applyQuaternion(camera.quaternion)))
    c.lookAt(c.position.clone().add(look))
    c.near = camera.near
    c.far = 30
    c.projectionMatrix.copy(camera.projectionMatrix)
    c.projectionMatrixInverse.copy(camera.projectionMatrixInverse)
    c.updateMatrixWorld()
    this.project
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(c.projectionMatrix)
      .multiply(c.matrixWorldInverse)
    const shown = hidden.map((o) => o.visible)
    hidden.forEach((o) => (o.visible = false))
    this.mesh.visible = false
    const shadows = renderer.shadowMap.autoUpdate
    renderer.shadowMap.autoUpdate = false
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    renderer.render(scene, c)
    renderer.setRenderTarget(previous)
    renderer.shadowMap.autoUpdate = shadows
    this.mesh.visible = true
    hidden.forEach((o, i) => (o.visible = shown[i]))
    this.material.uniforms.strength.value = 1
  }

  dispose() {
    this.target.dispose()
    this.material.dispose()
    this.mesh.geometry.dispose()
  }
}
