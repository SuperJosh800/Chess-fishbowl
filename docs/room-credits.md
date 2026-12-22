# Where the 3D room's files come from

Everything in `public/room/` was made for this project by the scripts in `scripts/room-assets/`: no scanned textures, bought
models or downloaded pictures. It is under the same licence as the rest of the app.

| Files | Made by |
|---|---|
| `set.glb` | `pieces.py`, `knight.py`: our own Staunton set, in the clean, slim manner of modern championship sets |
| `room.glb`, `light-room.webp` | `room.py`, light baked with Blender's Cycles and cleaned with Intel Open Image Denoise |
| `things.glb` | `things.py` |
| `end-box`, `end-ebony`, `maple`, `walnut`, `mahogany`, `fibre` (`.webp`) | `wood.py` |
| `weave`, `carpet`, `leather` (`.webp`) | `surfaces.py` |
| `contact.webp` | `contact.py` |

The tone curve in `src/room/develop.ts` is the published polynomial fit of AgX by Troy Sobotka, as also used in three.js (MIT).
