// Shared materials. Wood, cloth and carpet are worked out in the shader from the point's own position,
// so the grain runs through the object and stays sharp from across the hall down to 5 mm away.

import {
  Color,
  MeshStandardMaterial,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector3,
  type MeshStandardMaterialParameters,
  type Texture,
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

// x: 0..1 blend from early to late wood, y: pores and fibres, for finish. p in metres, grain along y.
vec2 woodGrain(vec3 p, float rings, float fibre) {
  // The bend is stretched along the grain, so lines wander slowly instead of rippling.
  vec3 l = vec3(p.x, p.y * 0.28, p.z) * 14.0;
  vec3 bend = vec3(noise3(l), noise3(l + 17.0), noise3(l + 31.0)) - 0.5;
  vec3 q = p + bend * vec3(0.022, 0.0, 0.022);
  float r = length(q.xz) * rings + noise3(vec3(p.x, p.y * 0.3, p.z) * 60.0) * 0.55;
  float w = fwidth(r);
  float ring = fract(r);
  ring = smoothstep(0.0, 0.75, ring) * (1.0 - smoothstep(0.82, 1.0, ring));
  ring = mix(ring, 0.5, smoothstep(0.25, 0.8, w));
  vec3 f1 = vec3(p.x, p.y * 0.045, p.z) * fibre;
  vec3 f2 = f1 * 2.7 + 5.0;
  float fine = mix(0.5, noise3(f1), seen(f1)) * 0.62 + mix(0.5, noise3(f2), seen(f2)) * 0.38;
  return vec2(clamp(ring * 0.42 + fine * 0.72 - 0.08, 0.0, 1.0), fine);
}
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

const uniform = (hex: number) => ({ value: new Color(hex) })

/** Turned pieces: boxwood and ebonised wood in one material, picked by the instance's `tone`. */
export function pieceMaterial() {
  return patched(
    { roughness: 0.36, metalness: 0, envMapIntensity: 1 },
    {
      key: 'piece',
      vertexHead: 'attribute vec2 tone; attribute float shade; varying vec2 vTone; varying float vShade;',
      vertex: 'vTone = tone; vShade = shade;',
      head: 'varying vec2 vTone; varying float vShade; uniform vec3 boxA; uniform vec3 boxB; uniform vec3 ebonyA; uniform vec3 ebonyB;',
      uniforms: {
        boxA: uniform(0xe9cd98),
        boxB: uniform(0xc4935a),
        ebonyA: uniform(0x34231a),
        ebonyB: uniform(0x140d0a),
      },
      color: /* glsl */ `
        vec2 g = woodGrain(vAt + vec3(0.021 + vTone.y * 0.013, vTone.y * 0.37, vTone.y * 0.009), 330.0, 1500.0);
        vec3 box = mix(boxA, boxB, g.x * 0.8);
        vec3 ebony = mix(ebonyA, ebonyB, g.x);
        diffuseColor.rgb = mix(box, ebony, vTone.x) * mix(1.0, vShade, 0.9);
        // Nothing shines at the bottom of a cut.
        finish = (g.y - 0.5) * 0.14 - vTone.x * 0.05 + (1.0 - vShade) * 0.6;
      `,
    },
  )
}

/** Furniture wood; the grain runs along z unless `upright`. */
export function woodMaterial(light: number, dark: number, options: { rings?: number; roughness?: number; upright?: boolean } = {}) {
  const { rings = 60, roughness = 0.38, upright = false } = options
  return patched(
    { roughness, metalness: 0 },
    {
      key: `wood${upright}`,
      head: 'uniform vec3 woodA; uniform vec3 woodB; uniform float rings;',
      uniforms: { woodA: uniform(light), woodB: uniform(dark), rings: { value: rings } },
      color: /* glsl */ `
        vec3 wp = ${upright ? 'vAt' : 'vec3(vAt.y * 1.4 - 0.16, vAt.z, vAt.x * 0.8 + 0.031)'};
        vec2 g = woodGrain(wp, rings, 900.0);
        // Ribbon figure: bands that catch the light, as in quarter-sawn mahogany.
        float band = noise3(vec3(wp.x * 30.0, wp.y * 2.2, wp.z * 30.0));
        diffuseColor.rgb = mix(woodA, woodB, clamp(g.x * 0.85 + (band - 0.5) * 0.28, 0.0, 1.0));
        finish = (g.y - 0.5) * 0.2 + (band - 0.5) * 0.12;
      `,
    },
  )
}

/** The playing surface: 64 squares cut from different planks, an inlaid line, and a dark frame. */
export function boardMaterial(square: number, half: number) {
  return patched(
    { roughness: 0.42, metalness: 0 },
    {
      key: 'board',
      head: 'uniform float square; uniform float halfPlay; uniform vec3 lightA; uniform vec3 lightB; uniform vec3 darkA; uniform vec3 darkB; uniform vec3 frameA; uniform vec3 frameB; uniform vec3 inlay;',
      uniforms: {
        square: { value: square },
        halfPlay: { value: half },
        lightA: uniform(0xecd3a4),
        lightB: uniform(0xc99f68),
        darkA: uniform(0x7a5136),
        darkB: uniform(0x472d1d),
        frameA: uniform(0x4a2a1a),
        frameB: uniform(0x2a160e),
        inlay: uniform(0xd9b479),
      },
      color: /* glsl */ `
        vec2 b = vAt.xz;
        vec2 cell = floor(b / square + 4.0);
        float edge = max(abs(b.x), abs(b.y));
        float play = 1.0 - step(halfPlay, edge);
        float n = hash31(vec3(cell, 7.0) + 0.5);
        // Each square is its own cut: shifted, and turned a little.
        float turn = (hash31(vec3(cell, 3.0) + 0.5) - 0.5) * 0.22;
        vec2 c = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * b;
        vec3 cut = vec3(vAt.y + 0.03 + n * 0.05, c.x + n * 3.0, c.y + (n - 0.5) * 0.3);
        vec3 rim = abs(b.x) > abs(b.y) ? vec3(vAt.y + 0.05, b.y + 9.0, b.x) : vec3(vAt.y + 0.05, b.x, b.y);
        vec2 g = woodGrain(play > 0.5 ? cut : rim, 170.0, 1300.0);
        float pale = mod(cell.x + cell.y, 2.0);
        vec3 squares = mix(mix(darkA, darkB, g.x), mix(lightA, lightB, g.x * 0.75), pale) * (0.9 + n * 0.2);
        vec3 frame = mix(frameA, frameB, g.x);
        diffuseColor.rgb = mix(frame, squares, play);
        // Hairline joints between the squares, and the inlay around them.
        vec2 to = abs(fract(b / square + 0.5) - 0.5) * square;
        float line = min(to.x, to.y);
        float w = max(fwidth(line), 0.00005);
        diffuseColor.rgb *= 1.0 - 0.55 * play * (1.0 - smoothstep(0.00012, 0.00012 + w * 1.5, line)) * clamp(0.0006 / w, 0.0, 1.0);
        float ring = abs(edge - halfPlay - 0.0022);
        float inlaid = 1.0 - smoothstep(0.0013, 0.0013 + max(fwidth(edge), 0.00005), ring);
        diffuseColor.rgb = mix(diffuseColor.rgb, inlay * (0.85 + g.y * 0.3), inlaid);
        finish = (g.y - 0.5) * 0.24;
      `,
    },
  )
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

export function carpetMaterial(color: number, map: Texture | null = null) {
  return patched(
    { color, map, roughness: 1, metalness: 0 },
    {
      key: `carpet${map ? 'map' : ''}`,
      color: /* glsl */ `
        vec3 pile = vec3(vAt.xz, 0.0) * 420.0;
        float tuft = mix(0.5, noise3(pile), seen(pile));
        float wear = noise3(vec3(vAt.xz * 1.7, 2.0)) * 0.6 + noise3(vec3(vAt.xz * 6.0, 9.0)) * 0.4;
        diffuseColor.rgb *= 0.72 + tuft * 0.4 + wear * 0.18;
      `,
    },
  )
}

export function plain(color: number, roughness = 0.6, metalness = 0, extra: MeshStandardMaterialParameters = {}) {
  return new MeshStandardMaterial({ color, roughness, metalness, ...extra })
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
        house: { value: new Color(0x5a5f88) },
        spill: { value: new Color(0xffe2bd) },
      },
    ]),
    defines: vertexColors ? { USE_TINT: '' } : {},
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>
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
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 base; uniform vec3 house; uniform vec3 spill; uniform vec3 window; uniform float glow;
      varying vec3 vWorld; varying vec3 vN; varying vec3 vTint;
      void main() {
        #include <logdepthbuf_fragment>
        vec3 n = normalize(vN);
        // Nearest point of the lit window, so the spill is wide and soft.
        vec3 from = vec3(clamp(vWorld.x, -3.2, 3.2), clamp(vWorld.y, 0.4, 2.4), window.z);
        vec3 to = from - vWorld;
        float d2 = dot(to, to);
        float facing = clamp(dot(n, to / sqrt(d2 + 0.01)) * 0.75 + 0.25, 0.0, 1.0);
        float light = facing * glow * 9.0 / (d2 + 9.0);
        vec3 c = base * vTint * (house * (0.55 + 0.45 * n.y) + spill * light);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}
