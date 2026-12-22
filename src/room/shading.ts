// How things catch the light. Adds a few abilities to three's physical material: colour worked out from
// the place on an object, baked occlusion, and reflections that know about the board and its pieces.

import { MeshPhysicalMaterial, ShaderChunk, Vector3, type IUniform, type MeshPhysicalMaterialParameters } from 'three'

/**
 * The scene is drawn in squeezed light, so that the smoothing of edges happens after very bright things
 * have been calmed down. `UNSQUEEZE` undoes it before the picture is developed.
 */
export const SQUEEZE = /* glsl */ `
vec3 squeeze(vec3 c) { c *= toneMappingExposure; return c / (1.0 + max(c.r, max(c.g, c.b))); }`
export const UNSQUEEZE = /* glsl */ `
vec3 unsqueeze(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.004); }`

let ready = false
/** Edits to three's own shader pieces. Nothing else in the app uses three. */
export function prepareShaders() {
  if (ready) return
  ready = true
  ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(
    'vec3 CustomToneMapping( vec3 color ) { return color; }',
    `${SQUEEZE}\nvec3 CustomToneMapping( vec3 color ) { return squeeze(color); }`,
  )
  // Wide, soft shadows: more samples than three takes, spread over a disc.
  const chunk = ShaderChunk.shadowmap_pars_fragment
  const from = chunk.indexOf('shadow = (\n\t\t\t\t\ttexture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( 0, 5')
  const to = chunk.indexOf(') * 0.2;', from)
  if (from < 0 || to < 0) throw new Error('three changed its shadow code')
  ShaderChunk.shadowmap_pars_fragment = `${chunk.slice(0, from)}
    #ifndef SHADOW_TAPS
      #define SHADOW_TAPS 14
    #endif
    shadow = 0.0;
    for (int i = 0; i < SHADOW_TAPS; i++) shadow += texture(shadowMap, vec3(shadowCoord.xy + vogelDiskSample(i, SHADOW_TAPS, phi) * radius, shadowCoord.z));
    shadow /= float(SHADOW_TAPS);
  ${chunk.slice(to + ') * 0.2;'.length)}`
}

/** Values every patched material shares, so that they are set once a frame. */
export const shared = {
  /** Open sky above the table, seen from straight above: see contact.ts. */
  contactMap: { value: null } as IUniform,
  contactOn: { value: 0 },
  /** Corner and size of the area `contactMap` covers. */
  contactArea: { value: new Vector3(-0.32, -0.32, 0.64) },
  /** How far the lights of the room are turned up. */
  roomLevel: { value: 1 },
}

/** The light map holds sqrt(light / RANGE): see scripts/room-assets/room.py. */
const RANGE = 5

export type Patch = {
  key: string
  uniforms?: Record<string, IUniform>
  defines?: Record<string, string | number>
  /** Declarations for the vertex shader, and code that runs with `transformed` and `vPlace` ready. */
  vertexHead?: string
  vertex?: string
  /** Moves `transformed` before the bones do. */
  early?: string
  head?: string
  /** What to do with transparency instead of three's own test. */
  cover?: string
  /** How light from the lamp is taken up; edits `soft` (diffuse light, per colour) and may add to `reflectedLight.directSpecular`. */
  direct?: string
  /** Works on `diffuseColor`; may set `rough` (added), `coatRough` (added), `open` (0..1 occlusion). */
  color?: string
  /** Works on `normal`, in view space. */
  normal?: string
  /** Works on `clearcoatNormal`, in view space. */
  coat?: string
  /** Body of `vec3 surround(vec3 env, vec3 from, vec3 to, float roughness)` in room space. */
  surround?: string
  /** More functions, for code that needs the probe. */
  probing?: string
  /** Last word on `outgoingLight`. */
  finish?: string
  /** For things whose light comes from the light map: leave out the lamps and the light of the probe. */
  baked?: boolean
}

/** Every material made here that is still in use. */
const inUse = new Set<MeshPhysicalMaterial>()

/** For slow machines: one coat instead of two, and fewer looks at the shadow map. */
export function lighten(on: boolean) {
  for (const m of inUse) {
    const full = m.userData as { coat: number; rough: number }
    m.clearcoat = on ? 0 : full.coat
    m.roughness = on && full.coat ? full.rough * 0.72 : full.rough
    if (on) m.defines!.SHADOW_TAPS = 6
    else delete m.defines!.SHADOW_TAPS
    m.needsUpdate = true
  }
}

