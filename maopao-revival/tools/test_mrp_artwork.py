#!/usr/bin/env python3
"""Tests for the MRP artwork decoders. Run with:
    python3 -m unittest maopao-revival/tools/test_mrp_artwork.py
"""
import gzip
import struct
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import mrp_artwork


def rgb565(red: int, green: int, blue: int) -> int:
    return ((red * 31 // 255) << 11) | ((green * 63 // 255) << 5) | (blue * 31 // 255)


def solid(width: int, height: int, value: int = 0x1234) -> bytes:
    return struct.pack('<%dH' % (width * height), *([value] * (width * height)))


def make_package(entries: list[tuple[str, bytes]]) -> bytes:
    header = bytearray(240)
    header[:4] = b'MRPG'
    table_start = 240
    table = bytearray()
    data_offset = table_start + sum(4 + len(name.encode()) + 1 + 12 for name, _ in entries)
    payloads = bytearray()
    for name, payload in entries:
        encoded = name.encode() + b'\0'
        table += struct.pack('<I', len(encoded)) + encoded
        table += struct.pack('<III', data_offset + len(payloads), len(payload), 0)
        payloads += payload
    table_end = table_start + len(table)
    struct.pack_into('<I', header, 4, table_end - 8)
    struct.pack_into('<I', header, 8, table_end + len(payloads))
    struct.pack_into('<I', header, 12, table_start)
    return bytes(header + table + payloads)


class ReadAssetsTest(unittest.TestCase):
    def test_reads_table(self):
        package = make_package([('icon.bmp', b'hello'), ('title.bmp', b'world!')])
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'game.mrp'
            path.write_bytes(package)
            self.assertEqual(mrp_artwork.read_mrp_assets(path),
                             [('icon.bmp', b'hello'), ('title.bmp', b'world!')])


class ResolveAssetTest(unittest.TestCase):
    ASSETS = [('icon.bmp', b'first'), ('.bmp', b'first-dot'), ('.bmp', b'second-dot')]

    def test_string_selects_first_matching_name(self):
        self.assertEqual(mrp_artwork.resolve_asset(self.ASSETS, 'icon.bmp'), b'first')
        self.assertEqual(mrp_artwork.resolve_asset(self.ASSETS, '.bmp'), b'first-dot')

    def test_mapping_selects_exact_table_entry(self):
        self.assertEqual(mrp_artwork.resolve_asset(self.ASSETS, {'asset': '.bmp', 'index': 2}), b'second-dot')
        self.assertEqual(mrp_artwork.resolve_asset(self.ASSETS, {'asset': '.bmp', 'index': 1}), b'first-dot')

    def test_mapping_rejects_mismatched_or_missing_entry(self):
        self.assertIsNone(mrp_artwork.resolve_asset(self.ASSETS, {'asset': 'icon.bmp', 'index': 2}))
        self.assertIsNone(mrp_artwork.resolve_asset(self.ASSETS, {'asset': '.bmp', 'index': 9}))
        self.assertIsNone(mrp_artwork.resolve_asset(self.ASSETS, {'asset': '.bmp'}))


class ContainerTest(unittest.TestCase):
    def test_pna(self):
        pixels = solid(12, 12)
        compressed = gzip.compress(pixels)
        payload = struct.pack('<HHI', 12, 12, len(compressed)) + compressed
        decoded = mrp_artwork.decode_asset('sprite.pna', payload)
        self.assertIsNotNone(decoded)
        self.assertEqual((decoded.width, decoded.height), (12, 12))
        self.assertTrue(decoded.exact_size)
        self.assertEqual(decoded.kind, 'pna')

    def test_slg_ignores_trailing_metadata(self):
        pixels = solid(14, 10)
        compressed = gzip.compress(pixels + b'\x00meta')
        payload = struct.pack('<H', 0) + b'\xef\xbb' + struct.pack('<HHI', 14, 10, len(compressed)) + compressed
        decoded = mrp_artwork.decode_asset('logo.slg', payload)
        self.assertIsNotNone(decoded)
        self.assertEqual((decoded.width, decoded.height), (14, 10))
        self.assertEqual(decoded.kind, 'slg')

    def test_palette_png(self):
        palette = struct.pack('<HH', rgb565(255, 0, 0), rgb565(0, 0, 255))
        indices = bytes([0, 1] * 72)
        payload = struct.pack('<HHBH', 12, 12, 0, 2) + palette + indices
        decoded = mrp_artwork.decode_asset('icon.png', payload)
        self.assertIsNotNone(decoded)
        self.assertEqual(decoded.kind, 'palette-png')
        self.assertEqual(decoded.image.getpixel((0, 0))[:3], (255, 0, 0))
        self.assertEqual(decoded.image.getpixel((1, 0))[:3], (0, 0, 255))

    def test_be_rgb565_png(self):
        payload = struct.pack('>HH', 16, 12) + solid(16, 12)
        decoded = mrp_artwork.decode_asset('menu.png', payload)
        self.assertIsNotNone(decoded)
        self.assertEqual((decoded.width, decoded.height), (16, 12))
        self.assertEqual(decoded.kind, 'be-rgb565')

    def test_asbm_b16(self):
        payload = b'ASBM' + struct.pack('<HHHHII', 16, 14, 12, 16, 0, 0) + solid(14, 12)
        decoded = mrp_artwork.decode_asset('cover.b16', payload)
        self.assertIsNotNone(decoded)
        self.assertEqual((decoded.width, decoded.height), (14, 12))
        self.assertEqual(decoded.kind, 'asbm')

    def test_img_ffff(self):
        payload = b'\xff\xff' + struct.pack('<HH', 14, 12) + solid(14, 12)
        decoded = mrp_artwork.decode_asset('cover.img', payload)
        self.assertIsNotNone(decoded)
        self.assertEqual((decoded.width, decoded.height), (14, 12))
        self.assertEqual(decoded.kind, 'img-ffff')

    def test_palette_img(self):
        palette = struct.pack('<3H', rgb565(255, 0, 0), rgb565(0, 255, 0), rgb565(0, 0, 255))
        payload = bytes([1, 12, 12]) + bytes([0, 1, 2] * 48) + bytes([3]) + palette
        decoded = mrp_artwork.decode_asset('cover.img', payload)
        self.assertIsNotNone(decoded)
        self.assertEqual((decoded.width, decoded.height), (12, 12))
        self.assertEqual(decoded.kind, 'palette-img')
        self.assertEqual(decoded.image.getpixel((0, 0))[:3], (255, 0, 0))
        self.assertEqual(decoded.image.getpixel((1, 0))[:3], (0, 255, 0))

    def test_single_frame_imgs(self):
        palette = struct.pack('<2H', 0xF800, 0x001F)
        payload = b'\x03\x01' + struct.pack('<I', 2) + palette + bytes([0, 1] * 72)
        decoded = mrp_artwork.decode_asset('title.imgs', gzip.compress(payload))
        self.assertEqual(decoded.image.size, (12, 12))
        self.assertEqual(decoded.image.getpixel((1, 0)), (0, 0, 255, 255))
        self.assertIsNone(mrp_artwork.decode_asset('title.imgs', payload[:-1] + b'\x02'))

    def test_tiled_tmp_places_tiles_in_row_order(self):
        first_tile = b'\x10\x10\x00' + solid(16, 16, 0xF800)
        other_tile = b'\x10\x10\x01' + solid(16, 16, 0x001F)
        first_row = first_tile * 15
        payload = struct.pack('<H', 300) + first_row + other_tile * 285
        decoded = mrp_artwork.decode_asset('menu.tmp', payload)
        self.assertEqual(decoded.image.size, (240, 320))
        self.assertEqual(decoded.image.getpixel((239, 15)), (255, 0, 0, 255))
        self.assertEqual(decoded.image.getpixel((0, 16)), (0, 0, 255, 255))
        self.assertIsNone(mrp_artwork.decode_asset('menu.tmp', payload[:-1]))

    def test_p2_pic(self):
        header = b'P2\x00\x00' + struct.pack('<9H', 1, 12, 0, 0, 0xffff, 0, 0, 0, 0)
        header += struct.pack('<5H', 16, 12, 0, 0, 20)
        payload = header + solid(16, 12)
        decoded = mrp_artwork.decode_asset('mm01.pic', payload)
        self.assertIsNotNone(decoded)
        self.assertEqual((decoded.width, decoded.height), (16, 12))
        self.assertEqual(decoded.kind, 'p2-pic')

    def test_palette_pic(self):
        palette = [0xf81f, rgb565(255, 0, 0)] + [0] * 254
        indices = bytes([0, 1] * 96)
        payload = struct.pack('<HH', 16, 12) + struct.pack('<256H', *palette) + indices
        decoded = mrp_artwork.decode_asset('title.pic', gzip.compress(payload))
        self.assertIsNotNone(decoded)
        self.assertEqual((decoded.width, decoded.height), (16, 12))
        self.assertEqual(decoded.kind, 'palette-pic')
        self.assertEqual(decoded.image.getpixel((0, 0))[3], 0)
        self.assertEqual(decoded.image.getpixel((1, 0))[:3], (255, 0, 0))


class Raw565Test(unittest.TestCase):
    def test_square_dimensions_are_exact(self):
        decoded = mrp_artwork.decode_asset('icon.bmp', solid(12, 12))
        self.assertIsNotNone(decoded)
        self.assertEqual((decoded.width, decoded.height), (12, 12))
        self.assertTrue(decoded.exact_size)

    def test_infers_non_square_width_from_row_coherence(self):
        # 16x12 with flat rows: only the true width has zero horizontal change.
        pixels = [y * 100 for y in range(12) for _ in range(16)]
        raw = struct.pack('<192H', *pixels)
        decoded = mrp_artwork.decode_asset('cover.bmp', raw)
        self.assertIsNotNone(decoded)
        self.assertEqual((decoded.width, decoded.height), (16, 12))
        self.assertFalse(decoded.exact_size)

    def test_transparent_colour(self):
        raw = struct.pack('<144H', *([0xF81F] * 144))
        decoded = mrp_artwork.decode_asset('icon.bmp', raw)
        self.assertIsNotNone(decoded)
        self.assertEqual(decoded.image.getpixel((0, 0))[3], 0)


class HashTest(unittest.TestCase):
    def test_platform_logo_detection(self):
        self.assertTrue(mrp_artwork.is_platform_logo(0x1F197B1F0F0D1717))
        self.assertFalse(mrp_artwork.is_platform_logo(0xDEADBEEFCAFEF00D))

    def test_same_image_has_same_hash(self):
        first = mrp_artwork.decode_asset('a.bmp', solid(16, 16, 0x1234)).image
        second = mrp_artwork.decode_asset('b.bmp', solid(16, 16, 0x1234)).image
        self.assertEqual(mrp_artwork.dhash(first), mrp_artwork.dhash(second))
        self.assertEqual(mrp_artwork.hamming(0b1010, 0b1000), 1)


if __name__ == '__main__':
    unittest.main()
