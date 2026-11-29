#!/usr/bin/env python3
"""Renders every logo and icon from apps/web/src/brand/geometry.json.

Needs Pillow and a Chrome / Chromium (CHROME, default google-chrome). Run from anywhere:  python3 brand/build.py
"""

import json
import os
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
BRAND = json.loads((ROOT / "apps/web/src/brand/geometry.json").read_text(encoding="utf-8"))
MARK, WORD, C = BRAND["mark"], BRAND["wordmark"], BRAND["colors"]
WEB = ROOT / "apps/web/public"
RES = ROOT / "apps/mobile/android/app/src/main/res"
IOS = ROOT / "apps/mobile/ios/BawangMobile/Images.xcassets/AppIcon.appiconset"
CUT = MARK["crown"] + MARK["dpad"] + MARK["buttonB"] + MARK["buttonA"]


def mark_paths(crown, button):
    return f'<path fill="{crown}" fill-rule="evenodd" d="{CUT}"/><path fill="{button}" d="{MARK["buttonA"]}"/>'


def svg(body, view="0 0 64 64", extra=""):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view}"{extra}>{body}</svg>\n'


def icon(scale, shape):
    """The mark in paper on a night-to-tide tile. `shape`: 'tile' rounded, 'round' circle, 'full' bleeds to the edges."""
    offset = 32 * (1 - scale)
    tile = {"tile": '<rect width="64" height="64" rx="14.5" fill="url(#g)"/>', "round": '<circle cx="32" cy="32" r="32" fill="url(#g)"/>',
            "full": '<rect width="64" height="64" fill="url(#g)"/>'}[shape]
    gradient = f'<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop stop-color="{C["tideDeep"]}"/><stop offset="1" stop-color="{C["night"]}"/></linearGradient></defs>'
    return svg(f'{gradient}{tile}<g transform="translate({offset:g} {offset:g}) scale({scale:g})">{mark_paths(C["paper"], C["coral"])}</g>')


def wordmark(fill, accent):
    def part(g, key, color):
        return f'<path fill="{color}" stroke="{color}" stroke-width="{g["weight"]}" d="{g[key]}"/>' if key in g else ""
    glyphs = "".join(part(g, "d", fill) + part(g, "accent", accent) for g in WORD["glyphs"])
    return f'<g stroke-linejoin="round">{glyphs}</g>'


def rasterize(source):
    with tempfile.TemporaryDirectory() as tmp:
        page, shot = Path(tmp, "i.html"), Path(tmp, "i.png")
        page.write_text('<style>*{margin:0}svg{display:block;width:1024px;height:1024px}</style>' + source, encoding="utf-8")
        subprocess.run([os.environ.get("CHROME", "google-chrome"), "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
                        "--default-background-color=00000000", "--window-size=1024,1024", f"--screenshot={shot}", page.as_uri()],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return Image.open(shot).convert("RGBA").copy()


def save(image, path, size, opaque=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    result = image.resize((size, size), Image.LANCZOS)
    (result.convert("RGB") if opaque else result).save(path, optimize=True)


def vector(body, size=108):
    return ('<?xml version="1.0" encoding="utf-8"?>\n<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
            f'    android:width="{size}dp" android:height="{size}dp" android:viewportWidth="108" android:viewportHeight="108">\n{body}</vector>\n')


def vector_mark(crown, button):
    # 108dp adaptive canvas, 66dp safe circle: the 64-unit mark at 0.78 stays inside it.
    paths = [(CUT, crown)] + ([(MARK["buttonA"], button)] if button else [])
    inner = "".join(f'        <path android:fillType="evenOdd" android:fillColor="{color}" android:pathData="{d}" />\n' for d, color in paths)
    return f'    <group android:translateX="29.04" android:translateY="29.04" android:scaleX="0.78" android:scaleY="0.78">\n{inner}    </group>\n'


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def main():
    write(ROOT / "brand/logo-mark.svg", svg(mark_paths(C["tideDeep"], C["coral"])))
    for name, ink, crown in (("light", C["night"], C["tideDeep"]), ("dark", C["paper"], C["tide"])):
        body = f'<g transform="scale(15.6)">{mark_paths(crown, C["coral"])}</g><g transform="translate(1180 0)">{wordmark(ink, crown)}</g>'
        write(ROOT / f"brand/logo-lockup-{name}.svg", svg(body, "-40 -20 5380 1040"))

    write(WEB / "icon.svg", icon(0.74, "tile"))
    tile, full = rasterize(icon(0.74, "tile")), rasterize(icon(0.6, "full"))
    for size in (192, 512):
        save(tile, WEB / f"icon-{size}.png", size)
    save(full, WEB / "icon-maskable-512.png", 512, opaque=True)
    save(full, WEB / "apple-touch-icon.png", 180, opaque=True)
    save(full, IOS / "icon-1024.png", 1024, opaque=True)

    write(ROOT / "apps/mobile/assets/icon_master.svg", icon(0.74, "tile"))
    round_icon = rasterize(icon(0.66, "round"))
    for folder, size in (("mdpi", 48), ("hdpi", 72), ("xhdpi", 96), ("xxhdpi", 144), ("xxxhdpi", 192)):
        save(tile, RES / f"mipmap-{folder}/ic_launcher.png", size)
        save(round_icon, RES / f"mipmap-{folder}/ic_launcher_round.png", size)
    write(RES / "drawable/ic_launcher_foreground.xml", vector(vector_mark(C["paper"], C["coral"])))
    write(RES / "drawable/ic_launcher_monochrome.xml", vector(vector_mark("#FFFFFF", None)))
    write(RES / "values/brand_colors.xml", f'<resources>\n    <color name="brand_tile">{C["tideDeep"]}</color>\n    <color name="brand_night">{C["night"]}</color>\n</resources>\n')
    adaptive = ('<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
                '    <background android:drawable="@color/brand_tile" />\n    <foreground android:drawable="@drawable/ic_launcher_foreground" />\n'
                '    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />\n</adaptive-icon>\n')
    for name in ("ic_launcher", "ic_launcher_round"):
        write(RES / f"mipmap-anydpi-v26/{name}.xml", adaptive)
    # The app host's boot screen (apps/mobile/App.tsx).
    save(rasterize(svg(mark_paths(C["tide"], C["coral"]))), ROOT / "apps/mobile/assets/brand-mark.png", 288)


if __name__ == "__main__":
    main()
