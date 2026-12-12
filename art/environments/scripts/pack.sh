#!/usr/bin/env bash
# Compress a raw Blender export into the shipped runtime GLB: dedup, weld, 1K WebP textures, Meshopt geometry.
# usage: pack.sh <env-id>   (needs @gltf-transform/cli on PATH)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
raw="$here/../_cache/export/$1.glb"
out="$here/../../../public/environments/$1"
tmp="$(mktemp -d)"
mkdir -p "$out"
gltf-transform dedup "$raw" "$tmp/a.glb"
gltf-transform prune "$tmp/a.glb" "$tmp/b.glb"
gltf-transform resize "$tmp/b.glb" "$tmp/c.glb" --width "${TEX:-1024}" --height "${TEX:-1024}"
gltf-transform webp "$tmp/c.glb" "$tmp/d.glb" --quality "${Q:-80}"
gltf-transform meshopt "$tmp/d.glb" "$out/$1.glb" --level medium
rm -rf "$tmp"
ls -la "$out"
