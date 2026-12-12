#!/usr/bin/env python3
"""Find artwork candidates inside MRP packages and render review sheets.

MRP packages have no standard icon field, so this scanner decodes every
image-like resource, rejects shared platform logos and unconvincing buffers,
then writes a JSON report plus contact sheets. The sheets are the curation
step: once a candidate looks right, copy its `file -> asset` pair into
`artwork-sources.json` and run `gen_artwork.py`.

Run with Python and Pillow:
    python3 maopao-revival/tools/scan_artwork.py [mrps-directory] [--out DIR]
"""
from __future__ import annotations

import argparse
import collections
import json
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw

import mrp_artwork

ROOT = Path(__file__).resolve().parents[2]
SOURCES = Path(__file__).with_name('artwork-sources.json')
IMAGE_EXTENSIONS = frozenset({'', '.bmp', '.bmp256', '.png', '.gif', '.jpg', '.jpeg', '.webp', '.pna', '.slg', '.b16', '.img', '.imgs', '.pic', '.fmp', '.tmp'})
COVER_KEYWORDS = (
    ('cover', 45), ('title', 42), ('logo', 40), ('splash', 40), ('start', 38),
    ('welcome', 36), ('icon', 35), ('main', 30), ('menu', 28), ('face', 26),
    ('background', 20), ('bg', 22),
)
UI_MARKERS = ('item', 'skill', 'hair', 'button', 'btn', 'bar', 'cursor', 'font', 'digit', 'num', 'lock', 'pointer')


def score(name: str, image: Image.Image, exact: bool, stored_size: int) -> int:
    lower = name.lower()
    result = 0
    for keyword, bonus in COVER_KEYWORDS:
        if keyword in lower:
            result += bonus
            break
    if any(marker in lower for marker in UI_MARKERS):
        result -= 22
    width, height = image.size
    if exact:
        result += 10
    if width == height:
        result += 8
    if 32 <= min(width, height):
        result += 10
    if 64 <= min(width, height):
        result += 8
    if 100 <= min(width, height):
        result += 6
    if 0.55 <= width / height <= 1.8:
        result += 6
    if stored_size >= 1500:
        result += 5
    if stored_size >= 5000:
        result += 5
    return result


def inspect(index: int, asset: str, payload: bytes) -> dict | None:
    extension = Path(asset).suffix.lower()
    if extension not in IMAGE_EXTENSIONS:
        return None
    decoded = mrp_artwork.decode_asset(asset, payload)
    if decoded is None:
        return None
    width, height = decoded.image.size
    if min(width, height) < 12 or max(width, height) > mrp_artwork.MAX_SIDE:
        return None
    if max(width, height) / min(width, height) > 6:
        return None
    metrics = mrp_artwork.image_metrics(decoded.image)
    if metrics['std'] < 7 or metrics['alpha'] < 0.05:
        return None
    if decoded.kind == 'raw565':
        min_ratio = 0.18 if decoded.exact_size else 0.6
        if metrics['ratio'] < min_ratio:
            return None
    value = mrp_artwork.dhash(decoded.image)
    return {
        'index': index,
        'asset': asset,
        'width': width,
        'height': height,
        'exactSize': decoded.exact_size,
        'kind': decoded.kind,
        'size': len(payload),
        'score': score(asset, decoded.image, decoded.exact_size, len(payload)),
        'std': round(metrics['std'], 1),
        'alpha': round(metrics['alpha'], 3),
        'ratio': round(metrics['ratio'], 2),
        'hash': f'{value:016x}',
    }


def load_sources() -> dict[str, str]:
    try:
        return json.loads(SOURCES.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}


def confidence(record: dict | None) -> str:
    if record is None:
        return 'none'
    strong_name = record['score'] >= 45 or min(record['width'], record['height']) >= 96
    clean = record['std'] >= 10 and (record['kind'] != 'raw565' or record['ratio'] >= 0.7)
    if record['exactSize'] and strong_name and clean and min(record['width'], record['height']) >= 24:
        return 'high'
    if record['score'] >= 35 and min(record['width'], record['height']) >= 24:
        return 'medium'
    return 'low'


