// The polished wood: chessmen, board and table. Textures come from scripts/room-assets/wood.py.
// Pieces are "turned" in the shader out of a block whose cross-section is a texture, so the rings run right
// through them and show as end grain on top; the board is laid from separate squares of veneer.

import { CanvasTexture, Color, LinearFilter, LinearMipmapLinearFilter, Matrix4, NoColorSpace, Vector2, Vector3, type IUniform, type Texture } from 'three'
import { BOARD, ROOM, SQUARE } from './layout'
import { patched } from './shading'
import type { Assets } from './assets'

const linear = (hex: number) => ({ value: new Color(hex) })

export const HASH = /* glsl */ `
float hash21(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`

/** The room as seen from a point near the table, not from the middle of the probe. */
export const ROOMY = /* glsl */ `
const vec3 ROOM_LOW = vec3(${(-ROOM.halfWidth).toFixed(3)}, 0.0, ${ROOM.back.toFixed(3)});
const vec3 ROOM_HIGH = vec3(${ROOM.halfWidth.toFixed(3)}, ${ROOM.height.toFixed(3)}, ${ROOM.glass.toFixed(3)});
const vec3 PROBE = vec3(0.0, ${(BOARD.top + 0.13).toFixed(3)}, 0.0);
vec3 towards(vec3 from, vec3 to) {
  vec3 t = max((ROOM_HIGH - from) / to, (ROOM_LOW - from) / to);
  return from + to * min(t.x, min(t.y, t.z)) - PROBE;
}
`

/** The board as a mirror image in a piece's lacquer: checks, border and table, blurred by distance. */
export const BOARD_BELOW = /* glsl */ `
uniform vec3 paleSquare; uniform vec3 darkSquare; uniform vec3 borderTone; uniform vec3 tableTone; uniform vec3 keyOnBoard;
vec3 boardFrom(vec2 at, float blur) {
  vec2 p = at / ${SQUARE.toFixed(3)};
  float w = max(blur / ${SQUARE.toFixed(3)}, 0.004);
  // A square wave softened over w.
  vec2 s = clamp((abs(fract(p * 0.5 + 0.25) - 0.5) - 0.25) * 2.0 / w, -1.0, 1.0) / (1.0 + max(w - 1.0, 0.0) * 4.0);
  vec3 c = mix(darkSquare, paleSquare, 0.5 - 0.5 * s.x * s.y);
  float edge = max(abs(at.x), abs(at.y));
  c = mix(c, borderTone, smoothstep(-0.5, 0.5, (edge - ${(BOARD.play / 2).toFixed(3)}) / max(blur, 0.0004)));
  return mix(c, tableTone, smoothstep(-0.5, 0.5, (edge - ${(BOARD.size / 2).toFixed(3)}) / max(blur, 0.0004)));
}
`

export const belowUniforms = () => ({
  paleSquare: linear(0xe0c79c),
  darkSquare: linear(0x5c4131),
  borderTone: linear(0x2c1f18),
  tableTone: linear(0x5a3525),
  keyOnBoard,
})

