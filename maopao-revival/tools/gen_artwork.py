#!/usr/bin/env python3
"""Extract small catalog images from the vmrp mirror's existing MRP packages.

Run with Python and Pillow: python3 maopao-revival/tools/gen_artwork.py [mrps-directory]
"""
import argparse
import hashlib
import json
import random
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

import mrp_artwork

ROOT = Path(__file__).resolve().parents[2]
SOURCES = Path(__file__).with_name('artwork-sources.json')
FALLBACK_FONT = ROOT / 'runtime/flash/fonts/NotoSansSC-Regular-subset.otf'


def source_artwork(assets, spec):
    # A grid describes an original title screen stored as separate bitmaps.
    grid = spec.get('grid') if isinstance(spec, dict) else None
    if grid is not None:
        if not isinstance(grid, list) or not grid:
            return None
        rows = []
        for row in grid:
            if not isinstance(row, list) or not row:
                return None
            tiles = [source_artwork(assets, tile) for tile in row if isinstance(tile, str)]
            if len(tiles) != len(row) or any(tile is None for tile in tiles):
                return None
            if any(tile.height != tiles[0].height for tile in tiles):
                return None
            rows.append((tiles, sum(tile.width for tile in tiles), tiles[0].height))
        width = rows[0][1]
        height = sum(row[2] for row in rows)
        if any(row[1] != width for row in rows) or max(width, height) > mrp_artwork.MAX_SIDE:
            return None
        image = Image.new('RGBA', (width, height))
        y = 0
        for tiles, _, row_height in rows:
            x = 0
            for tile in tiles:
                image.paste(tile, (x, y))
                x += tile.width
            y += row_height
        return image
    name = spec if isinstance(spec, str) else spec.get('asset', '')
    payload = mrp_artwork.resolve_asset(assets, spec)
    decoded = mrp_artwork.decode_asset(name, payload) if payload else None
    return decoded.image if decoded else None


