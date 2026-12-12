"""Decode the bitmap resources embedded in MRP packages.

MRP packages do not have a standard icon location. The same artwork may be a
plain BMP, a gzip-wrapped RGB565 buffer, an 8-bit palette BMP, a small
`.pna`/`.slg` container, or a `.png` file that actually holds a palette bitmap.
This module normalises all of those into a PIL image plus whether the dimensions
came from a header or had to be inferred.
"""
from __future__ import annotations

import io
import math
import struct
import zlib
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageStat

MAX_SIDE = 400
MAX_PIXELS = MAX_SIDE * MAX_SIDE
MAX_DECOMPRESSED = MAX_PIXELS * 2 + 4096

# Raw RGB565 buffers have no width/height header. These are the sizes that can
# be trusted without guessing.
STANDARD_SIZES = (
    (176, 208), (176, 220), (176, 144), (240, 320), (240, 160),
    (128, 160), (240, 400), (320, 480),
)
# Extensions that never hold a bitmap. Everything else is probed by content.
NON_IMAGE_EXTENSIONS = frozenset({
    '.mr', '.mid', '.txt', '.rc', '.ext', '.dat', '.bin', '.map', '.m',
    '.a', '.am', '.con', '.ip', '.mp3', '.m4a', '.wav', '.so', '.dll',
    '.cfg', '.ini', '.xml', '.sl', '.res',
})
STANDARD_MAGIC = (b'\x89PNG\r\n\x1a\n', b'BM', b'\xff\xd8\xff', b'GIF87a', b'GIF89a', b'RIFF')

# Perceptual hashes of platform/publisher logos that are shared by unrelated
# titles. They are not game artwork and look wrong on a library card.
PLATFORM_LOGOS = (
    ('skyengine', 0x1F197B1F0F0D1717),
    ('skyengine-alt', 0x1F397B1F0F0D1717),
    ('bubble-m', 0x0E070F071F3F1F07),
    ('green-m', 0x71DC9C9EBCFCF132),
    ('green-m-alt', 0x71DC9C96BCFCF132),
    ('green-m-magenta', 0x3E9F1D17BE797214),
    ('windthunder', 0x181999F557554141),
    ('letang', 0x66CC56B2CCCCACA4),
    ('meijoy', 0x40D0D4B4AA0000),
    ('qq-game-center', 0x071B39793B070C00),
)


@dataclass(frozen=True)
class EmbeddedImage:
    image: Image.Image
    width: int
    height: int
    # True when width/height came from a header (or an exact size), False when
    # they were inferred from the pixel count.
    exact_size: bool
    kind: str


def _lookup_rgb565() -> bytes:
    table = bytearray(65536 * 4)
    for value in range(65536):
        offset = value * 4
        table[offset] = (value >> 11) * 255 // 31
        table[offset + 1] = ((value >> 5) & 63) * 255 // 63
        table[offset + 2] = (value & 31) * 255 // 31
        table[offset + 3] = 0 if value == 0xF81F else 255
    return bytes(table)


_RGB565_LUT = _lookup_rgb565()


def read_mrp_assets(path: str | Path) -> list[tuple[str, bytes]]:
    """The (name, payload) pairs in an MRP resource table."""
    data = Path(path).read_bytes()
    if len(data) < 240 or data[:4] != b'MRPG':
        return []
    end = struct.unpack_from('<I', data, 4)[0] + 8
    cursor = struct.unpack_from('<I', data, 12)[0]
    if not 240 <= cursor <= end <= len(data):
        return []
    assets = []
    while cursor + 4 <= end:
        length = struct.unpack_from('<I', data, cursor)[0]
        cursor += 4
        if not length or cursor + length + 12 > end:
            break
        name = data[cursor:cursor + length].split(b'\0')[0].decode('ascii', 'ignore')
        cursor += length
        start, size = struct.unpack_from('<II', data, cursor)
        cursor += 12
        if end <= start <= start + size <= len(data) and size:
            assets.append((name, data[start:start + size]))
    return assets


def read_mrp_name(path: str | Path) -> str:
    data = Path(path).read_bytes()[:52]
    if len(data) < 52 or data[:4] != b'MRPG':
        return Path(path).stem
    return data[28:52].split(b'\0')[0].decode('gbk', 'replace').strip() or Path(path).stem


