// Serves the built site and the API for approved users. Cloudflare Access sits in front and logs
// people in; this server checks the signed token Access attaches to every request.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createPublicKey, verify, type KeyObject } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { ADMIN_EMAIL, DEFAULT_DEPTH, DEPTHS, gamesFor, getGame, getUser, listUsers, queueGame, removeUser, saveUser, setChessUsername, timingByDepth } from './db.ts'
import { fetchRecentGames } from '../src/lib/chesscom.ts'

const PORT = Number(process.env.PORT ?? 8080)
const STATIC_DIR = process.env.STATIC_DIR ?? 'dist'
/** e.g. patient-mud-4764.cloudflareaccess.com */
const TEAM_DOMAIN = process.env.CF_TEAM_DOMAIN ?? ''
/** The Access application's "Application Audience (AUD) Tag". Optional but recommended. */
const ACCESS_AUD = process.env.CF_ACCESS_AUD ?? ''
/** Local testing only: treat every request as this email when no Access team is configured. */
const DEV_EMAIL = process.env.DEV_EMAIL ?? ''

/** Same as the worker's setting: how many recent games a check looks at. */
const RECENT_GAMES = Number(process.env.RECENT_GAMES ?? 20)
/** "Check for new games" may run once a minute per person, to stay polite to chess.com. */
const lastCheck = new Map<string, number>()

/** A free personal token from lichess.org/account/oauth/token (no scopes); Lichess's player database needs one. */
const LICHESS_TOKEN = process.env.LICHESS_TOKEN ?? ''
/** Explorer answers by query. Positions rarely change, so the oldest are dropped only when it is full. */
const explorerCache = new Map<string, string>()
const EXPLORER_CACHE_SIZE = 5000
/** Lichess asks for one request at a time. */
let explorerQueue: Promise<unknown> = Promise.resolve()

let keys = new Map<string, KeyObject>()

async function loadKeys() {
  const res = await fetch(`https://${TEAM_DOMAIN}/cdn-cgi/access/certs`)
  const { keys: jwks } = (await res.json()) as { keys: (JsonWebKey & { kid: string })[] }
  keys = new Map(jwks.map((k) => [k.kid, createPublicKey({ key: k, format: 'jwk' })]))
}

/** Returns the logged-in email, or null when the request has no valid Access token. */
async function emailFor(req: IncomingMessage): Promise<string | null> {
  if (!TEAM_DOMAIN) return DEV_EMAIL ? DEV_EMAIL.toLowerCase() : null
  const token = req.headers['cf-access-jwt-assertion']
  if (typeof token !== 'string') return null
  const [head, body, sig] = token.split('.')
  if (!head || !body || !sig) return null
  try {
    const header = JSON.parse(Buffer.from(head, 'base64url').toString()) as { kid: string; alg: string }
    if (header.alg !== 'RS256') return null
    if (!keys.has(header.kid)) await loadKeys()
    const key = keys.get(header.kid)
    if (!key || !verify('RSA-SHA256', Buffer.from(`${head}.${body}`), key, Buffer.from(sig, 'base64url'))) return null
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString()) as {
      email?: string
      exp: number
      iss: string
      aud: string | string[]
    }
    if (claims.exp * 1000 < Date.now() || claims.iss !== `https://${TEAM_DOMAIN}`) return null
    if (ACCESS_AUD && ![claims.aud].flat().includes(ACCESS_AUD)) return null
    return claims.email?.toLowerCase() ?? null
  } catch {
    return null
  }
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function readJson(req: IncomingMessage) {
  let raw = ''
  for await (const chunk of req) raw += chunk
  return JSON.parse(raw || '{}') as Record<string, unknown>
}

