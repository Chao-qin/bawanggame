#!/usr/bin/env python3
"""Extract small catalog images from the vmrp mirror's existing MRP packages.

Run with Python and Pillow: python3 maopao-revival/tools/gen_artwork.py [mrps-directory]
"""
import argparse
import hashlib
import json
import math
import struct
import zlib
from collections import Counter
from io import BytesIO
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
CATALOG = ROOT / 'maopao-revival/hall/manifest.json'
ICONS = ('aicon.bmp', 'appicon.bmp', 'icon.bmp', 'icon.png', 'cover_mini.png', 'cover_mini.bmp')
COVERS = ('cover.bmp', 'title.bmp', 'mainmenu.bmp', 'start.bmp', 'logo.bmp')
MAX_BITMAP = 240 * 320 * 2
# Visual inspection found sprite sheets or unrecognizable pixels in these candidates.
SKIP = {
    '313007_240320_gesd.mrp', '316001_240320_gmxmj.mrp', '316025_240320_gqjxts.mrp',
    '320006_240320_gjpfcm.mrp', '332023_240320_gxymyz.mrp', '391044_240320_adds.mrp',
    '399723_240320_grxsgs.mrp', 'opmnfw.mrp', 'opsksc.mrp', 'zmdzz.mrp',
}


def bitmaps(data):
    if len(data) < 240 or data[:4] != b'MRPG':
        return
    end = struct.unpack_from('<I', data, 4)[0] + 8
    cursor = struct.unpack_from('<I', data, 12)[0]
    if not 240 <= cursor <= end <= len(data):
        return
    while cursor + 4 <= end:
        length = struct.unpack_from('<I', data, cursor)[0]
        cursor += 4
        if not length or cursor + length + 12 > end:
            return
        name = data[cursor:cursor + length].split(b'\0')[0].decode('ascii', 'ignore').lower()
        cursor += length
        start, size = struct.unpack_from('<II', data, cursor)
        cursor += 12
        if name in ICONS + COVERS and end <= start <= start + size <= len(data) and 0 < size <= MAX_BITMAP:
            raw = data[start:start + size]
            try:
                if raw.startswith(b'\x1f\x8b'):
                    reader = zlib.decompressobj(wbits=31)
                    raw = reader.decompress(raw, MAX_BITMAP + 1)
                    if not reader.eof or len(raw) > MAX_BITMAP:
                        continue
                yield name, raw
            except zlib.error:
                continue


def decode(name, raw):
    if raw.startswith((b'\x89PNG\r\n\x1a\n', b'BM')):
        try:
            with Image.open(BytesIO(raw)) as image:
                if 12 <= min(image.size) and max(image.size) <= 320:
                    return image.convert('RGBA')
        except (OSError, ValueError, Image.DecompressionBombError):
            return None
        return None
    if not name.endswith('.bmp') or len(raw) % 2:
        return None
    count = len(raw) // 2
    side = math.isqrt(count)
    if count == side ** 2 and 12 <= side <= 240:
        size = (side, side)
    elif name in COVERS and count in (176 * 220, 240 * 320):
        size = (176, 220) if count == 176 * 220 else (240, 320)
    else:
        return None
    pixels = bytearray()
    for (value,) in struct.iter_unpack('<H', raw):
        pixels.extend(((value >> 11) * 255 // 31, ((value >> 5) & 63) * 255 // 63,
                       (value & 31) * 255 // 31, 0 if value == 0xf81f else 255))
    return Image.frombytes('RGBA', size, pixels)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mrps', nargs='?', type=Path, default=ROOT / 'maopao-revival/vendor/vmrp.github.io/public/mrps')
    args = parser.parse_args()
    if not args.mrps.is_dir():
        parser.error(f'MRP directory does not exist: {args.mrps}')
    candidates = {}
    for game in json.loads(CATALOG.read_text(encoding='utf-8')):
        filename = game['file']
        if filename in SKIP:
            continue
        source = args.mrps / filename
        if not source.is_file():
            continue
        images = dict(bitmaps(source.read_bytes()))
        candidates[filename] = {name: images[name] for name in ICONS + COVERS if name in images}
    # Shared splash images usually show an engine or publisher logo.
    counts = Counter(raw for game in candidates.values() for raw in set(game.values()))
    art = {}
    for filename, images in sorted(candidates.items()):
        for name, raw in images.items():
            if counts[raw] > 1:
                continue
            icon = decode(name, raw)
            if icon is None or not icon.getbbox():
                continue
            icon.thumbnail((96, 96), Image.Resampling.LANCZOS)
            stream = BytesIO()
            icon.save(stream, 'PNG', optimize=True)
            image = stream.getvalue()
            key = hashlib.sha256(image).hexdigest()[:20] + '.png'
            art[filename] = (key, image)
            break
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
    print(f'{len(art)} MRP games have artwork')


if __name__ == '__main__':
    main()