def resolve_asset(assets: list[tuple[str, bytes]], spec: object) -> bytes | None:
    """Resolve an entry from artwork-sources.json.

    A string keeps the legacy behaviour of selecting the first asset with that
    name. A mapping with `asset` and `index` selects one exact table entry,
    which is needed when a package repeats a name such as `.bmp`.
    """
    if isinstance(spec, str):
        for name, payload in assets:
            if name.lower() == spec.lower():
                return payload
        return None
    if not isinstance(spec, dict):
        return None
    index = spec.get('index')
    name = spec.get('asset')
    if not isinstance(index, int) or not 0 <= index < len(assets):
        return None
    actual, payload = assets[index]
    if not isinstance(name, str) or actual.lower() != name.lower():
        return None
    return payload


def unwrap_gzip(payload: bytes, limit: int = MAX_DECOMPRESSED) -> bytes | None:
    if not payload.startswith(b'\x1f\x8b'):
        return payload
    try:
        reader = zlib.decompressobj(wbits=31)
        output = reader.decompress(payload, limit)
        if not reader.eof or len(output) > limit:
            return None
        return output
    except zlib.error:
        return None


def rgb565_image(raw: bytes, width: int, height: int) -> Image.Image | None:
    count = width * height
    if count <= 0 or len(raw) < count * 2:
        return None
    pixels = struct.unpack_from('<%dH' % count, raw)
    output = bytearray(count * 4)
    for index, value in enumerate(pixels):
        offset = index * 4
        table = value * 4
        output[offset:offset + 4] = _RGB565_LUT[table:table + 4]
    return Image.frombytes('RGBA', (width, height), bytes(output))


