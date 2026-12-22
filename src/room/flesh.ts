// Materials for the people: skin that light sinks into, wet eyes, hair made of strands, and woven cloth.

import { Color, DoubleSide, Matrix3, Vector2, Vector3, type Material } from 'three'
import type { Assets, FileName, Measures } from './assets'
import type { Look } from './people'
import { patched } from './shading'

const color = (hex: number) => ({ value: new Color(hex) })

/** What changes from frame to frame in a face. */
export type FaceState = {
  /** Middles of the eyeballs in the pose the body was built in, and their radius. */
  eyeAt: { value: Vector3[] }
  eyeSize: { value: number }
  /** Where the eyes look, in the head's own axes. */
  eyeTo: { value: Vector3[] }
  /** From the figure's axes into the head's. */
  headBack: { value: Matrix3 }
  /** How far the lids are closed. */
  shut: { value: number }
  /** 1 leaves out everything above the collar. */
  headless: { value: number }
  collarAt: { value: number }
}

export type PersonMaterials = { skin: Material; eyes: Material; hair: Material; cloth: Material; face: FaceState }

/** Keeps the lids on the eyeball while they slide over it, bulge of the cornea included. */
const LIDS = /* glsl */ `
uniform vec3 eyeAt[2]; uniform vec3 eyeTo[2]; uniform float eyeSize;
vec3 offTheEye(vec3 p) {
  for (int i = 0; i < 2; i++) {
    vec3 d = p - eyeAt[i];
    float l = length(d);
    if (d.z < 0.0 || l > eyeSize + 0.0025 || l < eyeSize - 0.0026) continue;
    d /= l;
    float x = max(1.0 - (1.0 - dot(d, eyeTo[i])) / 0.146, 0.0);
    p = eyeAt[i] + d * max(l, eyeSize + 0.00035 + 0.0011 * pow(x, 0.8));
  }
  return p;
}`

