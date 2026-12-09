import { useEffect, useState } from 'react'
import { approveUser, fetchTiming, listApproved, removeApproved, type ApprovedUser, type DepthTiming } from '../lib/api'

/** Must match DEPTHS in server/db.ts. Each step of 2 roughly doubles the server time per game. */
const DEPTHS = [18, 20, 22, 24, 26]
const DEPTH_NOTE: Record<number, string> = { 18: 'fast', 20: '', 22: 'default', 24: 'slow', 26: 'very slow' }

/** Lets the admin choose who gets server-side auto review and how deep. Users add their own chess.com account. */
export function Admin() {
  const [users, setUsers] = useState<ApprovedUser[]>([])
  const [email, setEmail] = useState('')
  const [depth, setDepth] = useState(22)
  const [error, setError] = useState('')
  const [timing, setTiming] = useState<DepthTiming[]>([])

  const run = (p: Promise<ApprovedUser[]>) =>
    p.then((u) => {
      setUsers(u)
      setError('')
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)))

  useEffect(() => {
    void run(listApproved())
    fetchTiming().then(setTiming).catch(() => {})
  }, [])

  function add(e: React.FormEvent) {
    e.preventDefault()
    void run(approveUser(email, depth)).then(() => {
      setEmail('')
      setDepth(22)
    })
  }

  return (
    <section className="panel admin">
      <h2>Auto review access</h2>
      <p className="muted small">
        People listed here get their chess.com games analysed by the server. They add their own chess.com account
        after logging in. They still need to be allowed into the site in Cloudflare Access with the same email.
      </p>
      <form className="admin-form" onSubmit={add}>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="their email" required />
        <DepthSelect value={depth} onChange={setDepth} />
        <button>Give access</button>
      </form>
      {error && <p className="error">{error}</p>}
      <table className="admin-users">
        <thead>
          <tr>
            <th>Email</th>
            <th>chess.com</th>
            <th>Depth</th>
            <th>Reviewed</th>
            <th>Avg time</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.email}>
              <td>{u.email}</td>
              <td>{u.chess_username || <span className="muted">not added yet</span>}</td>
              <td>
                <DepthSelect value={u.depth} onChange={(d) => void run(approveUser(u.email, d))} />
              </td>
              <td>
                {u.done}
                {u.queued > 0 && <span className="muted"> (+{u.queued} queued)</span>}
              </td>
              <td>{u.avg_ms == null ? <span className="muted">–</span> : formatDuration(u.avg_ms)}</td>
              <td>
                <button className="secondary" onClick={() => void run(removeApproved(u.email))}>Remove</button>
              </td>
            </tr>
          ))}
          {users.length === 0 && (
            <tr>
              <td colSpan={6} className="muted">Nobody yet. Add yourself first.</td>
            </tr>
          )}
        </tbody>
      </table>

      <h3>Server speed</h3>
      {timing.length === 0 ? (
        <p className="muted small">No games reviewed by the server yet.</p>
      ) : (
        <table className="admin-users">
          <thead>
            <tr>
              <th>Depth</th>
              <th>Games</th>
              <th>Avg time per game</th>
            </tr>
          </thead>
          <tbody>
            {timing.map((t) => (
              <tr key={t.depth ?? 'unknown'}>
                <td>{t.depth ?? '?'}</td>
                <td>{t.games}</td>
                <td>{formatDuration(t.avg_ms)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

function DepthSelect({ value, onChange }: { value: number; onChange: (depth: number) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label="Stockfish depth">
      {DEPTHS.map((d) => (
        <option key={d} value={d}>
          Depth {d}{DEPTH_NOTE[d] ? ` (${DEPTH_NOTE[d]})` : ''}
        </option>
      ))}
    </select>
  )
}

function formatDuration(ms: number) {
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const m = Math.floor(seconds / 60)
  return `${m}m ${String(seconds % 60).padStart(2, '0')}s`
}
