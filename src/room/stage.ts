// Puts everything together: builds the scene, runs the clock, listens to the visitor, draws.

import { Color, Raycaster, Scene, Vector2, WebGLRenderer, type Material, type WebGLRenderTarget } from 'three'
import { formatScore, whiteWinChance } from '../lib/review'
import { Assets, type FileName } from './assets'
import { Cameras, type ViewName } from './cameras'
import { Chamber } from './chamber'
import { ChessSet } from './chessset'
import { Contact } from './contact'
import { Develop, type Focus } from './develop'
import files from './files.json'
import { MOMENTS } from './game'
import { Glass } from './glass'
import { Hall } from './hall'
import { BOARD, ROOM, TABLE } from './layout'
import { Lights, probe } from './lights'
import { figureMaterial } from './materials'
import { damp } from './math'
import { lighten } from './shading'
import { pieceGeometries } from './pieces'
import { Playback } from './playback'
import { Players } from './players'
import { Reflection } from './reflection'
import { PIECES, startPlacements, type PieceId } from './positions'
import { Screen } from './screen'
import { Show, type ShowState } from './show'
import { Table } from './table'
import { Things } from './things'
import { openingSpot, Walker } from './walker'

export type StageState = ShowState & { view: ViewName; mount: PieceId | null; lastIndex: number; label: string; canUndo: boolean; turn: 'w' | 'b' }

/** Settings from best to lightest. The stage steps down by itself when frames take too long. */
const QUALITY = [
  { ratio: 1.75, shadow: 2048, mirror: 720, below: 0.5, samples: 4, crowd: 1, every: 1, fine: true, focus: true, light: false },
  { ratio: 1.35, shadow: 2048, mirror: 480, below: 0.4, samples: 4, crowd: 1, every: 1, fine: true, focus: true, light: false },
  { ratio: 1, shadow: 1024, mirror: 0, below: 0.33, samples: 4, crowd: 0.6, every: 2, fine: false, focus: false, light: false },
  { ratio: 0.75, shadow: 1024, mirror: 0, below: 0, samples: 2, crowd: 0.3, every: 4, fine: false, focus: false, light: true },
]

const pause = () => new Promise<void>((done) => setTimeout(done))

export class Stage {
  readonly walker = new Walker()
  readonly playback = new Playback(startPlacements())
  readonly show = new Show(this.playback)
  readonly cameras: Cameras
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly canvas: HTMLCanvasElement
  private readonly material: Material = figureMaterial()
  private readonly assets = new Assets()
  private environment!: WebGLRenderTarget
  private develop!: Develop
  private reflection!: Reflection
  private contact!: Contact
  private readonly focus: Focus = { distance: 0.2, aperture: 0.0007 }
  private lights!: Lights
  private set!: ChessSet
  private table!: Table
  private chamber!: Chamber
  private hall!: Hall
  private glass!: Glass
  private players!: Players
  private screen!: Screen
  private things!: Things
  private quality = 0
  private lightened = false
  private time = 0
  private frame = 0
  private light = 1
  private last = 0
  private running = 0
  private slow = { time: 0, frames: 0, strikes: 0 }
  private ready = false
  private calm = false
  private closed = false
  private snapshot: StageState | null = null
  private readonly listeners = new Set<() => void>()
  private painted = ''
  /** The dev tools drive frames by hand. */
  manual = false

  constructor(canvas: HTMLCanvasElement, calm: boolean) {
    this.canvas = canvas
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.info.autoReset = false
    this.scene.background = new Color(0x05060a)
    this.cameras = new Cameras({
      poses: this.playback.poses,
      walker: this.walker,
      eyes: { w: () => this.players.white.figure.eyePoint, b: () => this.players.black.figure.eyePoint },
    })
    this.setCalm(calm)
    if (matchMedia('(pointer: coarse)').matches) this.quality = 1
    this.show.onChange = () => this.changed()
    this.show.onShot = (moment) => {
      const [x, y, z] = moment.shot.position
      const small = y < BOARD.top + 0.13 && Math.max(Math.abs(x), Math.abs(z)) < 0.3
      this.cameras.shoot(moment.shot, small)
      this.changed()
    }
    document.addEventListener('visibilitychange', this.onVisible)
  }

  setCalm(calm: boolean) {
    this.calm = this.cameras.calm = calm
  }

