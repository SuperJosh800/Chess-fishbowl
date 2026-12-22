// Who is in the room and how they are coloured. Stand-ins, not likenesses.

import type { PersonName } from './assets'

export type Look = {
  name: PersonName
  iris: number
  hair: number
  /** How strongly hair shines. */
  gloss: number
  jacket: number
  trousers: number
  shirt: number
  buttons: number
  /** Metres the hips slide forward in the longest reach. */
  slide?: number
}

export const DING: Look = { name: 'ding', iris: 0x453429, hair: 0x1f1916, gloss: 0.6, jacket: 0x33363c, trousers: 0x2d3035, shirt: 0xe9eaec, buttons: 0x191a1c, slide: 0.032 }
export const GUKESH: Look = { name: 'gukesh', iris: 0x3d2c22, hair: 0x1c1613, gloss: 0.35, jacket: 0x22365f, trousers: 0x20232b, shirt: 0xeceef2, buttons: 0x14171f, slide: -0.002 }
export const ARBITERS: Look[] = [
  { name: 'arbiter1', iris: 0x4a4238, hair: 0x6a645f, gloss: 0.6, jacket: 0x23262d, trousers: 0x202329, shirt: 0xdfe4ec, buttons: 0x121316 },
  { name: 'arbiter2', iris: 0x46301f, hair: 0x2c1b13, gloss: 0.9, jacket: 0x2d2a3b, trousers: 0x23222c, shirt: 0xeae6df, buttons: 0x17151f },
]
