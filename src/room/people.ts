// Who is in the room. Stylised figures, not likenesses.

import type { Face } from './head'

export type Outfit = { jacket: number; lapel: number; shirt: number; trousers: number; shoes: number; plainJumper?: boolean }
export type Person = { face: Face; iris: number; outfit: Outfit; build: number }

export const DING: Person = {
  face: {
    skin: 0xe6bc9b,
    lips: 0xb56f5e,
    width: 1.0,
    jaw: 1.02,
    cheek: 1.14,
    noseWidth: 1.02,
    noseLength: 0.94,
    brow: 0.85,
    eyeHeight: 0.5,
    eyeSlant: 0.07,
    beard: 0,
    hair: 'fringe',
    hairColor: 0x1c1717,
  },
  iris: 0x4a2c1a,
  outfit: { jacket: 0x474c55, lapel: 0x40454e, shirt: 0xe4e6ea, trousers: 0x25272c, shoes: 0x15120f },
  build: 0.98,
}

export const GUKESH: Person = {
  face: {
    skin: 0xa8754f,
    lips: 0x8f5140,
    width: 0.96,
    jaw: 0.94,
    cheek: 1.02,
    noseWidth: 1.06,
    noseLength: 1.04,
    brow: 1.25,
    eyeHeight: 0.62,
    eyeSlant: 0.02,
    beard: 0.36,
    hair: 'swept',
    hairColor: 0x15100e,
  },
  iris: 0x3c2212,
  outfit: { jacket: 0x263d6b, lapel: 0x213459, shirt: 0xeef0f4, trousers: 0x1c2130, shoes: 0x14110f },
  build: 0.96,
}

export const ARBITERS: Person[] = [
  {
    face: {
      skin: 0xc69070, lips: 0x9c5c50, width: 1, jaw: 1.04, cheek: 1.05, noseWidth: 1.1, noseLength: 1.08, brow: 1,
      eyeHeight: 0.5, eyeSlant: 0, beard: 0.3, hair: 'cropped', hairColor: 0x4a4440,
    },
    iris: 0x33251a,
    outfit: { jacket: 0x22252d, lapel: 0x1b1d23, shirt: 0xdfe3ea, trousers: 0x1e2026, shoes: 0x121110 },
    build: 1.03,
  },
  {
    face: {
      skin: 0xd8a583, lips: 0xb0645a, width: 0.94, jaw: 0.9, cheek: 1.02, noseWidth: 0.92, noseLength: 0.94, brow: 0.7,
      eyeHeight: 0.58, eyeSlant: 0.04, beard: 0, hair: 'long', hairColor: 0x2a1a14,
    },
    iris: 0x3a2a1c,
    outfit: { jacket: 0x2b2a3a, lapel: 0x232230, shirt: 0xe8e4de, trousers: 0x23222c, shoes: 0x141210 },
    build: 0.9,
  },
]
