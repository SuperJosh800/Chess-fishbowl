// Fetches the models and textures of the room from public/room/, with progress by the byte.

import { BufferAttribute, BufferGeometry, Mesh, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import files from './files.json'

export type FileName = keyof typeof files

/** Colour pictures; everything else holds plain numbers. */
const PICTURES = new Set<string>(['end-box.webp', 'end-ebony.webp', 'maple.webp', 'walnut.webp', 'mahogany.webp'])
/** Pictures that cover a whole surface once. */
const ONCE = /^light-/

export class Assets {
  private readonly textures = new Map<string, Texture>()
  private readonly models = new Map<string, Map<string, BufferGeometry>>()
  private readonly stop = new AbortController()

  /** Loads everything. Throws if any file is missing or broken. */
  async load(names: FileName[], progress: (share: number) => void) {
    const total = names.reduce((sum, n) => sum + files[n].size, 0)
    let got = 0
    await Promise.all(
      names.map(async (name) => {
        const response = await fetch(`${import.meta.env.BASE_URL}room/${name}?v=${files[name].hash}`, { signal: this.stop.signal })
        if (!response.ok || !response.body || response.headers.get('content-type')?.startsWith('text/html')) throw new Error(`${name}: ${response.status}`)
        const parts: Uint8Array<ArrayBuffer>[] = []
        const reader = response.body.getReader()
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          parts.push(value)
          got += value.length
          if (!this.stop.signal.aborted) progress(Math.min(1, got / total))
        }
        const blob = new Blob(parts)
        if (name.endsWith('.glb')) this.models.set(name, await readModel(await blob.arrayBuffer()))
        else this.textures.set(name, await readPicture(blob, name))
        // Closed while it was being unpacked: `dispose` has already been round.
        if (this.stop.signal.aborted) this.dispose()
      }),
    ).catch((error) => {
      // One lost file is enough to give up: drop the rest.
      this.stop.abort()
      throw error
    })
  }

  texture(name: FileName) {
    return this.textures.get(name)!
  }

  /** A mesh of a model by name, as plain floats in metres. */
  geometry(file: FileName, name: string) {
    const found = this.models.get(file)?.get(name)
    if (!found) throw new Error(`${file} has no ${name}`)
    return found
  }

  has(file: FileName, name: string) {
    return !!this.models.get(file)?.has(name)
  }

  dispose() {
    this.stop.abort()
    this.textures.forEach((t) => {
      t.dispose()
      ;(t.image as ImageBitmap | null)?.close?.()
    })
    this.models.forEach((m) => m.forEach((g) => g.dispose()))
  }
}

async function readPicture(blob: Blob, name: string) {
  const image = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const texture = new Texture(image)
  texture.flipY = false
  texture.colorSpace = PICTURES.has(name) ? SRGBColorSpace : NoColorSpace
  texture.anisotropy = 8
  if (!ONCE.test(name)) texture.wrapS = texture.wrapT = RepeatWrapping
  texture.needsUpdate = true
  return texture
}

async function readModel(data: ArrayBuffer) {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const { scene } = await loader.parseAsync(data, '')
  scene.updateMatrixWorld(true)
  const out = new Map<string, BufferGeometry>()
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return
    const packed = o.geometry as BufferGeometry
    const g = new BufferGeometry()
    for (const [key, a] of Object.entries(packed.attributes)) {
      // Shading data stays in bytes; positions and normals are unpacked so that they can be moved about.
      if (key === 'color') {
        g.setAttribute(key, a)
        continue
      }
      const values = new Float32Array(a.count * a.itemSize)
      for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) values[i * a.itemSize + c] = a.getComponent(i, c)
      g.setAttribute(key, new BufferAttribute(values, a.itemSize))
    }
    g.setIndex(packed.index)
    g.applyMatrix4(o.matrixWorld)
    g.computeBoundingSphere()
    out.set(o.name, g)
  })
  return out
}