export function pieceMaterial(assets: Assets, neighbours: boolean) {
  return patched(
    { roughness: 0.44, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.2, specularIntensity: 0.7 },
    {
      key: `piece${neighbours ? '+' : ''}`,
      uniforms: {
        box: { value: assets.texture('end-box.webp') },
        ebony: { value: assets.texture('end-ebony.webp') },
        fibre: { value: assets.texture('fibre.webp') },
        ...belowUniforms(),
      },
      // `tone`: 0 white, 1 black, and a random number per piece. `near0..3`: x, z, radius (negative = black), top.
      vertexHead: /* glsl */ `
        attribute vec2 tone; attribute vec4 color;
        varying vec2 vTone; varying vec3 vShade; varying vec3 vAxis;
        ${neighbours ? 'attribute vec4 near0; attribute vec4 near1; attribute vec4 near2; attribute vec4 near3; flat varying vec4 vNear[4]; flat varying float vFoot;' : ''}`,
      vertex: /* glsl */ `
        vTone = tone; vShade = color.rgb; vAxis = objectNormal;
        ${neighbours ? 'vNear[0] = near0; vNear[1] = near1; vNear[2] = near2; vNear[3] = near3; vFoot = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).y;' : ''}`,
      head: /* glsl */ `
        varying vec2 vTone; varying vec3 vShade; varying vec3 vAxis;
        uniform sampler2D box; uniform sampler2D ebony; uniform sampler2D fibre;
        ${neighbours ? 'flat varying vec4 vNear[4]; flat varying float vFoot;' : ''}
        ${HASH} ${ROOMY} ${BOARD_BELOW}
        vec2 slope = vec2(0.0);
      `,
      color: /* glsl */ `
        float seed = vTone.y * 71.0;
        // Each piece comes from its own spot in its own plank, never quite in line with the lathe.
        float a = seed * 2.39;
        vec2 lean = vec2(sin(seed * 7.1), cos(seed * 5.3)) * 0.055;
        vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * vAt.xz + lean * vAt.y;
        q.x += 0.0011 * sin(vAt.y * 52.0 + seed) + 0.0004 * sin(vAt.y * 147.0 + seed * 3.0) + 0.00016 * sin(vAt.y * 420.0 + q.y * 300.0);
        q.y += 0.0014 * sin(vAt.y * 37.0 + seed * 1.7) + vAt.y * 0.11;
        vec2 uv = q / 0.04 + vec2(hash21(vec2(seed, 1.0)), hash21(vec2(seed, 2.0)));
        vec3 across = normalize(vAxis);
        float side = 1.0 - smoothstep(0.35, 0.95, abs(across.y));
        // Fibres run up the sides; they are seen from the end on top.
        vec2 face = abs(across.xz) / max(abs(across.x) + abs(across.z), 1e-3);
        face = smoothstep(0.25, 0.75, face);
        vec3 fx = texture2D(fibre, vec2(vAt.z, vAt.y) / 0.034 + seed).rgb;
        vec3 fz = texture2D(fibre, vec2(vAt.x, vAt.y) / 0.034 + seed * 1.7).rgb;
        vec3 f = mix(vec3(0.62, 0.5, 0.5), mix(fz, fx, face.x / max(face.x + face.y, 1e-3)), side);
        slope = (f.yz - 0.5) * 2.0;
        float black = step(0.5, vTone.x);
        vec3 pale = texture2D(box, uv).rgb;
        vec3 dark = texture2D(ebony, uv).rgb;
        pale *= 1.0 + (f.x - 0.62) * 0.55;
        dark *= 1.0 + (f.x - 0.62) * 1.1;
        // Planks differ a little: one warmer, one paler.
        float plank = hash21(vec2(seed, 9.0)) - 0.5;
        pale *= mix(vec3(1.0), vec3(1.05, 1.0, 0.9), plank * 1.2) * (1.0 + plank * 0.09);
        dark *= mix(vec3(1.0), vec3(1.16, 1.0, 0.9), plank) * (1.0 + plank * 0.22);
        vec3 wood = mix(pale, dark, black);
        // Finish gathers in the cuts and is rubbed thin on the edges.
        float cut = 1.0 - vShade.g;
        wood *= mix(vec3(1.0), mix(vec3(0.60, 0.44, 0.30), vec3(0.5), black), smoothstep(0.08, 0.75, cut));
        diffuseColor.rgb = wood;
        rough = (f.x - 0.62) * -0.35 + black * -0.06;
        coatRough = (hash21(vec2(seed, 4.0)) - 0.5) * 0.05 + cut * 0.12;
        open = vShade.r;
        // Felt.
        float felt = smoothstep(0.4, 0.6, vShade.b);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.03, 0.02), felt);
        rough += felt;
        ${
          neighbours
            ? `
        // Close to the board, and in the lee of other pieces, less light gets in.
        float up = vPlace.y - vFoot;
        vec3 facing = normalize(transformDirectionByInverseViewMatrix(normalize(vNormal), viewMatrix));
        float shut = 0.42 * exp(-up / 0.0045) * (1.0 - 0.6 * clamp(facing.y, 0.0, 1.0));
        for (int i = 0; i < 4; i++) {
          vec2 way = vNear[i].xy - vPlace.xz;
          float d = max(length(way), 1e-4);
          float r = abs(vNear[i].z);
          float tall = clamp((vNear[i].w - vPlace.y) / d * 0.9 + 0.12, 0.0, 1.0);
          shut += r / max(d, r) * tall * clamp(dot(facing.xz, way / d) * 0.6 + 0.35, 0.0, 1.0) * 0.42;
        }
        open *= 1.0 - min(shut, 0.75);`
            : ''
        }
      `,
      normal: /* glsl */ `
        // Pores and fibres just show under the lacquer.
        {
          vec3 upwards = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          vec3 sideways = normalize(cross(upwards, normal) + 1e-5);
          normal = normalize(normal + sideways * slope.x * 0.10 + upwards * slope.y * 0.05);
        }`,
      surround: neighbours
        ? /* glsl */ `
        env = textureLod(envMap, envMapRotation * towards(from, to), roughnessToMip(roughness)).rgb * envMapIntensity;
        float cone = roughness * roughness * 1.3 + 0.012;
        vec3 floorLight = textureLod(envMap, envMapRotation * vec3(0.0, 1.0, 0.0), ENVMAP_MAX_LOD).rgb * envMapIntensity + keyOnBoard;
        // Down: the board.
        if (to.y < 0.02) {
          float drop = max(from.y - ${BOARD.top.toFixed(3)}, 0.0);
          float t = min(drop / max(-to.y, 0.004), 1.4);
          vec3 board = boardFrom(from.xz + to.xz * t, t * cone / max(-to.y, 0.08)) * floorLight;
          // In front of the foot the board lies in the piece's own shade.
          board *= mix(0.4, 0.9, smoothstep(0.0, 0.02, t));
          env = mix(env, board, smoothstep(0.02, -0.03 - cone * 0.4, to.y));
        }
        // Around: the nearest other pieces.
        float flatWay = max(length(to.xz), 1e-3);
        vec2 dir = to.xz / flatWay;
        for (int i = 0; i < 4; i++) {
          vec2 way = vNear[i].xy - from.xz;
          float along = dot(way, dir);
          float r = abs(vNear[i].z);
          float blur = along * cone + 0.0008;
          float off = abs(way.x * dir.y - way.y * dir.x);
          float y = from.y + to.y / flatWay * along;
          // A foot, a waist and a head are enough at this size.
          float k = clamp((y - vFoot) / max(vNear[i].w - vFoot, 1e-3), 0.0, 1.0);
          float girth = r * mix(1.0, 0.42, smoothstep(0.02, 0.32, k)) + r * 0.2 * smoothstep(0.55, 0.8, k);
          float cover = smoothstep(girth + blur, girth - blur, off) * smoothstep(vNear[i].w + blur, vNear[i].w - blur - 0.004, y) * step(r * 0.5, along);
          vec3 tone = vNear[i].z < 0.0 ? vec3(0.02, 0.015, 0.012) : vec3(0.60, 0.44, 0.26);
          float round = sqrt(clamp(1.0 - pow(off / max(girth, 1e-4), 2.0), 0.0, 1.0));
          env = mix(env, tone * floorLight * (0.35 + 0.5 * round), cover * 0.92);
        }
        return env;`
        : undefined,
    },
  )
}

