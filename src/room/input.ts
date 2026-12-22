// Keyboard, mouse and touch. Each key means one thing in each mode: on the board the arrows walk,
// everywhere else they move through the game.

import type { ViewName } from './cameras'
import type { Stage } from './version'

export const VIEWS: { name: ViewName; id: string; label: string; title: string }[] = [
  { name: 'room', id: 'room', label: 'Room', title: 'Walk around the table' },
  { name: 'board', id: 'board', label: 'On the board', title: 'Shrink to 3 cm and walk among the pieces' },
  { name: 'white', id: 'ding', label: 'Ding', title: 'Through Ding’s eyes' },
  { name: 'black', id: 'gukesh', label: 'Gukesh', title: 'Through Gukesh’s eyes' },
  { name: 'hall', id: 'hall', label: 'Hall', title: 'A seat in the audience' },
  { name: 'overhead', id: 'above', label: 'Above', title: 'Straight down on the board' },
  { name: 'ride', id: 'ride', label: 'Ride a piece', title: 'See from the top of a piece' },
]

const WALK: Record<string, [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
}

/** Attaches the controls; returns a function that removes them. */
export function listen(stage: Stage, surface: HTMLElement, actions: { moment: (by: 1 | -1) => void; escape: () => void }) {
  const held = new Set<string>()
  const walk = () => {
    let [x, y] = [0, 0]
    for (const code of held) {
      x += WALK[code][0]
      y += WALK[code][1]
    }
    stage.walker.keys.x = Math.sign(x)
    stage.walker.keys.y = Math.sign(y)
  }
  const down = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const target = e.target as HTMLElement
    if (target.closest('select, textarea, input:not([type=range])')) return
    const walking = stage.getState().view === 'board'
    stage.walker.keys.run = e.shiftKey
    if (walking && e.code in WALK) {
      held.add(e.code)
      walk()
    } else if (e.code === 'ArrowRight' || e.key === '.') stage.show.step(1)
    else if (e.code === 'ArrowLeft' || e.key === ',') stage.show.step(-1)
    else if (e.code === 'ArrowDown') actions.moment(1)
    else if (e.code === 'ArrowUp') actions.moment(-1)
    else if (e.code === 'Space') {
      // Space still presses a focused button.
      if (target.closest('button, a')) return
      stage.show.togglePlay()
    } else if (e.key === 'Escape') actions.escape()
    else if (/^[1-7]$/.test(e.key)) stage.go(VIEWS[Number(e.key) - 1].name)
    else return
    e.preventDefault()
  }
  const up = (e: KeyboardEvent) => {
    stage.walker.keys.run = e.shiftKey
    if (held.delete(e.code)) walk()
  }
  const letGo = () => {
    held.clear()
    stage.walker.stop()
  }

  const points = new Map<number, { x: number; y: number }>()
  let start = { x: 0, y: 0, time: 0, moved: false }
  const press = (e: PointerEvent) => {
    if (e.button > 0) return
    surface.setPointerCapture(e.pointerId)
    points.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (points.size === 1) start = { x: e.clientX, y: e.clientY, time: e.timeStamp, moved: false }
    else start.moved = true
  }
  const move = (e: PointerEvent) => {
    const was = points.get(e.pointerId)
    if (!was) return
    const height = surface.clientHeight
    if (points.size === 2) {
      const other = [...points].find(([id]) => id !== e.pointerId)![1]
      const before = Math.hypot(was.x - other.x, was.y - other.y)
      const after = Math.hypot(e.clientX - other.x, e.clientY - other.y)
      if (after > 10) stage.cameras.zoom(before / after)
    } else {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 7) start.moved = true
      if (start.moved) stage.cameras.turn((e.clientX - was.x) / height, (e.clientY - was.y) / height)
    }
    points.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  const release = (e: PointerEvent) => {
    if (!points.delete(e.pointerId)) return
    if (e.type === 'pointerup' && !start.moved && e.timeStamp - start.time < 600) {
      const box = surface.getBoundingClientRect()
      stage.tap(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2)
    }
  }
  const wheel = (e: WheelEvent) => {
    e.preventDefault()
    stage.cameras.zoom(Math.exp(e.deltaY * (e.deltaMode ? 0.03 : 0.0011)))
  }

  window.addEventListener('keydown', down)
  window.addEventListener('keyup', up)
  window.addEventListener('blur', letGo)
  surface.addEventListener('pointerdown', press)
  surface.addEventListener('pointermove', move)
  surface.addEventListener('pointerup', release)
  surface.addEventListener('pointercancel', release)
  surface.addEventListener('wheel', wheel, { passive: false })
  return () => {
    window.removeEventListener('keydown', down)
    window.removeEventListener('keyup', up)
    window.removeEventListener('blur', letGo)
    surface.removeEventListener('pointerdown', press)
    surface.removeEventListener('pointermove', move)
    surface.removeEventListener('pointerup', release)
    surface.removeEventListener('pointercancel', release)
    surface.removeEventListener('wheel', wheel)
  }
}
