// Compresses the .glb files, copies the textures to public/room/ and writes the list the app loads from.
// node pack.mjs WORK_DIR     (needs `npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer`)

import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const work = resolve(process.argv[2])
const repo = fileURLToPath(new URL('../../', import.meta.url))
const out = join(repo, 'public/room')
// The tools may be installed beside the work files rather than in the app.
const need = createRequire(join(process.env.TOOLS ?? repo, 'package.json'))
const load = (name) => import(pathToFileURL(need.resolve(name)))
const { NodeIO } = await load('@gltf-transform/core')
const { ALL_EXTENSIONS, EXTMeshoptCompression } = await load('@gltf-transform/extensions')
const { quantize, reorder } = await load('@gltf-transform/functions')
const { MeshoptDecoder, MeshoptEncoder } = await load('meshoptimizer')

await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })

mkdirSync(out, { recursive: true })
for (const file of readdirSync(work)) {
  if (file.endsWith('.webp')) copyFileSync(join(work, file), join(out, file))
  if (!file.endsWith('.glb')) continue
  const doc = await io.read(join(work, file))
  await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 16, quantizeNormal: 12, quantizeTexcoord: 16, quantizeColor: 8, quantizationVolume: 'mesh' }))
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  await io.write(join(out, file), doc)
}

const list = {}
for (const file of readdirSync(out).sort()) {
  const data = readFileSync(join(out, file))
  list[file] = { size: data.length, hash: createHash('sha256').update(data).digest('hex').slice(0, 10) }
}
writeFileSync(join(repo, 'src/room/files.json'), JSON.stringify(list, null, 2) + '\n')
console.table(Object.fromEntries(Object.entries(list).map(([k, v]) => [k, `${Math.round(v.size / 1024)} kB`])))
console.log('total', (Object.values(list).reduce((a, v) => a + v.size, 0) / 1e6).toFixed(2), 'MB')
