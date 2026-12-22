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
}

export const DING: Look = { name: 'ding', iris: 0x3a2214, hair: 0x15110f, gloss: 1, jacket: 0x33363c, trousers: 0x2d3035, shirt: 0xe9eaec, buttons: 0x191a1c }
export const GUKESH: Look = { name: 'gukesh', iris: 0x2e1a0f, hair: 0x120e0c, gloss: 1, jacket: 0x22365f, trousers: 0x20232b, shirt: 0xeceef2, buttons: 0x14171f }
export const ARBITERS: Look[] = [
  { name: 'arbiter1', iris: 0x4a4238, hair: 0x6a645f, gloss: 0.6, jacket: 0x23262d, trousers: 0x202329, shirt: 0xdfe4ec, buttons: 0x121316 },
  { name: 'arbiter2', iris: 0x46301f, hair: 0x2c1b13, gloss: 0.9, jacket: 0x2d2a3b, trousers: 0x23222c, shirt: 0xeae6df, buttons: 0x17151f },
]
