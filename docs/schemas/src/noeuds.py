"""Nœuds et liens communs aux schémas 03 et 04 (même langage visuel que le schéma 01).

Un nœud = une boîte de hauteur fixe, une ou plusieurs icônes centrées, un libellé court centré
dessous (et un sous-libellé si besoin). Les liens sont orthogonaux et partent des bords des boîtes ;
leur style dépend du sens : flux de données (tirets gris), lecture seule (pointillés), déploiement
(trait plein bleu).
"""
from xl2 import SHAPES, ctext, ellipse, icon, rect, text

INK, GREY, MUTED = "#343a40", "#868e96", "#495057"
H = 96  # hauteur des boîtes
ICON = 58  # taille d'une icône seule
LF, SF = 22, 18  # libellé, sous-libellé
STYLE = {"flux": ("#868e96", "dashed"), "lecture": ("#0b7285", "dotted"), "deploiement": ("#1971c2", "solid")}
BOXES: dict[str, tuple[float, float, float, float]] = {}


def node(id, cx, cy, icons, label, sub=None, w=None, color=None, shape="rect"):
    """Boîte centrée sur (cx, cy) ; `icons` : liste de noms ('brand/dbt') ou de (nom, couleur)."""
    n = len(icons)
    size = ICON if n == 1 else (50 if n == 2 else 46)
    icons = [(i, None, size) if isinstance(i, str) else (i + (size,))[:3] for i in icons]
    gap = 12
    total = sum(s for _, _, s in icons) + (n - 1) * gap
    w = w or max(H, total + 28)
    x, y = cx - w / 2, cy - H / 2
    if shape == "ellipse":
        ellipse(id, x, y, w, H, color or "#adb5bd", "#ffffff", sw=2)
    else:
        rect(id, x, y, w, H, color or "#ced4da", "#ffffff", sw=2 if color else 1)
    xx = cx - total / 2
    for k, (name, col, sz) in enumerate(icons):
        if col is None and name.startswith("tabler"):
            col = MUTED
        icon(f"{id}-i{k}", name, xx, cy - sz / 2, sz, col)
        xx += sz + gap
    if label:
        ctext(f"{id}-l", cx, y + H + 8, label, LF, INK)
    if sub:
        ctext(f"{id}-s", cx, y + H + 10 + LF * 1.25 * (label.count("\n") + 1), sub, SF, GREY)
    BOXES[id] = (x, y, w, H)
    return BOXES[id]


def edge(id, side, t=0.5):
    """Point du bord `side` (l, r, t, b) d'une boîte, à la fraction t de ce bord."""
    x, y, w, h = BOXES[id]
    return {"l": (x, y + t * h), "r": (x + w, y + t * h), "t": (x + t * w, y), "b": (x + t * w, y + h)}[side]


def link(id, pts, kind="flux", head=True, color=None, sw=2):
    """Lien orthogonal par ses points ; la pointe s'arrête 3 px avant le bord visé."""
    col, style = STYLE[kind]
    col = color or col
    pts = [tuple(p) for p in pts]
    if head and len(pts) >= 2:
        (ax, ay), (bx, by) = pts[-2], pts[-1]
        dx, dy = (bx > ax) - (bx < ax), (by > ay) - (by < ay)
        pts[-1] = (bx - 3 * dx, by - 3 * dy)
    x0, y0 = pts[0]
    d = {"id": id, "type": "arrow" if head else "line", "x": x0, "y": y0,
         "points": [[px - x0, py - y0] for px, py in pts], "strokeColor": col, "strokeWidth": sw,
         "roughness": 0, "strokeStyle": style}
    SHAPES.append(d)


def frame(id, x, y, w, h, title, color, bg, tx=None):
    rect(id, x, y, w, h, color, bg, dashed=True, sw=2)
    text(id + "-t", tx if tx is not None else x + 18, y + 12, 400, title, 21, color)


def legend(x, y, kinds=("flux", "lecture", "deploiement")):
    labels = {"flux": "flux de données", "lecture": "lecture seule", "deploiement": "déploiement"}
    for k, kind in enumerate(kinds):
        xx = x + k * 250
        link(f"lg-{kind}", [(xx, y + 11), (xx + 56, y + 11)], kind, head=False)
        text(f"lg-{kind}-t", xx + 66, y, 180, labels[kind], 18, MUTED)
