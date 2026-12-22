import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as Press } from 'react'
import { PIECE_NAMES } from './names'
import { Dock } from './Dock'
import { LAST_PLY, MOMENTS } from './game'
import { listen, VIEWS } from './input'
import { AboutPanel, MovesPanel } from './Panels'
import { PIECES } from './positions'
import { LAST_INDEX, type Promotion } from './show'
import { createStage, versionFromAddress, VERSIONS, type Stage, type StageState, type Version } from './version'
import './room.css'

type Phase = { name: 'loading'; share: number; label: string } | { name: 'ready' } | { name: 'failed' } | { name: 'missing' }

/** The 3D recreation of the game, filling the window. */
export default function RoomView({ onExit }: { onExit: () => void }) {
  const [version, setVersion] = useState(versionFromAddress)
  // The address holds the move and the view, so the other version opens at the same spot.
  function choose(next: Version) {
    const params = new URLSearchParams(location.search)
    if (next === 'code') params.set('version', next)
    else params.delete('version')
    history.replaceState(null, '', `${location.pathname}?${params}`)
    setVersion(next)
  }
  return <Room key={version} version={version} onVersion={choose} onExit={onExit} />
}

type Leaving = { version: Version; onVersion: (next: Version) => void; onExit: () => void }

function Room({ version, onVersion, onExit }: Leaving) {
  const holder = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<Stage | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [phase, setPhase] = useState<Phase>({ name: 'loading', share: 0, label: 'Lighting the room' })

  useEffect(() => {
    const box = holder.current!
    const canvas = document.createElement('canvas')
    box.append(canvas)
    const still = matchMedia('(prefers-reduced-motion: reduce)')
    let next: Stage | null = null
    let open = true
    const calm = () => next?.setCalm(still.matches)
    const sizes = new ResizeObserver(() => next?.resize())
    async function load() {
      let made: Stage
      try {
        made = await createStage(version, canvas, still.matches)
      } catch (error) {
        // Without WebGL there is nothing to retry; anything else is a file that did not arrive.
        const drawable = document.createElement('canvas').getContext('webgl2')
        drawable?.getExtension('WEBGL_lose_context')?.loseContext()
        console.error(error)
        if (open) setPhase(drawable ? { name: 'missing' } : { name: 'failed' })
        return
      }
      if (!open) return made.dispose()
      next = made
      still.addEventListener('change', calm)
      const ready = await made.build((share, label) => open && setPhase({ name: 'loading', share, label }))
      if (!ready || !open) return
      sizes.observe(box)
      // /?room=1&ply=109&cam=board opens right there.
      const params = new URLSearchParams(location.search)
      const ply = Number(params.get('ply'))
      if (ply > 0) made.show.jump(Math.min(LAST_INDEX, Math.round(ply)), true)
      const cam = VIEWS.find((v) => v.id === params.get('cam'))
      if (cam && cam.name !== 'room') made.go(cam.name)
      if (cam) made.cameras.settle()
      setStage(made)
      setPhase({ name: 'ready' })
      if (import.meta.env.DEV) Object.assign(window, { __room: made })
      if (!(import.meta.env.DEV && params.has('still'))) made.start()
    }
    load().catch((error) => {
      console.error(error)
      if (open) setPhase({ name: 'missing' })
    })
    return () => {
      open = false
      still.removeEventListener('change', calm)
      sizes.disconnect()
      next?.dispose()
      canvas.remove()
    }
  }, [version, attempt])

  return (
    <div className="room">
      <div className="room-canvas" ref={holder} />
      {phase.name === 'loading' && (
        <div className="room-cover" role="status">
          <h1>The Glass Room</h1>
          <p>Ding Liren against Gukesh D. World Championship 2024, game 14.</p>
          <div className="room-progress">
            <div style={{ transform: `scaleX(${phase.share})` }} />
          </div>
          <small>{phase.label}</small>
        </div>
      )}
      {phase.name === 'failed' && (
        <div className="room-cover">
          <h1>This needs 3D graphics</h1>
          <p>Your browser has WebGL turned off or does not support it. Try another browser, or turn on hardware acceleration in its settings.</p>
          <button className="room-text strong" onClick={onExit}>
            Back to Fishbowl
          </button>
        </div>
      )}
      {phase.name === 'missing' && (
        <div className="room-cover" role="alert">
          <h1>The room did not load</h1>
          <p>Some of its files could not be fetched. This is usually a brief connection problem, so another try may be all it takes.</p>
          <div className="room-choices">
            <button
              className="room-text strong"
              autoFocus
              onClick={() => {
                setPhase({ name: 'loading', share: 0, label: 'Trying again' })
                setAttempt(attempt + 1)
              }}
            >
              Try again
            </button>
            <button className="room-text" onClick={onExit}>
              Back to Fishbowl
            </button>
          </div>
        </div>
      )}
      {stage && phase.name === 'ready' && <Controls stage={stage} surface={holder.current!} version={version} onVersion={onVersion} onExit={onExit} />}
    </div>
  )
}

