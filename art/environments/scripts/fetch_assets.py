"""Download the Poly Haven (CC0) source assets used by the environment builds into art/environments/_cache.

Usage: python3 art/environments/scripts/fetch_assets.py
The cache is not committed; the build scripts read from it and the exporter writes
compressed copies into public/environments/.
"""
import json, os, sys, urllib.request, concurrent.futures as cf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "_cache")
API = "https://api.polyhaven.com/files/"
UA = {"User-Agent": "de-magia-env-build/1.0"}

TEXTURES = [
    # kabbalah
    "castle_wall_slates", "medieval_blocks_05", "stone_block_wall", "marble_01", "large_floor_tiles_02",
    "stone_tiles_02", "rock_ground_02", "brown_mud_leaves_01", "castle_brick_broken_06", "granite_tile",
    # vedic
    "red_sandstone_wall", "red_sandstone_pavement", "large_sandstone_blocks", "sandstone_cracks",
    "red_sandstone_tiles", "dry_mud_field_001", "sandstone_blocks_05", "white_sandstone_blocks_02",
    # daoist
    "japanese_stone_wall", "mixed_stone_tiles", "patterned_slate_tiles", "grey_roof_tiles_02", "ceramic_roof_01",
    "dark_wood", "medieval_wood", "cliff_side", "rock_face_03", "forest_ground_04", "mossy_rock", "rock_wall_08",
    "aerial_grass_rock", "pine_bark", "white_plaster_rough_01", "snow_02",
]
HDRIS = [
    "qwantani_moonrise_puresky", "kloppenheim_02_puresky", "rogland_moonlit_night", "qwantani_dusk_2_puresky",
    "belfast_sunset_puresky", "kloppenheim_06_puresky", "qwantani_sunset_puresky", "kiara_1_dawn",
    "kloofendal_misty_morning_puresky", "kloofendal_overcast_puresky", "qwantani_dawn_puresky",
]
MODELS = [
    "rock_moss_set_01", "rock_moss_set_02", "rock_face_01", "rock_face_02", "boulder_01", "stone_01", "rock_07",
    "rock_09", "mountainside", "namaqualand_cliff_01", "namaqualand_boulder_02", "brass_diya_lantern",
    "brass_candleholders", "Lantern_01", "lantern_chandelier_01", "stone_fire_pit", "gothic_statue", "lion_head",
    "marble_bust_01", "brass_vase_01", "brass_vase_03", "brass_pot_01", "ceramic_vase_01", "ceramic_vase_03",
    "antique_ceramic_vase_01", "wooden_lantern_01", "jacaranda_tree", "pine_sapling_small", "fir_sapling",
    "fern_02", "shrub_03", "dead_tree_trunk", "tree_stump_01", "large_castle_door", "chinese_screen_panels",
    "island_tree_02", "quiver_tree_02", "horse_statue_01", "carved_wooden_elephant", "bull_head",
]

def get(url, dst):
    if os.path.exists(dst) and os.path.getsize(dst) > 0:
        return
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=300) as r, open(dst + ".part", "wb") as f:
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            f.write(b)
    os.replace(dst + ".part", dst)

def files(aid):
    req = urllib.request.Request(API + aid, headers=UA)
    return json.load(urllib.request.urlopen(req, timeout=60))

def jobs():
    out = []
    for t in TEXTURES:
        try:
            f = files(t)
        except Exception as e:
            print("MISSING texture", t, e); continue
        for key, short in (("Diffuse", "diff"), ("nor_gl", "nor"), ("arm", "arm")):
            if key not in f:
                print("texture", t, "has no", key, list(f.keys())); continue
            out.append((f[key]["2k"]["jpg"]["url"], os.path.join(CACHE, "textures", t, f"{short}.jpg")))
    for h in HDRIS:
        try:
            f = files(h)
        except Exception as e:
            print("MISSING hdri", h, e); continue
        out.append((f["hdri"]["1k"]["hdr"]["url"], os.path.join(CACHE, "hdris", h + "_1k.hdr")))
        out.append((f["tonemapped"]["url"], os.path.join(CACHE, "hdris", h + "_tonemapped.jpg")))
    for m in MODELS:
        try:
            f = files(m)
        except Exception as e:
            print("MISSING model", m, e); continue
        g = f["gltf"]["1k"]["gltf"]
        d = os.path.join(CACHE, "models", m)
        out.append((g["url"], os.path.join(d, m + ".gltf")))
        for rel, inc in g.get("include", {}).items():
            out.append((inc["url"], os.path.join(d, rel)))
    return out

if __name__ == "__main__":
    js = jobs()
    with cf.ThreadPoolExecutor(12) as ex:
        for i, _ in enumerate(ex.map(lambda j: get(*j), js)):
            pass
    print("fetched", len(js), "files into", CACHE)
