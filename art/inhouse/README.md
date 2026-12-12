# In-house 3D art

Original assets authored with scripted Blender (4.2 LTS). Nothing here is downloaded geometry; the only
borrowed data is the armature of the Quaternius Universal Animation Library (CC0), which the fighter is
skinned to so that every UAL clip plays on her by bone name.

## Pipeline

1. `scripts/sdf.py`: signed-distance primitives (round cones, ellipsoids, boxes, smooth unions) and a
   chunked marching-cubes mesher.
2. `scripts/character_sculpt.py`, `scripts/props_sculpt.py`: each part of each asset as an SDF, meshed to
   `out/` (git-ignored, regenerable).
3. `scripts/face_texture.py`: paints the face texture (eyes, lashes, brows, blush, lips).
4. `scripts/build_character.py`, `scripts/build_props.py` (run inside Blender): decimate, paint vertex
   colours, assign materials, skin to the UAL rig, add the spring helper bones, save `blend/*.blend` and
   export `public/inhouse/*.glb`.
5. `scripts/preview.py`, `scripts/render_glb.py`: Cycles previews used while iterating.

## Rebuild

```sh
pip install numpy scikit-image pillow
cd art/inhouse/scripts
python3 character_sculpt.py && python3 props_sculpt.py && python3 face_texture.py
blender -b --python build_character.py
blender -b --python build_props.py
```

## Fighter rig

The 53 `DEF-*` deform bones of the UAL rig plus four un-keyed helper bones for runtime secondary motion:
`Breast.L`, `Breast.R` (parent `DEF-spine.003`) and `Glute.L`, `Glute.R` (parent `DEF-hips`).
