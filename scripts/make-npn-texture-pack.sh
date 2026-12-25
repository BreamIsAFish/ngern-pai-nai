#!/bin/bash
# Makes a small zip of the block textures the Ngern Pai Nai Minecraft skin uses, from your own
# Minecraft Java install. AirDrop the zip to your phone, then in Ngern Test: Profile → Theme →
# Minecraft textures → choose the zip.
#   scripts/make-npn-texture-pack.sh [path/to/client.jar] [output folder]
set -euo pipefail
versions="$HOME/Library/Application Support/minecraft/versions"
jar="${1:-}"
if [ -z "$jar" ]; then
  jar=$(ls -t "$versions"/*/*.jar 2>/dev/null | head -1 || true)
  [ -n "$jar" ] || { echo "No Minecraft Java found in $versions. Open the Minecraft Launcher and play the latest release once, or pass the .jar path." >&2; exit 1; }
fi
out_dir="${2:-$HOME/Downloads}"
version=$(basename "$jar" .jar)
names="grass_block_side grass_block_top dirt stone cobblestone deepslate bedrock coal_ore copper_ore iron_ore gold_ore redstone_ore emerald_ore lapis_ore diamond_ore deepslate_diamond_ore oak_leaves oak_log oak_planks torch item_frame"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
patterns=()
for n in $names; do patterns+=("assets/minecraft/textures/block/$n.png"); done
unzip -qq -o "$jar" "${patterns[@]}" version.json -d "$work" 2>/dev/null || true
found=$(ls "$work/assets/minecraft/textures/block" 2>/dev/null | wc -l | tr -d ' ')
[ "$found" -gt 0 ] || { echo "No block textures found in $jar" >&2; exit 1; }
zip_path="$out_dir/npn-textures-$version.zip"
rm -f "$zip_path"
(cd "$work" && zip -q -r "$zip_path" assets $( [ -f version.json ] && echo version.json ))
echo "Made $zip_path ($found textures from Minecraft $version)"
