# Files for the 3D room

These scripts make what is in `public/room/`. The results are committed, so building the app never runs them.

```sh
python3.13 -m venv blender-env && blender-env/bin/pip install bpy numpy scipy scikit-image pillow oidn
npm i --prefix tools @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer
mkdir work

blender-env/bin/python scripts/room-assets/wood.py work             # wood textures, 15 s (add a name to make just one)
blender-env/bin/python scripts/room-assets/surfaces.py work         # cloth, carpet, leather
blender-env/bin/python scripts/room-assets/contact.py work          # shade under each piece
blender-env/bin/python scripts/room-assets/pieces.py work/set.glb   # the chessmen, about a minute
blender-env/bin/python scripts/room-assets/things.py work/things.glb
blender-env/bin/python scripts/room-assets/room.py work 224         # the room and its light, 7 minutes on 4 cores; 40 for a quick look

TOOLS=$PWD/tools node scripts/room-assets/pack.mjs work             # compress into public/room/ and list them in src/room/files.json
```

## People

The two players and the two arbiters come from `people/`. They start from the MakeHuman base mesh (see `docs/room-credits.md`), which is
fetched once and is not in this repository. Unpack both into folders of their own:

```sh
npm pack makehuman-data@0.0.2                                       # unpack; MH_DATA is its package/ folder
pip download --no-deps makehuman==1.3.2                             # unpack (a wheel is a zip); MH_TARGETS is makehuman/data/targets.npz
export MH_DATA=... MH_TARGETS=...
cd scripts/room-assets/people

python build.py strands WORK                                        # the picture all hair is cut from
python build.py ding WORK 2048                                      # also gukesh; arbiter1 and arbiter2 at 1024. Some minutes each
TOOLS=... node pack.mjs WORK WORK/out && cp WORK/strands.webp WORK/out/
cp WORK/out/* ../../../public/room/                                 # then ../pack.mjs as above, to list the files
```

`build.py` works in four steps, which can be run one at a time (`build.py ding WORK 2048 paint,mesh`):

| Step | Does |
|---|---|
| `paint` | skin colour, pores and relief (`paint.py`), from the look in `looks.py` and the body in `cast.py` |
| `dress` | cuts shirt, jacket and trousers and drapes them on the seated and reaching body (`outfit.py`, `tailor.py`, `trimmings.py`, `drape.py`) |
| `hands` | solves where every finger touches: each kind of piece, the face, folded hands, the handshake (`hands.py`) |
| `mesh` | joins it all, with hair (`hair.py`), expressions (`skin.py`) and the shapes that correct the sleeves |

If the outline of a piece changes in `pieces.py`, update `OUTLINE` in `hands.py` and run `hands,mesh` again.

After any change to poses, bodies or furniture, look for limbs that pass through things and for fingers that miss their piece:

```sh
npx vite --port 5188 &
for i in 1 2 3 4; do node sample.cjs http://localhost:5188 WORK/s$i.json 4 $i; python check.py WORK/s$i.json WORK; done
```
