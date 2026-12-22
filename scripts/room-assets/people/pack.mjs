// Thins the raw people from build.py into three levels each and writes compressed .glb files.
// TOOLS=dir node pack.mjs RAW_DIR WORK_DIR     (then ../pack.mjs WORK_DIR copies them into the app)

import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [raw, work] = process.argv.slice(2).map((p) => resolve(p))
const need = createRequire(join(process.env.TOOLS ?? process.cwd(), 'package.json'))
const load = (name) => import(pathToFileURL(need.resolve(name)))
const { Document, NodeIO } = await load('@gltf-transform/core')
const { EXTMeshoptCompression, KHRMeshQuantization } = await load('@gltf-transform/extensions')
const { MeshoptEncoder, MeshoptSimplifier } = await load('meshoptimizer')
await MeshoptEncoder.ready
await MeshoptSimplifier.ready
MeshoptSimplifier.useExperimentalFeatures = true
mkdirSync(work, { recursive: true })

// Triangles per level: close up, across the room, and for shadows and reflections.
const LEVELS = {
  player: { skin: [24000, 9000, 2600], eyes: [1680, 1680, 400], cloth: [26000, 10000, 3000] },
  arbiter: { skin: [10000, 4000], eyes: [900, 400], cloth: [12000, 4500] },
}
const TYPES = { float32: Float32Array, uint32: Uint32Array }

function simplify(mesh, count, extra, from, lockButtons) {
  const { position, normal } = mesh.attributes
  const n = position.length / 3
  const parts = [[normal, 3, 0.35], ...extra]
  const width = parts.reduce((a, p) => a + p[1], 0)
  const data = new Float32Array(n * width)
  const weights = []
  let at = 0
  for (const [values, size, weight] of parts) {
    for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) data[i * width + at + k] = values[i * size + k]
    for (let k = 0; k < size; k++) weights.push(weight)
    at += size
  }
  // Buttons are small and round: leave them alone close up.
  const held = new Uint8Array(n)
  if (lockButtons) for (let i = 0; i < n; i++) held[i] = Math.floor(mesh.attributes.uv[i * 2] * 8) === 2 ? 1 : 0
  const [out, error] = MeshoptSimplifier.simplifyWithAttributes(from, position, 3, data, width, weights, lockButtons ? held : null, count * 3, 1, [])
  return [out, error]
}

