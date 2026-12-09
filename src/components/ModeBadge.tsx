import { MODES } from '../lib/chesscom'

/** A small coloured label for the game mode: Bullet, Blitz, Rapid or Daily. */
export function ModeBadge({ mode, large = false }: { mode: string; large?: boolean }) {
  const info = MODES[mode]
  if (!info) return null
  return (
    <span className={`mode-badge ${large ? 'large' : ''}`} style={{ color: info.color, borderColor: info.color }}>
      {info.icon} {info.name}
    </span>
  )
}