  /** Builds the scene in small pieces, so that the page can show progress. */
  async build(progress: (share: number, label: string) => void) {
    progress(0, 'Fetching the set and the furniture')
    await this.assets.load(Object.keys(files) as FileName[], (share) => progress(share * 0.7, 'Fetching the set and the furniture')).catch((error) => {
      if (!this.closed) throw error
    })
    if (this.closed) return false
    const steps: [string, () => void][] = [
      ['Setting out the pieces', () => {
        this.develop = new Develop(this.renderer, 4)
        this.reflection = new Reflection()
        this.contact = new Contact(this.assets.texture('contact.webp'), 1024)
        this.set = new ChessSet(this.assets)
        this.screen = new Screen(pieceGeometries(this.assets, 1))
        this.scene.add(this.set.group)
      }],
      ['Setting the table', () => {
        this.things = new Things(this.assets)
        this.table = new Table(this.assets, this.things)
        this.scene.add(this.table.group)
      }],
      ['Building the glass room', () => {
        this.lights = new Lights(QUALITY[this.quality].shadow)
        this.scene.add(this.lights.group)
        this.chamber = new Chamber(this.assets, this.things, this.material)
        this.glass = new Glass()
        this.scene.add(this.chamber.group)
      }],
      ['Lighting the room', () => {
        this.chamber.level(1)
        this.lights.level(1)
        this.environment = probe(this.renderer, this.scene)
        this.scene.environment = this.environment.texture
        this.scene.add(this.glass.mesh)
      }],
      ['Seating the players', () => {
        this.players = new Players(this.assets, () => this.things.make('chair'), this.table.glasses)
        this.scene.add(this.players.group)
      }],
      ['Letting the audience in', () => {
        this.hall = new Hall(this.assets, this.screen)
        this.scene.add(this.hall.group)
      }],
    ]
    for (const [i, [label, run]] of steps.entries()) {
      progress(0.7 + (0.3 * i) / (steps.length + 1), label)
      await pause()
      if (this.closed) return false
      run()
    }
    progress(0.97, 'Opening the doors')
    await pause()
    this.resize()
    this.applyQuality()
    this.changed()
    this.players.settle()
    this.advance(0)
    this.cameras.settle()
    await this.renderer.compileAsync(this.scene, this.cameras.camera)
    if (this.closed) return false
    this.draw()
    this.ready = true
    return true
  }

  start() {
    if (this.running || this.manual || this.closed || !this.ready) return
    this.last = performance.now()
    this.slow = { time: 0, frames: 0, strikes: 0 }
    const tick = (now: number) => {
      this.running = requestAnimationFrame(tick)
      const real = Math.min(0.25, (now - this.last) / 1000)
      this.last = now
      this.advance(Math.min(real, 0.05))
      this.draw()
      this.watch(real)
    }
    this.running = requestAnimationFrame(tick)
  }

  stop() {
    cancelAnimationFrame(this.running)
    this.running = 0
  }

  private readonly onVisible = () => {
    if (document.hidden) this.stop()
    else this.start()
  }

  /** Moves the world on by `dt` seconds. */
  advance(dt: number) {
    this.time += dt
    this.show.update(dt)
    this.playback.update(dt)
    const cue = this.playback.hand
    this.players.update(this.time, dt, cue, this.calm, this.playback.poses)
    this.table.shade()
    this.subjectsMoved()
    if (this.cameras.view === 'board') this.walker.update(dt, this.playback.poses, cue, this.calm)
    this.cameras.update(dt)

    const wanted = this.show.state.moment?.light ?? 1
    this.light += (wanted - this.light) * (dt ? damp(1.4, dt) : 1)
    this.lights.level(this.light)
    this.lights.frame(this.cameras.camera.position.distanceTo(this.table.group.position.clone().setY(BOARD.top)) < 0.45)
    this.chamber.level(this.light)
    this.hall.level(this.light)
    this.renderer.toneMappingExposure = 1.45 + 0.2 * this.light
    this.scene.environmentIntensity = 0.2 + 0.52 * this.light
    this.look(dt)
  }