/** Light of the lamps on a level surface, on top of what the room gives. Set by lights.ts. */
export const keyOnBoard: IUniform<Vector3> = { value: new Vector3() }

/** What the reflection pass hands to the board. */
export const mirror = {
  mirrorColor: { value: null } as IUniform<Texture | null>,
  mirrorReach: { value: null } as IUniform<Texture | null>,
  mirrorView: { value: new Matrix4() },
  mirrorSize: { value: new Vector2(1, 1) },
  mirrorOn: { value: 0 },
}

const GRAIN = /* glsl */ `
uniform sampler2D fibre;
vec2 slope = vec2(0.0);
/** A piece of veneer: colour from a big sheet, then fine fibres that only show up close. at: x across, y along, in metres. */
vec3 veneer(sampler2D sheet, float size, vec2 at, vec2 shift, mat2 turn, vec2 dx, vec2 dy, float strength, out float tone) {
  vec2 uv = at / size + shift;
  vec3 c = textureGrad(sheet, uv, dx / size, dy / size).rgb;
  vec3 f = textureGrad(fibre, at / 0.037 + shift * 7.0, dx / 0.037, dy / 0.037).rgb;
  tone = f.x - 0.62;
  slope = turn * ((f.yz - 0.5) * 2.0);
  return c * (1.0 + tone * strength);
}
`

