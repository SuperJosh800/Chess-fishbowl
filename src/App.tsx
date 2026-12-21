import { lazy, Suspense, useEffect, useState } from 'react'
import { GameList } from './components/GameList'
import { MyGames } from './components/MyGames'
import { ChessAccount } from './components/ChessAccount'
import { Admin } from './components/Admin'
import { Openings } from './components/Openings'
import { OpeningExplorer } from './components/OpeningExplorer'
import { fetchMe, fetchStoredReview, type Me } from './lib/api'
import { ExtensionPanel } from './components/ExtensionPanel'
import { Review } from './components/Review'
import { Drills } from './components/Drills'
import { ModeFilter, useHiddenModes } from './components/ModeFilter'
import { findGame, type GameSummary } from './lib/chesscom'
import { dueDrills } from './lib/drills'

type View =
  | { name: 'games' }
  | { name: 'review'; game: GameSummary; stored?: boolean }
  | { name: 'drills' }
  | { name: 'admin' }
  | { name: 'openings' }
  | { name: 'room' }

// three.js is large, so the 3D game only loads when somebody opens it.
const RoomView = lazy(() => import('./room/RoomView'))

const THEMES = { neon: 'Neon', aquarium: 'Aquarium', paper: 'Paper', mono: 'Mono' }
type Theme = keyof typeof THEMES

function initialTheme(): Theme {
  const saved = localStorage.getItem('fishbowl.theme')
  return saved && saved in THEMES ? (saved as Theme) : 'neon'
}

export default function App() {
  const [view, setView] = useState<View>(() => ({ name: new URLSearchParams(location.search).has('room') ? 'room' : 'games' }))
  const [theme, setThemeState] = useState(initialTheme)
  const [me, setMe] = useState<Me | null>(null)
  const [editingAccount, setEditingAccount] = useState(false)
  const [hiddenModes, toggleMode] = useHiddenModes()
  const due = view.name === 'drills' ? 0 : dueDrills().length

  useEffect(() => {
    void fetchMe().then(setMe)
  }, [])

  // The browser extension opens /?game=<chess.com link>&white=..&black=..&date=..
  const [linkNote, setLinkNote] = useState('')
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const gameUrl = params.get('game')
    if (!gameUrl) return
    history.replaceState(null, '', location.pathname)
    setLinkNote('Finding that game on chess.com…')
    void (async () => {
      try {
        const me = await fetchMe()
        const mine = me?.chessUsername ?? localStorage.getItem('fishbowl.username') ?? ''
        const players = [params.get('white') ?? '', params.get('black') ?? '']
        const game = await findGame(gameUrl, players, params.get('date'), mine)
        // Use the server's deep review when it already has one.
        const stored = await fetchStoredReview(game.url).then(() => true, () => false)
        setLinkNote('')
        setView({ name: 'review', game, stored })
      } catch (e) {
        setLinkNote(e instanceof Error ? e.message : String(e))
      }
    })()
  }, [])

  function openRoom() {
    history.replaceState(null, '', `${location.pathname}?room=1`)
    setView({ name: 'room' })
  }
  function leaveRoom() {
    history.replaceState(null, '', location.pathname)
    setView({ name: 'games' })
  }

  // Set before rendering so the board's arrows pick up the new theme colour on this render.
  document.documentElement.dataset.theme = theme
  function setTheme(next: Theme) {
    localStorage.setItem('fishbowl.theme', next)
    setThemeState(next)
  }

  if (view.name === 'room') {
    return (
      <Suspense fallback={null}>
        <RoomView onExit={leaveRoom} />
      </Suspense>
    )
  }

  return (
    <div className="app">
      <header>
        <button className="logo" onClick={() => setView({ name: 'games' })}>
          🐟 Chess Fishbowl
        </button>
        <nav>
          <button className={view.name === 'games' || view.name === 'review' ? 'active' : ''} onClick={() => setView({ name: 'games' })}>
            Review
          </button>
          <button className={view.name === 'openings' ? 'active' : ''} onClick={() => setView({ name: 'openings' })}>
            Openings
          </button>
          <button className={view.name === 'drills' ? 'active' : ''} onClick={() => setView({ name: 'drills' })}>
            Practice {due > 0 && <span className="pill">{due}</span>}
          </button>
          <button onClick={openRoom}>3D game</button>
          {me?.isAdmin && (
            <button className={view.name === 'admin' ? 'active' : ''} onClick={() => setView({ name: 'admin' })}>
              Admin
            </button>
          )}
          <select value={theme} onChange={(e) => setTheme(e.target.value as Theme)} aria-label="Theme">
            {Object.entries(THEMES).map(([key, name]) => (
              <option key={key} value={key}>{name}</option>
            ))}
          </select>
        </nav>
      </header>
      <main>
        {view.name === 'games' && (
          <>
            <ModeFilter hidden={hiddenModes} onToggle={toggleMode} />
            {linkNote && (
              <section className="panel my-games">
                <p>{linkNote}</p>
              </section>
            )}
            {me?.approved && (!me.chessUsername || editingAccount) && (
              <ChessAccount
                current={me.chessUsername}
                onSaved={(next) => {
                  setMe(next)
                  setEditingAccount(false)
                }}
                onCancel={me.chessUsername ? () => setEditingAccount(false) : undefined}
              />
            )}
            {me?.chessUsername && !editingAccount && (
              <MyGames
                key={me.chessUsername}
                username={me.chessUsername}
                depth={me.depth ?? 22}
                onPick={(game, stored) => setView({ name: 'review', game, stored })}
                onChangeAccount={() => setEditingAccount(true)}
                hidden={hiddenModes}
              />
            )}
            <GameList onPick={(game) => setView({ name: 'review', game })} hidden={hiddenModes} />
            <ExtensionPanel />
          </>
        )}
        {view.name === 'admin' && <Admin />}
        {view.name === 'openings' && (
          <>
            <OpeningExplorer />
            <Openings
              defaultUsername={me?.chessUsername ?? localStorage.getItem('fishbowl.username') ?? ''}
              onPractice={() => setView({ name: 'drills' })}
            />
          </>
        )}
        {view.name === 'review' && (
          <Review game={view.game} stored={view.stored} onBack={() => setView({ name: 'games' })} onPractice={() => setView({ name: 'drills' })} />
        )}
        {view.name === 'drills' && <Drills onBack={() => setView({ name: 'games' })} />}
      </main>
    </div>
  )
}
