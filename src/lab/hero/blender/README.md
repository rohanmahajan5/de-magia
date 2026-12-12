# Hero outfit pipeline

`herokit.py` dresses a CC0 VRoid body in Blender: it strips the stock outfit, paints baked-in clothing out of the
skin texture, cuts tight garments out of the body surface (they keep the body's skin weights), builds cloth panels
weighted to new spring-bone chains (`S_<group>_<chain>_<n>`), adds piping and ornaments, paints the textures with
numpy and exports one skinned GLB. `build_heroes.py` holds one recipe per hero.

    blender -b -P src/lab/hero/blender/build_heroes.py -- "$PWD" [oracle|dancer] [--preview <dir>]

Runtime: `src/lab/hero/hero.ts` (`loadHero`) applies toon materials and outlines and drives the `S_*` and
`HairJoint*` chains with three-vrm spring bones. The rig keeps the VRoid `J_Bip_*` names, so
`src/lab/styles/retarget.ts` plays UAL clips on it unchanged.
