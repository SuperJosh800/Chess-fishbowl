// Materials for the people, whose cloth is worked out in the shader, and for the dark hall outside.

import {
  Color,
  MeshStandardMaterial,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector3,
  type MeshStandardMaterialParameters,
} from 'three'

const NOISE = /* glsl */ `
float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}
// How much of a pattern of this frequency can still be seen from here.
float seen(vec3 p) { vec3 w = fwidth(p); return 1.0 - smoothstep(0.35, 1.1, max(w.x, max(w.y, w.z))); }

`

type Patch = {
  key: string
  vertexHead?: string
  vertex?: string
  head?: string
  /** Runs with `diffuseColor` ready; may set `finish`, added to the roughness. */
  color: string
  uniforms?: Record<string, { value: unknown }>
  noise?: boolean
}

/** Adds shader code to a standard material, keeping three's own lighting. */
function patched(parameters: MeshStandardMaterialParameters, patch: Patch) {
  const material = new MeshStandardMaterial(parameters)
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, patch.uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAt;\n${patch.vertexHead ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvAt = position;\n${patch.vertex ?? ''}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vAt;\n${patch.noise === false ? '' : NOISE}\n${patch.head ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nfloat finish = 0.0;\nvec3 lift = vec3(0.0);\n${patch.color}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + finish, 0.05, 1.0);')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Light catching the fibres at a grazing angle.
        totalEmissiveRadiance += lift * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);`,
      )
  }
  material.customProgramCacheKey = () => patch.key
  return material
}

/** Painted and upholstered things: vertex colours, with `gloss` running from cloth to polish. */
export function figureMaterial() {
  return patched(
    { vertexColors: true, roughness: 1, metalness: 0 },
    {
      key: 'figure',
      vertexHead: 'attribute float gloss; varying float vGloss;',
      vertex: 'vGloss = gloss;',
      head: 'varying float vGloss;',
      color: /* glsl */ `
        float cloth = 1.0 - smoothstep(0.0, 0.25, vGloss);
        vec3 weave = vAt * vec3(900.0, 900.0, 900.0);
        float thread = mix(0.5, noise3(weave), seen(weave));
        float nap = noise3(vAt * 45.0);
        // Dark suiting shows its weave; white cotton hardly does.
        float dark = 1.0 - smoothstep(0.1, 0.6, dot(diffuseColor.rgb, vec3(0.33)));
        diffuseColor.rgb *= 1.0 + cloth * ((thread - 0.5) * mix(0.08, 0.45, dark) + (nap - 0.5) * mix(0.03, 0.12, dark));
        finish = -mix(0.08, 0.72, vGloss);
        lift = diffuseColor.rgb * cloth * 0.5;
      `,
    },
  )
}

/**
 * The dark hall. Nothing there is lit by the room's lamps; it only gets the glow that falls out through
 * the glass, plus a little house light. Cheap enough for hundreds of seats.
 */
export function hallMaterial(color = 0xffffff, vertexColors = false) {
  return new ShaderMaterial({
    uniforms: UniformsUtils.merge([
      UniformsLib.fog,
      {
        base: { value: new Color(color) },
        glow: { value: 1 },
        window: { value: new Vector3(0, 1.4, 2.4) },
        house: { value: new Color(0x5c544e) },
        spill: { value: new Color(0xffe2bd) },
      },
    ]),
    defines: vertexColors ? { USE_TINT: '' } : {},
    vertexShader: /* glsl */ `
      #include <common>
      varying vec3 vWorld; varying vec3 vN; varying vec3 vTint;
      #ifdef USE_TINT
        attribute vec3 color;
      #endif
      void main() {
        vec4 p = vec4(position, 1.0);
        vec3 n = normal;
        vTint = vec3(1.0);
        #ifdef USE_TINT
          vTint = color;
        #endif
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
          n = mat3(instanceMatrix) * n;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vTint *= instanceColor;
        #endif
        vec4 w = modelMatrix * p;
        vWorld = w.xyz;
        vN = normalize(mat3(modelMatrix) * n);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      uniform vec3 base; uniform vec3 house; uniform vec3 spill; uniform vec3 window; uniform float glow;
      varying vec3 vWorld; varying vec3 vN; varying vec3 vTint;
      void main() {
        vec3 n = normalize(vN);
        // Nearest point of the lit window, so the spill is wide and soft.
        vec3 from = vec3(clamp(vWorld.x, -3.2, 3.2), clamp(vWorld.y, 0.4, 2.4), window.z);
        vec3 to = from - vWorld;
        float d2 = dot(to, to);
        float facing = clamp(dot(n, to / sqrt(d2 + 0.01)) * 0.75 + 0.25, 0.0, 1.0);
        float light = facing * glow * 13.0 / (d2 + 9.0);
        // Downlights in the ceiling, dimmed for the game, leave soft pools.
        vec2 lamp = mod(vWorld.xz - vec2(1.75, 3.25), 3.5) - 1.75;
        float pool = exp(-dot(lamp, lamp) * 0.55) * (0.25 + 0.75 * max(n.y, 0.0)) * step(4.2, vWorld.z);
        // A line of light along shoulders and chair backs, as velvet shows against a lit stage.
        float rim = pow(1.0 - abs(dot(n, normalize(cameraPosition - vWorld))), 3.0) * light * 0.9;
        vec3 c = base * vTint * (house * (0.5 + 0.4 * n.y) + vec3(1.0, 0.76, 0.52) * pool * 0.55 + spill * (light + rim));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}