function Controls({ stage, surface, version, onVersion, onExit }: Leaving & { stage: Stage; surface: HTMLElement }) {
  const state = useSyncExternalStore(stage.subscribe, stage.getState)
  const [panel, setPanel] = useState<'moves' | 'about' | null>(null)
  const [captionShut, setCaptionShut] = useState('')
  const { match, moment, view } = state
  const show = stage.show

  const stepMoment = useCallback(
    (by: 1 | -1) => {
      const { index, moment: now } = stage.getState()
      const place = (i: number) => (MOMENTS[i].epilogue ? LAST_PLY + 1 + ['grief', 'reset', 'raised'].indexOf(MOMENTS[i].epilogue!) : MOMENTS[i].ply)
      const here = now ? MOMENTS.indexOf(now) : -1
      let to = here + by
      if (here < 0) {
        to = by === 1 ? MOMENTS.findIndex((_, i) => place(i) > index) : MOMENTS.findLastIndex((_, i) => place(i) < index)
      }
      if (MOMENTS[to]) stage.show.openMoment(to)
    },
    [stage],
  )
  useEffect(() => listen(stage, surface, { moment: stepMoment, escape: () => setPanel(null) }), [stage, surface, stepMoment])

  // Keep the address shareable.
  const { index, playing } = state
  useEffect(() => {
    if (match || playing) return
    const params = new URLSearchParams(location.search)
    params.set('room', '1')
    params.set('ply', String(index))
    params.set('cam', VIEWS.find((v) => v.name === view)!.id)
    history.replaceState(null, '', `${location.pathname}?${params}`)
  }, [index, view, match, playing])

  // On a narrow screen the row of views scrolls; keep the current one in sight.
  const views = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = views.current!
    const on = row.querySelector<HTMLElement>('.on')
    if (on) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2
  }, [view])

  const caption = moment && !match && captionShut !== moment.title ? moment : null
  return (
    <>
      <div className="room-top">
        <button className="room-text" aria-label="Back" onClick={onExit}>
          ← <span className="wide">Back</span>
        </button>
        <div className="room-views" ref={views} role="group" aria-label="Ways to look">
          {VIEWS.map((v) => (
            <button key={v.name} className={view === v.name ? 'on' : ''} aria-pressed={view === v.name} title={v.title} onClick={() => stage.go(v.name)}>
              {v.label}
            </button>
          ))}
        </div>
        <div className="room-versions" role="group" aria-label="Version of the room">
          {VERSIONS.map((v) => (
            <button key={v.id} className={version === v.id ? 'on' : ''} aria-pressed={version === v.id} title={v.title} onClick={() => version !== v.id && onVersion(v.id)}>
              {v.label}
            </button>
          ))}
        </div>
        <div className="room-more">
          <button className="room-text" aria-expanded={panel === 'moves'} onClick={() => setPanel(panel === 'moves' ? null : 'moves')}>
            Moves
          </button>
          <button className="room-text" aria-expanded={panel === 'about'} onClick={() => setPanel(panel === 'about' ? null : 'about')}>
            About
          </button>
        </div>
      </div>

      {panel === 'moves' && <MovesPanel stage={stage} state={state} onClose={() => setPanel(null)} />}
      {panel === 'about' && <AboutPanel onClose={() => setPanel(null)} />}
      {match?.promoting && <Promote onPick={(p) => show.promote(p)} />}

      <Dock stage={stage} state={state}>
        {view === 'board' && <Stick stage={stage} />}
        {match ? (
          <MatchStatus state={state} />
        ) : (
          caption && (
            <div className="room-caption" key={caption.title}>
              <h2>{caption.title}</h2>
              <p>{caption.text}</p>
              <button className="room-icon" onClick={() => setCaptionShut(caption.title)} aria-label="Hide this note">
                <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          )
        )}
        {view === 'board' && !caption && !match && <Hint />}
        {view === 'ride' && state.mount !== null && <Mount stage={stage} state={state} />}
      </Dock>
    </>
  )
}