async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
  const email = await emailFor(req)
  if (!email) return json(res, 401, { error: 'Not logged in' })
  const isAdmin = email === ADMIN_EMAIL
  const user = getUser(email)

  if (url.pathname === '/api/me') {
    if (req.method === 'POST') {
      if (!user) return json(res, 403, { error: 'Auto review is not turned on for you' })
      const chess = String((await readJson(req)).chessUsername ?? '').trim().toLowerCase()
      if (!/^[a-z0-9_-]+$/.test(chess)) return json(res, 400, { error: 'Enter your chess.com username' })
      const check = await fetch(`https://api.chess.com/pub/player/${chess}`)
      if (check.status === 404) return json(res, 400, { error: `No chess.com player called "${chess}"` })
      setChessUsername(email, chess)
      return json(res, 200, { email, isAdmin, approved: true, chessUsername: chess, depth: user.depth })
    }
    return json(res, 200, {
      email,
      isAdmin,
      approved: Boolean(user),
      chessUsername: user?.chess_username || null,
      depth: user?.depth ?? null,
    })
  }

  if (url.pathname === '/api/check' && req.method === 'POST') {
    if (!user?.chess_username) return json(res, 403, { error: 'Auto review is not turned on for you' })
    const wait = 60_000 - (Date.now() - (lastCheck.get(email) ?? 0))
    if (wait > 0) return json(res, 429, { error: `Checked just now. Try again in ${Math.ceil(wait / 1000)}s.` })
    lastCheck.set(email, Date.now())
    const games = await fetchRecentGames(user.chess_username, RECENT_GAMES)
    // The worker picks newest games first, so these jump to the front of the queue.
    const added = games.filter((g) => queueGame(user.chess_username, g)).length
    return json(res, 200, { added })
  }

  if (url.pathname === '/api/games') {
    if (!user?.chess_username) return json(res, 403, { error: 'Auto review is not turned on for you' })
    const games = gamesFor(user.chess_username).map((g) => ({ ...JSON.parse(g.summary), status: g.status }))
    return json(res, 200, games)
  }

  if (url.pathname === '/api/review') {
    const game = getGame(url.searchParams.get('url') ?? '')
    if (!game || (!isAdmin && game.username !== user?.chess_username)) return json(res, 404, { error: 'Not found' })
    if (game.status !== 'done') return json(res, 409, { error: 'Not analysed yet', status: game.status })
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'private, max-age=3600' })
    return res.end(game.review)
  }

  if (url.pathname === '/api/explorer') {
    if (!LICHESS_TOKEN) return json(res, 503, { error: 'Lichess player stats are not set up on the server yet.' })
    const query = new URLSearchParams({
      fen: url.searchParams.get('fen') ?? '',
      ratings: url.searchParams.get('ratings') ?? '',
      speeds: 'blitz,rapid,classical',
      moves: '10',
      topGames: '0',
      recentGames: '0',
    })
    const key = query.toString()
    let body = explorerCache.get(key)
    if (!body) {
      const request = explorerQueue.catch(() => undefined).then(() =>
        fetch(`https://explorer.lichess.ovh/lichess?${key}`, {
          headers: { authorization: `Bearer ${LICHESS_TOKEN}`, 'user-agent': 'Chess Fishbowl (chess.whosgaff.uk)' },
        }),
      )
      explorerQueue = request
      const result = await request
      if (result.status === 429) return json(res, 429, { error: 'Lichess is busy. Try again in a minute.' })
      if (!result.ok) return json(res, 502, { error: `Lichess answered ${result.status}.` })
      const text = await result.text()
      if (explorerCache.size >= EXPLORER_CACHE_SIZE) explorerCache.delete(explorerCache.keys().next().value!)
      explorerCache.set(key, text)
      body = text
    }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'private, max-age=86400' })
    return res.end(body)
  }

  if (url.pathname === '/api/admin/timing') {
    if (!isAdmin) return json(res, 403, { error: 'Admins only' })
    return json(res, 200, timingByDepth())
  }

  if (url.pathname === '/api/admin/users') {
    if (!isAdmin) return json(res, 403, { error: 'Admins only' })
    if (req.method === 'POST') {
      const body = await readJson(req)
      const target = String(body.email ?? '').trim().toLowerCase()
      const depth = Number(body.depth ?? DEFAULT_DEPTH)
      if (!target.includes('@')) return json(res, 400, { error: 'Enter an email' })
      if (!DEPTHS.includes(depth)) return json(res, 400, { error: `Depth must be one of ${DEPTHS.join(', ')}` })
      // The admin may also fix a username; leaving it out keeps the one the user chose.
      const chess = body.chessUsername === undefined ? undefined : String(body.chessUsername).trim().toLowerCase()
      if (chess !== undefined && chess !== '' && !/^[a-z0-9_-]+$/.test(chess)) {
        return json(res, 400, { error: 'That is not a valid chess.com username' })
      }
      saveUser(target, depth, chess)
    } else if (req.method === 'DELETE') {
      removeUser((url.searchParams.get('email') ?? '').toLowerCase())
    }
    return json(res, 200, listUsers())
  }

  return json(res, 404, { error: 'Not found' })
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.png': 'image/png',
  '.zip': 'application/zip',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
}

async function serveStatic(res: ServerResponse, pathname: string) {
  const safe = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '')
  let file = join(STATIC_DIR, safe)
  let body: Buffer
  try {
    body = await readFile(file)
  } catch {
    // A missing model or picture is an error, not a page.
    if (safe.startsWith('/room/')) {
      res.writeHead(404, { 'cache-control': 'no-store' })
      return res.end()
    }
    file = join(STATIC_DIR, 'index.html')
    body = await readFile(file)
  }
  // Vite puts a content hash in asset names, and the 3D room asks for its files by hash, so those can be cached forever.
  const cache = safe.startsWith('/assets/') || safe.startsWith('/room/') ? 'public, max-age=31536000, immutable' : 'no-cache'
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': cache })
  res.end(body)
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')
  try {
    if (url.pathname.startsWith('/api/')) await api(req, res, url)
    else await serveStatic(res, url.pathname)
  } catch (err) {
    console.error(err)
    if (!res.headersSent) json(res, 500, { error: 'Server error' })
  }
}).listen(PORT, () => {
  console.log(`listening on ${PORT}; admin ${ADMIN_EMAIL || '(none set)'}; access team ${TEAM_DOMAIN || '(dev mode)'}`)
})
