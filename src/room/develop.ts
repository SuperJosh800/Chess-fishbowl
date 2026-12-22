// From light to picture: the scene is drawn in high range with four samples per pixel, then a touch of
// glow, a gentle focus when you are very small, and a film-like curve.

import {
  CustomToneMapping,
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  WebGLRenderTarget,
  type IUniform,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { prepareShaders, UNSQUEEZE } from './shading'

const COVER = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'

const DEPTH = /* glsl */ `
uniform sampler2D depth; uniform vec2 range;
float away(vec2 uv) { float z = texture2D(depth, uv).r * 2.0 - 1.0; return 2.0 * range.x * range.y / (range.y + range.x - z * (range.y - range.x)); }`

export type Focus = { distance: number; aperture: number }

export class Develop {
  private readonly main: WebGLRenderTarget
  private readonly half: WebGLRenderTarget
  private readonly soft: WebGLRenderTarget
  private readonly smooth: WebGLRenderTarget
  private readonly glow: WebGLRenderTarget[] = []
  private readonly quad: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly steps: Record<'halve' | 'blur' | 'smooth' | 'down' | 'up' | 'final', ShaderMaterial>
  private readonly renderer: WebGLRenderer
  private levels = 5

  constructor(renderer: WebGLRenderer, samples: number) {
    prepareShaders()
    this.renderer = renderer
    renderer.toneMapping = CustomToneMapping
    this.main = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples, colorSpace: LinearSRGBColorSpace, generateMipmaps: false })
    this.main.depthTexture = new DepthTexture(4, 4, UnsignedIntType)
    this.main.depthTexture.minFilter = this.main.depthTexture.magFilter = NearestFilter
    // Tells three to use the renderer's tone curve, here `squeeze`, while drawing into this target.
    ;(this.main as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true
    const plain = () => new WebGLRenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter })
    this.half = plain()
    this.soft = plain()
    this.smooth = plain()
    for (let i = 0; i < this.levels; i++) this.glow.push(plain())
    const step = (uniforms: Record<string, IUniform>, fragmentShader: string, extra = {}) =>
      new ShaderMaterial({ uniforms, vertexShader: COVER, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...extra })
    const depth = { depth: { value: this.main.depthTexture }, range: { value: new Vector2() } }
    const lens = { lens: { value: new Vector2(0, 1) } }
    this.steps = {
      halve: step(
        { map: { value: this.main.texture }, texel: { value: new Vector2() }, ...depth, ...lens },
        /* glsl */ `
        uniform sampler2D map; uniform vec2 texel; uniform vec2 lens; varying vec2 vUv; ${DEPTH} ${UNSQUEEZE}
        void main() {
          // Keep the nearest depth, so that a sharp thing is not smeared by what is behind it.
          vec3 c = vec3(0.0); float coc = 0.0; float near = 1e9;
          for (int i = 0; i < 4; i++) {
            vec2 uv = vUv + (vec2(i & 1, i >> 1) - 0.5) * texel;
            c += texture2D(map, uv).rgb;
            near = min(near, away(uv));
          }
          coc = lens.x > 0.0 ? clamp(lens.x * (1.0 / lens.y - 1.0 / near), -14.0, 14.0) : 0.0;
          gl_FragColor = vec4(c * 0.25, coc);
        }`,
      ),
      blur: step(
        { map: { value: this.half.texture }, texel: { value: new Vector2() } },
        /* glsl */ `
        uniform sampler2D map; uniform vec2 texel; varying vec2 vUv;
        void main() {
          vec4 mid = texture2D(map, vUv);
          vec3 sum = mid.rgb; float total = 1.0; float cover = 0.0;
          const int N = 48;
          for (int i = 1; i <= N; i++) {
            float r = sqrt(float(i) / float(N)) * 14.0;
            float a = float(i) * 2.39996;
            vec4 s = texture2D(map, vUv + vec2(cos(a), sin(a)) * r * texel);
            // Something behind may only spread as far as the thing it is behind is blurred.
            float size = s.a > 0.0 ? min(s.a, max(mid.a, 0.0)) : -s.a;
            float w = smoothstep(r - 1.0, r + 1.0, size);
            sum += s.rgb * w; total += w;
            cover += s.a < 0.0 ? w : 0.0;
          }
          // How much of this spot is veiled by something blurred in front of it.
          gl_FragColor = vec4(sum / total, clamp(cover / float(N) * 5.0, 0.0, 1.0));
        }`,
      ),
      smooth: step(
        { map: { value: this.soft.texture }, texel: { value: new Vector2() } },
        /* glsl */ `
        uniform sampler2D map; uniform vec2 texel; varying vec2 vUv;
        void main() {
          vec4 c = texture2D(map, vUv) * 4.0;
          for (int i = 0; i < 4; i++) {
            vec2 d = vec2(i & 1, i >> 1) * 2.0 - 1.0;
            c += texture2D(map, vUv + d * texel) + 2.0 * texture2D(map, vUv + (i < 2 ? vec2(d.x, 0.0) : vec2(0.0, d.x)) * texel);
          }
          gl_FragColor = c / 16.0;
        }`,
      ),
      down: step(
        { map: { value: null }, texel: { value: new Vector2() }, first: { value: 0 } },
        /* glsl */ `
        uniform sampler2D map; uniform vec2 texel; uniform float first; varying vec2 vUv; ${UNSQUEEZE}
        vec3 at(vec2 o) { vec3 c = texture2D(map, vUv + o * texel).rgb; return first > 0.5 ? min(unsqueeze(c), vec3(12.0)) : c; }
        void main() {
          vec3 c = at(vec2(0.0)) * 0.25 + (at(vec2(-1, -1)) + at(vec2(1, -1)) + at(vec2(-1, 1)) + at(vec2(1, 1))) * 0.1875;
          gl_FragColor = vec4(c, 1.0);
        }`,
      ),
      up: step(
        { map: { value: null }, under: { value: null }, texel: { value: new Vector2() } },
        /* glsl */ `
        uniform sampler2D map; uniform vec2 texel; varying vec2 vUv;
        void main() {
          vec3 c = vec3(0.0);
          for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++)
            c += texture2D(map, vUv + vec2(x, y) * texel).rgb * (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0);
          gl_FragColor = vec4(c / 16.0, 0.55);
        }`,
        { transparent: true },
      ),
      final: step(
        {
          map: { value: this.main.texture },
          soft: { value: this.smooth.texture },
          glow: { value: this.glow[0].texture },
          ...depth,
          ...lens,
          glowOn: { value: 0.05 },
          size: { value: new Vector2() },
        },
        /* glsl */ `
        uniform sampler2D map; uniform sampler2D soft; uniform sampler2D glow; uniform vec2 lens; uniform float glowOn; uniform vec2 size; varying vec2 vUv;
        ${DEPTH} ${UNSQUEEZE}
        // AgX (Troy Sobotka), with a little more contrast and colour than its plain look.
        vec3 curve(vec3 x) {
          vec3 x2 = x * x, x4 = x2 * x2;
          return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
        }
        vec3 develop(vec3 c) {
          c = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104) * c;
          c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
          c = curve(c);
          float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = pow(c, vec3(1.22));
          c = mix(vec3(grey), c, 1.12);
          c = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * c;
          return pow(max(c, 0.0), vec3(2.2));
        }
        void main() {
          vec3 c = texture2D(map, vUv).rgb;
          if (lens.x > 0.0) {
            vec4 s = texture2D(soft, vUv);
            float coc = abs(lens.x * (1.0 / lens.y - 1.0 / away(vUv)));
            c = mix(c, s.rgb, max(smoothstep(0.35, 1.3, coc), s.a));
          }
          c = unsqueeze(c);
          c += (texture2D(glow, vUv).rgb - c * 0.4) * glowOn;
          vec2 e = (vUv - 0.5) * vec2(min(size.x / size.y, 1.6), 1.0);
          c *= 1.0 - 0.32 * smoothstep(0.25, 1.05, length(e));
          c = develop(c);
          c = mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
          float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
          gl_FragColor = vec4(c + grain / 255.0, 1.0);
        }`,
      ),
    }
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.steps.final)
    this.quad.frustumCulled = false
  }

  /** Samples per pixel, for smooth edges. */
  setSamples(samples: number) {
    if (this.main.samples === samples) return
    this.main.dispose()
    this.main.samples = samples
  }

  resize(width: number, height: number) {
    this.main.setSize(width, height)
    const [w, h] = [Math.max(1, width >> 1), Math.max(1, height >> 1)]
    this.half.setSize(w, h)
    this.soft.setSize(w, h)
    this.smooth.setSize(w, h)
    this.glow.forEach((g, i) => g.setSize(Math.max(1, w >> i), Math.max(1, h >> i)))
    this.steps.final.uniforms.size.value.set(width, height)
  }

  draw(scene: Scene, camera: PerspectiveCamera, focus: Focus | null) {
    const { renderer, steps } = this
    renderer.setRenderTarget(this.main)
    renderer.render(scene, camera)

    const u = steps.halve.uniforms
    u.texel.value.set(1 / this.main.width, 1 / this.main.height)
    u.range.value.set(camera.near, camera.far)
    // Size of the blur in half-size pixels, for a lens `aperture` metres wide.
    u.lens.value.set(focus ? (focus.aperture * this.half.height) / 2 / Math.tan((camera.fov * Math.PI) / 360) : 0, focus?.distance ?? 1)
    this.pass(steps.halve, this.half)
    if (focus) {
      steps.blur.uniforms.texel.value.set(1 / this.half.width, 1 / this.half.height)
      this.pass(steps.blur, this.soft)
      steps.smooth.uniforms.texel.value.copy(steps.blur.uniforms.texel.value)
      this.pass(steps.smooth, this.smooth)
    }
    let from = this.half
    this.glow.forEach((to, i) => {
      const d = steps.down.uniforms
      d.map.value = from.texture
      d.first.value = i ? 0 : 1
      d.texel.value.set(1 / from.width, 1 / from.height)
      this.pass(steps.down, to)
      from = to
    })
    const auto = renderer.autoClear
    renderer.autoClear = false
    for (let i = this.levels - 1; i > 0; i--) {
      const small = this.glow[i]
      steps.up.uniforms.map.value = small.texture
      steps.up.uniforms.texel.value.set(1 / small.width, 1 / small.height)
      this.pass(steps.up, this.glow[i - 1])
    }
    renderer.autoClear = auto
    this.pass(steps.final, null)
  }

  private pass(material: ShaderMaterial, to: WebGLRenderTarget | null) {
    this.quad.material = material
    this.renderer.setRenderTarget(to)
    this.renderer.render(this.quad, this.flat)
  }

  dispose() {
    this.main.depthTexture?.dispose()
    for (const t of [this.main, this.half, this.soft, this.smooth, ...this.glow]) t.dispose()
    Object.values(this.steps).forEach((m) => m.dispose())
    this.quad.geometry.dispose()
  }
}
