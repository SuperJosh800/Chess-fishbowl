import { useState } from 'react'
import { MODES } from '../lib/chesscom'

const SAVED = 'fishbowl.hiddenModes'

/** Game modes the player has hidden from the game lists, remembered in this browser. */
export function useHiddenModes() {
  const [hidden, setHidden] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(SAVED) ?? '[]') as string[]
    } catch {
      return []
    }
  })
  function toggle(mode: string) {
    const next = hidden.includes(mode) ? hidden.filter((m) => m !== mode) : [...hidden, mode]
    localStorage.setItem(SAVED, JSON.stringify(next))
    setHidden(next)
  }
  return [hidden, toggle] as const
}

/** A row of mode chips; a dimmed chip's games are hidden. */
export function ModeFilter({ hidden, onToggle }: { hidden: string[]; onToggle: (mode: string) => void }) {
  return (
    <div className="mode-filter" role="group" aria-label="Show game modes">
      <span className="muted small">Show:</span>
      {Object.entries(MODES).map(([key, info]) => {
        const on = !hidden.includes(key)
        return (
          <button
            key={key}
            className={`mode-chip ${on ? 'on' : ''}`}
            style={{ color: info.color, borderColor: info.color }}
            aria-pressed={on}
            onClick={() => onToggle(key)}
          >
            {info.icon} {info.name}
          </button>
        )
      })}
    </div>
  )
}

/** Says how many games the filter is hiding, so an empty-looking list isn't a mystery. */
export function HiddenNote({ total, shown }: { total: number; shown: number }) {
  if (shown === total) return null
  return (
    <p className="muted small">
      Hiding {total - shown} of {total} games by mode.
    </p>
  )
}
