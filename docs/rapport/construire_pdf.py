"""Assemble le rapport (rapport.md) à partir des sept parties, puis le PDF (rapport.pdf).

    python docs/rapport/construire_pdf.py [--chrome CHEMIN]

Étapes : page de titre + parties 1 à 7 -> rapport.md ; Markdown -> HTML (python-markdown),
sans les commentaires HTML (blocs SOURCES DES CHIFFRES) ; HTML -> PDF avec Chrome sans tête.
Dépendance : python-markdown (pip install markdown).
"""

from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
from pathlib import Path

import markdown

ICI = Path(__file__).resolve().parent
PARTIES = [
    "partie1_defi.md",
    "partie2_donnees.md",
    "partie3_preparation.md",
    "partie4_methode.md",
    "partie5_resultats.md",
    "partie6_reponse.md",
    "partie7_reproduction.md",
]
CHROME_WINDOWS = Path("C:/Program Files/Google/Chrome/Application/chrome.exe")

TITRE = """<div class="titre">
<p class="defi">Data Challenge Burkina 2026, Défi 1</p>
<h1 class="nom">Karen-biiga</h1>
<p class="sous-titre">Atlas du risque de décrochage scolaire au Burkina Faso</p>
<p class="question">Où le risque de décrochage est-il le plus fort, et comment l'anticiper ?</p>
<p class="lien">https://atlas-decrochage.onrender.com</p>
</div>
"""

CSS = """
@page { size: A4; margin: 2cm 2cm 2cm 2cm;
        @bottom-center { content: counter(page); font: 9pt 'Onest', 'Segoe UI', Arial, sans-serif; color: #666; } }
@page :first { @bottom-center { content: none; } }
html { font-family: 'Onest', 'Segoe UI', Arial, sans-serif; font-size: 10pt; line-height: 1.38; color: #1e1e1e; }
body { margin: 0; }
h1 { font-size: 17pt; margin: 14pt 0 6pt; color: #0b4f6c; break-after: avoid; }
.titre + h1 { break-before: page; margin-top: 0; }
h2 { font-size: 12pt; margin: 10pt 0 3pt; color: #0b4f6c; break-after: avoid; }
h2 + *, h1 + * { break-before: avoid; }
p { margin: 0 0 5pt; text-align: left; }
ul, ol { margin: 0 0 5pt; padding-left: 16pt; }
li { margin: 0 0 1.5pt; }
table { border-collapse: collapse; width: 100%; margin: 4pt 0 7pt; font-size: 8.4pt; line-height: 1.25; break-inside: avoid; }
tr { break-inside: avoid; }
p:has(+ pre), p:has(+ table), p:has(+ ul), p:has(+ ol) { break-after: avoid; }
th, td { border: 0.5pt solid #c9cfd4; padding: 2.5pt 4pt; vertical-align: top; text-align: left; }
th { background: #eef3f6; }
thead tr:not(:has(th:not(:empty))) { display: none; }
code { font-family: Consolas, 'Courier New', monospace; font-size: 8.6pt; background: #f2f4f5; padding: 0 2pt; }
pre { background: #f2f4f5; padding: 5pt 7pt; font-size: 8.4pt; line-height: 1.3; white-space: pre-wrap; break-inside: avoid; margin: 3pt 0 6pt; }
pre code { padding: 0; background: none; }
figure { margin: 5pt 0 7pt; text-align: center; break-inside: avoid; }
figure img { max-width: 100%; max-height: 8.6cm; }
figcaption { font-size: 8.4pt; color: #555; margin-top: 2pt; }
td img { max-width: 100%; display: block; }
img { max-width: 100%; }
.titre { height: 24cm; display: flex; flex-direction: column; justify-content: center; text-align: center; }
.titre .nom { break-before: auto; font-size: 34pt; margin: 6pt 0; color: #0b4f6c; }
.titre .defi { font-size: 12pt; color: #555; }
.titre .sous-titre { font-size: 16pt; }
.titre .question { font-size: 11pt; color: #444; margin-top: 18pt; }
.titre .lien { font-size: 10pt; color: #0b4f6c; margin-top: 18pt; }
"""

COMMENTAIRE = re.compile(r"<!--.*?-->", re.S)
LISTE = re.compile(r"^(- |\* |\d+\. )")
IMAGE_SEULE = re.compile(r'<p>(<img alt="([^"]*)" src="[^"]*" ?/?>)</p>')


def assembler() -> str:
    morceaux = [TITRE]
    for nom in PARTIES:
        morceaux.append((ICI / nom).read_text(encoding="utf-8").strip())
    texte = "\n\n".join(morceaux) + "\n"
    (ICI / "rapport.md").write_text(texte, encoding="utf-8")
    return texte


def listes_separees(texte: str) -> str:
    """Ligne vide avant une liste collée à un paragraphe (python-markdown l'exige)."""
    sortie: list[str] = []
    for ligne in texte.split("\n"):
        avant = sortie[-1] if sortie else ""
        if LISTE.match(ligne) and avant.strip() and not LISTE.match(avant) and not avant.startswith(("  ", "|")):
            sortie.append("")
        sortie.append(ligne)
    return "\n".join(sortie)


def en_html(texte: str) -> str:
    texte = listes_separees(COMMENTAIRE.sub("", texte))
    corps = markdown.markdown(texte, extensions=["tables", "fenced_code", "sane_lists"], output_format="html")
    corps = IMAGE_SEULE.sub(r"<figure>\1<figcaption>\2</figcaption></figure>", corps)
    if "<!--" in corps:
        raise SystemExit("commentaire HTML resté dans le corps")
    return ("<!doctype html><html lang=\"fr\"><head><meta charset=\"utf-8\"><title>Karen-biiga</title>"
            "<link href=\"https://fonts.googleapis.com/css2?family=Onest:wght@400;600;700&display=swap\" rel=\"stylesheet\">"
            f"<style>{CSS}</style></head><body>{corps}</body></html>")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--chrome", default=str(CHROME_WINDOWS) if CHROME_WINDOWS.exists()
                        else (shutil.which("google-chrome") or shutil.which("chromium") or "chrome"))
    args = parser.parse_args()

    html = en_html(assembler())
    source = ICI / "rapport.html"
    source.write_text(html, encoding="utf-8")
    sortie = ICI / "rapport.pdf"
    subprocess.run([args.chrome, "--headless", "--disable-gpu", "--no-pdf-header-footer",
                    "--virtual-time-budget=8000", f"--print-to-pdf={sortie}", source.as_uri()],
                   check=True, capture_output=True)
    source.unlink()
    print(f"{sortie} écrit")


if __name__ == "__main__":
    sys.exit(main())
