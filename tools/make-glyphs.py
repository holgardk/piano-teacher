"""Writes web/src/glyphs.ts: outlines of the music symbols the score needs, taken from the Bravura font.

Drawn outlines look the same on every device; the clefs that come with each system's own fonts differ in size and
position. Bravura is by Steinberg under the SIL Open Font License (http://scripts.sil.org/OFL).

Usage (needs `pip install fonttools`): python3 tools/make-glyphs.py path/to/bravura.otf > web/src/glyphs.ts
"""
import sys

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

# SMuFL code points: https://w3c.github.io/smufl/latest/
GLYPHS = {
    "gClef": 0xE050, "fClef": 0xE062,
    "sharp": 0xE262, "flat": 0xE260, "natural": 0xE261, "doubleSharp": 0xE263, "doubleFlat": 0xE264,
    "restWhole": 0xE4E3, "restHalf": 0xE4E4, "restQuarter": 0xE4E5, "rest8": 0xE4E6, "rest16": 0xE4E7, "rest32": 0xE4E8,
    "flag8Up": 0xE240, "flag8Down": 0xE241, "flag16Up": 0xE242, "flag16Down": 0xE243, "flag32Up": 0xE244, "flag32Down": 0xE245,
    **{f"digit{i}": 0xE080 + i for i in range(10)},
}


def number(v: float) -> str:
    s = f"{v:.1f}".removesuffix(".0")
    return "0" if s == "-0" else s


font = TTFont(sys.argv[1])
glyph_set, names = font.getGlyphSet(), font.getBestCmap()
scale = 40 / font["head"].unitsPerEm  # one em is four staff spaces, and a staff space is 10 units in the score

print("// Made by tools/make-glyphs.py from the Bravura music font (c) Steinberg, SIL Open Font License 1.1. Do not edit.")
print("// A staff space is 10 units; (0, 0) is where the symbol sits on its line (clefs: G and F line, rests: middle line).")
print("export const GLYPHS = {")
for name, code in GLYPHS.items():
    pen = SVGPathPen(glyph_set, ntos=number)
    glyph_set[names[code]].draw(TransformPen(pen, (scale, 0, 0, -scale, 0, 0)))
    print(f"  {name}: '{pen.getCommands()}',")
print("};")
print("export type GlyphName = keyof typeof GLYPHS;")
