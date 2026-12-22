// The furniture and small objects made by scripts/room-assets/things.py, and what they are made of.

import { CustomBlending, Group, Mesh, OneFactor, OneMinusSrcAlphaFactor, Vector4, type IUniform, type Material, type MeshPhysicalMaterialParameters } from 'three'
import type { Assets } from './assets'
import { painted } from './kit'
import { TABLE } from './layout'
import { patched, type Patch } from './shading'
import { BOARD_BELOW, belowUniforms, ROOMY } from './wood'

const SURROUND = 'return textureLod(envMap, envMapRotation * towards(from, to), roughnessToMip(roughness)).rgb * envMapIntensity;'

/** Baked occlusion in the vertices, and a map in metres that follows each part. */
const MADE = {
  vertexHead: 'attribute vec4 color; varying vec2 vShade; varying vec2 vGrain;',
  vertex: 'vShade = color.rg; vGrain = uv;',
  head: 'varying vec2 vShade; varying vec2 vGrain;',
  surround: SURROUND,
}

/** Things that stand on the table and shade it: x, z, radius, height. Filled in by table.ts. */
export const standing: IUniform<Vector4[]> = { value: Array.from({ length: 6 }, () => new Vector4(0, 0, 0, 0)) }

type Part = 'wood' | 'bronze' | 'metal' | 'leather' | 'dark' | 'cap' | 'label' | 'glass' | 'water'

export class Things {
  private readonly assets: Assets
  private readonly materials = new Map<string, Material>()
  private readonly label = labelPicture()

  constructor(assets: Assets) {
    this.assets = assets
  }

  /** One object, its origin where it stands. All copies share their shapes and materials. */
  make(name: string, shadow = true) {
    const group = new Group()
    for (const part of ['wood', 'bronze', 'metal', 'leather', 'dark', 'cap', 'label', 'water', 'glass'] as Part[]) {
      const key = `${name}_${part}`
      if (!this.assets.has('things.glb', key)) continue
      const mesh = new Mesh(this.assets.geometry('things.glb', key), this.material(name === 'table' && part === 'wood' ? 'top' : part))
      mesh.castShadow = shadow && part !== 'glass' && part !== 'water'
      mesh.receiveShadow = part !== 'glass' && part !== 'water'
      if (part === 'glass' || part === 'water') mesh.renderOrder = part === 'glass' ? 3 : 2
      group.add(mesh)
    }
    return group
  }

  private material(part: Part | 'top') {
    let m = this.materials.get(part)
    if (!m) this.materials.set(part, (m = this.mix(part)))
    return m
  }

