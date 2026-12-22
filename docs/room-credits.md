# Where the 3D room's files come from

Everything in `public/room/` was made for this project by the scripts in `scripts/room-assets/`: no scanned textures, bought
models or downloaded pictures. The one thing we did not make ourselves is the plain body that the people start from; see below. All of it
is under the same licence as the rest of the app (GPL-3.0).

| Files | Made by |
|---|---|
| `set.glb` | `pieces.py`, `knight.py`: our own Staunton set, in the clean, slim manner of modern championship sets |
| `room.glb`, `light-room.webp` | `room.py`, light baked with Blender's Cycles and cleaned with Intel Open Image Denoise |
| `things.glb` | `things.py` |
| `end-box`, `end-ebony`, `maple`, `walnut`, `mahogany`, `fibre` (`.webp`) | `wood.py` |
| `weave`, `carpet`, `leather` (`.webp`) | `surfaces.py` |
| `contact.webp` | `contact.py` |
| `ding`, `gukesh`, `arbiter1`, `arbiter2` (`.glb`, `-skin`, `-relief`, `-gloss.webp`), `strands.webp` | `people/` |

## The people

Bodies, heads and hands are shaped from the **MakeHuman** base mesh, its skeleton, skin weights and shape targets
(makehumancommunity.org). We took them from two packages: `makehuman-data` 0.0.2 on npm (2016), whose files are labelled AGPL3, and
`makehuman` 1.3.2 on PyPI. The MakeHuman project now states that its core assets are released under CC0. This project is GPL-3.0.

Not used: items marked CC BY (such as `Eyebrows_01` and `Eyelashes_01`) and anything by third-party authors. Clothes, hair, brows,
lashes, beard, skin pictures and expressions are our own work, made by the scripts.

They stand for the players and arbiters. They are not portraits, and no photographs were used.

The tone curve in `src/room/develop.ts` is the published polynomial fit of AgX by Troy Sobotka, as also used in three.js (MIT).