function build(doc, buffer, scene, name, mesh, counts) {
  const extra = []
  for (const k of ['blink', 'smile', 'foldL', 'foldR']) if (mesh.morphs[k]) extra.push([mesh.morphs[k].position, 3, k === 'blink' ? 60 : 15])
  if (name === 'cloth') extra.push([mesh.attributes.uv, 2, 0.4])
  if (name === 'skin') extra.push([mesh.attributes.weights, 4, 0.12])
  const levels = []
  let from = mesh.faces
  counts.forEach((count, i) => {
    if (count && from.length > count * 3) from = simplify(mesh, count, extra, from, name === 'cloth' && i === 0)[0]
    levels.push(from)
  })
  // Keep only the points the finest level uses, in the order the graphics card meets them.
  const total = mesh.attributes.position.length / 3
  const [remap, unique] = MeshoptEncoder.reorderMesh(new Uint32Array(levels[0]), true, true)
  levels[0] = levels[0].map((i) => remap[i])
  for (let i = 1; i < levels.length; i++) levels[i] = levels[i].map((k) => remap[k])
  const pick = (a, size) => {
    const out = new Float32Array(unique * size)
    for (let i = 0; i < total; i++) if (remap[i] !== 0xffffffff) for (let k = 0; k < size; k++) out[remap[i] * size + k] = a[i * size + k]
    return out
  }
  const store = (values, size, type, Store, scale) => {
    const data = new Store(values.length)
    for (let i = 0; i < values.length; i++) data[i] = Math.round(Math.max(scale === 1 ? 0 : -1e9, values[i]) * scale)
    return doc.createAccessor().setType(type).setArray(data).setNormalized(scale !== 1).setBuffer(buffer)
  }
  const a = mesh.attributes
  // The four weights must still add up to one after rounding.
  const weights = pick(a.weights, 4)
  const w8 = new Uint8Array(weights.length)
  for (let i = 0; i < weights.length; i += 4) {
    let left = 255
    for (let k = 1; k < 4; k++) left -= w8[i + k] = Math.round(weights[i + k] * 255)
    w8[i] = left
  }
  const attributes = {
    POSITION: store(pick(a.position, 3), 3, 'VEC3', Int16Array, 32767),
    NORMAL: store(pick(a.normal, 3), 3, 'VEC3', Int16Array, 32767),
    TEXCOORD_0: store(pick(a.uv, 2), 2, 'VEC2', Uint16Array, 65535),
    JOINTS_0: store(pick(a.joints, 4), 4, 'VEC4', Uint8Array, 1),
    WEIGHTS_0: doc.createAccessor().setType('VEC4').setArray(w8).setNormalized(true).setBuffer(buffer),
  }
  if (a.color) attributes.COLOR_0 = store(pick(a.color, 4), 4, 'VEC4', Uint8Array, 255)
  if (a.tangent) {
    const t = pick(a.tangent, 3)
    const t4 = new Float32Array((t.length / 3) * 4)
    for (let i = 0; i < t.length / 3; i++) t4.set([t[i * 3], t[i * 3 + 1], t[i * 3 + 2], 1], i * 4)
    attributes.TANGENT = store(t4, 4, 'VEC4', Int8Array, 127)
  }
  const morphs = Object.entries(mesh.morphs).map(([k, m]) => [k, store(pick(m.position, 3), 3, 'VEC3', Int16Array, 32767), name.startsWith('hair') ? null : store(pick(m.normal, 3).map((x) => x / 2), 3, 'VEC3', Int8Array, 127)])
  levels.forEach((index, level) => {
    const primitive = doc.createPrimitive().setIndices(doc.createAccessor().setType('SCALAR').setArray(unique < 65536 ? new Uint16Array(index) : index).setBuffer(buffer))
    for (const [k, v] of Object.entries(attributes)) primitive.setAttribute(k, v)
    for (const [k, p, n] of morphs) {
      const t = doc.createPrimitiveTarget(k).setAttribute('POSITION', p)
      if (n) t.setAttribute('NORMAL', n)
      primitive.addTarget(t)
    }
    const m = doc.createMesh(`${name}${level}`).addPrimitive(primitive).setExtras({ targetNames: morphs.map((x) => x[0]) })
    scene.addChild(doc.createNode(`${name}${level}`).setMesh(m))
  })
  return `${name} ${levels.map((l) => l.length / 3).join('/')} tris, ${unique} points`
}

const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
for (const who of ['ding', 'gukesh', 'arbiter1', 'arbiter2']) {
  if (!existsSync(join(raw, `${who}.json`))) continue
  const { figure, meshes } = JSON.parse(readFileSync(join(raw, `${who}.json`), 'utf8'))
  const bin = readFileSync(join(raw, `${who}.bin`))
  const read = (ref) => new TYPES[ref.type](bin.buffer.slice(bin.byteOffset + ref.at, bin.byteOffset + ref.at + ref.shape.reduce((a, b) => a * b, 4)))
  const doc = new Document()
  const buffer = doc.createBuffer()
  const scene = doc.createScene('person').setExtras({ figure })
  const levels = LEVELS[who.startsWith('arbiter') ? 'arbiter' : 'player']
  const said = []
  for (const [name, m] of Object.entries(meshes)) {
    const mesh = {
      faces: read(m.faces),
      attributes: Object.fromEntries(Object.entries(m.attributes).map(([k, v]) => [k, read(v)])),
      morphs: Object.fromEntries(Object.entries(m.morphs).map(([k, v]) => [k, { position: read(v.position), normal: read(v.normal) }])),
    }
    said.push(build(doc, buffer, scene, name, mesh, levels[name] ?? [0]))
  }
  doc.createExtension(KHRMeshQuantization).setRequired(true)
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  await io.write(join(work, `${who}.glb`), doc)
  for (const k of ['skin', 'relief', 'gloss']) if (existsSync(join(raw, `${who}-${k}.webp`))) copyFileSync(join(raw, `${who}-${k}.webp`), join(work, `${who}-${k}.webp`))
  console.log(who, `${Math.round(statSync(join(work, `${who}.glb`)).size / 1024)} kB:`, said.join('; '))
}
