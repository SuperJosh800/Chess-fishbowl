// Runs the game: which position is on the board, playing through it, the story, and playing on from any
// point against Stockfish. It knows nothing about drawing.

import { Chess, type Square } from 'chess.js'
import { Engine, type Score } from '../lib/engine'
import { EVALS, LAST_PLY, MOMENTS, moveLabel, momentAt, SANS, type Moment } from './game'
import type { Playback } from './playback'
import { extend, fenAt, lineFromSans, PIECES, startPlacements, truncate, type Line, type PieceId, type Placement } from './positions'

const REAL = lineFromSans(SANS)
const EPILOGUE = ['grief', 'reset', 'raised'] as const
/** Positions on the timeline: every ply, then the three scenes after the last move. */
export const LAST_INDEX = LAST_PLY + EPILOGUE.length
export const SPEEDS = [0.5, 1, 2, 4]
/** Search depth of the engine's replies. */
const REPLY_DEPTH = 11

export type Promotion = 'q' | 'r' | 'b' | 'n'

export type Match = {
  side: 'w' | 'b'
  /** Ply of the real game where the visitor took over. */
  base: number
  thinking: boolean
  chosen: string | null
  targets: { square: string; capture: boolean }[]
  promoting: { from: string; to: string } | null
  result: string | null
  error: string | null
}

export type ShowState = {
  index: number
  /** Moves of the line being shown, in SAN. */
  sans: string[]
  playing: boolean
  speed: number
  story: boolean
  moment: Moment | null
  score: Score | null
  match: Match | null
}

type Story = { at: number; phase: 'travel' | 'act' | 'hold'; wait: number; queue: number[]; pace: number; single: boolean }

export class Show {
  state: ShowState
  /** Asked to put the camera somewhere for a moment. */
  onShot: (moment: Moment) => void = () => {}
  onChange: () => void = () => {}
  private line: Line = REAL
  private readonly playback: Playback
  private story: Story | null = null
  private wait = 0
  private engine: Engine | null = null
  private matchScores: (Score | null)[] = []
  private token = 0

  constructor(playback: Playback) {
    this.playback = playback
    this.state = {
      index: 0,
      sans: SANS,
      playing: false,
      speed: 1,
      story: false,
      moment: momentAt(0),
      score: EVALS[0].score,
      match: null,
    }
  }

  get last() {
    return this.state.match ? this.line.steps.length : LAST_INDEX
  }

  /** The ply on the board; the epilogue shares the last one. */
  get ply() {
    return Math.min(this.state.index, this.line.steps.length)
  }

  get fen() {
    return fenAt(this.line, this.ply)
  }

  get lastMove() {
    const step = this.ply ? this.line.steps[this.ply - 1] : null
    return step && this.state.index <= this.line.steps.length ? [step.from, step.to] : []
  }

  get label() {
    return this.ply ? moveLabel(this.ply, this.line.steps[this.ply - 1].san) : 'Start'
  }

  private placementsAt(index: number): Placement[] {
    const { steps, placements } = this.line
    // Once the pieces have been set back, the board shows the starting position again.
    return index > steps.length + 1 ? startPlacements() : placements[Math.min(index, steps.length)]
  }

  private set(change: Partial<ShowState>) {
    this.state = { ...this.state, ...change }
    this.onChange()
  }

  /** Moves to a place on the timeline: by hand for the next move, otherwise by sliding straight there. */
  private show(index: number, how: 'act' | 'glide' | 'snap', length = 0.5, rate = this.state.speed) {
    const from = this.state.index
    const target = Math.max(0, Math.min(this.last, index))
    const steps = this.line.steps.length
    if (how === 'act' && target === from + 1 && target <= steps) this.playback.act(this.line, target, rate)
    else if (how === 'act' && target === steps + 2 && !this.state.match) {
      this.playback.snap(this.placementsAt(steps))
      this.playback.carryAll(this.resetCarries(), 'b', startPlacements(), 2.3 * Math.max(1, rate * 0.7))
    } else if (how === 'snap') this.playback.snap(this.placementsAt(target))
    else this.playback.glide(this.placementsAt(target), length)
    const match = this.state.match
    this.set({
      index: target,
      moment: match ? null : momentAt(Math.min(target, steps), target > steps ? EPILOGUE[target - steps - 1] : undefined),
      score: match ? (this.matchScores[target] ?? (target <= match.base ? EVALS[target].score : null)) : EVALS[Math.min(target, LAST_PLY)].score,
      match: match && { ...match, chosen: null, targets: [], promoting: null },
    })
  }

