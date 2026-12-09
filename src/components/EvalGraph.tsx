import { LABELS, whiteWinChance, type MoveReview } from '../lib/review'

type Props = { moves: MoveReview[]; current: number; onPick: (ply: number) => void }

const W = 300
const H = 70

/** White's win chance over the game: white area below the line, dark above. */
export function EvalGraph({ moves, current, onPick }: Props) {
  if (moves.length === 0) return null
  const step = W / Math.max(1, moves.length - 1)
  const pts = moves.map((m, i) => [i * step, H - (whiteWinChance(m.evalAfter) / 100) * H] as const)
  const area = `M0,${H} ${pts.map(([x, y]) => `L${x},${y}`).join(' ')} L${W},${H} Z`
  const marked = moves.filter((m) => ['mistake', 'blunder', 'miss', 'brilliant', 'great'].includes(m.label))

  return (
    <svg
      className="graph"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect()
        onPick(Math.round(((e.clientX - box.left) / box.width) * (moves.length - 1)))
      }}
    >
      <rect width={W} height={H} style={{ fill: 'var(--eval-black)' }} />
      <path d={area} style={{ fill: 'var(--eval-white)' }} />
      <line x1={0} x2={W} y1={H / 2} y2={H / 2} style={{ stroke: 'var(--muted)' }} strokeWidth={0.5} />
      {current >= 0 && <line x1={current * step} x2={current * step} y1={0} y2={H} style={{ stroke: 'var(--accent)' }} strokeWidth={1.5} />}
      {marked.map((m) => (
        <circle key={m.ply} cx={m.ply * step} cy={pts[m.ply][1]} r={2.5} fill={LABELS[m.label].color} />
      ))}
    </svg>
  )
}
