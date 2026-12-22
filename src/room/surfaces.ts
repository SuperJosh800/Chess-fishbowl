// What the room and its furniture are made of. The walls, floor and ceiling get their light from the light
// map baked by scripts/room-assets/room.py; the relief of cloth, carpet and leather comes from small tiles.

import { Color, type Texture } from 'three'
import type { Assets } from './assets'
import { patched, type Patch } from './shading'
import { HASH, ROOMY } from './wood'

const linear = (hex: number) => ({ value: new Color(hex) })
const SURROUND = 'return textureLod(envMap, envMapRotation * towards(from, to), roughnessToMip(roughness)).rgb * envMapIntensity;'

/** Lays a relief tile flat against whichever way the surface faces, in metres of the room. */
const TILE = /* glsl */ `
uniform sampler2D tile;
varying vec3 vFacing;
vec3 bump = vec3(0.0);
vec3 lay(float size, float depth, out vec2 at) {
  vec3 a = abs(vFacing);
  int axis = a.y > max(a.x, a.z) ? 1 : a.x > a.z ? 0 : 2;
  at = axis == 1 ? vPlace.xz : axis == 0 ? vPlace.zy : vPlace.xy;
  vec3 s = texture2D(tile, at / size).rgb;
  vec2 k = (s.gb - 0.5) * 2.0 * depth;
  bump = axis == 1 ? vec3(k.x, 0.0, k.y) : axis == 0 ? vec3(0.0, k.y, k.x) : vec3(k, 0.0);
  return s;
}
`
const BUMP = 'normal = normalize(normal - (viewMatrix * vec4(bump, 0.0)).xyz);'
const FACING = { vertexHead: 'varying vec3 vFacing;', vertex: 'vFacing = mat3(modelMatrix) * objectNormal;' }

/** Slow, cloudy change over a large surface, from the soft end of a tile. */
const CLOUD = /* glsl */ `
float cloud(vec2 at) { return textureLod(tile, at / 9.7, 4.0).r + textureLod(tile, at.yx / 3.1 + 0.37, 4.5).r - 2.0 * textureLod(tile, vec2(0.5), 12.0).r; }
`

type Kind = 'fabric' | 'walnut' | 'plaster' | 'bronze' | 'carpet' | 'rug' | 'screen' | 'dark'