  /** Sets the depth range and the focus for where the camera is now. */
  private look(dt: number) {
    const { camera } = this.cameras
    const { x, y, z } = camera.position
    const gap = Math.hypot(Math.max(0, Math.abs(x) - TABLE.width / 2), Math.max(0, y - BOARD.top - 0.1), Math.max(0, Math.abs(z) - TABLE.depth / 2))
    const near = Math.min(0.1, 0.0025 + gap * 0.2)
    if (Math.abs(near - camera.near) > near * 0.02) {
      camera.near = near
      camera.updateProjectionMatrix()
    }
    if (!this.cameras.small && gap > 0.05) return
    // Focus on what is in the middle of the picture, taking a moment to get there, as an eye does.
    const ray = new Raycaster()
    const at = (u: number, v: number) => {
      ray.setFromCamera(new Vector2(u, v), camera)
      return this.set.reach(ray.ray, this.playback.poses)
    }
    let best = at(0, 0)
    if (best > 0.6) best = Math.min(0.6, ...[[0, -0.2], [-0.12, -0.1], [0.12, -0.1]].map(([u, v]) => at(u, v)))
    const wanted = Math.max(0.05, best)
    this.focus.distance += (wanted - this.focus.distance) * (dt ? damp(5, dt) : 1)
  }

  private subjectsMoved() {
    // Hide the head we are looking out of, but not while flying up to it.
    const { view, camera } = this.cameras
    for (const [name, actor] of [['white', this.players.white], ['black', this.players.black]] as const)
      actor.figure.showHead(!(view === name && camera.position.distanceTo(actor.figure.eyePoint) < 0.17))
    this.set.update(this.playback.poses, camera.position, QUALITY[this.quality].fine)
    this.cameras.track(this.playback.poses)
  }

  draw() {
    const q = QUALITY[this.quality]
    this.frame++
    const { camera } = this.cameras
    this.renderer.info.reset()
    // Behind one-way glass the hall cannot be seen from inside, so it is only drawn from the hall.
    this.hall.group.visible = camera.position.z > ROOM.glass
    if (this.frame % q.every === 0 || this.manual) this.lights.cast(this.renderer, this.scene)
    this.contact.update(this.renderer, this.playback.poses)
    const height = this.renderer.getDrawingBufferSize(new Vector2()).y
    const nearTable = camera.position.length() < 3.2
    this.reflection.draw(this.renderer, this.scene, camera, nearTable ? Math.round(height * q.below) : 0)
    this.glass.reflect(this.renderer, this.scene, camera, [this.hall.group, this.chamber.front], q.mirror)
    const small = camera.position.y < BOARD.top + 0.2 && Math.max(Math.abs(camera.position.x), Math.abs(camera.position.z)) < 0.4
    this.develop.draw(this.scene, camera, q.focus && small ? this.focus : null)
    this.canvas.style.opacity = String(1 - this.cameras.fade)
  }

