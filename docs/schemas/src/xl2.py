"""Helpers for icon-rich Excalidraw scenes.

Shapes and text go through the canvas `add` command (it normalises elements); icons are
embedded SVG images written to a small .excalidraw scene and appended with `import`.
Icons: Simple Icons (brand logos, CC0) and Tabler Icons (generic, MIT).
"""

import base64
import json
import time
from pathlib import Path

ICONS = Path(__file__).resolve().parent / "icons"
BRAND_COLORS = {
    "dbt": "#FF694B", "duckdb": "#C9A800", "pandas": "#150458", "scikitlearn": "#F7931E",
    "python": "#3776AB", "fastapi": "#009688", "nextdotjs": "#000000", "leaflet": "#199900",
    "githubactions": "#2088FF", "apacheairflow": "#017CEE", "apacheparquet": "#50ABF1",
    "googleearth": "#4285F4", "openstreetmap": "#7EBC6F", "github": "#181717", "docker": "#2496ED",
    "numpy": "#013243", "pydantic": "#E92063", "gnu": "#A42E2B",
    "huggingface": "#FF9D00", "claude": "#D97757", "googlegemini": "#8E75B2", "jupyter": "#F37626",
}

SHAPES: list[dict] = []
IMAGES: list[dict] = []
FILES: dict = {}


def reset():
    SHAPES.clear(); IMAGES.clear(); FILES.clear()


def _base(kind, id, x, y, w, h, stroke, bg, dashed=False, sw=1, rounded=True):
    d = {"id": id, "type": kind, "x": x, "y": y, "width": w, "height": h, "strokeColor": stroke,
         "backgroundColor": bg, "fillStyle": "solid", "roughness": 0, "strokeWidth": sw,
         "strokeStyle": "dashed" if dashed else "solid"}
    if rounded and kind == "rectangle":
        d["roundness"] = {"type": 3}
    SHAPES.append(d)


def rect(id, x, y, w, h, stroke="#495057", bg="#ffffff", dashed=False, sw=1, rounded=True):
    _base("rectangle", id, x, y, w, h, stroke, bg, dashed, sw, rounded)


def ellipse(id, x, y, w, h, stroke="#495057", bg="#ffffff", dashed=False, sw=1):
    _base("ellipse", id, x, y, w, h, stroke, bg, dashed, sw)


def diamond(id, x, y, w, h, stroke="#495057", bg="#ffffff", sw=1):
    _base("diamond", id, x, y, w, h, stroke, bg, False, sw)


def text(id, x, y, w, s, fs=16, color="#1e1e1e", align="left"):
    n = s.count("\n") + 1
    SHAPES.append({"id": id, "type": "text", "x": x, "y": y, "width": w, "height": n * fs * 1.25,
                   "text": s, "fontSize": fs, "fontFamily": "helvetica", "strokeColor": color,
                   "textAlign": align, "verticalAlign": "top", "autoResize": False})


def _width(s, fs):
    """Approximate rendered width of a Helvetica line (the renderer ignores textAlign on free text)."""
    narrow = sum(1 for ch in s if ch in "iljtfrI.,;:·'| ()")
    wide = sum(1 for ch in s if ch in "mwMW")
    return fs * (0.56 * (len(s) - narrow - wide) + 0.3 * narrow + 0.85 * wide)


def ctext(id, cx, y, s, fs=16, color="#1e1e1e", w=260):
    """Text centred on cx: one free text element per line, placed from its estimated width."""
    for k, line in enumerate(s.split("\n")):
        lw = _width(line, fs)
        text(f"{id}-{k}", cx - lw / 2, y + k * fs * 1.25, lw + 8, line, fs, color)


def arrow(id, a, b, color="#868e96", sw=2, dashed=False):
    SHAPES.append({"id": id, "type": "arrow", "x": 0, "y": 0, "startElementId": a, "endElementId": b,
                   "strokeColor": color, "strokeWidth": sw, "roughness": 0,
                   "strokeStyle": "dashed" if dashed else "solid"})


def line_arrow(id, pts, color="#868e96", sw=2, dashed=False, head=True, round_=False):
    x0, y0 = pts[0]
    d = {"id": id, "type": "arrow", "x": x0, "y": y0, "points": [[x - x0, y - y0] for x, y in pts],
         "strokeColor": color, "strokeWidth": sw, "roughness": 0, "strokeStyle": "dashed" if dashed else "solid"}
    if not head:
        d["endArrowhead"] = None
    if round_:
        d["roundness"] = {"type": 2}
    SHAPES.append(d)


def icon(id, name, x, y, size=48, color=None):
    """name: 'brand/dbt' or 'tabler/database'."""
    kind, n = name.split("/")
    svg = (ICONS / kind / f"{n}.svg").read_text(encoding="utf-8")
    if kind == "brand":
        c = color or BRAND_COLORS.get(n, "#1e1e1e")
        svg = svg.replace("<svg ", f'<svg fill="{c}" ', 1)
    else:
        svg = svg.replace("currentColor", color or "#1e1e1e").replace('stroke-width="2"', 'stroke-width="1.6"')
    fid = f"f-{id}"
    FILES[fid] = {"mimeType": "image/svg+xml", "id": fid,
                  "dataURL": "data:image/svg+xml;base64," + base64.b64encode(svg.encode()).decode(),
                  "created": int(time.time() * 1000)}
    IMAGES.append({"type": "image", "id": id, "x": x, "y": y, "width": size, "height": size, "angle": 0,
                   "strokeColor": "transparent", "backgroundColor": "transparent", "fillStyle": "solid",
                   "strokeWidth": 1, "strokeStyle": "solid", "roughness": 0, "opacity": 100, "groupIds": [],
                   "frameId": None, "roundness": None, "seed": abs(hash(id)) % 10**8, "version": 1,
                   "versionNonce": 1, "isDeleted": False, "boundElements": None, "updated": 1, "link": None,
                   "locked": False, "status": "saved", "fileId": fid, "scale": [1, 1]})


def save(prefix):
    json.dump(SHAPES, open(f"{prefix}_shapes.json", "w", encoding="utf-8"), ensure_ascii=False)
    json.dump({"type": "excalidraw", "version": 2, "source": "local", "elements": IMAGES,
               "appState": {"viewBackgroundColor": "#ffffff"}, "files": FILES},
              open(f"{prefix}_icons.excalidraw", "w", encoding="utf-8"))
    return len(SHAPES), len(IMAGES)