function Hint() {
  return (
    <p className="room-hint">
      <span className="fine">Walk with W A S D or the arrows. Drag to look around.</span>
      <span className="touch">Walk with the stick. Drag to look around.</span>
    </p>
  )
}

function Mount({ stage, state }: { stage: Stage; state: StageState }) {
  const { color, type } = PIECES[state.mount!]
  return (
    <div className="room-mount">
      <button className="room-text" onClick={() => stage.go('ride', stage.nextMount(-1))} aria-label="Previous piece">
        ‹
      </button>
      <span>
        Riding a {color === 'w' ? 'white' : 'black'} {PIECE_NAMES[type]}
      </span>
      <button className="room-text" onClick={() => stage.go('ride', stage.nextMount(1))} aria-label="Next piece">
        ›
      </button>
    </div>
  )
}

function MatchStatus({ state }: { state: StageState }) {
  const match = state.match!
  const side = match.side === 'w' ? 'White' : 'Black'
  const text =
    match.error ??
    match.result ??
    (match.thinking || state.turn !== match.side ? 'Stockfish is thinking…' : match.chosen ? 'Now pick a marked square.' : `Your move. You are ${side}: pick a piece.`)
  return (
    <p className={`room-status ${match.result ? 'over' : ''}`} role="status">
      {text}
    </p>
  )
}

function Promote({ onPick }: { onPick: (piece: Promotion | null) => void }) {
  return (
    <div className="room-promote" role="dialog" aria-label="Choose a piece">
      <p>Promote to</p>
      {(['q', 'r', 'b', 'n'] as const).map((p) => (
        <button key={p} className="room-text strong" autoFocus={p === 'q'} onClick={() => onPick(p)}>
          {PIECE_NAMES[p]}
        </button>
      ))}
      <button className="room-text" onClick={() => onPick(null)}>
        Cancel
      </button>
    </div>
  )
}

/** A thumb stick for walking on touch screens. */
function Stick({ stage }: { stage: Stage }) {
  const [at, setAt] = useState({ x: 0, y: 0 })
  const move = (e: Press<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const box = e.currentTarget.getBoundingClientRect()
    let x = ((e.clientX - box.left) / box.width) * 2 - 1
    let y = 1 - ((e.clientY - box.top) / box.height) * 2
    const l = Math.max(1, Math.hypot(x, y))
    x /= l
    y /= l
    stage.walker.stick.x = x
    stage.walker.stick.y = y
    setAt({ x, y })
  }
  const end = () => {
    stage.walker.stick.x = stage.walker.stick.y = 0
    setAt({ x: 0, y: 0 })
  }
  return (
    <div
      className="room-stick"
      aria-hidden="true"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        move(e)
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div style={{ transform: `translate(${at.x * 34}px, ${-at.y * 34}px)` }} />
    </div>
  )
}