def _row_discontinuity(luma: list[int], width: int, height: int) -> float:
    """Vertical-to-horizontal luminance discontinuity; smaller means rows align cleanly."""
    count = width * height
    step = max(1, count // 60000)
    horizontal = vertical = hcount = vcount = 0
    for index in range(0, count, step):
        x = index % width
        y = index // width
        value = luma[index]
        if x:
            horizontal += abs(value - luma[index - 1])
            hcount += 1
        if y:
            vertical += abs(value - luma[index - width])
            vcount += 1
    if not hcount or not vcount:
        return 9.0
    hm = horizontal / hcount
    vm = vertical / vcount
    if hm < 0.1:
        return 0.0
    aspect_penalty = 1.0 if 0.3 <= width / height <= 3.3 else 1.25
    return (vm / hm) * aspect_penalty


def infer_raw_dimensions(raw: bytes) -> tuple[int, int, bool] | None:
    """Infer width/height for a headerless RGB565 buffer.

    A raw buffer carries no dimensions, so every divisor pair with a plausible
    aspect ratio is a candidate. The correct width minimizes vertical luminance
    discontinuity across adjacent rows.
    """
    count = len(raw) // 2
    if not count or len(raw) % 2:
        return None
    side = math.isqrt(count)
    if side * side == count and 12 <= side <= MAX_SIDE:
        return side, side, True
    standard = [(width, height) for width, height in STANDARD_SIZES if width * height == count]
    if standard:
        if len(standard) == 1:
            return standard[0][0], standard[0][1], True
        pixels = struct.unpack_from('<%dH' % count, raw)
        luma = [(((p >> 11) * 8) * 3 + (((p >> 5) & 63) * 4) * 6 + ((p & 31) * 8)) // 10 for p in pixels]
        width, height = min(standard, key=lambda size: _row_discontinuity(luma, *size))
        return width, height, True
    candidates = []
    for width in range(12, min(MAX_SIDE, count // 12) + 1):
        if count % width:
            continue
        height = count // width
        if 12 <= height <= MAX_SIDE and 0.15 <= width / height <= 6.0:
            candidates.append((width, height))
    if not candidates:
        return None
    pixels = struct.unpack_from('<%dH' % count, raw)
    luma = [(((p >> 11) * 8) * 3 + (((p >> 5) & 63) * 4) * 6 + ((p & 31) * 8)) // 10 for p in pixels]
    width, height = min(candidates, key=lambda size: _row_discontinuity(luma, *size))
    return width, height, False


def _decode_standard(raw: bytes) -> Image.Image | None:
    if not raw.startswith(STANDARD_MAGIC):
        return None
    try:
        with Image.open(io.BytesIO(raw)) as image:
            width, height = image.size
            # Check the declared size before decoding so a crafted header
            # cannot force a large allocation.
            if not (12 <= min(width, height) and max(width, height) <= MAX_SIDE):
                return None
            image.load()
            return image.convert('RGBA')
    except (OSError, ValueError, Image.DecompressionBombError):
        return None


def _decode_palette_png(raw: bytes) -> Image.Image | None:
    # Some packages use a .png extension for width, height, flags, palette size,
    # an RGB565 palette and 8-bit indices.
    if len(raw) < 7:
        return None
    width, height, flags, colors = struct.unpack_from('<HHBH', raw)
    start = 7 + colors * 2
    if (flags not in (0, 1) or not 12 <= min(width, height) <= max(width, height) <= MAX_SIDE
            or not 1 <= colors <= 256 or len(raw) != start + width * height):
        return None
    indices = raw[start:]
    if max(indices) >= colors:
        return None
    palette = []
    for index, (color,) in enumerate(struct.iter_unpack('<H', raw[7:start])):
        entry = bytearray(_RGB565_LUT[color * 4:color * 4 + 4])
        entry[3] = 0 if flags == 1 and index == 0 else 255
        palette.append(bytes(entry))
    return Image.frombytes('RGBA', (width, height), b''.join(palette[index] for index in indices))


def _decode_pna(raw: bytes) -> EmbeddedImage | None:
    # [width u16][height u16][gzip length u32][gzip RGB565]
    if len(raw) < 8:
        return None
    width, height = struct.unpack_from('<HH', raw)
    length = struct.unpack_from('<I', raw, 4)[0]
    if not width or not height or max(width, height) > MAX_SIDE or len(raw) != 8 + length:
        return None
    pixels = unwrap_gzip(raw[8:])
    if pixels is None or len(pixels) < width * height * 2:
        return None
    image = rgb565_image(pixels, width, height)
    return None if image is None else EmbeddedImage(image, width, height, True, 'pna')


def _decode_slg(raw: bytes) -> EmbeddedImage | None:
    # [type u16]['\xef\xbb'][width u16][height u16][gzip length u32][gzip]
    # The decompressed payload starts with RGB565 pixels; some files append a
    # small metadata block, which is ignored.
    if len(raw) < 12 or raw[2:4] != b'\xef\xbb':
        return None
    width, height = struct.unpack_from('<HH', raw, 4)
    length = struct.unpack_from('<I', raw, 8)[0]
    if not width or not height or max(width, height) > MAX_SIDE or len(raw) != 12 + length:
        return None
    pixels = unwrap_gzip(raw[12:])
    if pixels is None or len(pixels) < width * height * 2:
        return None
    image = rgb565_image(pixels, width, height)
    return None if image is None else EmbeddedImage(image, width, height, True, 'slg')


def _decode_be_rgb565(raw: bytes) -> EmbeddedImage | None:
    # Some packages use a .png extension for [u16be width][u16be height][raw RGB565].
    if len(raw) < 4:
        return None
    width, height = struct.unpack_from('>HH', raw)
    if not 12 <= min(width, height) <= max(width, height) <= MAX_SIDE or len(raw) != 4 + width * height * 2:
        return None
    image = rgb565_image(raw[4:], width, height)
    return None if image is None else EmbeddedImage(image, width, height, True, 'be-rgb565')


def _decode_asbm(raw: bytes) -> EmbeddedImage | None:
    # Uncompressed ASBM uses a 16- or 20-byte header before RGB565 pixels.
    if len(raw) < 16 or raw[:4] != b'ASBM':
        return None
    hdr_size, width, height, bpp = struct.unpack_from('<HHHH', raw, 4)
    if hdr_size != 16 or bpp != 16 or not 12 <= min(width, height) <= max(width, height) <= MAX_SIDE:
        return None
    pixel_start = len(raw) - width * height * 2
    if raw[12:16] == b'\x01\x01\x00\x00' and height == 255 and pixel_start == 16 + width * 2:
        stride = width * 2
        blocks = [raw[offset:offset + 16 * stride] for offset in range(16, len(raw), 16 * stride)]
        if any(block[:stride] != b'\x1f\xf8' * width for block in blocks[1:]):
            return None
        pixels = b''.join(block[stride:] for block in blocks)
        height = 240
    elif pixel_start in (16, 20):
        pixels = raw[pixel_start:]
    else:
        return None
    image = rgb565_image(pixels, width, height)
    return None if image is None else EmbeddedImage(image, width, height, True, 'asbm')


def _decode_img_ffff(raw: bytes) -> EmbeddedImage | None:
    # [0xFFFF][u16le width][u16le height][raw RGB565]
    if len(raw) < 6 or raw[:2] != b'\xff\xff':
        return None
    width, height = struct.unpack_from('<HH', raw, 2)
    if not 12 <= min(width, height) <= max(width, height) <= MAX_SIDE or len(raw) != 6 + width * height * 2:
        return None
    image = rgb565_image(raw[6:], width, height)
    return None if image is None else EmbeddedImage(image, width, height, True, 'img-ffff')


def _decode_palette_img(raw: bytes) -> EmbeddedImage | None:
    # Palette IMG: [type=1][width u8][height u8][indices][colors u8][RGB565 palette].
    if len(raw) < 4 or raw[0] != 1:
        return None
    width, height = raw[1:3]
    if not 12 <= min(width, height) <= max(width, height) <= MAX_SIDE:
        return None
    palette_size_offset = 3 + width * height
    if len(raw) <= palette_size_offset:
        return None
    colors = raw[palette_size_offset]
    palette_start = palette_size_offset + 1
    if not 1 <= colors <= 256 or len(raw) != palette_start + colors * 2:
        return None
    indices = raw[3:palette_size_offset]
    if max(indices) >= colors:
        return None
    palette = [bytes(_RGB565_LUT[color * 4:color * 4 + 4])
               for (color,) in struct.iter_unpack('<H', raw[palette_start:])]
    image = Image.frombytes('RGBA', (width, height), b''.join(palette[index] for index in indices))
    return EmbeddedImage(image, width, height, True, 'palette-img')


def _decode_palette_pic(raw: bytes) -> EmbeddedImage | None:
    # Palette PIC: [u16le width][u16le height][256 RGB565 colors][8-bit indices].
    if len(raw) < 516:
        return None
    width, height = struct.unpack_from('<HH', raw)
    if not 12 <= min(width, height) <= max(width, height) <= MAX_SIDE:
        return None
    palette_end = 4 + 256 * 2
    if len(raw) != palette_end + width * height:
        return None
    colors = [tuple(_RGB565_LUT[color * 4:color * 4 + 4])
              for (color,) in struct.iter_unpack('<H', raw[4:palette_end])]
    image = Image.new('RGBA', (width, height))
    image.putdata([colors[index] for index in raw[palette_end:]])
    return EmbeddedImage(image, width, height, True, 'palette-pic')


def _decode_palette_imgs(raw: bytes) -> EmbeddedImage | None:
    # Type 3 IMG sequences store a shared palette followed by indexed pixels.
    # Only single-frame images can be reconstructed without a frame layout.
    if len(raw) < 8 or raw[:2] != b'\x03\x01':
        return None
    colors = int.from_bytes(raw[2:6], 'little')
    palette_end = 6 + colors * 2
    if not 1 <= colors <= 256 or not palette_end < len(raw) <= palette_end + MAX_PIXELS:
        return None
    indices = raw[palette_end:]
    if max(indices) >= colors:
        return None
    palette = [raw[offset:offset + 2] for offset in range(6, palette_end, 2)]
    pixels = b''.join(palette[index] for index in indices)
    dimensions = infer_raw_dimensions(pixels)
    if dimensions is None:
        return None
    width, height, exact = dimensions
    image = rgb565_image(pixels, width, height)
    return None if image is None else EmbeddedImage(image, width, height, exact, 'palette-imgs')


def _decode_fmp(raw: bytes) -> EmbeddedImage | None:
    if len(raw) < 4:
        return None
    width, height = struct.unpack_from('>HH', raw)
    if not 12 <= min(width, height) <= max(width, height) <= MAX_SIDE or len(raw) != 4 + width * height * 2:
        return None
    image = rgb565_image(raw[4:], width, height)
    return EmbeddedImage(image, width, height, True, 'fmp')


def _decode_single_frame_tmp(raw: bytes) -> EmbeddedImage | None:
    if len(raw) < 5 or raw[:2] != b'\x01\x00':
        return None
    width, height = raw[2:4]
    if min(width, height) < 12 or len(raw) != 5 + width * height * 2:
        return None
    image = rgb565_image(raw[5:], width, height)
    return EmbeddedImage(image, width, height, True, 'tmp')


def _decode_tiled_tmp(raw: bytes) -> EmbeddedImage | None:
    # Full-screen menu backgrounds store 300 tiles in 15 columns of 16×16.
    if raw[:2] != b'\x2c\x01' or len(raw) != 2 + 300 * 515:
        return None
    image = Image.new('RGBA', (240, 320))
    for index in range(300):
        offset = 2 + index * 515
        if raw[offset:offset + 2] != b'\x10\x10':
            return None
        tile = rgb565_image(raw[offset + 3:offset + 515], 16, 16)
        image.paste(tile, (index % 15 * 16, index // 15 * 16))
    return EmbeddedImage(image, 240, 320, True, 'tiled-tmp')


def _decode_p2_pic(raw: bytes) -> EmbeddedImage | None:
    # Single-frame P2\0\0 (.pic): 32-byte header with width/height at offset 22.
    if len(raw) < 32 or raw[:4] != b'P2\x00\x00':
        return None
    frames = struct.unpack_from('<H', raw, 4)[0]
    width, height = struct.unpack_from('<HH', raw, 22)
    if frames != 1 or not 12 <= min(width, height) <= max(width, height) <= MAX_SIDE:
        return None
    if len(raw) != 32 + width * height * 2:
        return None
    image = rgb565_image(raw[32:], width, height)
    return None if image is None else EmbeddedImage(image, width, height, True, 'p2-pic')


def decode_asset(name: str, payload: bytes) -> EmbeddedImage | None:
    raw = unwrap_gzip(payload)
    if raw is None or not raw:
        return None
    image = _decode_standard(raw)
    if image is not None:
        return EmbeddedImage(image, image.width, image.height, True, 'image')
    lower = name.lower()
    if lower.endswith('.png'):
        image = _decode_palette_png(raw)
        if image is not None:
            return EmbeddedImage(image, image.width, image.height, True, 'palette-png')
        return _decode_be_rgb565(raw)
    if lower.endswith('.pna'):
        return _decode_pna(raw)
    if lower.endswith('.slg'):
        return _decode_slg(raw)
    if lower.endswith('.b16'):
        return _decode_asbm(raw)
    if lower.endswith('.img'):
        return _decode_img_ffff(raw) or _decode_palette_img(raw)
    if lower.endswith('.imgs'):
        return _decode_palette_imgs(raw)
    if lower.endswith('.fmp'):
        return _decode_fmp(raw)
    if lower.endswith('.tmp'):
        return _decode_single_frame_tmp(raw) or _decode_tiled_tmp(raw)
    if lower.endswith('.pic'):
        return _decode_palette_pic(raw) or _decode_p2_pic(raw)
    if lower.endswith(('.bmp', '.bmp256')) or '.' not in lower.rsplit('/', 1)[-1]:
        dimensions = infer_raw_dimensions(raw)
        if dimensions is None:
            return None
        width, height, exact = dimensions
        image = rgb565_image(raw, width, height)
        if image is None:
            return None
        return EmbeddedImage(image, width, height, exact, 'raw565')
    return None


def _gray_values(image: Image.Image) -> list[int]:
    gray = image.convert('L')
    if hasattr(gray, 'get_flattened_data'):
        return list(gray.get_flattened_data())
    return list(gray.getdata())


def dhash(image: Image.Image) -> int:
    values = _gray_values(image.resize((9, 8)))
    value = 0
    for y in range(8):
        for x in range(8):
            value = (value << 1) | (1 if values[y * 9 + x] > values[y * 9 + x + 1] else 0)
    return value


def hamming(left: int, right: int) -> int:
    return (left ^ right).bit_count()


def is_platform_logo(value: int) -> bool:
    return any(hamming(value, logo) <= 10 for _, logo in PLATFORM_LOGOS)


def image_metrics(image: Image.Image) -> dict[str, float]:
    """Cheap statistics used to reject noise, blank images and mis-framed data."""
    width, height = image.size
    gray = image.convert('L')
    deviation = ImageStat.Stat(gray).stddev[0]
    alpha = ImageStat.Stat(image.getchannel('A')).mean[0] / 255
    values = _gray_values(gray)
    step_x = max(1, width // 200)
    step_y = max(1, height // 200)
    horizontal = vertical = hcount = vcount = 0
    for y in range(1, height, step_y):
        row = y * width
        previous = row - width
        for x in range(1, width, step_x):
            value = values[row + x]
            horizontal += abs(value - values[row + x - 1])
            vertical += abs(value - values[previous + x])
            hcount += 1
            vcount += 1
    return {
        'std': deviation,
        'alpha': alpha,
        'ratio': (horizontal / hcount) / (vertical / vcount + 1e-6) if hcount and vcount else 9.0,
    }
