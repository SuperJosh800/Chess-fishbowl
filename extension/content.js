// Shows a "Review in Fishbowl" button on chess.com game pages and opens the game in Fishbowl.
const FISHBOWL = 'https://chess.whosgaff.uk'
const GAME = /^\/(?:analysis\/)?game\/(?:(live|daily)\/)?(\d+)/

let button = null

// chess.com changes pages without reloading, so keep checking which page we're on.
function update() {
  if (!GAME.test(location.pathname)) {
    button?.remove()
    button = null
    return
  }
  if (button) return
  button = document.createElement('button')
  button.className = 'fishbowl-review'
  button.textContent = '🐟 Review in Fishbowl'
  button.addEventListener('click', openReview)
  document.body.append(button)
}

async function openReview() {
  const match = GAME.exec(location.pathname)
  if (!match) return
  const [, type = 'live', id] = match
  // Open the tab during the click so the popup blocker allows it, then point it at the game.
  const tab = window.open('about:blank', '_blank')
  const params = new URLSearchParams({ game: `https://www.chess.com/game/${type}/${id}` })
  try {
    // Same-origin on chess.com; tells Fishbowl whose archive holds the game.
    const res = await fetch(`/callback/${type}/game/${id}`)
    const headers = (await res.json()).game.pgnHeaders
    if (headers.White) params.set('white', headers.White)
    if (headers.Black) params.set('black', headers.Black)
    if (headers.Date) params.set('date', headers.Date)
  } catch {
    // Players unknown: Fishbowl falls back to the user's own chess.com username.
  }
  const url = `${FISHBOWL}/?${params}`
  if (tab) tab.location.href = url
  else window.open(url, '_blank')
}

update()
setInterval(update, 1000)
