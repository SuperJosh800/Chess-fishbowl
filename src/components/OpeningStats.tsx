import { useEffect, useState } from 'react'
import { fetchStats, SOURCES, total, type DbResult, type Source } from '../lib/explorer'

const SAVED = 'fishbowl.explorerSource'

/** `onPlay` gets the move in SAN: Lichess writes castling as king-takes-rook, which SAN avoids. */
type Props = { fen: string; onPlay: (san: string) => void }

/** How often players in a database chose each move from this position, and how those games ended. */
export function OpeningStats({ fen, onPlay }: Props) {
  const [source, setSource] = useState<Source>(() => {
    const saved = localStorage.getItem(SAVED)
    return saved && saved in SOURCES ? (saved as Source) : 'masters'
  })
  const [result, setResult] = useState<{ key: string; data?: DbResult; error?: string } | null>(null)
  const key = `${source} ${fen}`

  useEffect(() => {
    let alive = true
    fetchStats(fen, source)
      .then((data) => alive && setResult({ key, data }))
      .catch((e) => alive && setResult({ key, error: e instanceof Error ? e.message : String(e) }))
    return () => {
      alive = false
    }
  }, [fen, source, key])

  function pick(next: Source) {
    localStorage.setItem(SAVED, next)
    setSource(next)
  }

  const current = result?.key === key ? result : null
  const games = current?.data ? total(current.data) : 0

  return (
    <div className="db">
      <div className="db-head">
        <span className="muted small">Games from</span>
        <select value={source} onChange={(e) => pick(e.target.value as Source)} aria-label="Games database">
          {Object.entries(SOURCES).map(([k, s]) => (
            <option key={k} value={k}>{s.name}</option>
          ))}
        </select>
      </div>
      {!current ? (
        <p className="muted small">Loading…</p>
      ) : current.error ? (
        <p className="muted small">{current.error}</p>
      ) : games === 0 || !current.data?.moves.length ? (
        <p className="muted small">No games in this database reach this position.</p>
      ) : (
        <>
          <table className="db-moves">
            <tbody>
              {current.data.moves.map((m) => {
                const n = total(m)
                return (
                  <tr key={m.uci} onClick={() => onPlay(m.san)} title={`Play ${m.san}`}>
                    <td><button className="link db-san">{m.san}</button></td>
                    <td className="db-pct">{pct(n, games)}%</td>
                    <td className="db-count">{count(n)}</td>
                    <td className="db-bar-cell"><ResultBar w={m.white} d={m.draws} b={m.black} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="muted small">
            {count(games)} games reached this position{source === 'masters' ? ' in over-the-board master games (2200+)' : ' on Lichess (blitz, rapid and classical)'}. The bar shows White wins, draws and Black wins.
          </p>
        </>
      )}
    </div>
  )
}

function ResultBar({ w, d, b }: { w: number; d: number; b: number }) {
  const n = w + d + b || 1
  const parts = [
    ['white', w],
    ['draw', d],
    ['black', b],
  ] as const
  return (
    <div className="db-bar" aria-label={`White ${pct(w, n)}%, draws ${pct(d, n)}%, Black ${pct(b, n)}%`}>
      {parts.map(([cls, v]) => (
        <span key={cls} className={cls} style={{ width: `${(v / n) * 100}%` }}>
          {v / n >= 0.14 ? `${pct(v, n)}%` : ''}
        </span>
      ))}
    </div>
  )
}

const pct = (part: number, whole: number) => Math.round((part / whole) * 100)

function count(n: number) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`
  return n.toLocaleString()
}