export function roomMaterial(assets: Assets, kind: Kind, title: Texture) {
  const base = { lightMap: assets.texture('light-room.webp'), metalness: 0, roughness: 1, specularIntensity: 1 }
  base.lightMap.channel = 1
  const make = (parameters: object, patch: Omit<Patch, 'key' | 'baked'>) => patched({ ...base, ...parameters }, { ...patch, key: `room-${kind}`, baked: true })
  switch (kind) {
    case 'fabric':
      return make(
        { specularIntensity: 0.25 },
        {
          ...FACING,
          uniforms: { tile: { value: assets.texture('weave.webp') }, wool: linear(0x414b61) },
          head: `uniform vec3 wool; ${TILE} ${CLOUD}`,
          color: /* glsl */ `
            vec2 at;
            vec3 s = lay(0.105, 0.55, at);
            float slub = texture2D(tile, at.yx * vec2(1.0, 0.13) / 0.41).r - 0.6;
            diffuseColor.rgb = wool * (0.52 + 0.75 * s.r + slub * 0.35 + cloud(at) * 0.5);`,
          normal: BUMP,
          finish: 'outgoingLight *= 1.0 + 0.5 * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);',
        },
      )
    case 'walnut':
      return make({ roughness: 0.42, specularIntensity: 0.8 }, grained(assets, 'walnut.webp', 0.8, [0.72, 0.64, 0.58]))
    case 'plaster':
      return make(
        { color: 0xb9b4aa, specularIntensity: 0.2 },
        { ...FACING, uniforms: { tile: { value: assets.texture('leather.webp') } }, head: `${TILE} ${CLOUD}`, color: 'vec2 at; lay(0.23, 0.05, at); diffuseColor.rgb *= 1.0 + cloud(at) * 0.10;', normal: BUMP },
      )
    case 'bronze':
      return make({ ...METAL, color: 0x9c7a52 }, { ...grained(assets, 'fibre.webp', 0.09, null) })
    case 'carpet':
      return make(
        { specularIntensity: 0.15 },
        {
          ...FACING,
          uniforms: { tile: { value: assets.texture('carpet.webp') } },
          head: `${TILE} ${CLOUD} ${HASH}`,
          color: /* glsl */ `
            vec2 at;
            vec3 s = lay(0.30, 0.6, at);
            // Heather yarn: two close colours, tuft by tuft, and faint lanes of pile leaning the other way.
            float yarn = hash21(floor(at / 0.0042));
            vec3 c = mix(vec3(0.036, 0.040, 0.052), vec3(0.060, 0.062, 0.070), mix(0.5, yarn, 1.0 - smoothstep(0.0015, 0.004, fwidth(at.x) + fwidth(at.y))));
            diffuseColor.rgb = c * (0.55 + 0.95 * s.r + cloud(at) * 1.3);`,
          normal: BUMP,
        },
      )
    case 'rug':
      return make(
        { specularIntensity: 0.2 },
        {
          ...FACING,
          uniforms: { tile: { value: assets.texture('carpet.webp') } },
          head: `${TILE} ${CLOUD}
            float band(float d, float from, float to, float w) { return smoothstep(from - w, from + w, d) * smoothstep(to + w, to - w, d); }`,
          color: /* glsl */ `
            vec2 at;
            vec3 s = lay(0.21, 0.6, at);
            vec2 q = vec2(1.85, 1.45) - abs(vPlace.xz - vec2(0.0, 0.05));
            float d = min(q.x, q.y) + (s.r - 0.6) * 0.004;
            float w = max(fwidth(d) * 0.7, 0.0012);
            vec3 c = vec3(0.020, 0.032, 0.070);
            c = mix(c, vec3(0.013, 0.019, 0.040), band(d, -1.0, 0.115, w));
            // A row of small checks between two lines of gold wool.
            vec2 along = q.x < q.y ? vPlace.zx : vPlace.xz;
            float t = band(d, 0.137, 0.177, w);
            float check = step(0.5, fract(along.x / 0.04)) == step(0.157, d) ? 1.0 : 0.0;
            check = mix(check, 0.5, smoothstep(0.006, 0.02, fwidth(along.x)));
            c = mix(c, mix(vec3(0.020, 0.032, 0.070), vec3(0.22, 0.17, 0.10), check), t);
            c = mix(c, vec3(0.26, 0.185, 0.085), max(band(d, 0.115, 0.123, w), band(d, 0.191, 0.199, w)));
            diffuseColor.rgb = c * (0.55 + 0.95 * s.r + cloud(at) * 1.1);`,
          normal: BUMP,
        },
      )
    case 'screen':
      return make(
        { roughness: 0.9, specularIntensity: 0.3 },
        {
          uniforms: { title: { value: title } },
          head: 'uniform sampler2D title; vec3 picture = vec3(0.0);',
          color: /* glsl */ `
            picture = texture2D(title, vec2(vPlace.x / 3.426 + 0.5, (vPlace.y - 0.947) / 1.501)).rgb;
            diffuseColor.rgb = picture;`,
          finish: 'outgoingLight += picture * 0.55 * roomLevel;',
        },
      )
    case 'dark':
      return make({ color: 0x0b0b0d }, {})
  }
}

/** Polished metal: most of what it shows is the room. */
const METAL = { metalness: 1, roughness: 0.3 }

/** Wood or brushed metal that follows the grain map of each part, `size` metres to a sheet. */
function grained(assets: Assets, sheet: 'walnut.webp' | 'mahogany.webp' | 'fibre.webp', size: number, tint: [number, number, number] | null): Omit<Patch, 'key'> {
  return {
    uniforms: { sheet: { value: assets.texture(sheet) }, fibre: { value: assets.texture('fibre.webp') } },
    vertexHead: 'varying vec2 vGrain;',
    vertex: 'vGrain = uv;',
    head: `uniform sampler2D sheet; uniform sampler2D fibre; varying vec2 vGrain; float fine = 0.0; ${ROOMY}`,
    color: tint
      ? /* glsl */ `
        vec3 f = texture2D(fibre, vGrain / 0.05).rgb;
        fine = f.x - 0.62;
        vec2 g = vGrain / ${size.toFixed(3)};
        diffuseColor.rgb = mix(textureLod(sheet, g, 7.5).rgb, texture2D(sheet, g).rgb, 0.72) * vec3(${tint.join(', ')}) * (1.0 + fine * 0.8);
        rough = fine * -0.4;`
      : /* glsl */ `
        fine = texture2D(sheet, vGrain / ${size.toFixed(3)}).r - 0.62;
        rough = fine * 0.35;
        diffuseColor.rgb *= 1.0 + fine * 0.25;`,
    surround: SURROUND,
  }
}