  /** The hands' work of setting every piece back on its first square, Black's own pieces first. */
  private resetCarries() {
    const now = REAL.placements[LAST_PLY]
    const home = startPlacements()
    const todo = PIECES.filter(({ id }) => JSON.stringify(now[id]) !== JSON.stringify(home[id])).map((p) => p.id)
    const taken = new Set(now.flatMap((p) => (p.at === 'board' ? [p.square] : [])))
    const order: PieceId[] = []
    todo.sort((a, b) => Number(PIECES[a].color === 'w') - Number(PIECES[b].color === 'w'))
    while (todo.length) {
      const free = todo.findIndex((id) => {
        const h = home[id]
        const n = now[id]
        return h.at !== 'board' || !taken.has(h.square) || (n.at === 'board' && n.square === h.square)
      })
      const [id] = todo.splice(Math.max(0, free), 1)
      const [n, h] = [now[id], home[id]]
      if (n.at === 'board') taken.delete(n.square)
      if (h.at === 'board') taken.add(h.square)
      order.push(id)
    }
    return order.map((piece) => ({ piece, to: home[piece] }))
  }

  // ---- Controls ----

  step(by: 1 | -1) {
    this.endStory()
    this.set({ playing: false })
    this.show(this.state.index + by, by === 1 ? 'act' : 'glide', 0.4)
  }

  jump(index: number, snap = false) {
    this.endStory()
    this.set({ playing: false })
    this.show(index, snap ? 'snap' : 'glide')
  }

  togglePlay() {
    if (this.story) {
      this.set({ playing: !this.state.playing })
      return
    }
    if (this.state.match) return
    if (!this.state.playing && this.state.index >= this.last) this.show(0, 'glide')
    this.wait = 0.2
    this.set({ playing: !this.state.playing })
  }

  setSpeed(speed: number) {
    this.set({ speed })
  }

  playStory() {
    if (this.state.match) this.leaveMatch()
    this.story = { at: -1, phase: 'hold', wait: 0, queue: [], pace: 0, single: false }
    this.set({ story: true, playing: true })
    this.nextScene()
  }

  /** Goes to one key moment and acts it out. */
  openMoment(index: number) {
    if (this.state.match) this.leaveMatch()
    this.story = { at: index - 1, phase: 'hold', wait: 0, queue: [], pace: 0, single: true }
    this.set({ story: false, playing: true })
    this.nextScene()
  }

  endStory() {
    if (!this.story) return
    this.story = null
    this.set({ story: false, playing: false })
  }

  /** The step before a moment, so that its own move can be acted out. */
  private static entry(m: Moment) {
    const end = m.epilogue ? LAST_PLY + 1 + EPILOGUE.indexOf(m.epilogue) : m.ply
    return { before: Math.max(0, end - 1), end }
  }

  private nextScene() {
    const s = this.story!
    s.at++
    const moment = MOMENTS[s.at]
    if (!moment) {
      this.endStory()
      return
    }
    const { before, end } = Show.entry(moment)
    // Run quickly through the moves in between, while the camera flies.
    const from = this.state.index
    s.queue = []
    if (from > before && from !== end) s.queue.push(before)
    else for (let i = from + 1; i <= before; i++) s.queue.push(i)
    s.pace = Math.min(0.32, 2.6 / Math.max(1, s.queue.length))
    s.phase = 'travel'
    s.wait = moment.ply === 0 || s.queue.length ? 0 : 0.6
    this.onShot(moment)
  }

  update(dt: number) {
    if (!this.state.playing) return
    if (this.story) {
      this.runStory(dt)
      return
    }
    if (this.playback.busy) return
    this.wait -= dt
    if (this.wait > 0) return
    if (this.state.index >= this.last) {
      this.set({ playing: false })
      return
    }
    this.wait = 0.35 / this.state.speed
    this.show(this.state.index + 1, 'act')
  }

  private runStory(dt: number) {
    const s = this.story!
    const moment = MOMENTS[s.at]
    const { end } = Show.entry(moment)
    s.wait -= dt
    if (s.phase === 'travel') {
      if (s.wait > 0) return
      const next = s.queue.shift()
      if (next !== undefined) {
        this.show(next, 'glide', s.pace * 1.4)
        s.wait = s.pace
        // Let the last of the quick moves land before the hand comes in.
        if (!s.queue.length) s.wait = s.pace * 1.4 + 0.9
        return
      }
      if (this.playback.busy) return
      if (this.state.index !== end) this.show(end, end === 0 ? 'glide' : 'act', 0.5, 0.85)
      s.phase = 'act'
    } else if (s.phase === 'act') {
      if (moment.epilogue !== 'reset' && !this.playback.settled) return
      s.phase = 'hold'
      s.wait = moment.hold
    } else if (s.wait <= 0 && !this.playback.busy) {
      if (s.single) this.endStory()
      else this.nextScene()
    }
  }

  // ---- Playing on from here ----

  startMatch(side: 'w' | 'b') {
    const base = Math.min(this.state.index, LAST_PLY)
    this.endStory()
    this.line = truncate(REAL, base)
    this.matchScores = []
    this.token++
    const match: Match = { side, base, thinking: false, chosen: null, targets: [], promoting: null, result: null, error: null }
    this.state = { ...this.state, match, sans: SANS.slice(0, base), playing: false }
    this.show(base, 'glide', 0.3)
    this.checkEnd()
    void this.reply()
  }

