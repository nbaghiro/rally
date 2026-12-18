"""Cuts the static Manrope weights from the variable font and copies the Kanit italics, so React
Native, the site and the renderer get exact weights by PostScript name.

Usage: python3 packages/brand/instance-fonts.py <Manrope[wght].ttf> <folder with Kanit-*.ttf>
Needs fontTools (pip install fonttools). Sources: github.com/google/fonts, ofl/manrope and
ofl/kanit, both under the SIL Open Font License (OFL-*.txt beside the fonts).
"""

import shutil
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

OUT = Path(__file__).resolve().parent / "fonts"

MANROPE = {400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold"}
KANIT = ["MediumItalic", "SemiBoldItalic", "BoldItalic", "ExtraBoldItalic", "BlackItalic"]


def name_face(font: TTFont, family: str, ps_name: str, style: str) -> None:
    name = font["name"]
    for record in list(name.names):
        if record.nameID in (1, 2, 3, 4, 6, 16, 17, 25) or record.nameID >= 256:
            name.removeNames(nameID=record.nameID)
    for platform in ((3, 1, 0x409), (1, 0, 0)):
        name.setName(f"{family} {style}", 1, *platform)
        name.setName("Regular", 2, *platform)
        name.setName(f"{ps_name};instance", 3, *platform)
        name.setName(f"{family} {style}", 4, *platform)
        name.setName(ps_name, 6, *platform)


def main() -> None:
    manrope, kanit = sys.argv[1], Path(sys.argv[2])
    OUT.mkdir(parents=True, exist_ok=True)
    for weight, style in MANROPE.items():
        font = TTFont(manrope)
        instantiateVariableFont(font, {"wght": weight}, inplace=True)
        ps_name = f"Manrope-{style}"
        name_face(font, "Manrope", ps_name, style)
        font["OS/2"].usWeightClass = weight
        if "STAT" in font:
            del font["STAT"]
        font.save(OUT / f"{ps_name}.ttf")
        print(OUT / f"{ps_name}.ttf")
    for style in KANIT:
        source = kanit / f"Kanit-{style}.ttf"
        ps_name = TTFont(source)["name"].getDebugName(6)
        if ps_name != f"Kanit-{style}":
            raise SystemExit(f"{source} is named {ps_name}")
        shutil.copyfile(source, OUT / f"Kanit-{style}.ttf")
        print(OUT / f"Kanit-{style}.ttf")


main()
