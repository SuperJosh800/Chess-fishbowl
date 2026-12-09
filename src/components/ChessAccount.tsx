import { useState } from 'react'
import { setMyChessUsername, type Me } from '../lib/api'

type Props = { current: string | null; onSaved: (me: Me) => void; onCancel?: () => void }

/** Lets an approved user link the chess.com account the server should auto-review. */
export function ChessAccount({ current, onSaved, onCancel }: Props) {
  const [name, setName] = useState(current ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      onSaved(await setMyChessUsername(name))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="panel my-games">
      <h2>{current ? 'Change your chess.com account' : 'Turn on auto review'}</h2>
      <p className="muted small">
        You have auto review. Add your chess.com username and the server will analyse your new games automatically.
      </p>
      <form className="search" onSubmit={save}>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="your chess.com username"
          autoCapitalize="off"
          spellCheck={false}
          required
        />
        <button disabled={saving}>{saving ? 'Checking…' : 'Save'}</button>
        {onCancel && (
          <button type="button" className="secondary" onClick={onCancel}>Cancel</button>
        )}
      </form>
      {error && <p className="error">{error}</p>}
    </section>
  )
}
