"""Tiny helpers to build clean Excalidraw scenes: sans-serif labels, no bound text."""
import json

E = []


def rect(id, x, y, w, h, stroke, bg, dashed=False, sw=1):
    E.append({"id": id, "type": "rectangle", "x": x, "y": y, "width": w, "height": h,
              "strokeColor": stroke, "backgroundColor": bg, "fillStyle": "solid", "roughness": 0,
              "strokeWidth": sw, "strokeStyle": "dashed" if dashed else "solid", "roundness": {"type": 3}})


def txt(id, x, y, w, text, fs=16, color="#1e1e1e", align="left"):
    n = text.count("\n") + 1
    E.append({"id": id, "type": "text", "x": x, "y": y, "width": w, "height": n * fs * 1.25,
              "text": text, "fontSize": fs, "fontFamily": "helvetica", "strokeColor": color,
              "textAlign": align, "verticalAlign": "top", "autoResize": False})


def box(id, x, y, w, h, text, stroke, bg, fs=15, bold=False, color=None):
    """Title line in the stage colour, detail lines in grey, left-aligned, vertically centred."""
    rect(id, x, y, w, h, stroke, bg, sw=2 if bold else 1)
    lines = text.split("\n")
    head, rest = lines[0], "\n".join(lines[1:])
    dfs = fs - 2
    th = fs * 1.25 + (len(lines) - 1) * dfs * 1.25 + (4 if rest else 0)
    y0 = y + (h - th) / 2
    txt(id + "-t", x + 14, y0, w - 24, head, fs, color or stroke)
    if rest:
        txt(id + "-d", x + 14, y0 + fs * 1.25 + 4, w - 24, rest, dfs, "#495057")


def arrow(a, b, color="#495057", dashed=False, points=None, elbowed=False):
    d = {"type": "arrow", "x": 0, "y": 0, "startElementId": a, "endElementId": b, "strokeColor": color,
         "strokeWidth": 2, "roughness": 0, "strokeStyle": "dashed" if dashed else "solid"}
    if points:
        d["points"] = points
    if elbowed:
        d["elbowed"] = True
    E.append(d)


def save(path):
    json.dump(E, open(path, "w", encoding="utf-8"), ensure_ascii=False)
    return len(E)
