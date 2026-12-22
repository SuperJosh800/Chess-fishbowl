// Puts everything together: builds the scene, runs the clock, listens to the visitor, draws.

import { ACESFilmicToneMapping, Color, Raycaster, Scene, Vector2, WebGLRenderer, type Material, type Texture } from 'three'
import { formatScore, whiteWinChance } from '../../lib/review'
import { Cameras, type ViewName } from '../cameras'
import { Chamber } from './chamber'
import { chairGeometry } from './chair'
import { ChessSet } from './chessset'
import { MOMENTS } from '../game'
import { Glass } from './glass'
import { Hall } from './hall'
import { BOARD, ROOM } from '../layout'
import { Lights, surroundings } from './lights'
import { figureMaterial } from './materials'
import { damp } from '../math'
import { pieceGeometries } from './pieces'
import { Playback } from '../playback'
import { Players } from './players'
import { PIECES, startPlacements, type PieceId } from '../positions'
import { Screen } from '../screen'
import { Show, type ShowState } from '../show'
import { Table } from './table'
import { openingSpot, Walker } from '../walker'

export type StageState = ShowState & { view: ViewName; mount: PieceId | null; lastIndex: number; label: string; canUndo: boolean; turn: 'w' | 'b' }

/** Settings from best to lightest. The stage steps down by itself when frames take too long. */
const QUALITY = [
  { ratio: 1.75, shadow: 2048, mirror: 720, crowd: 1, every: 1 },
  { ratio: 1.35, shadow: 2048, mirror: 480, crowd: 1, every: 2 },
  { ratio: 1, shadow: 1024, mirror: 0, crowd: 0.6, every: 2 },
  { ratio: 0.75, shadow: 1024, mirror: 0, crowd: 0.3, every: 4 },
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
  private environment!: Texture
  private lights!: Lights
  private set!: ChessSet
  private table!: Table
  private chamber!: Chamber
  private hall!: Hall
  private glass!: Glass
  private players!: Players
  private screen!: Screen
  private chair = chairGeometry(3)
  private quality = 0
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
    this.renderer = new WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' })
    this.renderer.toneMapping = ACESFilmicToneMapping
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.autoUpdate = false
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
    const steps: [string, () => void][] = [
      ['Lighting the room', () => {
        this.environment = surroundings(this.renderer)
        this.scene.environment = this.environment
        this.lights = new Lights(QUALITY[this.quality].shadow)
        this.scene.add(this.lights.group)
      }],
      ['Turning the pieces', () => {
        const fine = pieceGeometries(true)
        this.set = new ChessSet(fine, pieceGeometries(false))
        this.screen = new Screen(fine)
        this.scene.add(this.set.group)
      }],
      ['Setting the table', () => {
        this.table = new Table(this.material)
        this.scene.add(this.table.group)
      }],
      ['Seating the players', () => {
        this.players = new Players(this.material, this.chair, this.table.glasses)
        this.scene.add(this.players.group)
      }],
      ['Building the glass room', () => {
        this.chamber = new Chamber(this.material, this.chair)
        this.glass = new Glass()
        this.scene.add(this.chamber.group, this.glass.mesh)
      }],
      ['Letting the audience in', () => {
        this.hall = new Hall(this.screen)
        this.scene.add(this.hall.group)
      }],
    ]
    for (const [i, [label, run]] of steps.entries()) {
      progress(i / (steps.length + 1), label)
      await pause()
      if (this.closed) return false
      run()
    }
    progress(steps.length / (steps.length + 1), 'Opening the doors')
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
    this.players.update(this.time, dt, cue, this.calm)
    this.subjectsMoved()
    if (this.cameras.view === 'board') this.walker.update(dt, this.playback.poses, cue, this.calm)
    this.cameras.update(dt)

    const wanted = this.show.state.moment?.light ?? 1
    this.light += (wanted - this.light) * (dt ? damp(1.4, dt) : 1)
    this.lights.level(this.light)
    this.lights.frame(this.cameras.camera.position.distanceTo(this.table.group.position.clone().setY(BOARD.top)) < 0.45)
    this.chamber.level(this.light)
    this.hall.level(this.light)
    this.renderer.toneMappingExposure = 1.02 * (0.86 + 0.14 * this.light)
    this.scene.environmentIntensity = 0.35 + 0.65 * this.light
  }

  private subjectsMoved() {
    // Hide the head we are looking out of, but not while flying up to it.
    const { view, camera } = this.cameras
    for (const [name, actor] of [['white', this.players.white], ['black', this.players.black]] as const)
      actor.figure.showHead(!(view === name && camera.position.distanceTo(actor.figure.eyePoint) < 0.17))
    this.set.update(this.playback.poses)
    this.cameras.track(this.playback.poses)
  }

  draw() {
    const q = QUALITY[this.quality]
    this.frame++
    const { camera } = this.cameras
    if (this.frame % q.every === 0 || this.manual) this.renderer.shadowMap.needsUpdate = true
    this.renderer.info.autoReset = false
    this.renderer.info.reset()
    // Behind one-way glass the hall cannot be seen from inside, so it is only drawn from the hall.
    this.hall.group.visible = camera.position.z > ROOM.glass
    this.glass.reflect(this.renderer, this.scene, camera, [this.hall.group, this.chamber.front], q.mirror)
    this.renderer.render(this.scene, camera)
    this.canvas.style.opacity = String(1 - this.cameras.fade)
  }

  resize() {
    const { clientWidth, clientHeight } = this.canvas
    if (!clientWidth || !clientHeight) return
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, QUALITY[this.quality].ratio))
    this.renderer.setSize(clientWidth, clientHeight, false)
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
    for (const part of [this.set, this.table, this.players, this.chamber, this.hall, this.glass, this.lights, this.screen]) part?.dispose()
    this.environment?.dispose()
    this.material.dispose()
    this.chair.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
  }
}
