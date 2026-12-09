// Talks to Stockfish (running in a Web Worker) over the UCI text protocol.

export type Score = { cp: number } | { mate: number }

export type EngineLine = {
  /** Score from White's point of view. */
  score: Score
  /** Principal variation in UCI notation, e.g. ["e2e4", "e7e5"]. */
  pv: string[]
}

const ENGINE_URL = `${import.meta.env.BASE_URL}stockfish/stockfish-19-lite-single.js`

export class Engine {
  private worker: Worker
  private listener: ((line: string) => void) | null = null
  private queue: Promise<unknown>
  private ready: Promise<void>

  constructor() {
    this.worker = new Worker(ENGINE_URL)
    this.worker.onmessage = (e: MessageEvent<string>) => this.listener?.(e.data)
    this.ready = this.send(['uci', 'isready'], 'readyok').then(() => undefined)
    this.queue = this.ready
  }

  /** Analyses a position and returns the top `multipv` lines, best first. */
  analyse(fen: string, depth: number, multipv = 1): Promise<EngineLine[]> {
    const job = this.queue.then(async () => {
      const whiteToMove = fen.split(' ')[1] === 'w'
      const lines = new Map<number, EngineLine>()
      await this.send(
        [`setoption name MultiPV value ${multipv}`, `position fen ${fen}`, `go depth ${depth}`],
        'bestmove',
        (line) => {
          const parsed = parseInfo(line, whiteToMove)
          if (parsed) lines.set(parsed.multipv, parsed.line)
        },
      )
      return [...lines.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l)
    })
    this.queue = job.catch(() => undefined)
    return job
  }

  terminate() {
    this.worker.terminate()
  }

  private send(commands: string[], until: string, onLine?: (line: string) => void) {
    return new Promise<void>((resolve) => {
      this.listener = (line) => {
        onLine?.(line)
        if (line.startsWith(until)) {
          this.listener = null
          resolve()
        }
      }
      for (const command of commands) this.worker.postMessage(command)
    })
  }
}

function parseInfo(line: string, whiteToMove: boolean) {
  if (!line.startsWith('info ') || !line.includes(' pv ')) return null
  const multipv = Number(/ multipv (\d+)/.exec(line)?.[1] ?? 1)
  const score = / score (cp|mate) (-?\d+)/.exec(line)
  if (!score) return null
  // Stockfish reports scores for the side to move; flip so positive always favours White.
  const sign = whiteToMove ? 1 : -1
  const value = Number(score[2]) * sign
  return {
    multipv,
    line: {
      score: score[1] === 'cp' ? { cp: value } : { mate: value },
      pv: line.split(' pv ')[1].trim().split(' '),
    } satisfies EngineLine,
  }
}
