#!/usr/bin/env python3
"""
Generate Mandalina's app icons.

The mark is a mandarin: one fruit, and a piece of it that is already for
somebody. The stem and the leaf together are a tick, because the app is also
where things get done. Three flat shapes with an even gap between them, no
gradient and no shadow, so the mark survives being tinted, desaturated or cut
out by whichever icon style the phone is set to.

It is drawn here rather than kept as opaque binaries nobody can edit. The same
three shapes are on the web pages (`server/src/pages.ts`), and this script
writes them out as `mobile/assets/logo.svg`.

Needs Pillow:  python3 -m pip install pillow
Run from anywhere:  python3 ortak/scripts/make-icons.py
Writes into ortak/mobile/assets/.
"""

import math
import re
from pathlib import Path

from PIL import Image, ImageDraw

GROUND = "#593062"  # the roof of every page
ORANGE = "#ff922b"
YELLOW = "#ffd45c"
PEAR = "#b3c750"

# The mark on a 100 × 100 grid. Nothing but straight lines, circular arcs and
# the two flat ovals of the fruit, and they meet without a kink, except in the
# inner corner of the tick.
SHAPES = {
    "fruit": "M27.38 40A3 3 0 0 1 31.32 40.26L35.78 44.72A8.8 8.8 0 0 0 44.77 46.85"
    "A64.6 64.6 0 0 0 54.59 42.67A3 3 0 0 1 58.75 44.17A46.32 46.32 0 0 1 56.56 84.37"
    "A7 7 0 0 1 50.61 87.99A33 27.6 0 0 1 27.38 40Z",
    "piece": "M68.83 36.92A33.8 28.6 0 0 1 70.08 84.15A4.2 4.2 0 0 1 63.95 79.15"
    "A50.92 50.92 0 0 0 62.93 42.23A4.2 4.2 0 0 1 68.83 36.92Z",
    "leaf": "M39.03 41.47L29.03 31.47A4.2 4.2 0 0 1 34.97 25.53L41.93 32.49"
    "A46 46 0 0 1 75.88 12.31A1.3 1.3 0 0 1 77.14 14.22A60 60 0 0 1 43.32 42.49"
    "A4.2 4.2 0 0 1 39.03 41.47Z",
}

COLOUR = {"fruit": ORANGE, "piece": YELLOW, "leaf": PEAR}
ONE_COLOUR = {"fruit": "#ffffff", "piece": "#ffffff", "leaf": "#ffffff"}
# An iPhone that tints its icons goes by how light each part is.
GREYS = {"fruit": "#a6a6a6", "piece": "#ffffff", "leaf": "#cfcfcf"}

SUPERSAMPLE = 4
Point = tuple[float, float]


def arc(start: Point, rx: float, ry: float, large: bool, sweep: bool, end: Point) -> list[Point]:
    """The points of an SVG arc after `start`, by the formulas in the SVG specification."""
    dx, dy = (start[0] - end[0]) / 2, (start[1] - end[1]) / 2
    # An arc that is a hair too small for its ends, from rounding, is let out until it fits.
    grow = max(1.0, math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2))
    rx, ry = rx * grow, ry * grow
    spread = (rx * dy) ** 2 + (ry * dx) ** 2
    k = math.sqrt(max(0.0, (rx * ry) ** 2 - spread) / spread) * (-1 if large == sweep else 1)
    cx, cy = k * rx * dy / ry, -k * ry * dx / rx
    first = math.atan2((dy - cy) / ry, (dx - cx) / rx)
    turn = math.atan2((-dy - cy) / ry, (-dx - cx) / rx) - first
    if sweep and turn < 0:
        turn += 2 * math.pi
    elif not sweep and turn > 0:
        turn -= 2 * math.pi
    middle = ((start[0] + end[0]) / 2 + cx, (start[1] + end[1]) / 2 + cy)
    steps = max(8, math.ceil(abs(turn) * max(rx, ry) * 4))
    return [
        (middle[0] + rx * math.cos(first + turn * i / steps), middle[1] + ry * math.sin(first + turn * i / steps))
        for i in range(1, steps + 1)
    ]


def outline(path: str) -> list[Point]:
    """A path made of absolute M, L, A and Z, as a polygon."""
    points: list[Point] = []
    for command, rest in re.findall(r"([MLAZ])([^MLAZ]*)", path):
        v = [float(n) for n in rest.split()]
        if command in "ML":
            points.append((v[0], v[1]))
        elif command == "A":
            points += arc(points[-1], v[0], v[1], bool(v[3]), bool(v[4]), (v[5], v[6]))
    return points


def draw_mark(size: int, scale: float, ground: str | None, inks: dict[str, str]) -> Image.Image:
    """The mark centred on a square canvas, its grid taking up `scale` of it."""
    big = size * SUPERSAMPLE
    unit = big * scale / 100
    origin = (big - 100 * unit) / 2
    image = Image.new("RGBA", (big, big), ground or (0, 0, 0, 0))
    for name, path in SHAPES.items():
        # Each part is cut out of a sheet of its own colour, so that no edge
        # picks up black from the transparency around it.
        mask = Image.new("L", (big, big), 0)
        ImageDraw.Draw(mask).polygon([(origin + x * unit, origin + y * unit) for x, y in outline(path)], fill=255)
        image.paste(Image.new("RGBA", (big, big), inks[name]), (0, 0), mask)
    return image.resize((size, size), Image.LANCZOS)


def write_svg(path: Path) -> None:
    """The same mark as an SVG, one shape per colour, for Icon Composer or print."""
    shapes = "".join(f'  <path id="{name}" fill="{COLOUR[name]}" d="{d}"/>\n' for name, d in SHAPES.items())
    path.write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">\n'
        f'  <rect id="ground" width="100" height="100" fill="{GROUND}"/>\n{shapes}</svg>\n'
    )


def main() -> None:
    assets = Path(__file__).resolve().parent.parent / "mobile" / "assets"
    assets.mkdir(parents=True, exist_ok=True)

    # App icon: full bleed, no alpha (the App Store rejects transparency).
    draw_mark(1024, 1.0, GROUND, COLOUR).convert("RGB").save(assets / "icon.png")

    # The iPhone's dark icons stand on a ground of the system's own, so this one
    # has none, and its tinted icons are made from greys on black.
    draw_mark(1024, 1.0, None, COLOUR).save(assets / "icon-dark.png")
    draw_mark(1024, 1.0, "#000000", GREYS).convert("RGB").save(assets / "icon-tinted.png")

    # Android adaptive foreground: any mask may crop the outer third, so the
    # mark sits inside the safe circle on a transparent layer; its ground is the
    # adaptive icon's background colour in app.base.json.
    draw_mark(1024, 0.6, None, COLOUR).save(assets / "adaptive-icon.png")

    # Android 13 themed icons: the same silhouette in one colour.
    draw_mark(1024, 0.6, None, ONE_COLOUR).save(assets / "adaptive-icon-mono.png")

    # Launch screen: the mark, small, over the splash background colour.
    draw_mark(1024, 0.5, None, COLOUR).save(assets / "splash-icon.png")

    # Favicon for the web build.
    draw_mark(64, 1.0, GROUND, COLOUR).save(assets / "favicon.png")

    write_svg(assets / "logo.svg")

    print(f"wrote the icons, the launch picture and logo.svg to {assets}")


if __name__ == "__main__":
    main()