def title_artwork(name: str, filename: str) -> Image.Image:
    """Create a distinct title card when a package has no usable bitmap."""
    digest = hashlib.sha256(filename.encode('utf-8')).digest()
    randomizer = random.Random(int.from_bytes(digest[:8], 'big'))
    palettes = (
        ((14, 31, 55), (26, 111, 124), (233, 188, 111)),
        ((41, 25, 58), (129, 59, 103), (245, 192, 131)),
        ((24, 42, 44), (70, 112, 78), (226, 205, 137)),
        ((53, 30, 25), (153, 72, 44), (244, 194, 120)),
        ((24, 37, 73), (67, 83, 150), (229, 207, 143)),
        ((38, 35, 36), (106, 73, 61), (228, 174, 112)),
        ((20, 48, 61), (55, 112, 133), (184, 220, 204)),
        ((46, 29, 75), (95, 76, 148), (222, 197, 240)),
    )
    top, bottom, accent = palettes[digest[8] % len(palettes)]
    size = 180
    image = Image.new('RGB', (size, size))
    pixels = image.load()
    for y in range(size):
        blend = y / (size - 1)
        color = tuple(round(top[channel] * (1 - blend) + bottom[channel] * blend) for channel in range(3))
        for x in range(size):
            pixels[x, y] = color

    draw = ImageDraw.Draw(image, 'RGBA')
    for _ in range(14):
        radius = randomizer.randint(3, 22)
        x = randomizer.randint(-20, size + 20)
        y = randomizer.randint(-20, size + 20)
        draw.ellipse((x - radius, y - radius, x + radius, y + radius),
                     fill=accent + (randomizer.randint(10, 32),))
    draw.polygon(((0, 0), (size, 0), (size, 36), (0, 112)), fill=(255, 255, 255, 14))
    draw.line((14, 17, size - 14, 17), fill=accent + (175,), width=2)
    draw.line((14, size - 17, size - 14, size - 17), fill=accent + (175,), width=2)

    title_font = ImageFont.truetype(str(FALLBACK_FONT), 23)
    small_font = ImageFont.truetype(str(FALLBACK_FONT), 11)
    title = name.strip() or Path(filename).stem
    lines = []
    line = ''
    for character in title:
        if line and draw.textlength(line + character, font=title_font) > 148:
            lines.append(line)
            line = character
        else:
            line += character
    if line:
        lines.append(line)
    if len(lines) > 3:
        title_font = ImageFont.truetype(str(FALLBACK_FONT), 18)
        lines = []
        line = ''
        for character in title:
            if line and draw.textlength(line + character, font=title_font) > 148:
                lines.append(line)
                line = character
            else:
                line += character
        if line:
            lines.append(line)
        if len(lines) > 4:
            lines = lines[:3] + [lines[3][:-1] + '…']

    title_y = 68 if len(lines) <= 3 else 58
    line_height = 29 if title_font.size == 23 else 24
    for index, text in enumerate(lines):
        x = (size - draw.textlength(text, font=title_font)) / 2
        y = title_y + index * line_height
        draw.text((x + 1, y + 2), text, font=title_font, fill=(0, 0, 0, 150), stroke_width=1)
        draw.text((x, y), text, font=title_font, fill=(255, 248, 226, 255),
                  stroke_width=1, stroke_fill=accent + (220,))
    draw.text((14, 27), '冒 泡 游 戏', font=small_font, fill=(255, 255, 255, 205))
    return image


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mrps', nargs='?', type=Path, default=ROOT / 'maopao-revival/vendor/vmrp.github.io/public/mrps')
    args = parser.parse_args()
    if not args.mrps.is_dir():
        parser.error(f'MRP directory does not exist: {args.mrps}')
    art = {}
    sources = json.loads(SOURCES.read_text(encoding='utf-8'))
    packages = sorted(args.mrps.glob('*.mrp'))
    package_names = {path.name for path in packages}
    for filename, spec in sorted(sources.items()):
        if filename not in package_names:
            parser.error(f'MRP package does not exist: {filename}')
        try:
            assets = mrp_artwork.read_mrp_assets(args.mrps / filename)
        except OSError as error:
            parser.error(str(error))
        icon = source_artwork(assets, spec)
        if icon is None or not icon.getbbox():
            parser.error(f'Cannot decode {filename}: {spec}')
        icon.thumbnail((96, 96), Image.Resampling.LANCZOS)
        stream = BytesIO()
        icon.save(stream, 'PNG', optimize=True)
        image = stream.getvalue()
        key = hashlib.sha256(image).hexdigest()[:20] + '.png'
        art[filename] = (key, image)
    generated_fallbacks = 0
    for path in packages:
        if path.name in art:
            continue
        title = mrp_artwork.read_mrp_name(path)
        icon = title_artwork(title, path.name)
        icon.thumbnail((96, 96), Image.Resampling.LANCZOS)
        stream = BytesIO()
        icon.save(stream, 'PNG', optimize=True)
        image = stream.getvalue()
        key = hashlib.sha256(image).hexdigest()[:20] + '.png'
        art[path.name] = (key, image)
        generated_fallbacks += 1
    if not art:
        parser.error('No recognizable artwork found')
    output = ROOT / 'apps/web/public/mrp-artwork'
    output.mkdir(parents=True, exist_ok=True)
    for key, image in art.values():
        (output / key).write_bytes(image)
    generated = {key for key, _ in art.values()}
    for old in output.glob('*.png'):
        if old.name not in generated:
            old.unlink()
    index = {filename: key for filename, (key, _) in art.items()}
    (ROOT / 'apps/web/src/mrp-artwork.json').write_text(json.dumps(index, indent=2) + '\n', encoding='utf-8')
    print(f'{len(art) - generated_fallbacks} MRP games use extracted artwork')
    print(f'{generated_fallbacks} MRP games use generated title artwork')
    print(f'{len(art)} MRP games have artwork')


if __name__ == '__main__':
    main()
