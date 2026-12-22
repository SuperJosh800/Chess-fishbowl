import { useEffect, useRef, type ReactNode } from 'react'
import { LAST_PLY, MOMENTS, QUOTES, RECONSTRUCTED, REPORTED, SOURCES } from './game'
import type { Stage, StageState } from './version'

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    close.current?.focus()
  }, [])
  return (
    <aside className="room-panel" aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button ref={close} className="room-icon" onClick={onClose} aria-label="Close">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      <div className="room-scroll">{children}</div>
    </aside>
  )
}

export function MovesPanel({ stage, state, onClose }: { stage: Stage; state: StageState; onClose: () => void }) {
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    // Newer browsers return a promise here, which must not become the effect's clean-up.
    void current.current?.scrollIntoView({ block: 'nearest' })
  }, [state.index])
  const rows: number[] = []
  for (let i = 0; i < state.sans.length; i += 2) rows.push(i)
  const cell = (ply: number) =>
    ply <= state.sans.length && (
      <button
        ref={state.index === ply ? current : undefined}
        className={`room-move ${state.index === ply ? 'on' : ''} ${state.match && ply > state.match.base ? 'yours' : ''} ${!state.match && MOMENTS.some((m) => m.ply === ply) ? 'key' : ''}`}
        onClick={() => stage.show.jump(ply)}
      >
        {state.sans[ply - 1]}
      </button>
    )
  return (
    <Panel title={state.match ? 'Your game' : 'Moves'} onClose={onClose}>
      {!state.match && (
        <ol className="room-moments">
          {MOMENTS.map((m, i) => (
            <li key={m.title}>
              <button className={state.moment === m ? 'on' : ''} onClick={() => stage.show.openMoment(i)}>
                <small>{m.epilogue ? 'After' : m.ply === 0 ? 'Start' : `Move ${Math.ceil(m.ply / 2)}`}</small>
                {m.short}
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="room-moves">
        {rows.map((i) => (
          <div key={i}>
            <span>{i / 2 + 1}</span>
            {cell(i + 1)}
            {cell(i + 2)}
          </div>
        ))}
        {!state.match && state.sans.length === LAST_PLY && <p>White resigned. 0-1</p>}
      </div>
    </Panel>
  )
}

export function AboutPanel({ onClose }: { onClose: () => void }) {
  return (
    <Panel title="About this room" onClose={onClose}>
      <p>
        Ding Liren against Gukesh D, World Championship 2024, game 14. Singapore, 12 December 2024. Black won in 58 moves and
        took the title.
      </p>
      <h3>What was reported</h3>
      <ul>
        {REPORTED.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <h3>What we made up</h3>
      <ul>
        {RECONSTRUCTED.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      <h3>In their words</h3>
      {QUOTES.map((q) => (
        <blockquote key={q.who}>
          “{q.text}”
          <footer>
            {q.who}, <a href={q.url} target="_blank" rel="noreferrer">{q.source}</a>
          </footer>
        </blockquote>
      ))}
      <h3>Sources</h3>
      <ul className="room-links">
        {SOURCES.map((s) => (
          <li key={s.url}>
            <a href={s.url} target="_blank" rel="noreferrer">
              {s.name}
            </a>
          </li>
        ))}
      </ul>
      <h3>Keys</h3>
      <dl className="room-help">
        <dt>← →</dt><dd>Move by move</dd>
        <dt>↑ ↓</dt><dd>Key moments</dd>
        <dt>Space</dt><dd>Play or pause</dd>
        <dt>1 to 7</dt><dd>Ways to look</dd>
        <dt>W A S D, arrows</dt><dd>Walk, on the board. Shift to run</dd>
        <dt>, and .</dt><dd>Move by move, also on the board</dd>
      </dl>
    </Panel>
  )
}
