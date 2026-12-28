"""Turn the letters the HCW covers use into shapes (functions/src/lib/cover-style/assets/fonts/).

Why: the server that makes the covers has no fonts installed, so text drawn as
text would come out in a stand-in font, or not at all. Drawn as shapes, it is
the same on every machine.

Run it only to change a font or add letters. It writes one file for each look:

    house.json    Figtree, the site's own font
    azure.json    Selawik, the free font Microsoft made to the measurements of
                  Segoe UI. Segoe UI itself may not be passed on, so neither
                  the font nor its shapes can be in this public repository.
    gcp.json      Google Sans
    github.json   Mona Sans
    stamp.json    DejaVu Sans Mono, for the code on the stamp
    folio.json    Archivo, the font of the Folio style, at the widths it uses

Amazon Ember is left out on purpose: its maker does not allow it to be
changed, and turning letters into shapes is a change.

Figtree, Google Sans and Mona Sans are the files the website serves
(frontend/public/fonts/). Selawik comes from
https://github.com/microsoft/Selawik/releases and DejaVu Sans Mono from
Ubuntu's fonts-dejavu-core. Archivo, with its weight and width axes, comes from
https://github.com/Omnibus-Type/Archivo. It needs three Python packages, fonttools, brotli
and uharfbuzz:

    python3 scripts/covers/build-cover-fonts.py <folder with Selawik> <DejaVuSansMono-Bold.ttf> <Archivo variable font> [Figtree-Variable.woff2]

To rebuild folio.json alone:

    python3 scripts/covers/build-cover-fonts.py --folio <Archivo variable font>
"""

import json
import sys
import tempfile
from pathlib import Path

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

REPO = Path(__file__).resolve().parents[2]
SITE_FONTS = REPO / "frontend/public/fonts"
OUT = REPO / "functions/src/lib/cover-style/assets/fonts"
UNITS = 1000
ASCII = [chr(c) for c in range(0x20, 0x7F)]
LATIN = [chr(c) for c in range(0xA1, 0x100) if c != 0xAD]
SIGNS = list("\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u20ac\u2122\u2192\u2212\u2248\u2264\u2265")


def face(path, chars):
    """One font as { advance, path } per letter, 1000 units to the em, y downwards."""
    font = TTFont(path)
    scale = UNITS / font["head"].unitsPerEm
    cmap, glyphs = font.getBestCmap(), font.getGlyphSet()
    letters = {}
    for char in chars:
        name = cmap.get(ord(char))
        if name is None:
            continue
        pen = SVGPathPen(glyphs, ntos=lambda n: str(round(n)))
        glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, 0, 0)))
        letters[char] = [round(glyphs[name].width * scale), pen.getCommands()]
    return {"glyphs": letters, "kern": kerning(path, scale, letters)}


def as_ttf(path, folder, weight=None, width=None):
    """The font as a plain file, which the kerning reader needs; one weight (and width) of it when it is variable."""
    font = TTFont(path)
    axes = {name: value for name, value in {"wght": weight, "wdth": width}.items() if value}
    if axes:
        font = instancer.instantiateVariableFont(font, axes)
    font.flavor = None
    plain = Path(folder) / f"{Path(path).stem}-{weight or 'as-is'}-{width or 'as-is'}.ttf"
    font.save(plain)
    return plain


def kerning(path, scale, letters):
    """The pairs of plain letters the font moves closer together or apart."""
    font = hb.Font(hb.Face(hb.Blob.from_file_path(str(path))))
    pairs = {}
    for left in ASCII:
        for right in ASCII:
            buffer = hb.Buffer()
            buffer.add_str(left + right)
            buffer.guess_segment_properties()
            hb.shape(font, buffer, {"kern": True, "liga": False, "calt": False, "clig": False})
            moved = round(buffer.glyph_positions[0].x_advance * scale) - letters[left][0]
            if len(buffer.glyph_positions) == 2 and abs(moved) >= 4:
                pairs[left + right] = moved
    return pairs


def write(name, faces):
    lines = [f'"{weight}":{json.dumps(data, separators=(",", ":"))}' for weight, data in faces.items()]
    (OUT / f"{name}.json").write_text("{\n" + ",\n".join(lines) + "\n}\n", encoding="utf-8")


def write_folio(archivo, text):
    """Archivo at the four weights and widths of the Folio style."""
    cuts = {"title": (760, 116), "heavy": (800, 120), "label": (700, 110), "body": (500, 100)}
    with tempfile.TemporaryDirectory() as folder:
        write("folio", {name: face(as_ttf(archivo, folder, *cut), text) for name, cut in cuts.items()})


def main():
    if sys.argv[1] == "--folio":
        write_folio(Path(sys.argv[2]), ASCII + LATIN + SIGNS)
        return
    selawik, mono, archivo = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
    figtree = Path(sys.argv[4]) if len(sys.argv) > 4 else SITE_FONTS / "hcw/figtree/Figtree-Variable.woff2"
    google, mona = SITE_FONTS / "google/static", SITE_FONTS / "github/mona-sans/webfonts/static"
    text = ASCII + LATIN + SIGNS
    looks = {
        "azure": {"bold": "selawkb.ttf", "semibold": "selawksb.ttf", "regular": "selawk.ttf"},
        "gcp": {"bold": "GoogleSansFlex_120pt-Bold.ttf", "regular": "GoogleSansFlex_120pt-Regular.ttf"},
        "github": {"bold": "MonaSans-Bold.woff2", "regular": "MonaSans-Regular.woff2"},
    }
    folders = {"azure": selawik, "gcp": google, "github": mona}
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        write("house", {weight: face(as_ttf(figtree, folder, weight), text) for weight in (500, 600, 700, 800)})
        for look, files in looks.items():
            write(look, {weight: face(as_ttf(folders[look] / file, folder), text) for weight, file in files.items()})
    write("stamp", {"bold": face(mono, ASCII + SIGNS)})
    write_folio(archivo, text)


if __name__ == "__main__":
    main()