export function patched(parameters: MeshPhysicalMaterialParameters, patch: Patch) {
  prepareShaders()
  const material = new MeshPhysicalMaterial(parameters)
  if (patch.defines) Object.assign(material.defines!, patch.defines)
  material.userData = { coat: material.clearcoat, rough: material.roughness }
  inUse.add(material)
  material.addEventListener('dispose', () => inUse.delete(material))
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, patch.uniforms, shared)
    shader.vertexShader = swap(shader.vertexShader, {
      ...(patch.early ? { '#include <skinning_vertex>': `${patch.early}\n#include <skinning_vertex>` } : {}),
      '#include <common>': `#include <common>\nvarying vec3 vAt; varying vec3 vPlace;\n${patch.vertexHead ?? ''}`,
      '#include <project_vertex>': `#include <project_vertex>
        {
          vec4 place = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            place = instanceMatrix * place;
          #endif
          vPlace = (modelMatrix * place).xyz;
          vAt = position;
          ${patch.vertex ?? ''}
        }`,
    })
    const env = ShaderChunk.envmap_physical_pars_fragment.replace('vec3 getIBLRadiance(', 'vec3 plainRadiance(').replaceAll('return getIBLRadiance(', 'return plainRadiance(')
    shader.fragmentShader = swap(shader.fragmentShader, {
      '#include <common>': `#include <common>\nvarying vec3 vAt; varying vec3 vPlace;
        uniform sampler2D contactMap; uniform float contactOn; uniform float roomLevel; uniform vec3 contactArea;
        float openSky(vec2 at) {
          vec2 uv = (at - contactArea.xy) / contactArea.z;
          vec2 edge = smoothstep(vec2(0.0), vec2(0.04), uv) * smoothstep(vec2(1.0), vec2(0.96), uv);
          return contactOn > 0.0 ? mix(1.0, texture2D(contactMap, uv).r, edge.x * edge.y * contactOn) : 1.0;
        }
        ${patch.head ?? ''}`,
      '#include <envmap_physical_pars_fragment>': patch.surround
        ? `${env}
          #ifdef USE_ENVMAP
          vec3 surround(vec3 env, vec3 from, vec3 to, float roughness) { ${patch.surround} }
          vec3 getIBLRadiance(const in vec3 viewDir, const in vec3 normal, const in float roughness) {
            vec3 to = transformDirectionByInverseViewMatrix(reflect(-viewDir, normal), viewMatrix);
            return surround(plainRadiance(viewDir, normal, roughness), vPlace, to, roughness);
          }
          ${patch.probing ?? ''}
          #endif`
        : '#include <envmap_physical_pars_fragment>',
      ...(patch.cover ? { '#include <alphatest_fragment>': patch.cover } : {}),
      ...(patch.direct
        ? {
            '#include <lights_physical_pars_fragment>': swap(ShaderChunk.lights_physical_pars_fragment, {
              'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );': `vec3 soft = irradiance;
                ${patch.direct}
                reflectedLight.directDiffuse += soft * diffuseBRDF * ( 1.0 - F );`,
            }),
          }
        : {}),
      '#include <color_fragment>': `#include <color_fragment>\nfloat rough = 0.0; float coatRough = 0.0; float open = 1.0;\n${patch.color ?? ''}`,
      '#include <roughnessmap_fragment>': '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + rough, 0.05, 1.0);',
      '#include <normal_fragment_maps>': `#include <normal_fragment_maps>\n${patch.normal ?? ''}\n${lean('normal')}`,
      '#include <clearcoat_normal_fragment_maps>': `#include <clearcoat_normal_fragment_maps>\n#ifdef USE_CLEARCOAT\n${patch.coat ?? ''}\n${lean('clearcoatNormal')}\n#endif`,
      '#include <lights_physical_fragment>': `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          material.clearcoatRoughness = clamp(material.clearcoatRoughness + coatRough, 0.04, 1.0);
        #endif`,
      ...(patch.baked ? { '#include <lights_fragment_maps>': BAKED, '#include <lights_fragment_begin>': ShaderChunk.lights_fragment_begin.replace('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0') } : {}),
      '#include <aomap_fragment>': `#include <aomap_fragment>
        {
          ${patch.baked ? '' : 'reflectedLight.indirectDiffuse *= computeMultiBounceOcclusion(open, material.diffuseColor);'}
          float dnv = saturate(dot(geometryNormal, geometryViewDir));
          reflectedLight.indirectSpecular *= computeSpecularOcclusion(dnv, open, material.roughness);
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect *= computeSpecularOcclusion(dnv, open, material.clearcoatRoughness);
          #endif
          #ifdef USE_SHEEN
            sheenSpecularIndirect *= open;
          #endif
        }`,
      '#include <opaque_fragment>': `${patch.finish ?? ''}\n#include <opaque_fragment>`,
    })
  }
  material.customProgramCacheKey = () => patch.key + JSON.stringify(material.defines)
  return material
}

/** No surface is turned quite away from the eye: this keeps thin outlines from going black or white. */
const lean = (name: string) => /* glsl */ `
{
  vec3 eye = normalize(vViewPosition);
  ${name} = normalize(${name} + eye * max(0.14 - dot(${name}, eye), 0.0));
}`

const BAKED = /* glsl */ `
  vec3 settled = texture2D(lightMap, vLightMapUv).rgb;
  settled *= settled * ${(RANGE * Math.PI).toFixed(4)} * roomLevel;
  irradiance += settled;
  // Dark corners do not shine either.
  open *= smoothstep(0.0, 0.55, dot(settled, vec3(0.33)));
  #ifdef USE_ENVMAP
    radiance += getIBLRadiance(geometryViewDir, geometryNormal, material.roughness);
    #ifdef USE_CLEARCOAT
      clearcoatRadiance += getIBLRadiance(geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness);
    #endif
  #endif
`

function swap(source: string, parts: Record<string, string>) {
  let out = source
  for (const [from, to] of Object.entries(parts)) {
    if (!out.includes(from)) throw new Error(`Shader has no ${from}`)
    out = out.replace(from, () => to)
  }
  return out
}