/** 64 squares of maple and walnut let into a dark border, all under one satin finish. */
export function boardMaterial(assets: Assets) {
  const letters = lettering()
  const material = patched(
    { roughness: 0.42, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.2, specularIntensity: 0.5 },
    {
      key: 'board',
      uniforms: {
        ...mirror,
        maple: { value: assets.texture('maple.webp') },
        walnut: { value: assets.texture('walnut.webp') },
        fibre: { value: assets.texture('fibre.webp') },
        letters: { value: letters },
      },
      vertexHead: 'varying vec3 vUpward;',
      vertex: 'vUpward = objectNormal;',
      head: /* glsl */ `
        varying vec3 vUpward;
        uniform sampler2D maple; uniform sampler2D walnut; uniform sampler2D letters;
        uniform sampler2D mirrorColor; uniform sampler2D mirrorReach; uniform mat4 mirrorView; uniform vec2 mirrorSize; uniform float mirrorOn;
        ${HASH} ${ROOMY} ${GRAIN}
        const float SQ = ${SQUARE.toFixed(4)};
        const float PLAY = ${(BOARD.play / 2).toFixed(4)};
        vec3 tilt = vec3(0.0);
        float line(float d, float half_, float w) { return smoothstep(half_ + w, half_ - w, abs(d)) * min(1.0, half_ / w + 0.35); }
      `,
      color: /* glsl */ `
        vec2 b = vAt.xz;
        vec2 dx = dFdx(b), dy = dFdy(b);
        float w = max(length(vec2(length(dx), length(dy))) * 0.6, 0.00002);
        // The same, across and along the board on their own: seen low, one is far wider than the other.
        vec2 w2 = max(vec2(length(vec2(dx.x, dy.x)), length(vec2(dx.y, dy.y))) * 0.6, 0.00002);
        float edge = max(abs(b.x), abs(b.y));
        float tone = 0.0;
        vec3 wood;
        if (edge < PLAY) {
          vec2 cell = floor(b / SQ + 4.0);
          vec2 p = b - (cell - 3.5) * SQ;
          float n1 = hash21(cell + 3.7), n2 = hash21(cell + 17.1), n3 = hash21(cell + 41.9);
          bool light = mod(cell.x + cell.y, 2.0) > 0.5;
          // Turn some squares end for end, and cut each from its own part of the sheet.
          vec2 flip = vec2(n1 > 0.5 ? 1.0 : -1.0, n2 > 0.5 ? 1.0 : -1.0);
          float skew = (n3 - 0.5) * 0.05;
          mat2 turn = mat2(cos(skew), sin(skew), -sin(skew), cos(skew));
          // The grain runs from player to player.
          vec2 at = turn * vec2(p.y * flip.x, p.x * flip.y);
          vec2 gx = turn * vec2(dx.y * flip.x, dx.x * flip.y), gy = turn * vec2(dy.y * flip.x, dy.x * flip.y);
          vec2 shift = vec2(n1 * 5.0 + cell.x * 0.1667, n2 * 7.0 + cell.y * 0.31);
          wood = light ? veneer(maple, 0.3, at, shift, mat2(1.0), gx, gy, 0.42, tone) : veneer(walnut, 0.3, at, shift, mat2(1.0), gx, gy, 0.8, tone);
          slope = vec2(slope.y * flip.y, slope.x * flip.x);
          wood *= 0.95 + 0.13 * n3;
          wood *= mix(vec3(1.0), vec3(1.05, 1.0, 0.92), n2 - 0.4);
          // Hairline joints. The finish dips into them, and no two squares sit dead level.
          vec2 to = SQ * 0.5 - abs(p);
          vec2 seams = smoothstep(0.00006 + w2, vec2(0.0), to) * min(vec2(1.0), 0.00016 / w2 + 0.12);
          vec2 ease = smoothstep(w2 * 0.9, vec2(0.0), to);
          // The change from one wood to the other is smoothed over a pixel.
          vec3 other = light ? textureLod(walnut, vec2(0.5), 11.0).rgb : textureLod(maple, vec2(0.5), 11.0).rgb;
          wood = mix(wood, other, 0.5 * max(ease.x * step(abs(b.x) + w2.x, PLAY), ease.y * step(abs(b.y) + w2.y, PLAY)));
          wood *= 1.0 - 0.62 * max(seams.x, seams.y);
          tilt.xz = (vec2(n2, n3) - 0.5) * 0.0045;
          vec2 lip = exp(-to / 0.00022) * sign(p) * 0.05;
          tilt.xz += lip * smoothstep(0.0006, 0.00005, w);
        } else {
          // The border: four lengths mitred at the corners, grain along each.
          bool ends = abs(b.x) > abs(b.y);
          vec2 at = ends ? vec2(b.x, b.y) : vec2(b.y, b.x);
          vec2 gx = ends ? dx : dx.yx, gy = ends ? dy : dy.yx;
          at.x += vAt.y;
          gx.x += dFdx(vAt.y); gy.x += dFdy(vAt.y);
          vec2 shift = ends ? vec2(b.x > 0.0 ? 0.37 : 0.61, 0.2) : vec2(b.y > 0.0 ? 0.83 : 0.13, 0.55);
          wood = veneer(walnut, 0.42, at, shift, mat2(1.0), gx, gy, 0.9, tone);
          slope = ends ? slope : slope.yx;
          float grey = dot(wood, vec3(0.3, 0.6, 0.1));
          wood = mix(vec3(grey), wood, 0.85) * vec3(0.30, 0.235, 0.21) + 0.002;
          float mitre = abs(abs(b.x) - abs(b.y)) * 0.7071;
          wood *= 1.0 - 0.6 * smoothstep(0.00005 + w, 0.0, mitre) * min(1.0, 0.0002 / w + 0.1);
          // One line of maple between two hairlines of black.
          float ring = edge - PLAY - 0.0024;
          float wr = ends ? w2.x : w2.y;
          float pale = line(ring, 0.0011, wr);
          float ink = line(ring, 0.0016, wr) - pale;
          vec3 strip = textureGrad(maple, at / 0.3, gx / 0.3, gy / 0.3).rgb;
          wood = mix(wood, vec3(0.006), clamp(ink, 0.0, 1.0));
          wood = mix(wood, strip * 0.94, pale);
          if (vUpward.y > 0.9) {
            // Letters and numbers, let in with the same maple.
            vec2 away = vec2(ends ? b.y : b.x, edge - PLAY - 0.0215);
            float k = floor(away.x / SQ + 4.0);
            if (k >= 0.0 && k < 8.0) {
              vec2 q = vec2(away.x - (k - 3.5) * SQ, away.y) / 0.0165;
              float s = ends ? sign(b.x) : sign(b.y);
              // Each side reads from its own edge of the board.
              q = ends ? vec2(-q.x * s, q.y) : vec2(q.x * s, q.y);
              if (max(abs(q.x), abs(q.y)) < 0.5) {
                vec2 uv = (vec2(k, ends ? 0.0 : 1.0) + q + 0.5) / vec2(8.0, 2.0);
                vec2 step_ = vec2(w / 0.0165 / 8.0, 0.0);
                float ink2 = textureGrad(letters, uv, step_, vec2(0.0, w / 0.0165 / 2.0)).r;
                float soft = max(w / 0.0165 * 3.4, 0.03);
                wood = mix(wood, strip * 0.92, smoothstep(0.5 - soft, 0.5 + soft, ink2));
              }
            }
          }
        }
        diffuseColor.rgb = wood;
        rough = tone * -0.4;
        coatRough = tone * -0.10;
        open = vUpward.y > 0.5 ? openSky(b) : 0.8;
        // A trace of the settled dust and hand polish that breaks up a big sheen.
        coatRough += (textureGrad(fibre, b.yx / 0.61, dx.yx / 0.61, dy.yx / 0.61).r - 0.62) * 0.06;
      `,
      normal: /* glsl */ `
        {
          vec3 lift = vec3(tilt.x, 0.0, tilt.z);
          tilt = (viewMatrix * vec4(lift, 0.0)).xyz;
          normal = normalize(normal + tilt + (viewMatrix * vec4(slope.x * 0.07, 0.0, slope.y * 0.07, 0.0)).xyz);
        }`,
      coat: 'clearcoatNormal = normalize(clearcoatNormal + tilt);',
      surround: /* glsl */ `
        env = textureLod(envMap, envMapRotation * towards(from, to), roughnessToMip(roughness)).rgb * envMapIntensity;
        if (mirrorOn < 0.5 || vUpward.y < 0.9) return env;
        // Where the mirror image of this point is, and how far beyond it the reflected thing stands.
        vec4 here = mirrorView * vec4(from, 1.0);
        vec2 uv = here.xy / here.w;
        vec2 reach = textureLod(mirrorReach, uv, 2.2).rg;
        vec2 wide = textureLod(mirrorReach, uv, 4.5).rg;
        reach = mix(reach, wide, step(reach.g, 0.02));
        float far = reach.r / max(reach.g, 0.01);
        vec4 there = mirrorView * vec4(from + to * far, 1.0);
        vec2 at = there.xy / there.w;
        float spread = far * roughness * roughness * 1.15 / (length(cameraPosition - from) + far) * mirrorSize.y;
        vec4 seen = textureLod(mirrorColor, at, clamp(log2(max(spread, 1.0)) + 0.4, 0.4, 6.0));
        float inside = smoothstep(0.0, 0.03, at.x) * smoothstep(1.0, 0.97, at.x) * smoothstep(0.0, 0.03, at.y) * smoothstep(1.0, 0.97, at.y);
        return env * (1.0 - seen.a * inside) + seen.rgb * inside;`,
    },
  )
  material.addEventListener('dispose', () => letters.dispose())
  return material
}

/** The sixteen letters and numbers in one picture, as soft-edged shapes. */
function lettering() {
  const canvas = document.createElement('canvas')
  const cell = 160
  canvas.width = cell * 8
  canvas.height = cell * 2
  const c = canvas.getContext('2d')!
  c.fillStyle = '#000'
  c.fillRect(0, 0, canvas.width, canvas.height)
  c.fillStyle = '#fff'
  c.textAlign = 'center'
  c.textBaseline = 'alphabetic'
  c.font = `600 ${cell * 0.68}px "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif`
  'abcdefgh'.split('').forEach((l, i) => c.fillText(l, (i + 0.5) * cell, cell * 0.68))
  for (let i = 0; i < 8; i++) c.fillText(String(i + 1), (i + 0.5) * cell, cell * 1.74)
  const texture = new CanvasTexture(canvas)
  texture.flipY = false
  texture.colorSpace = NoColorSpace
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.anisotropy = 8
  return texture
}
