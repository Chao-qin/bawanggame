#!/usr/bin/env python3
"""Extract small catalog images from the vmrp mirror's existing MRP packages.

Run with Python and Pillow: python3 maopao-revival/tools/gen_artwork.py [mrps-directory]
"""
import argparse
import hashlib
import json
from io import BytesIO
from pathlib import Path

from PIL import Image

import mrp_artwork

ROOT = Path(__file__).resolve().parents[2]
SOURCES = Path(__file__).with_name('artwork-sources.json')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mrps', nargs='?', type=Path, default=ROOT / 'maopao-revival/vendor/vmrp.github.io/public/mrps')
    args = parser.parse_args()
    if not args.mrps.is_dir():
        parser.error(f'MRP directory does not exist: {args.mrps}')
    art = {}
    for filename, spec in sorted(json.loads(SOURCES.read_text(encoding='utf-8')).items()):
        asset = spec if isinstance(spec, str) else spec.get('asset', '')
        try:
            assets = mrp_artwork.read_mrp_assets(args.mrps / filename)
        except OSError as error:
            parser.error(str(error))
        payload = mrp_artwork.resolve_asset(assets, spec)
        decoded = mrp_artwork.decode_asset(asset, payload) if payload else None
        icon = decoded.image if decoded else None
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
