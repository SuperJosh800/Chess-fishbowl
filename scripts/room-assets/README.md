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
