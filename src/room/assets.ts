// Fetches the models and textures of the room from public/room/, with progress by the byte.

import { BufferAttribute, BufferGeometry, InterleavedBufferAttribute, Mesh, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import files from './files.json'

export type FileName = keyof typeof files

/** Colour pictures; everything else holds plain numbers. */
const PICTURES = new Set<string>(['end-box.webp', 'end-ebony.webp', 'maple.webp', 'walnut.webp', 'mahogany.webp', 'ding-skin.webp', 'gukesh-skin.webp', 'arbiter1-skin.webp', 'arbiter2-skin.webp'])
/** Pictures that cover a whole surface once. */
const ONCE = /^light-/

export type PersonName = 'ding' | 'gukesh' | 'arbiter1' | 'arbiter2'
const PEOPLE = new Set<string>(['ding.glb', 'gukesh.glb', 'arbiter1.glb', 'arbiter2.glb'])
type V3 = [number, number, number]
type Q = [number, number, number, number]

/** What scripts/room-assets/people measured on a body: joints from the hips in the pose it was built in, and its hands. */
export type Measures = {
  bones: { name: string; parent: number; at: V3 }[]
  /** Ends of the fingers, thumb first: L0 to R4. */
  tips: Record<string, V3>
  /** Radius of an eyeball. */
  eye: number
  /** How far the elbow is bent, in radians, in the poses the sleeves were draped in. */
  bend: { seated: number; folded: number; reaching: number }
  hands: {
    canon: Record<'L' | 'R', Q>
    shapes: Record<string, Q[]>
    grips: Record<string, { at: V3; openAt: V3; closed: Q[]; open: Q[] }>
    poses: Record<string, { wrist: V3; turn: Q; shape: Q[] }>
  }
}
export type Person = { figure: Measures; meshes: Map<string, BufferGeometry> }

export class Assets {
  private readonly textures = new Map<string, Texture>()
  private readonly models = new Map<string, Map<string, BufferGeometry>>()
  private readonly people = new Map<string, Person>()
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
        if (PEOPLE.has(name)) this.people.set(name, await readPerson(await blob.arrayBuffer()))
        else if (name.endsWith('.glb')) this.models.set(name, await readModel(await blob.arrayBuffer()))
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

  person(name: PersonName) {
    return this.people.get(`${name}.glb`)!
  }

  dispose() {
    this.stop.abort()
    this.textures.forEach((t) => {
      t.dispose()
      ;(t.image as ImageBitmap | null)?.close?.()
    })
    this.models.forEach((m) => m.forEach((g) => g.dispose()))
    this.people.forEach((p) => p.meshes.forEach((g) => g.dispose()))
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

/** People keep their packed numbers: the graphics card unpacks them, and the levels of a mesh share one set of points. */
async function readPerson(data: ArrayBuffer): Promise<Person> {
  const loader = new GLTFLoader()
  loader.setMeshoptDecoder(MeshoptDecoder)
  const { scene } = await loader.parseAsync(data, '')
  const meshes = new Map<string, BufferGeometry>()
  const wide = new Map<BufferAttribute | InterleavedBufferAttribute, BufferAttribute>()
  scene.traverse((o) => {
    if (!(o instanceof Mesh)) return
    const g = o.geometry as BufferGeometry
    if (g.attributes.color) {
      g.setAttribute('shade', g.attributes.color)
      g.deleteAttribute('color')
    }
    if (g.attributes.tangent) {
      g.setAttribute('strand', g.attributes.tangent)
      g.deleteAttribute('tangent')
    }
    // Normals can turn by up to two, so they are stored halved.
    if (g.morphAttributes.normal)
      g.morphAttributes.normal = g.morphAttributes.normal.map((a) => {
        let out = wide.get(a)
        if (!out) {
          const values = new Float32Array(a.count * 3)
          for (let i = 0; i < a.count; i++) for (let c = 0; c < 3; c++) values[i * 3 + c] = a.getComponent(i, c) * 2
          wide.set(a, (out = new BufferAttribute(values, 3)))
        }
        return out
      })
    // three names the shapes of a new mesh after these.
    for (const [name, i] of Object.entries(o.morphTargetDictionary ?? {})) g.morphAttributes.position![i].name = name
    meshes.set(o.name, g)
  })
  return { figure: scene.userData.figure as Measures, meshes }
}