  leaveMatch() {
    const { match } = this.state
    if (!match) return
    this.token++
    this.engine?.stop()
    this.line = REAL
    this.state = { ...this.state, match: null, sans: SANS }
    this.show(match.base, 'glide')
  }

  /** Takes back the visitor's last move, and the reply to it. */
  undo() {
    const { match } = this.state
    if (!match) return
    let to = this.line.steps.length - 1
    while (to > match.base && this.line.steps[to].color !== match.side) to--
    if (to < match.base || this.line.steps[to]?.color !== match.side) return
    this.token++
    this.engine?.stop()
    this.line = truncate(this.line, to)
    this.state = { ...this.state, sans: this.line.steps.map((s) => s.san), match: { ...match, thinking: false, result: null, error: null } }
    this.show(to, 'glide', 0.4)
    void this.reply()
  }

  get canUndo() {
    const { match } = this.state
    return Boolean(match && this.line.steps.slice(match.base).some((s) => s.color === match.side))
  }

  private get chess() {
    return new Chess(this.fen)
  }

  /** A tap on a square, or on the piece standing there. */
  click(square: string) {
    const { match } = this.state
    if (!match || match.thinking || match.result || match.promoting || this.ply < match.base) return
    const chess = this.chess
    if (chess.turn() !== match.side) return
    const target = match.targets.find((t) => t.square === square)
    if (match.chosen && target) {
      const options = chess.moves({ square: match.chosen as Square, verbose: true }).filter((m) => m.to === square)
      if (options.some((m) => m.promotion)) this.set({ match: { ...match, promoting: { from: match.chosen, to: square } } })
      else this.move(match.chosen, square)
      return
    }
    const moves = square === match.chosen ? [] : chess.moves({ square: square as Square, verbose: true })
    this.set({
      match: {
        ...match,
        chosen: moves.length ? square : null,
        targets: [...new Map(moves.map((m) => [m.to as string, { square: m.to as string, capture: m.isCapture() || m.isEnPassant() }])).values()],
      },
    })
  }

  promote(piece: Promotion | null) {
    const { match } = this.state
    if (!match?.promoting) return
    const { from, to } = match.promoting
    this.set({ match: { ...match, promoting: null, chosen: null, targets: [] } })
    if (piece) this.move(from, to, piece)
  }

  /** Plays a move in the position on show. Anything that came after it in the line is dropped. */
  private move(from: string, to: string, promotion?: string) {
    const chess = this.chess
    const move = chess.move({ from, to, promotion })
    this.line = truncate(this.line, this.ply)
    this.matchScores.length = Math.min(this.matchScores.length, this.ply + 1)
    // The line keeps its own history, so repetition is judged on the whole game.
    this.line = extend(this.line, move)
    this.state = { ...this.state, sans: this.line.steps.map((s) => s.san) }
    this.show(this.line.steps.length, 'act', 0.5, Math.max(1.5, this.state.speed))
    this.checkEnd()
    void this.reply()
  }

  private checkEnd() {
    const { match } = this.state
    if (!match) return
    const chess = new Chess()
    for (const { uci } of this.line.steps) chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })
    let result: string | null = null
    if (chess.isCheckmate()) result = chess.turn() === match.side ? 'Checkmate. Stockfish wins.' : 'Checkmate. You win!'
    else if (chess.isStalemate()) result = 'Stalemate. It is a draw.'
    else if (chess.isInsufficientMaterial()) result = 'Draw. Neither side can give mate.'
    else if (chess.isThreefoldRepetition()) result = 'Draw by repetition.'
    else if (chess.isDraw()) result = 'Draw by the fifty-move rule.'
    if (result) this.set({ match: { ...match, result } })
  }

  /** Lets Stockfish answer when it is its turn, and scores the position either way. */
  private async reply() {
    const { match } = this.state
    if (!match || match.result) return
    const token = ++this.token
    const fen = fenAt(this.line, this.line.steps.length)
    const mine = fen.split(' ')[1] === match.side
    if (!mine) this.set({ match: { ...match, thinking: true } })
    try {
      this.engine ??= new Engine()
      const [line] = await this.engine.analyse(fen, REPLY_DEPTH)
      if (token !== this.token || !line || !this.state.match) return
      this.matchScores[this.line.steps.length] = line.score
      this.set({ score: line.score })
      if (mine) return
      // Wait for the visitor's piece to land before answering.
      while (!this.playback.settled) {
        await new Promise((r) => setTimeout(r, 60))
        if (token !== this.token) return
      }
      const uci = line.pv[0]
      // The visitor may have stepped back through the moves meanwhile.
      if (this.ply !== this.line.steps.length) this.show(this.line.steps.length, 'snap')
      this.set({ match: { ...this.state.match, thinking: false } })
      this.move(uci.slice(0, 2), uci.slice(2, 4), uci[4])
    } catch {
      if (token === this.token && this.state.match) this.set({ match: { ...this.state.match, thinking: false, error: 'Stockfish could not start in this browser.' } })
    }
  }

  dispose() {
    this.token++
    this.engine?.terminate()
  }
}
