// Samples the players' poses in the running app, for check.py: every mood, the changes between them, and every
// move of the game as it is played out by hand.
// node sample.cjs URL OUT.json [every] [first]     (needs playwright and `npx vite` running)
// Plays every so many moves, from the first; every 0 skips them. All 116 at once are too much for one page.

const { chromium } = require('playwright')
const { writeFileSync } = require('node:fs')

const [url, out, every = '4', first = '1'] = process.argv.slice(2)
;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 320, height: 200 } })
  page.on('pageerror', (e) => console.log(e.stack))
  await page.goto(`${url}/?room=1&still=1`)
  await page.waitForFunction('window.__room', null, { timeout: 120000 })
  const data = await page.evaluate(([every, first]) => {
    const r = window.__room
    r.manual = true
    r.stop()
    const round = (a) => Array.from(a, (x) => Math.round(x * 1e6) / 1e6)
    // Things that never move, and the chairs, as triangles in the room.
    const solid = (root, name, back) => {
      const list = []
      root.updateMatrixWorld(true)
      root.traverse((o) => {
        if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || !o.geometry.attributes.position) return
        const p = o.geometry.attributes.position
        const m = back ? back.clone().multiply(o.matrixWorld) : o.matrixWorld
        const v = o.position.clone()
        const points = []
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyMatrix4(m)
          points.push(v.x, v.y, v.z)
        }
        list.push({ points: round(points), index: o.geometry.index ? Array.from(o.geometry.index.array) : Array.from({ length: p.count }, (_, i) => i) })
      })
      return { name, list }
    }
    const { players, playback, show } = r
    const samples = []
    const pieces = Object.fromEntries(
      Object.entries(r.set.sets.middle).map(([type, { mesh }]) => {
        const g = mesh.geometry
        return [type, { points: round(g.attributes.position.array), index: Array.from(g.index.array) }]
      }),
    )
    const actors = { w: players.white, b: players.black }
    const take = (what) => {
      const cue = playback.hand
      samples.push({
        what,
        cue: cue && { side: cue.side, point: round([cue.point.x, cue.point.y, cue.point.z]), weight: cue.weight, closed: cue.closed, piece: cue.piece, held: cue.held },
        pieces: playback.poses.map((p) => round([p.x, p.y, p.z, p.scale, p.yaw, p.tilt])),
        people: Object.fromEntries(
          Object.entries(actors).map(([k, a]) => {
            const mesh = a.figure.meshes.find((m) => m.morphTargetDictionary && 'foldL' in m.morphTargetDictionary)
            const d = mesh.morphTargetDictionary
            return [k, { bones: a.figure.order.map((b) => round(b.matrixWorld.elements)), folds: Object.fromEntries(Object.keys(d).map((n) => [n, mesh.morphTargetInfluences[d[n]]])), seat: round([a.seat.position.x, a.seat.position.y, a.seat.position.z]), miss: a.miss }]
          }),
        ),
        glass: Object.fromEntries(['w', 'b'].map((k) => [k, round(r.table.glasses[k].position.toArray())])),
      })
    }
    const still = (n) => {
      players.settle()
      r.advance(0)
      players.settle()
      r.advance(0)
      take(n)
    }
    show.jump(0, true)
    still('start')
    const statics = [solid(r.table.group, 'table')]
    for (const k of ['w', 'b']) {
      const s = actors[k].seat
      s.updateMatrixWorld(true)
      statics.push(solid(s, `chair-${k}`, s.matrixWorld.clone().invert()))
      statics[statics.length - 1].turn = round(s.matrixWorld.elements)
    }
    // Moods, then the way from each to the next.
    const moods = ['still', 'think', 'surprise', 'eyesClosed', 'strike', 'offer', 'weary', 'blunder', 'realise', 'noEscape', 'handshake', 'grief', 'reset', 'raised']
    for (const name of moods) {
      players.mood(name, 0)
      still(`mood ${name}`)
    }
    for (let ply = 0; ply < 40; ply += 5) {
      players.mood(null, ply)
      still(`idle ${ply}`)
    }
    for (let i = 1; i < moods.length; i++) {
      players.mood(moods[i - 1], 0)
      players.settle()
      r.advance(0)
      players.mood(moods[i], 0)
      for (let t = 1; t <= 30; t++) {
        players.update(t / 30, 1 / 30, null, true, playback.poses)
        if (t % 3 === 0 && t < 30) take(`from ${moods[i - 1]} to ${moods[i]} ${t}`)
      }
    }
    for (let ply = 5; ply <= 40; ply += 5) {
      players.mood(null, ply - 5)
      players.settle()
      r.advance(0)
      players.mood(null, ply)
      for (let t = 1; t < 30; t++) {
        players.update(t / 30, 1 / 30, null, true, playback.poses)
        if (t % 3 === 0) take(`from idle ${ply - 5} to ${ply} ${t}`)
      }
    }
    // Every move, played by hand.
    for (let ply = first; every && ply <= 116; ply += every) {
      show.jump(ply - 1, true)
      players.settle()
      r.advance(0)
      players.settle()
      show.step(1)
      for (let t = 1; t < 400 && (playback.busy || t < 20); t++) {
        r.advance(1 / 60)
        if (t % 9 === 0 || (playback.hand && playback.hand.closed === 1 && t % 4 === 0)) take(`ply ${ply} at ${(t / 60).toFixed(2)}`)
      }
    }
    for (const s of samples) s.glass = samples[0].glass
    return { statics, samples, pieces, names: players.white.figure.order.map((b) => b.name) }
  }, [Number(every), Number(first)])
  writeFileSync(out, JSON.stringify(data))
  console.log(data.samples.length, 'samples')
  await browser.close()
})().catch((e) => {
  console.log(e)
  process.exit(1)
})