  private mix(part: Part | 'top'): Material {
    const { assets } = this
    const make = (parameters: MeshPhysicalMaterialParameters, patch: Partial<Patch>) => {
      const merged = { ...MADE, ...patch, key: `thing-${part}`, head: `${MADE.head} ${ROOMY} ${patch.head ?? ''}` }
      return patched(parameters, merged)
    }
    const fibre = { value: assets.texture('fibre.webp') }
    const brushed = (depth: number) => ({
      uniforms: { fibre },
      head: 'uniform sampler2D fibre;',
      color: `
        float fine = texture2D(fibre, vGrain / 0.045).r - 0.62;
        rough = fine * ${depth.toFixed(2)};
        diffuseColor.rgb *= 1.0 + fine * 0.2;
        open = vShade.r;`,
    })
    switch (part) {
      case 'top':
        return tableTop(assets, make)
      case 'wood':
        return make(
          { roughness: 0.42 },
          {
            uniforms: { sheet: { value: assets.texture('mahogany.webp') }, fibre },
            head: 'uniform sampler2D sheet; uniform sampler2D fibre;',
            color: `
              float fine = texture2D(fibre, vGrain / 0.05).r - 0.62;
              diffuseColor.rgb = texture2D(sheet, vGrain / 0.9).rgb * (1.0 + fine * 0.7);
              rough = fine * -0.35;
              open = vShade.r;`,
          },
        )
      case 'bronze':
        return make({ color: 0xa98352, metalness: 1, roughness: 0.27 }, brushed(0.3))
      case 'metal':
        return make({ color: 0xc3c6ca, metalness: 1, roughness: 0.25 }, brushed(0.35))
      case 'cap':
        return make({ color: 0x33415f, metalness: 0.8, roughness: 0.35 }, brushed(0.2))
      case 'dark':
        return make(
          { color: 0x1a1b1e, roughness: 0.46, specularIntensity: 0.8 },
          {
            uniforms: { tile: { value: assets.texture('leather.webp') } },
            head: 'uniform sampler2D tile;',
            // The finest moulded texture; without it plastic looks like a drawing of plastic.
            color: 'rough = (texture2D(tile, vGrain / 0.021).r - 0.6) * 0.3; open = vShade.r;',
          },
        )
      case 'leather':
        return make(
          { roughness: 0.43, specularIntensity: 0.85 },
          {
            uniforms: { tile: { value: assets.texture('leather.webp') } },
            head: 'uniform sampler2D tile; vec2 slope = vec2(0.0);',
            color: /* glsl */ `
              vec3 hide = texture2D(tile, vGrain / 0.12).rgb;
              slope = (hide.gb - 0.5) * 2.0;
              float worn = textureLod(tile, vGrain / 1.3, 4.0).r - 0.62;
              // Darker in the seams, a little rubbed where people lean.
              diffuseColor.rgb = vec3(0.030, 0.027, 0.026) * (0.65 + 0.55 * hide.r + worn * 1.2) * mix(0.45, 1.0, vShade.g);
              rough = (0.65 - hide.r) * 0.5 + worn * -0.3;
              open = vShade.r;`,
            normal: /* glsl */ `
              {
                // The grain map runs across the pad and along it.
                vec3 across = normalize(dFdx(-vViewPosition) * dFdy(vGrain.y) - dFdy(-vViewPosition) * dFdx(vGrain.y) + 1e-9);
                vec3 onward = cross(normal, across);
                normal = normalize(normal - (across * slope.x + onward * slope.y) * 0.55);
              }`,
          },
        )
      case 'label':
        return make(
          { roughness: 0.7 },
          { uniforms: { print: { value: this.label } }, head: 'uniform sampler2D print;', color: 'diffuseColor.rgb = texture2D(print, vGrain).rgb; open = vShade.r;' },
        )
      case 'glass': {
        const m = make(
          { color: 0x000000, roughness: 0.03, ior: 1.5, transparent: true, depthWrite: false },
          {
            finish: /* glsl */ `
              float facing_ = saturate(dot(geometryNormal, geometryViewDir));
              // Seen edge on, there is a lot of glass to look through, and it is faintly green.
              float deep = pow(1.0 - facing_, 3.0);
              diffuseColor.a = 0.035 + deep * 0.42;
              outgoingLight = reflectedLight.directSpecular + reflectedLight.indirectSpecular + vec3(0.16, 0.20, 0.19) * deep * 0.5;`,
          },
        )
        return clearBlend(m)
      }
      case 'water': {
        const m = make(
          { color: 0x000000, roughness: 0.03, ior: 1.33, transparent: true },
          {
            uniforms: belowUniforms(),
            vertexHead: `${MADE.vertexHead} varying vec3 vFoot;`,
            vertex: `${MADE.vertex} vFoot = modelMatrix[3].xyz;`,
            head: `${BOARD_BELOW} varying vec3 vFoot;`,
            probing: `
              vec3 beyond(vec3 from, vec3 to, vec3 level) {
                if (to.y < -0.01) {
                  vec2 at = from.xz + to.xz * min((from.y - ${TABLE.top.toFixed(3)}) / -to.y, 1.5);
                  float shade = smoothstep(0.0, 0.05, distance(at, vFoot.xz) - 0.02);
                  return boardFrom(at, 0.004) * level * (0.55 + 0.45 * shade);
                }
                return textureLod(envMap, envMapRotation * towards(from, to), 1.0).rgb * envMapIntensity;
              }`,
            finish: /* glsl */ `
              #ifdef USE_ENVMAP
              {
                vec3 v = normalize(vPlace - cameraPosition);
                vec3 n = transformDirectionByInverseViewMatrix(geometryNormal, viewMatrix);
                vec3 level = textureLod(envMap, envMapRotation * vec3(0.0, 1.0, 0.0), ENVMAP_MAX_LOD).rgb * envMapIntensity + keyOnBoard;
                vec3 t = refract(v, n, 1.0 / 1.33);
                vec2 p = vPlace.xz - vFoot.xz;
                float reach = max(-2.0 * dot(p, t.xz) / max(dot(t.xz, t.xz), 1e-5), 0.0);
                float down = t.y < 0.0 ? (vFoot.y + 0.007 - vPlace.y) / t.y : 1e3;
                vec3 through;
                if (down < reach) through = beyond(vPlace + t * down, t, level);
                else {
                  vec3 q = vPlace + t * reach;
                  vec3 wall = vec3(-normalize(q.xz - vFoot.xz + 1e-6), 0.0).xzy;
                  vec3 out_ = refract(t, wall, 1.33);
                  through = beyond(q, dot(out_, out_) < 0.01 ? reflect(t, wall) : out_, level);
                }
                // Mahogany all round would make it look like rosé; water is known by being colourless.
                through = mix(vec3(dot(through, vec3(0.2126, 0.7152, 0.0722))), through, 0.3);
                // Straight through the middle one also sees what really is behind: that part is left to blending.
                float bent = mix(0.10, 0.85, pow(1.0 - saturate(abs(dot(geometryNormal, geometryViewDir))), 2.2));
                diffuseColor.a = bent;
                outgoingLight = reflectedLight.directSpecular + reflectedLight.indirectSpecular + through * vec3(0.90, 0.95, 0.94) * bent;
              }
              #endif`,
          },
        )
        return clearBlend(m)
      }
    }
  }