def render_sheets(report: dict, mrps: Path, output: Path, include_covered: bool) -> list[Path]:
    rows = []
    for filename, game in report['games'].items():
        if game['covered'] and not include_covered:
            continue
        if not game['chosen']:
            continue
        rows.append(game)
    rank = {'high': 0, 'medium': 1, 'low': 2}
    rows.sort(key=lambda game: (rank[game['confidence']], -game['chosen']['score'], game['file']))

    tile = 120
    columns = 10
    per_sheet = 100
    background = (26, 26, 28)
    sheets = []
    directory = output / 'sheets'
    directory.mkdir(parents=True, exist_ok=True)
    for stale in directory.glob('sheet-*.jpg'):
        stale.unlink()
    for start in range(0, len(rows), per_sheet):
        chunk = rows[start:start + per_sheet]
        sheet_rows = math.ceil(len(chunk) / columns)
        sheet = Image.new('RGB', (columns * tile, sheet_rows * (tile + 20)), background)
        draw = ImageDraw.Draw(sheet)
        for index, game in enumerate(chunk):
            chosen = game['chosen']
            x = (index % columns) * tile
            y = (index // columns) * (tile + 20)
            try:
                assets = mrp_artwork.read_mrp_assets(mrps / game['file'])
                payload = mrp_artwork.resolve_asset(assets, chosen)
            except OSError:
                payload = None
            decoded = mrp_artwork.decode_asset(chosen['asset'], payload) if payload else None
            if decoded is not None:
                thumb = decoded.image.copy()
                thumb.thumbnail((tile - 6, tile - 6))
                # Composite transparent pixels over the sheet background instead of
                # letting convert('RGB') expose the magenta transparent colour.
                canvas = Image.new('RGBA', thumb.size, background + (255,))
                canvas.alpha_composite(thumb)
                sheet.paste(canvas.convert('RGB'), (x + (tile - thumb.width) // 2, y + (tile - thumb.height) // 2))
            label = chosen['asset'] + (f"#{chosen['index']}" if chosen.get('duplicateName') else '')
            draw.text((x + 2, y + tile + 2), f"{start + index} {game['file'][:19]}", fill=(255, 255, 255))
            draw.text((x + 2, y + tile + 11),
                      f"{label[:17]} {chosen['width']}x{chosen['height']} s{chosen['score']}",
                      fill=(150, 220, 150) if game['confidence'] == 'high' else (220, 210, 150))
        path = directory / f'sheet-{start // per_sheet + 1:02d}.jpg'
        sheet.save(path, quality=88)
        sheets.append(path)
    return sheets


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mrps', nargs='?', type=Path,
                        default=ROOT / 'maopao-revival/vendor/vmrp.github.io/public/mrps')
    parser.add_argument('--out', type=Path, default=ROOT / '.artwork-scan',
                        help='where to write the report and contact sheets')
    parser.add_argument('--include-covered', action='store_true',
                        help='also scan games that already have artwork')
    parser.add_argument('--limit', type=int, help='stop after this many games (for a quick check)')
    args = parser.parse_args()
    if not args.mrps.is_dir():
        parser.error(f'MRP directory does not exist: {args.mrps}')

    sources = load_sources()
    files = sorted(args.mrps.glob('*.mrp'))
    scanned = [(path, path.name in sources) for path in files]
    if not args.include_covered:
        scanned = [(path, covered) for path, covered in scanned if not covered]
    if args.limit:
        scanned = scanned[:args.limit]

    records: dict[str, list[dict]] = {}
    names: dict[str, str] = {}
    failures: dict[str, str] = {}
    for index, (path, covered) in enumerate(scanned, 1):
        if index % 100 == 0:
            print(f'scanned {index}/{len(scanned)} packages', file=sys.stderr)
        try:
            assets = mrp_artwork.read_mrp_assets(path)
            name = mrp_artwork.read_mrp_name(path)
        except OSError as error:
            failures[path.name] = str(error)
            continue
        name_counts = collections.Counter(asset.lower() for asset, _ in assets)
        rows = []
        for asset_index, (asset, payload) in enumerate(assets):
            row = inspect(asset_index, asset, payload)
            if row:
                row['duplicateName'] = name_counts[asset.lower()] > 1
                rows.append(row)
        records[path.name] = rows
        names[path.name] = name

    # A bitmap shared by three or more unrelated packages is branding, not artwork.
    hash_games = collections.defaultdict(set)
    for filename, rows in records.items():
        for row in rows:
            hash_games[row['hash']].add(filename)

    games = {}
    summary = collections.Counter()
    suggestions = {}
    for filename, rows in records.items():
        kept = []
        seen = set()
        for row in rows:
            value = int(row['hash'], 16)
            if mrp_artwork.is_platform_logo(value) or len(hash_games[row['hash']]) >= 3:
                continue
            if row['hash'] in seen:
                continue
            seen.add(row['hash'])
            kept.append(row)
        kept.sort(key=lambda row: row['score'], reverse=True)
        chosen = kept[0] if kept else None
        level = confidence(chosen)
        games[filename] = {
            'file': filename,
            'name': names[filename],
            'covered': filename in sources,
            'confidence': level,
            'chosen': chosen,
            'candidates': kept[:6],
        }
        summary[level] += 1
        if level == 'high':
            # A repeated asset name cannot be reproduced by name alone.
            suggestions[filename] = (chosen['asset'] if not chosen.get('duplicateName')
                                     else {'asset': chosen['asset'], 'index': chosen['index']})

    report = {
        'mrps': str(args.mrps),
        'summary': {
            'packages': len(records),
            'failed': len(failures),
            'withCandidate': sum(1 for game in games.values() if game['chosen']),
            'high': summary['high'],
            'medium': summary['medium'],
            'low': summary['low'],
            'none': summary['none'],
        },
        'failures': failures,
        'games': games,
    }
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / 'candidates.json').write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding='utf-8')
    (args.out / 'suggestions.json').write_text(json.dumps(suggestions, ensure_ascii=False, indent=1), encoding='utf-8')
    sheets = render_sheets(report, args.mrps, args.out, args.include_covered)
    print(json.dumps(report['summary'], ensure_ascii=False))
    for path in sheets:
        print(path)
    print(f'report: {args.out / "candidates.json"}')
    print(f'suggestions: {args.out / "suggestions.json"}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
