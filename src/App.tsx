import { useState } from 'react'
import { GameList } from './components/GameList'
import { Review } from './components/Review'
import { Drills } from './components/Drills'
import type { GameSummary } from './lib/chesscom'
import { dueDrills } from './lib/drills'

type View = { name: 'games' } | { name: 'review'; game: GameSummary } | { name: 'drills' }

const THEMES = { neon: 'Neon', aquarium: 'Aquarium', paper: 'Paper', mono: 'Mono' }
type Theme = keyof typeof THEMES

function initialTheme(): Theme {
  const saved = localStorage.getItem('fishbowl.theme')
  return saved && saved in THEMES ? (saved as Theme) : 'neon'
}

export default function App() {
  const [view, setView] = useState<View>({ name: 'games' })
  const [theme, setThemeState] = useState(initialTheme)
  const due = view.name === 'drills' ? 0 : dueDrills().length

  // Set before rendering so the board's arrows pick up the new theme colour on this render.
  document.documentElement.dataset.theme = theme
  function setTheme(next: Theme) {
    localStorage.setItem('fishbowl.theme', next)
    setThemeState(next)
  }

  return (
    <div className="app">
      <header>
        <button className="logo" onClick={() => setView({ name: 'games' })}>
          🐟 Chess Fishbowl
        </button>
        <nav>
          <button className={view.name !== 'drills' ? 'active' : ''} onClick={() => setView({ name: 'games' })}>
            Review
          </button>
          <button className={view.name === 'drills' ? 'active' : ''} onClick={() => setView({ name: 'drills' })}>
            Practice {due > 0 && <span className="pill">{due}</span>}
          </button>
          <select value={theme} onChange={(e) => setTheme(e.target.value as Theme)} aria-label="Theme">
            {Object.entries(THEMES).map(([key, name]) => (
              <option key={key} value={key}>{name}</option>
            ))}
          </select>
        </nav>
      </header>
      <main>
        {view.name === 'games' && <GameList onPick={(game) => setView({ name: 'review', game })} />}
        {view.name === 'review' && (
          <Review game={view.game} onBack={() => setView({ name: 'games' })} onPractice={() => setView({ name: 'drills' })} />
        )}
        {view.name === 'drills' && <Drills onBack={() => setView({ name: 'games' })} />}
      </main>
    </div>
  )
}
