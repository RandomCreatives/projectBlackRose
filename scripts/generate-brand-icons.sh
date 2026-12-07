#!/usr/bin/env bash
# Rebuild the full-artwork icons from the site's existing, uncropped brand illustration.
# Requires ImageMagick's `convert` and `identify`. The checked-in PNGs are used at runtime.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source_image="$root/public/img/watermark.jpg"
output_dir="$root/public/favicon"
background="#E49048"

if [[ "$(identify -format '%w:%h' "$source_image")" != "1600:1600" ]]; then
  echo "Expected the complete 1600x1600 brand illustration at $source_image" >&2
  exit 1
fi
mkdir -p "$output_dir"

# Full-bleed versions retain every part of the original image for browser tabs and the header.
for size in 16 32 48 192 512; do
  convert "$source_image" -filter Lanczos -resize "${size}x${size}" \
    -alpha off -strip "PNG24:$output_dir/full-logo-$size.png"
done
convert "$output_dir/full-logo-16.png" "$output_dir/full-logo-32.png" \
  "$output_dir/full-logo-48.png" "$output_dir/full-logo.ico"

# A modest ochre surround keeps the complete square artwork visible under iOS's
# rounded-corner mask. The same treatment is used for the non-maskable app icon.
for size in 180 192 512; do
  art_size=$(( (size * 82 + 50) / 100 ))
  # Matching parity keeps the artwork centred to a whole pixel.
  if (( (size - art_size) % 2 != 0 )); then art_size=$((art_size + 1)); fi
  convert "$source_image" -filter Lanczos -resize "${art_size}x${art_size}" \
    -background "$background" -gravity center -extent "${size}x${size}" \
    -alpha off -strip "PNG24:$output_dir/app-icon-$size.png"
done

# Android's maskable safe zone is a centred circle of radius 40% of the icon.
# A square 9/16 of the icon's width fits completely inside that circle, including
# its corners: sqrt(2) * (9/16) / 2 < 0.4. The remaining area is opaque ochre.
for size in 192 512; do
  art_size=$(( size * 9 / 16 ))
  convert "$source_image" -filter Lanczos -resize "${art_size}x${art_size}" \
    -background "$background" -gravity center -extent "${size}x${size}" \
    -alpha off -strip "PNG24:$output_dir/app-icon-maskable-$size.png"
done

echo "Full-logo browser and app icons written to $output_dir"