export function personMaterials(assets: Assets, look: Look, measures: Measures): PersonMaterials {
  const at = (name: string) => new Vector3(...measures.bones.find((b) => b.name === name)!.at)
  const face: FaceState = {
    eyeAt: { value: [at('eyeL'), at('eyeR')] },
    eyeSize: { value: measures.eye },
    eyeTo: { value: [new Vector3(0, 0, 1), new Vector3(0, 0, 1)] },
    headBack: { value: new Matrix3() },
    shut: { value: 0 },
    headless: { value: 0 },
    collarAt: { value: at('neck').y - 0.03 },
  }
  const picture = (what: string) => assets.texture(`${look.name}-${what}.webp` as FileName)

  const skin = patched(
    { map: picture('skin'), normalMap: picture('relief'), color: 0xfbfdff, normalScale: new Vector2(0.9, -0.9), roughnessMap: picture('gloss'), roughness: 1, metalness: 0, specularIntensity: 0.9 },
    {
      key: 'skin',
      uniforms: face as never,
      vertexHead: `attribute vec4 shade; varying vec4 vShade; ${LIDS}`,
      early: 'if (shade.g > 0.5) transformed = offTheEye(transformed);',
      vertex: 'vShade = shade;',
      head: 'varying vec4 vShade; uniform float headless; uniform float collarAt; float thinness = 0.0;',
      color: /* glsl */ `
        if (headless > 0.5 && vAt.y > collarAt && abs(vAt.x) < 0.13) discard;
        // Hands move about too much to carry the shade of one pose with them.
        open = max(vShade.r, 0.8 * (1.0 - vShade.g));
        thinness = texture2D(roughnessMap, vRoughnessMapUv).b;
        // Creases take a redder shade than flat skin does.
        diffuseColor.rgb *= mix(vec3(0.66, 0.59, 0.56), vec3(1.0), smoothstep(0.0, 0.75, open)) * mix(0.16, 1.0, smoothstep(0.02, 0.26, open));
      `,
      direct: /* glsl */ `
        {
          // Light that has gone in comes out a little further on, red furthest.
          float l = dot(geometryNormal, directLight.direction);
          vec3 w = vec3(0.20, 0.13, 0.105) * (0.7 + 0.8 * thinness);
          soft = directLight.color * pow(saturate((vec3(l) + w) / (1.0 + w)), vec3(1.15));
          soft += directLight.color * vec3(0.40, 0.12, 0.06) * thinness * saturate(-l) * 0.4;
        }`,
      finish: /* glsl */ `
        // The wood around tints every shadow orange; eyes that live in the room would not see it so strongly on a face.
        {
          vec3 lit = reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(0.001));
          outgoingLight += (vec3(dot(lit, vec3(0.2126, 0.7152, 0.0722))) * vec3(1.05, 1.0, 0.96) - lit) * diffuseColor.rgb * 0.5;
        }
        // The bounce from the room, warmed where flesh is thin.
        outgoingLight += diffuseColor.rgb * vec3(0.011, 0.005, 0.004) * thinness * open * length(reflectedLight.indirectDiffuse) * 6.0;
      `,
    },
  )

  const eyes = patched(
    { roughness: 0.06, metalness: 0, specularIntensity: 1, ior: 1.38 },
    {
      key: 'eyes',
      uniforms: { ...(face as object), iris: color(look.iris) } as never,
      vertexHead: 'varying vec2 vDisc; varying vec3 vInto; varying vec3 vSpot; uniform mat3 headBack;',
      vertex: /* glsl */ `
        vDisc = uv * 2.0 - 1.0;
        #ifdef USE_SKINNING
          vInto = transpose(mat3(skinMatrix)) * (transpose(mat3(modelMatrix)) * (cameraPosition - vPlace));
          vSpot = headBack * (mat3(skinMatrix) * normal);
        #endif`,
      head: /* glsl */ `
        varying vec2 vDisc; varying vec3 vInto; varying vec3 vSpot; uniform vec3 iris; uniform float shut;
        float speckle(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float grain(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(speckle(i), speckle(i + vec2(1, 0)), f.x), mix(speckle(i + vec2(0, 1)), speckle(i + vec2(1, 1)), f.x), f.y); }
        // The same, but it meets itself after a full turn.
        float around(float turn, float count, float y) { float x = turn * count, i = floor(x), f = x - i, j = floor(y), g = y - j;
          vec2 a = vec2(i, mod(i + 1.0, count));
          return mix(mix(speckle(vec2(a.x, j)), speckle(vec2(a.y, j)), f), mix(speckle(vec2(a.x, j + 1.0)), speckle(vec2(a.y, j + 1.0)), f), g); }`,
      color: /* glsl */ `
        vec3 into = normalize(vInto);
        float r = length(vDisc);
        // The coloured part lies deeper than the clear front: shift it as the eye sees it through the bulge.
        vec2 seen = vDisc - into.xy / max(into.z, 0.45) * 0.085 * (1.0 - smoothstep(0.2, 0.5, r));
        float d = length(seen);
        float angle = atan(seen.y, seen.x);
        float ring = 1.0 - smoothstep(0.43, 0.475, d);
        float turn = angle / 6.2832 + 0.5;
        float fibres = around(turn, 64.0, d * 2.0) * 0.6 + around(turn, 170.0, d * 5.0) * 0.4;
        vec3 coloured = iris * (0.55 + 1.5 * fibres) * mix(1.7, 0.8, smoothstep(0.16, 0.34, d));
        coloured *= 1.0 - 0.75 * smoothstep(0.36, 0.46, d);
        // Light through the clear front gathers on the side away from the lamp.
        coloured *= 1.0 + 1.2 * saturate(-seen.y * 2.6);
        coloured *= smoothstep(0.15, 0.185, d);
        float corner = smoothstep(0.45, 0.95, abs(vDisc.x));
        vec3 white = mix(vec3(0.70, 0.66, 0.62), vec3(0.62, 0.36, 0.30), corner * 0.75);
        white *= 1.0 - 0.10 * smoothstep(0.55, 0.8, grain(vDisc * vec2(9.0, 26.0) + 3.0)) * vec3(0.2, 1.0, 1.0);
        diffuseColor.rgb = mix(white, coloured, ring);
        // Lids and lashes shade the ball under them.
        float top = mix(0.36, -0.12, shut);
        float shadeUp = 1.0 - smoothstep(top - 0.34, top + 0.10, vSpot.y);
        float shadeDown = smoothstep(-0.52, -0.22, vSpot.y);
        open = mix(0.16, 1.0, shadeUp * shadeDown) * (1.0 - 0.45 * smoothstep(0.35, 0.75, abs(vSpot.x)));
        diffuseColor.rgb *= mix(0.45, 1.0, open);
      `,
      // The probe hangs right over the board, which would fill the whole eye: keep to the lamps and walls.
      finish: /* glsl */ `
        {
          // A lamp above and beside the viewer, as a photographer would put one, keeps the eyes alive.
          vec3 v = normalize(vViewPosition);
          vec3 lamp = normalize(v + (viewMatrix * vec4(0.0, 0.62, 0.0, 0.0)).xyz + vec3(-0.28, 0.0, 0.0));
          float glint = smoothstep(0.9885, 0.9935, dot(normal, normalize(v + lamp)));
          outgoingLight += vec3(0.62, 0.64, 0.68) * glint * smoothstep(0.25, 0.7, open);
        }`,
      surround: 'return env * mix(0.12, 1.25, smoothstep(-0.35, 0.25, to.y));',
    },
  )

  const hair = patched(
    { map: assets.texture('strands.webp'), roughness: 0.55, metalness: 0, side: DoubleSide, alphaTest: 0.02, specularIntensity: 0.08 },
    {
      key: 'hair',
      uniforms: { ...(face as object), tint: color(look.hair), gloss: { value: look.gloss } } as never,
      vertexHead: `attribute vec4 shade; attribute vec4 strand; varying vec4 vShade; varying vec3 vStrand; ${LIDS}`,
      early: 'if (shade.b > 0.5) transformed = offTheEye(transformed);',
      vertex: /* glsl */ `
        vShade = shade;
        vStrand = strand.xyz;
        #ifdef USE_SKINNING
          vStrand = mat3(skinMatrix) * vStrand;
        #endif
        vStrand = normalMatrix * vStrand;`,
      head: 'varying vec4 vShade; varying vec3 vStrand; uniform vec3 tint; uniform float gloss; float lock = 0.5; float shadeOfHair = 1.0;',
      color: /* glsl */ `
        lock = diffuseColor.r;
        open = mix(mix(0.25, 1.0, vShade.r), 1.0, vShade.b * 0.6);
        shadeOfHair = open;
        diffuseColor.rgb = tint * (0.35 + 1.0 * lock) * (0.65 + 0.7 * vShade.g) * mix(0.35, 1.0, open);
      `,
      // How much of a pixel the strands cover, spread over its samples.
      cover: 'diffuseColor.a = smoothstep(0.04, 0.72, diffuseColor.a); if (diffuseColor.a < 0.08) discard;',
      normal: 'normal = normalize(vNormal);',
      direct: /* glsl */ `
        {
          // Strands are little cylinders: they shine in bands across their length.
          vec3 t = normalize(vStrand);
          float shift = (lock - 0.5) * 0.35;
          vec3 h = halfDir;
          float a = dot(normalize(t + geometryNormal * (shift - 0.06)), h);
          float b = dot(normalize(t + geometryNormal * (shift + 0.16)), h);
          float facing = smoothstep(-0.25, 0.45, dot(geometryNormal, directLight.direction));
          float first = pow(sqrt(max(1.0 - a * a, 0.0)), 130.0);
          float second = pow(sqrt(max(1.0 - b * b, 0.0)), 28.0);
          reflectedLight.directSpecular += directLight.color * facing * shadeOfHair * gloss * (0.045 * first + second * (material.diffuseColor * 0.55 + 0.006));
          float wrap = saturate((dot(geometryNormal, directLight.direction) + 0.3) / 1.3);
          soft = directLight.color * wrap * sqrt(max(1.0 - pow(dot(t, directLight.direction), 2.0), 0.0));
        }`,
    },
  )
  hair.alphaToCoverage = true

  const cloth = patched(
    { roughness: 0.86, metalness: 0, side: DoubleSide, specularIntensity: 0.5, sheen: 1, sheenRoughness: 0.6, sheenColor: 0x15161a },
    {
      key: 'cloth',
      uniforms: { jacket: color(look.jacket), trousers: color(look.trousers), shirt: color(look.shirt), buttons: color(look.buttons) },
      vertexHead: 'attribute vec4 shade; varying vec4 vShade; varying vec2 vKind; varying vec3 vFacing;',
      vertex: 'vShade = shade; vKind = uv; vFacing = normal;',
      head: /* glsl */ `
        varying vec4 vShade; varying vec2 vKind; varying vec3 vFacing;
        uniform vec3 jacket; uniform vec3 trousers; uniform vec3 shirt; uniform vec3 buttons;
        float height = 0.0; float kind = 0.0;
        float speck(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float still(vec2 p) { vec2 w = fwidth(p); return 1.0 - smoothstep(0.28, 0.75, max(w.x, w.y)); }`,
      color: /* glsl */ `
        kind = floor(vKind.x * 8.0);
        // Threads run along whichever side of the body this piece of cloth lies on.
        vec3 face = abs(vFacing);
        vec2 at = face.x > face.z ? (face.x > face.y ? vAt.zy : vAt.xz) : (face.z > face.y ? vAt.xy : vAt.xz);
        open = vShade.r;
        float line = vKind.y * 2.0 - 1.0;
        if (kind < 0.5) {
          vec2 p = at * 2600.0;
          float near = still(p);
          // Twill: threads pass over two and under two, a step further on in every row.
          float rib = 0.5 + 0.5 * sin((p.x + p.y) * 1.5708);
          float across = 0.5 + 0.5 * sin(p.y * 3.1416);
          height = near * rib * (0.65 + 0.35 * across);
          float mix1 = speck(vec2(floor((p.x + p.y) * 0.25), floor(p.y * 0.25)));
          vec3 wool = mix(jacket, trousers, step(0.5, vShade.b));
          diffuseColor.rgb = wool * (1.0 + near * ((rib - 0.5) * 0.7 + (mix1 - 0.5) * 0.5));
          diffuseColor.rgb *= 1.0 + 0.10 * (speck(floor(at * 330.0)) - 0.5) * still(at * 330.0);
          float groove = exp(-pow((1.0 - line) * 12.0 / 0.75, 2.0));
          diffuseColor.rgb *= 1.0 - 0.45 * groove;
        } else if (kind < 1.5) {
          vec2 p = at * 2600.0;
          height = still(p) * 0.35 * (0.5 + 0.5 * sin(p.x * 3.1416) * sin(p.y * 3.1416));
          diffuseColor.rgb = shirt;
          rough = -0.08;
        } else if (kind < 2.5) {
          diffuseColor.rgb = mix(buttons, vec3(0.75, 0.73, 0.68), vShade.g);
          rough = -0.5;
        } else {
          diffuseColor.rgb = vec3(0.012, 0.010, 0.009);
          rough = -0.56;
        }
        if (!gl_FrontFacing) { diffuseColor.rgb *= 0.35; open *= 0.4; }
        diffuseColor.rgb *= mix(0.55, 1.0, open);
      `,
      normal: /* glsl */ `
        {
          // The weave as relief, from how its height changes across the picture.
          vec3 px = dFdx(-vViewPosition); vec3 py = dFdy(-vViewPosition);
          vec2 d = vec2(dFdx(height), dFdy(height)) * 0.00009;
          vec3 r1 = cross(py, normal); vec3 r2 = cross(normal, px);
          float det = dot(px, r1);
          vec3 slope = sign(det) * (d.x * r1 + d.y * r2);
          normal = normalize(abs(det) * normal - slope);
        }`,
    },
  )
  return { skin, eyes, hair, cloth, face }
}