  resize() {
    const { clientWidth, clientHeight } = this.canvas
    if (!clientWidth || !clientHeight) return
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, QUALITY[this.quality].ratio))
    this.renderer.setSize(clientWidth, clientHeight, false)
    const size = this.renderer.getDrawingBufferSize(new Vector2())
    this.develop?.resize(size.x, size.y)
    this.cameras.camera.aspect = clientWidth / clientHeight
    this.cameras.camera.updateProjectionMatrix()
    if (this.lights) this.draw()
  }

  /** Steps the quality down when the machine cannot keep up. One slow spell alone may just be loading. */
  private watch(real: number) {
    const s = this.slow
    s.time += real
    s.frames++
    if (s.time < 1.4) return
    s.strikes = s.time / s.frames > 1 / 34 ? s.strikes + 1 : 0
    s.time = s.frames = 0
    if (s.strikes < 2 || this.quality === QUALITY.length - 1) return
    s.strikes = 0
    this.setQuality(this.quality + 1)
  }

  setQuality(level: number) {
    this.quality = level
    this.applyQuality()
    this.resize()
  }

  private applyQuality() {
    const q = QUALITY[this.quality]
    this.lights.setShadowSize(q.shadow)
    this.develop.setSamples(q.samples)
    if (this.lightened !== q.light) lighten((this.lightened = q.light))
    this.players.detail(q.fine)
    this.chamber.detail(q.fine)
    this.hall.thin(q.crowd)
  }

  // ---- What the visitor does ----

  go(view: ViewName, mount?: PieceId) {
    this.show.endStory()
    if (view === 'board') this.enterBoard()
    else this.walker.stop()
    if (view === 'ride' && mount === undefined && !this.rideable(this.cameras.mount)) mount = this.nextMount(1)
    this.cameras.near = this.show.state.match?.side ?? 'w'
    this.cameras.go(view, mount)
    this.changed()
  }

  private enterBoard() {
    if (this.cameras.view === 'board') return
    this.walker.place(...openingSpot(this.playback.poses))
  }

  private rideable(id: PieceId) {
    return this.playback.target[id].at === 'board'
  }

  /** Steps through the pieces still on the board. */
  nextMount(by: 1 | -1) {
    let id = this.cameras.mount
    for (let i = 0; i < PIECES.length; i++) {
      id = (id + by + PIECES.length) % PIECES.length
      if (this.rideable(id)) return id
    }
    return this.cameras.mount
  }

  /** A click or tap at a point of the canvas, -1..1 each way. */
  tap(x: number, y: number) {
    const ray = new Raycaster()
    ray.setFromCamera(new Vector2(x, y), this.cameras.camera)
    const hit = this.set.pick(ray.ray, this.playback.poses)
    if (this.show.state.match) {
      if (hit.square) this.show.click(hit.square)
      return
    }
    if (this.cameras.view === 'ride' && hit.piece !== null && this.rideable(hit.piece)) this.go('ride', hit.piece)
  }

  // ---- Telling the page ----

  private changed() {
    const { state } = this.show
    this.snapshot = {
      ...state,
      view: this.cameras.view,
      mount: this.cameras.view === 'ride' ? this.cameras.mount : null,
      lastIndex: this.show.last,
      label: this.show.label,
      canUndo: this.show.canUndo,
      turn: this.show.fen.split(' ')[1] as 'w' | 'b',
    }
    if (this.set) {
      const { match, moment, index, sans } = state
      this.players.mood(moment?.mood ?? null, index)
      const targets = match?.targets ?? []
      this.set.mark(this.show.lastMove, match?.chosen ?? null, targets.filter((t) => !t.capture).map((t) => t.square), targets.filter((t) => t.capture).map((t) => t.square))
      const [from, to] = this.show.lastMove
      const score = state.score ? formatScore(state.score) : ''
      const chance = state.score ? whiteWinChance(state.score) : 50
      const key = `${this.show.fen}${score}`
      if (key !== this.painted) {
        this.painted = key
        this.screen.show({ fen: this.show.fen, from, to, move: this.show.label, score, chance })
        this.table.write(sans.slice(0, this.show.ply))
        this.table.tipClock(this.show.ply === 0 ? 0 : this.show.ply % 2 ? 1 : -1)
      }
    }
    this.listeners.forEach((l) => l())
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getState = () => {
    if (!this.snapshot) this.changed()
    return this.snapshot!
  }

  get info() {
    const { calls, triangles } = this.renderer.info.render
    return { calls, triangles, quality: this.quality }
  }

  /** Dev only: jump straight to a state and draw one frame. */
  still(o: { index?: number; view?: ViewName; mount?: PieceId; moment?: number; shot?: { position: [number, number, number]; target: [number, number, number]; fov: number }; time?: number; act?: [number, number]; walk?: [number, number, number, number]; seconds?: number }) {
    this.manual = true
    this.stop()
    if (o.moment !== undefined && MOMENTS[o.moment]) {
      const m = MOMENTS[o.moment]
      const end = m.epilogue ? 117 + ['grief', 'reset', 'raised'].indexOf(m.epilogue) : m.ply
      this.show.jump(end, true)
      this.cameras.shoot(m.shot, false)
    }
    if (o.index !== undefined) this.show.jump(o.index, true)
    if (o.act) {
      this.show.jump(o.act[0] - 1, true)
      this.players.settle()
      this.advance(0)
      this.show.step(1)
      this.players.settle()
      for (let t = 0; t < o.act[1]; t += 1 / 60) this.advance(1 / 60)
    }
    if (o.view) this.go(o.view, o.mount)
    if (o.walk) this.walker.place(...o.walk)
    if (o.shot) this.cameras.shoot(o.shot, false)
    if (o.time !== undefined) this.time = o.time
    if (!o.act) {
      this.players.settle()
      this.advance(0)
      this.players.settle()
    }
    this.cameras.settle()
    for (let t = 0; t < (o.seconds ?? 0); t += 1 / 30) this.advance(1 / 30)
    this.advance(0)
    this.draw()
    return this.info
  }

  dispose() {
    this.closed = true
    this.stop()
    document.removeEventListener('visibilitychange', this.onVisible)
    this.listeners.clear()
    this.show.dispose()
    for (const part of [this.set, this.table, this.things, this.players, this.chamber, this.hall, this.glass, this.lights, this.screen, this.contact, this.reflection, this.develop]) part?.dispose()
    this.assets.dispose()
    this.environment?.dispose()
    this.material.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}
