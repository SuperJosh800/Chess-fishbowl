// Talks to Stockfish over the UCI text protocol. In the browser Stockfish runs in a Web Worker;
// on the server it is a native process (see server/stockfish.ts).

export type Score = { cp: number } | { mate: number }

export type EngineLine = {
  /** Score from White's point of view. */
  score: Score
  /** Principal variation in UCI notation, e.g. ["e2e4", "e7e5"]. */
  pv: string[]
}

/** How the engine's text protocol reaches Stockfish. */
export type Transport = {
  post: (command: string) => void
  onLine: (listener: (line: string) => void) => void
  terminate: () => void
}

function workerTransport(): Transport {
  const worker = new Worker(`${import.meta.env.BASE_URL}stockfish/stockfish-19-lite-single.js`)
  return {
    post: (command) => worker.postMessage(command),
    onLine: (listener) => (worker.onmessage = (e: MessageEvent<string>) => listener(e.data)),
    terminate: () => worker.terminate(),
  }
}

export class Engine {
  private transport: Transport
  private listener: ((line: string) => void) | null = null
  private queue: Promise<unknown>
  /** Bumped by stop(), so analyses queued before it are skipped. */
  private generation = 0

  /** `setup` holds extra UCI commands sent once at start, such as thread and hash limits. */
  constructor(transport: Transport = workerTransport(), setup: string[] = []) {
    this.transport = transport
    transport.onLine((line) => this.listener?.(line))
    this.queue = this.send(['uci', ...setup, 'isready'], 'readyok')
  }

  /** Analyses a position and returns the top `multipv` lines, best first. */
  analyse(fen: string, depth: number, multipv = 1): Promise<EngineLine[]> {
    const generation = this.generation
    const job = this.queue.then(async () => {
      if (generation !== this.generation) return []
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

  /** Cuts the running analysis short and drops any still queued; they resolve early or with no lines. */
  stop() {
    this.generation++
    this.transport.post('stop')
  }

  terminate() {
    this.transport.terminate()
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
      for (const command of commands) this.transport.post(command)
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
