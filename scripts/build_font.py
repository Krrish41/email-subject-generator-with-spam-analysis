"""Builds the two font files of the website from the variable font Science Gothic.

    uv run --no-project --with "fonttools[woff]" python scripts/build_font.py ScienceGothic.ttf

public/fonts/science-gothic.woff2  the font for the text, with the axes weight and width
public/scale/letters.json          each letter as a light and as a heavy outline with the same points,
                                   so that the scale can draw every weight in between

The source is ofl/sciencegothic in github.com/google/fonts.
"""

import json
import sys
from pathlib import Path

from fontTools import subset
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

PUBLIC = Path(__file__).parents[1] / "public"
LIGHT = {"wght": 200, "wdth": 88, "CTRS": 0, "slnt": 0}
HEAVY = {"wght": 900, "wdth": 150, "CTRS": 0, "slnt": 0}
SIGNS = "–—‘’‚“”„†•…‰‹›€₹™−✓"  # noqa: RUF001
LETTERS = [*range(0x20, 0x7F), *range(0xA1, 0x180), *map(ord, SIGNS)]


def open_font(source: str) -> TTFont:
    """The font with its slashed zero as the only zero. The plain one looks like an empty checkbox."""
    font = TTFont(source)
    for table in font["cmap"].tables:
        if ord("0") in table.cmap:
            table.cmap[ord("0")] = "zero.zero"
    return font


def write_text_font(source: str) -> None:
    font = instantiateVariableFont(
        open_font(source), {"CTRS": 0, "slnt": 0, "wght": (300, 900), "wdth": (88, 150)}
    )
    options = subset.Options(flavor="woff2", layout_features=["kern", "tnum", "liga", "ccmp", "mark"])
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=LETTERS)
    subsetter.subset(font)
    subset.save_font(font, str(PUBLIC / "fonts" / "science-gothic.woff2"), options)


def outlines(source: str, place: dict) -> tuple[TTFont, dict]:
    font = instantiateVariableFont(open_font(source), place)
    glyphs = font.getGlyphSet()
    names = font.getBestCmap()
    found = {}
    for code in LETTERS:
        if code not in names:
            continue
        pen = DecomposingRecordingPen(glyphs)
        glyphs[names[code]].draw(pen)
        found[chr(code)] = (glyphs[names[code]].width, pen.value)
    return font, found


def flat(commands: list) -> tuple[str, list[int]]:
    """TrueType curves as M, L, Q and Z with one list of numbers."""
    shape, numbers = "", []
    for name, points in commands:
        if name == "qCurveTo":
            *off, end = points
            for i, control in enumerate(off):
                following = off[i + 1] if i + 1 < len(off) else None
                on = (
                    end
                    if following is None
                    else tuple((a + b) / 2 for a, b in zip(control, following, strict=True))
                )
                shape += "Q"
                numbers += [*control, *on]
        elif name in ("moveTo", "lineTo"):
            shape += "M" if name == "moveTo" else "L"
            numbers += points[0]
        else:
            shape += "Z"
    return shape, [round(n) for n in numbers]


def write_letters(source: str) -> None:
    font, light = outlines(source, LIGHT)
    _, heavy = outlines(source, HEAVY)
    letters = {}
    for letter, (light_width, light_commands) in light.items():
        heavy_width, heavy_commands = heavy[letter]
        shape, light_points = flat(light_commands)
        heavy_shape, heavy_points = flat(heavy_commands)
        if shape != heavy_shape:
            raise SystemExit(f"{letter!r} has different points in the two weights.")
        letters[letter] = [round(light_width), round(heavy_width), shape, light_points, heavy_points]
    data = {
        "unitsPerEm": font["head"].unitsPerEm,
        "capHeight": font["OS/2"].sCapHeight,
        "descender": font["hhea"].descender,
        "letters": letters,
    }
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    (PUBLIC / "scale" / "letters.json").write_text(text, encoding="utf-8")


if __name__ == "__main__":
    write_text_font(sys.argv[1])
    write_letters(sys.argv[1])
