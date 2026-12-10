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
from io import BytesIO
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SOURCES = Path(__file__).with_name('artwork-sources.json')
MAX_BITMAP = 240 * 320 * 2


def read_bitmap(data, asset):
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
        if name == asset and end <= start <= start + size <= len(data) and 0 < size <= MAX_BITMAP:
            raw = data[start:start + size]
            try:
                if raw.startswith(b'\x1f\x8b'):
                    reader = zlib.decompressobj(wbits=31)
                    raw = reader.decompress(raw, MAX_BITMAP + 1)
                    if not reader.eof or len(raw) > MAX_BITMAP:
                        continue
                return raw
            except zlib.error:
                continue


def rgb565(value, transparent):
    return ((value >> 11) * 255 // 31, ((value >> 5) & 63) * 255 // 63,
            (value & 31) * 255 // 31, 0 if transparent else 255)


def decode_palette_bitmap(raw):
    # Some packages use a .png extension for a width/height, flags, palette size, RGB565 palette and 8-bit indices.
    if len(raw) < 7:
        return None
    width, height, flags, colors = struct.unpack_from('<HHBH', raw)
    start = 7 + colors * 2
    if (flags not in (0, 1) or not 12 <= min(width, height) <= max(width, height) <= 320
            or not 1 <= colors <= 256 or len(raw) != start + width * height):
        return None
    indices = raw[start:]
    if max(indices) >= colors:
        return None
    palette = [bytes(rgb565(color, flags == 1 and index == 0))
               for index, (color,) in enumerate(struct.iter_unpack('<H', raw[7:start]))]
    return Image.frombytes('RGBA', (width, height), b''.join(palette[index] for index in indices))


def decode(name, raw):
    if raw.startswith((b'\x89PNG\r\n\x1a\n', b'BM', b'\xff\xd8\xff', b'GIF87a', b'GIF89a')):
        try:
            with Image.open(BytesIO(raw)) as image:
                if 12 <= min(image.size) and max(image.size) <= 320:
                    return image.convert('RGBA')
        except (OSError, ValueError, Image.DecompressionBombError):
            return None
        return None
    if name.endswith('.png'):
        return decode_palette_bitmap(raw)
    if not name.endswith('.bmp') or len(raw) % 2:
        return None
    count = len(raw) // 2
    side = math.isqrt(count)
    if count == side ** 2 and 12 <= side <= 240:
        size = (side, side)
    else:
        size = next(((w, h) for w, h in ((176, 208), (176, 220), (240, 320)) if w * h == count), None)
        if size is None:
            return None
    pixels = bytearray()
    for (value,) in struct.iter_unpack('<H', raw):
        pixels.extend(rgb565(value, value == 0xf81f))
    return Image.frombytes('RGBA', size, pixels)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mrps', nargs='?', type=Path, default=ROOT / 'maopao-revival/vendor/vmrp.github.io/public/mrps')
    args = parser.parse_args()
    if not args.mrps.is_dir():
        parser.error(f'MRP directory does not exist: {args.mrps}')
    art = {}
    for filename, asset in sorted(json.loads(SOURCES.read_text(encoding='utf-8')).items()):
        try:
            raw = read_bitmap((args.mrps / filename).read_bytes(), asset)
        except OSError as error:
            parser.error(str(error))
        icon = decode(asset, raw) if raw else None
        if icon is None or not icon.getbbox():
            parser.error(f'Cannot decode {filename}: {asset}')
        icon.thumbnail((96, 96), Image.Resampling.LANCZOS)
        stream = BytesIO()
        icon.save(stream, 'PNG', optimize=True)
        image = stream.getvalue()
        key = hashlib.sha256(image).hexdigest()[:20] + '.png'
        art[filename] = (key, image)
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