  dispose() {
    this.materials.forEach((m) => m.dispose())
    this.label.dispose()
  }
}

/** Adds what the surface shines to a dimmed view of what is behind it. */
function clearBlend(m: Material) {
  m.blending = CustomBlending
  m.blendSrc = OneFactor
  m.blendDst = OneMinusSrcAlphaFactor
  m.blendSrcAlpha = OneFactor
  return m
}

type Make = (parameters: MeshPhysicalMaterialParameters, patch: Partial<Patch>) => Material

/** Mahogany with a crossbanded border and a line of maple and ebony between. */
function tableTop(assets: Assets, make: Make) {
  return make(
    { roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.16, specularIntensity: 0.5 },
    {
      uniforms: {
        sheet: { value: assets.texture('mahogany.webp') },
        edging: { value: assets.texture('walnut.webp') },
        fibre: { value: assets.texture('fibre.webp') },
        standing,
      },
      vertexHead: `${MADE.vertexHead} varying vec3 vUpward;`,
      vertex: `${MADE.vertex} vUpward = objectNormal;`,
      head: /* glsl */ `
        varying vec3 vUpward;
        uniform sampler2D sheet; uniform sampler2D edging; uniform sampler2D fibre; uniform vec4 standing[6];
        vec2 slope = vec2(0.0);
        float line(float d, float half_, float w) { return smoothstep(half_ + w, half_ - w, abs(d)) * min(1.0, half_ / w + 0.35); }
      `,
      color: /* glsl */ `
        vec2 b = vAt.xz;
        vec2 dx = dFdx(b), dy = dFdy(b);
        vec3 f;
        open = vShade.r;
        if (vUpward.y > 0.6 && vAt.y > -0.005) {
          float w = max(length(vec2(length(dx), length(dy))) * 0.6, 0.00002);
          vec2 q = vec2(${(TABLE.width / 2).toFixed(3)}, ${(TABLE.depth / 2).toFixed(3)}) - abs(b);
          float d = min(q.x, q.y);
          bool ends = q.y < q.x;
          float wd = max(length(ends ? vec2(dx.y, dy.y) : vec2(dx.x, dy.x)) * 0.6, 0.00002);
          // Field: grain along the table, two leaves matched at the middle.
          vec2 at = vec2(abs(b.x) + 0.11, b.y);
          float s = b.x < 0.0 ? -1.0 : 1.0;
          vec3 wood = textureGrad(sheet, at / 0.95, vec2(dx.x * s, dx.y) / 0.95, vec2(dy.x * s, dy.y) / 0.95).rgb;
          // Border: short grain, running outwards.
          vec2 a2 = ends ? b : b.yx;
          vec2 gx = ends ? dx : dx.yx, gy = ends ? dy : dy.yx;
          vec3 band = textureGrad(edging, a2 / 0.34 + (ends ? 0.0 : 0.41), gx / 0.34, gy / 0.34).rgb * vec3(0.72, 0.60, 0.52);
          float mitre = abs(q.x - q.y) * 0.7071;
          band *= 1.0 - 0.5 * smoothstep(0.00006 + w, 0.0, mitre) * min(1.0, 0.0002 / w + 0.1);
          bool rim = d < 0.0575;
          vec2 fa = rim ? a2 : b;
          f = textureGrad(fibre, fa / 0.041, (rim ? gx : dx) / 0.041, (rim ? gy : dy) / 0.041).rgb;
          wood = mix(wood, band, smoothstep(wd, -wd, d - 0.0575));
          float pale = line(d - 0.0575, 0.0013, wd), ink = line(d - 0.0575, 0.0021, wd) - pale;
          wood *= 1.0 + (f.x - 0.62) * 0.7;
          wood = mix(mix(wood, vec3(0.008, 0.006, 0.005), clamp(ink, 0.0, 1.0)), vec3(0.62, 0.45, 0.25) * (1.0 + (f.x - 0.62)), pale);
          diffuseColor.rgb = mix(vec3(dot(wood, vec3(0.3, 0.6, 0.1))), wood, 0.86);
          slope = rim && !ends ? f.zy : f.yz;
          slope = (slope - 0.5) * 2.0;
          // Shade gathered around the board and everything that stands here.
          open *= openSky(vPlace.xz);
          float near = 0.0;
          for (int i = 0; i < 6; i++) {
            float gap = max(distance(vPlace.xz, standing[i].xy) - standing[i].z, 0.0);
            near += standing[i].z > 0.0 ? 0.65 * exp(-gap / (standing[i].w * 0.22 + 0.002)) : 0.0;
          }
          vec2 k = abs(vPlace.xz - vec2(0.0, -0.4695)) - vec2(0.106, 0.045);
          near += 0.6 * exp(-(length(max(k, 0.0)) + max(max(k.x, k.y), -0.004)) / 0.011);
          open *= 1.0 - min(near, 0.85);
          coatRough += (textureGrad(fibre, b.yx / 0.7, dx.yx / 0.7, dy.yx / 0.7).r - 0.62) * 0.08;
        } else {
          f = texture2D(fibre, vGrain / 0.05).rgb;
          diffuseColor.rgb = texture2D(sheet, vGrain / 0.95).rgb * 0.8 * (1.0 + (f.x - 0.62) * 0.7);
        }
        rough = (f.x - 0.62) * -0.35;
      `,
      normal: 'normal = normalize(normal + (viewMatrix * vec4(slope.x * 0.05, 0.0, slope.y * 0.05, 0.0)).xyz);',
    },
  )
}

/** A plain paper label: no brand, just a rule and a word. */
function labelPicture() {
  return painted(1024, 188, (c) => {
    c.fillStyle = '#f1ede3'
    c.fillRect(0, 0, 1024, 188)
    c.strokeStyle = '#33415f'
    c.lineWidth = 3
    c.strokeRect(-10, 14, 1044, 160)
    c.fillStyle = '#33415f'
    c.textAlign = 'center'
    c.letterSpacing = '16px'
    c.font = '500 62px "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif'
    c.translate(0, 188)
    c.scale(1, -1)
    c.fillText('STILL', 520, 98)
    c.letterSpacing = '9px'
    c.font = '400 25px "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif'
    c.fillText('SPRING WATER', 516, 142)
  }).texture
}

