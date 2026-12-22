import { useMemo, type ReactNode } from 'react'
import { formatScore, whiteWinChance } from '../lib/review'
import { EVALS, LAST_PLY, MOMENTS, moveLabel, SANS } from './game'
import { LAST_INDEX, SPEEDS } from './show'
import type { Stage, StageState } from './version'

const ICONS = {
  start: 'M6 5v14M19 5 9 12l10 7z',
  back: 'M16 5 6 12l10 7z',
  play: 'M7 4.5v15l12-7.5z',
  pause: 'M8 5v14M16 5v14',
  next: 'M8 5l10 7-10 7z',
}

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d={ICONS[name]} fill={name === 'pause' ? 'none' : 'currentColor'} stroke="currentColor" strokeWidth={name === 'pause' ? 3.4 : 2.2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Name of a place on the timeline, for the label and for screen readers. */
export function placeName(state: StageState) {
  if (!state.match && state.index > LAST_PLY) return MOMENTS.find((m) => m === state.moment)?.short ?? 'After the game'
  return state.index === 0 ? 'Start' : state.label
}

/** Timeline, playback and the ways into the story and free play. */
export function Dock({ stage, state, children }: { stage: Stage; state: StageState; children?: ReactNode }) {
  const { show } = stage
  const { match } = state
  const graph = useMemo(() => {
    const points = EVALS.map((e, i) => `${((i / LAST_INDEX) * 100).toFixed(2)},${(100 - whiteWinChance(e.score)).toFixed(1)}`)
    return `M0,100 L${points.join(' L')} L${((LAST_PLY / LAST_INDEX) * 100).toFixed(2)},100 Z`
  }, [])
  const share = (index: number) => (index / Math.max(1, state.lastIndex)) * 100

  return (
    <div className="room-dock">
      {children}
      <div className={`room-scrub ${match ? 'plain' : ''}`}>
        {!match && (
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <path d={graph} />
          </svg>
        )}
        <div className="room-played" style={{ width: `${share(state.index)}%` }} />
        <input
          type="range"
          min={0}
          max={state.lastIndex}
          value={state.index}
          aria-label="Position in the game"
          aria-valuetext={placeName(state)}
          onChange={(e) => show.jump(Number(e.target.value))}
        />
        {!match &&
          MOMENTS.map((m, i) => {
            const at = m.epilogue ? LAST_PLY + 1 + ['grief', 'reset', 'raised'].indexOf(m.epilogue) : m.ply
            return (
              <button
                key={m.title}
                className={`room-tick ${state.moment === m ? 'on' : ''}`}
                style={{ left: `${share(at)}%` }}
                title={`${m.ply && !m.epilogue ? `${moveLabel(m.ply, SANS[m.ply - 1])} · ` : ''}${m.short}`}
                aria-label={m.short}
                tabIndex={-1}
                onClick={() => show.openMoment(i)}
              />
            )
          })}
      </div>
      <div className="room-bar">
        <div className="room-now" aria-live="polite">
          <b>{placeName(state)}</b>
          <span title="Stockfish 19. Plus is better for White.">{state.score ? formatScore(state.score) : match?.result ? '' : '…'}</span>
        </div>
        <div className="room-keys">
          <button className="room-icon" onClick={() => show.jump(match ? match.base : 0)} aria-label="Go to the start" title="Start">
            <Icon name="start" />
          </button>
          <button className="room-icon" onClick={() => show.step(-1)} disabled={state.index === 0} aria-label="Back one move" title="Back one move">
            <Icon name="back" />
          </button>
          {!match && (
            <button className="room-icon main" onClick={() => show.togglePlay()} aria-label={state.playing ? 'Pause' : 'Play'} title={state.playing ? 'Pause' : 'Play'}>
              <Icon name={state.playing ? 'pause' : 'play'} />
            </button>
          )}
          <button className="room-icon" onClick={() => show.step(1)} disabled={state.index >= state.lastIndex} aria-label="Forward one move" title="Forward one move">
            <Icon name="next" />
          </button>
          {!match && (
            <button className="room-text speed" onClick={() => show.setSpeed(SPEEDS[(SPEEDS.indexOf(state.speed) + 1) % SPEEDS.length])} aria-label={`Speed ${state.speed} times`} title="Speed">
              {state.speed}×
            </button>
          )}
        </div>
        <div className="room-ways">
          {match ? (
            <>
              <button className="room-text" onClick={() => show.undo()} disabled={!state.canUndo}>
                Take back
              </button>
              <button className="room-text strong" onClick={() => show.leaveMatch()}>
                Real game
              </button>
            </>
          ) : (
            <>
              {state.story ? (
                <button className="room-text strong" onClick={() => show.endStory()}>
                  Stop the story
                </button>
              ) : (
                <button className="room-text strong" onClick={() => show.playStory()}>
                  Play the story
                </button>
              )}
              <PlayFromHere stage={stage} />
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function PlayFromHere({ stage }: { stage: Stage }) {
  const take = (side: 'w' | 'b') => {
    stage.show.startMatch(side)
    const { view } = stage.getState()
    // Sit down in the chair, unless the visitor is already down on the board.
    if (view === 'overhead') stage.go('overhead')
    else if (view !== 'board' && view !== 'ride') stage.go(side === 'w' ? 'white' : 'black')
  }
  return (
    <details className="room-menu" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && e.currentTarget.removeAttribute('open')}>
      <summary className="room-text">Play from here</summary>
      <div>
        <p>Take a side against Stockfish</p>
        <button className="room-text" onClick={() => take('w')}>
          White, for Ding
        </button>
        <button className="room-text" onClick={() => take('b')}>
          Black, for Gukesh
        </button>
      </div>
    </details>
  )
}
