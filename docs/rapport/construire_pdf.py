"""Assemble le rapport (rapport.md) à partir des sept parties, puis le PDF (rapport.pdf) avec LuaLaTeX.

    python docs/rapport/construire_pdf.py                  # couverture A (classique)
    python docs/rapport/construire_pdf.py --couverture B   # bandeau bleu
    python docs/rapport/construire_pdf.py --couverture C   # pleine image
    python docs/rapport/construire_pdf.py --apercus DOSSIER  # page 1 des trois couvertures en PNG (100 dpi)

Étapes : parties 1 à 7 -> rapport.md ; Markdown -> LaTeX (convertisseur ci-dessous, sans les
commentaires HTML des blocs SOURCES DES CHIFFRES) ; LuaLaTeX (trois passes pour la table des matières).
Le logo SVG est converti en PDF vectoriel par Chrome sans tête.
Dépendances : LuaLaTeX (MiKTeX ou TeX Live) avec les polices Source Serif 4 et Source Sans 3,
Chrome, PyMuPDF pour les aperçus.
"""

from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
from pathlib import Path

ICI = Path(__file__).resolve().parent
DOCS = ICI.parent
BUILD = ICI / "build"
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
LIEN = "https://atlas-decrochage.onrender.com"
CAPTURE_COUVERTURE = "../../img/prevision-province.png"

# Figures : toute la largeur, marge comprise ; hauteur plafonnée (fraction de la hauteur de texte).
HAUTEUR_MAX_FIGURE = {
    "fig_modeles.png": 0.33,
    "fig_erreur_province.png": 0.26,
    "fig_classement_2024.png": 0.42,
}
CAPTURES = "../img/"  # captures d'écran de l'atlas : un filet fin autour de l'image
LEGENDE_TABLEAU = {
    "Source": "Sources utilisées.",
    "Rôle": "Découpage dans le temps de la table de travail.",
    "Modèle|Ce qu'il fait": "Les six modèles comparés.",
    "Modèle|MAE backtest": "Scores des six modèles, en points de pourcentage. Test : ensemble, 2023/24, 45 anciennes provinces.",
    "Rang": "Les dix premières anciennes provinces de la prévision 2024/25 (ensemble).",
}

EN_BREF = r"""
\begin{itemize}
\item \textbf{Où.} Pour 2024/25, le risque d'abandon au primaire est le plus fort au nord et à l'est, avec la Yagha (37,5\,\% prévu), Loroum (27,9\,\%), Tapoa (27,3\,\%). Dans le découpage 2025, 7 provinces sont en risque très élevé.
\item \textbf{Comment.} Six modèles sont comparés par backtest. Le modèle retenu prend la médiane des taux passés de la province. Sur l'année 2023/24 gardée de côté, son erreur absolue moyenne est de 4,12 points et il retrouve 7 des 10 provinces les plus touchées.
\item \textbf{Pour qui.} Les services de l'éducation, les partenaires et les communautés disposent d'un atlas en français et en mooré, de fiches imprimables par province et de leur version audio en mooré. Le tout est mis à jour à chaque nouvel annuaire.
\end{itemize}
"""

PREAMBULE = r"""
\DocumentMetadata{tagging=on}
\documentclass[10pt,a4paper]{article}
% Real space characters between words, so that a copy of the text keeps its spaces (LuaLaTeX).
\usepackage{tagpdf}
\tagpdfsetup{interwordspace=true}
\usepackage{fontspec}
\usepackage[french]{babel}
\setmainfont{Source Serif 4}[Numbers=Lining]
\setsansfont{Source Sans 3}[Numbers=Lining]
\setmonofont{Consolas}[Scale=0.9]
\usepackage[a4paper,left=50mm,right=14mm,top=20mm,bottom=16mm,headsep=7mm,headheight=12pt,
  marginparwidth=31mm,marginparsep=5mm,reversemarginpar]{geometry}
\usepackage{xcolor,graphicx,booktabs,enumitem,changepage,microtype,array,tabularx,needspace,fancyvrb,tikz}
\usetikzlibrary{shadows.blur}
\usepackage{fancyhdr,titlesec,titletoc,xurl}
\usepackage[hidelinks]{hyperref}
\graphicspath{{./}}
\setlength{\parindent}{0pt}
\renewcommand{\topfraction}{0.9}\renewcommand{\bottomfraction}{0.8}\renewcommand{\textfraction}{0.08}\renewcommand{\floatpagefraction}{0.75}
\setlength{\textfloatsep}{10pt plus 2pt minus 2pt}\setlength{\floatsep}{10pt plus 2pt minus 2pt}
\setlength{\parskip}{3pt}
\linespread{1.04}
\definecolor{ink}{HTML}{161616}
\definecolor{mute}{HTML}{5E5E5E}
\definecolor{acc}{HTML}{1F4F8A}
\definecolor{filet}{HTML}{C9CED4}
\color{ink}
\urlstyle{same}
\hypersetup{colorlinks,urlcolor=acc,linkcolor=ink,pdftitle={Karen-biiga : atlas du risque de décrochage scolaire au Burkina Faso}}
\newlength{\fullw}\setlength{\fullw}{\dimexpr\textwidth+36mm}
\newcommand{\pleine}[1]{\begin{adjustwidth}{-36mm}{0pt}#1\end{adjustwidth}}
\newcommand{\side}[1]{\marginpar{\raggedright\sffamily\footnotesize\color{mute}#1}}
\newcommand{\enbloc}[1]{\begin{adjustwidth}{-36mm}{0pt}\sffamily\footnotesize #1\end{adjustwidth}}
\setlist[itemize]{leftmargin=11pt,itemsep=1pt,topsep=1pt,parsep=0pt,label={\textperiodcentered}}
\setlist[enumerate]{leftmargin=14pt,itemsep=1pt,topsep=1pt,parsep=0pt,label={\sffamily\color{acc}\arabic*.}}
\fvset{fontsize=\footnotesize,frame=leftline,framerule=1.2pt,rulecolor=\color{acc},framesep=6pt,xleftmargin=2pt}

% En-tête courant, comme l'aperçu de la proposition
\pagestyle{fancy}
\fancyhf{}
\fancyhfoffset[L]{36mm}
\renewcommand{\headrulewidth}{0.4pt}
\fancyhead[L]{\sffamily\footnotesize\textsc{Data Challenge Burkina 2026}\quad·\quad Édition Éducation\quad·\quad Défi 1}
\fancyhead[R]{\sffamily\footnotesize Rapport final\quad\textcolor{acc}{\thepage}}

\newcommand{\avantsous}{\needspace{6\baselineskip}}
\newcommand{\avantsection}{\needspace{9\baselineskip}\noindent\hspace*{-36mm}\rule{\fullw}{0.3pt}\par\vspace{5pt}}
\makeatletter\newcommand{\sommaire}{\@starttoc{toc}}\makeatother
% Titres : numéro dans la marge, filet pleine largeur avant chaque partie
\titleformat{\section}[block]
  {\avantsection\fontsize{14.5}{17}\selectfont\bfseries}
  {\llap{\makebox[36mm][l]{\sffamily\normalsize\mdseries\color{acc}\thesection}}}{0pt}{}
\titlespacing*{\section}{0pt}{12pt}{6pt}
\titleformat{\subsection}[block]
  {\avantsous\fontsize{11}{13.5}\selectfont\bfseries}
  {\llap{\makebox[36mm][l]{\sffamily\small\mdseries\color{mute}\thesubsection}}}{0pt}{}
\titlespacing*{\subsection}{0pt}{9pt}{3pt}
\newcommand{\pointilles}{\nobreak\hspace{1em plus 1fill}\nobreak}
\newcommand{\pagetoc}[1]{\makebox[7mm][r]{\sffamily\small\mdseries\color{ink}#1}}
\titlecontents{section}[9mm]{\addvspace{6pt}\fontsize{10.5}{13}\selectfont\bfseries}
  {\contentslabel[{\sffamily\mdseries\color{acc}\thecontentslabel}]{9mm}}{}{\pointilles\pagetoc{\thecontentspage}}
\titlecontents{subsection}[18mm]{\addvspace{1pt}\small}
  {\contentslabel[{\sffamily\color{mute}\thecontentslabel}]{9mm}}{}{\pointilles\pagetoc{\thecontentspage}}
"""

COUVERTURE_COMMUNE = r"""
\newcommand{\logo}[1]{\includegraphics[width=#1]{logo.pdf}}
\newcommand{\blocdefi}{{\sffamily\small\textsc{Data Challenge Burkina 2026}\quad·\quad Édition Éducation\quad·\quad Défi 1\par}}
\newcommand{\titre}{{\fontsize{40}{44}\selectfont\bfseries Karen-biiga\par}}
\newcommand{\soustitre}{{\fontsize{15.5}{19}\selectfont\itshape Atlas du risque de décrochage scolaire au Burkina Faso\par}}
\newcommand{\lien}{{\sffamily\normalsize\href{%(lien)s}{\textcolor{acc}{%(lien_affiche)s}}\par}}
\newcommand{\legendecapture}{{\sffamily\footnotesize\color{mute}L'atlas en ligne : prévision 2024/25 par province, la Yagha sélectionnée (données réelles).\par}}
"""

COUVERTURES = {
    # A « Classique » : page blanche, logo en haut au centre, titre centré, capture dans un filet fin
    "A": r"""
\newgeometry{left=20mm,right=20mm,top=18mm,bottom=16mm}
\thispagestyle{empty}
\begin{center}
\logo{62mm}\par\vspace{18mm}
\blocdefi\vspace{3mm}
{\color{ink}\rule{40mm}{0.4pt}}\par\vspace{7mm}
\titre\vspace{4mm}
\soustitre\vspace{4mm}
{\sffamily\small\color{mute}Rapport final\par}
\vspace{11mm}
{\setlength{\fboxsep}{0pt}\setlength{\fboxrule}{0.4pt}\fcolorbox{filet}{white}{\includegraphics[width=170mm]{%(capture)s}}\par}
\vspace{2.5mm}\legendecapture
\vfill
{\color{acc}\rule{12mm}{1.2pt}}\par\vspace{2.5mm}
\lien
\end{center}
\restoregeometry
""",
    # B « Bandeau » : bande bleue pleine largeur portant la ligne d'en-tête, capture avec ombre douce
    "B": r"""
\newgeometry{left=20mm,right=20mm,top=36mm,bottom=16mm}
\thispagestyle{empty}
\begin{tikzpicture}[remember picture,overlay]
\fill[acc] (current page.north west) rectangle ([yshift=-17mm]current page.north east);
\node[anchor=west,text=white,font=\sffamily\small,inner sep=0] at ([xshift=20mm,yshift=-8.5mm]current page.north west)
  {\textsc{Data Challenge Burkina 2026}\quad·\quad Édition Éducation\quad·\quad Défi 1};
\node[anchor=east,text=white,font=\sffamily\small,inner sep=0] at ([xshift=-20mm,yshift=-8.5mm]current page.north east) {Rapport final};
\end{tikzpicture}
\begin{center}
\logo{58mm}\par\vspace{12mm}
\titre\vspace{4mm}
\soustitre\vspace{12mm}
\begin{tikzpicture}
\node[inner sep=0,blur shadow={shadow blur steps=12,shadow xshift=0mm,shadow yshift=-1.6mm,shadow blur extra rounding=1.5mm,shadow opacity=28}]
  {\includegraphics[width=170mm]{%(capture)s}};
\end{tikzpicture}\par
\vspace{4mm}\legendecapture
\vfill
\lien
\end{center}
\restoregeometry
""",
    # C « Pleine image » : la capture couvre la moitié haute, bord à bord ; logo et titre en dessous
    "C": r"""
\newgeometry{left=20mm,right=20mm,top=147mm,bottom=16mm}
\thispagestyle{empty}
\begin{tikzpicture}[remember picture,overlay]
\begin{scope}
\clip (current page.north west) rectangle ([yshift=-131.25mm]current page.north east);
\node[anchor=north,inner sep=0] at (current page.north) {\includegraphics[width=\paperwidth]{%(capture)s}};
\end{scope}
\draw[acc,line width=2.2pt] ([yshift=-131.25mm]current page.north west) -- ([yshift=-131.25mm]current page.north east);
\end{tikzpicture}
\begin{center}
\logo{58mm}\par\vspace{10mm}
\titre\vspace{4mm}
\soustitre\vspace{7mm}
{\color{ink}\rule{40mm}{0.4pt}}\par\vspace{5mm}
\blocdefi\vspace{2mm}
{\sffamily\small\color{mute}Rapport final\par}
\vfill
\legendecapture\vspace{3mm}
\lien
\end{center}
\restoregeometry
""",
}

COMMENTAIRE = re.compile(r"<!--.*?-->", re.S)
IMAGE = re.compile(r"!\[([^\]]*)\]\(([^)]+)\)")
NOMBRE = re.compile(r"^\**[+\-]?\d[\d\s,]*(\s?%|\s?sur\s\d+)?\**$")


def assembler() -> str:
    texte = "\n\n".join((ICI / nom).read_text(encoding="utf-8").strip() for nom in PARTIES) + "\n"
    (ICI / "rapport.md").write_text(texte, encoding="utf-8")
    return texte


# ---------------------------------------------------------------- Markdown -> LaTeX

def echapper(s: str) -> str:
    rempl = {"\\": r"\textbackslash{}", "&": r"\&", "%": r"\,\%", "$": r"\$", "#": r"\#", "_": r"\_",
             "{": r"\{", "}": r"\}", "~": r"\textasciitilde{}", "^": r"\textasciicircum{}"}
    sortie = "".join(rempl.get(c, c) for c in s)
    return sortie.replace(r" \,\%", r"\,\%")


def code_inline(s: str) -> str:
    s = echapper(s).replace(r"\,\%", r"\%")
    s = s.replace(r"\_", r"\_\allowbreak{}").replace("/", r"/\allowbreak{}")
    return r"\texttt{" + s + "}"


def en_ligne(s: str) -> str:
    """Gras, italique, code et liens d'une ligne de texte."""
    s = s.replace("**`", "@GRAS@`").replace("`**", "`@FINGRAS@")
    morceaux = re.split(r"(`[^`]+`|https?://[^\s)]+)", s)
    sortie = []
    for m in morceaux:
        if m.startswith("`") and m.endswith("`") and len(m) > 1:
            sortie.append(code_inline(m[1:-1]))
        elif m.startswith("http"):
            fin = ""
            while m and m[-1] in ".,;:":
                fin, m = m[-1] + fin, m[:-1]
            sortie.append(r"\url{" + m + "}" + echapper(fin))
        else:
            t = echapper(m.replace(r"\*", "\x00"))
            t = re.sub(r"\*\*(.+?)\*\*", r"\\textbf{\1}", t)
            t = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?!\w)", r"\\emph{\1}", t)
            sortie.append(t.replace("\x00", "*"))
    return "".join(sortie).replace("@GRAS@", r"\textbf{").replace("@FINGRAS@", "}")


class Convertisseur:
    def __init__(self) -> None:
        self.figure = 0
        self.tableau = 0

    def figure_tex(self, legende: str, chemin: str) -> str:
        """Figure flottante sur toute la largeur (marge comprise), légende numérotée dessous."""
        self.figure += 1
        nom = Path(chemin).name
        hauteur = HAUTEUR_MAX_FIGURE.get(nom, 0.80)
        image = (rf"\includegraphics[width=\linewidth,height={hauteur:.2f}\textheight,keepaspectratio]"
                 rf"{{../{chemin}}}")  # build/ est un niveau sous docs/rapport/
        if chemin.startswith(CAPTURES):
            image = (r"{\setlength{\fboxsep}{0pt}\setlength{\fboxrule}{0.4pt}\fcolorbox{filet}{white}{"
                     + image.replace(r"width=\linewidth", r"width=\dimexpr\linewidth-0.8pt") + "}}")
        return (r"\begin{figure}[!htbp]\pleine{\centering " + image + r"\par"
                r"\vspace{4pt}{\raggedright\sffamily\footnotesize\textbf{Figure " + str(self.figure) + ".} "
                + en_ligne(legende) + r"\par}}\end{figure}" + "\n")

    def grille_captures(self, lignes: list[list[str]]) -> str:
        """Tableau Markdown d'images (2 colonnes) : images sur une ligne, légendes sur la suivante."""
        self.figure += 1
        sortie = [r"\par\vspace{4pt}\pleine{\begin{minipage}{\linewidth}"]
        for i in range(0, len(lignes), 2):
            images, legendes = lignes[i], lignes[i + 1] if i + 1 < len(lignes) else ["", ""]
            sortie.append(r"\noindent")
            for j, (cellule, leg) in enumerate(zip(images, legendes)):
                chemin = IMAGE.search(cellule).group(2)
                sortie.append(r"\begin{minipage}[t]{0.488\linewidth}{\setlength{\fboxsep}{0pt}\setlength{\fboxrule}{0.4pt}"
                              rf"\fcolorbox{{filet}}{{white}}{{\includegraphics[width=\dimexpr\linewidth-0.8pt]{{../{chemin}}}}}}}"
                              r"\par\vspace{2pt}{\sffamily\footnotesize\raggedright " + en_ligne(leg) + r"\par}\end{minipage}")
                if j == 0:
                    sortie.append(r"\hfill")
            sortie.append(r"\par\vspace{7pt}")
        sortie.append(r"{\sffamily\footnotesize\textbf{Figure " + str(self.figure)
                      + r".} Quatre écrans de l'atlas, sur les données réelles.\par}\end{minipage}}\vspace{4pt}")
        return "\n".join(sortie) + "\n"

    def tableau_tex(self, lignes: list[list[str]]) -> str:
        entete, corps = lignes[0], lignes[1:]
        if all(not c.strip() for c in entete) and any(IMAGE.search(c) for l in corps for c in l):
            return self.grille_captures(corps)
        n = len(entete)
        numerique = [all(NOMBRE.match(l[j].strip()) for l in corps) for j in range(n)]
        cle = entete[0] if entete[0] in ("Source", "Rôle", "Rang") else "|".join(entete[:2])
        legende = LEGENDE_TABLEAU.get(cle, "")
        large = n >= 4
        if n == 2:
            spec = r">{\raggedright\arraybackslash}p{0.27\linewidth}>{\raggedright\arraybackslash}X" if cle.startswith("Modèle") else "lX"
        else:
            spec = "".join(r">{\raggedleft\arraybackslash}r" if numerique[j] else r">{\raggedright\arraybackslash}X" for j in range(n))
            spec = spec.replace(r">{\raggedleft\arraybackslash}r", "r")
        if cle == "Source":
            spec = (r">{\raggedright\arraybackslash}p{30mm}>{\raggedright\arraybackslash}X>{\raggedright\arraybackslash}p{22mm}"
                    r">{\raggedright\arraybackslash}p{24mm}>{\raggedright\arraybackslash}p{19mm}>{\raggedright\arraybackslash}X")
        if cle == "Rang":
            spec = r"r>{\raggedright\arraybackslash}X>{\raggedright\arraybackslash}X rr>{\raggedright\arraybackslash}X"
        if "X" not in spec:
            spec = spec[:-1] + r">{\raggedright\arraybackslash}X"
        self.tableau += 1
        taille = r"\footnotesize" if large else r"\small"
        sortie = [r"\par\needspace{5\baselineskip}\vspace{3pt}"]
        if large:
            sortie.append(r"\begin{adjustwidth}{-36mm}{0pt}")
        if legende:
            sortie.append(r"{\sffamily\footnotesize\textbf{Tableau " + str(self.tableau) + ".} " + legende + r"\par}\vspace{1pt}")
        sortie.append("{" + taille + r"\renewcommand{\arraystretch}{1.12}\setlength{\tabcolsep}{4pt}")
        sortie.append(r"\begin{tabularx}{\linewidth}{@{}" + spec + "@{}}")
        sortie.append(r"\toprule")
        sortie.append(" & ".join(r"\sffamily\footnotesize " + en_ligne(c) for c in entete) + r"\\")
        sortie.append(r"\midrule")
        for l in corps:
            gras = l[0].startswith("**")
            cellules = [en_ligne(c) for c in l]
            if gras:
                cellules = [c if c.startswith(r"\textbf") else r"\textbf{" + c + "}" for c in cellules]
            sortie.append(" & ".join(cellules) + r"\\")
        sortie.append(r"\bottomrule\end{tabularx}\par}")
        if large:
            sortie.append(r"\end{adjustwidth}")
        sortie.append(r"\vspace{3pt}")
        if cle == "Source":  # grand tableau flottant : pas de blanc en bas de page
            sortie = [r"\begin{table}[!tbp]"] + sortie[1:-1] + [r"\end{table}"]
        return "\n".join(x for x in sortie if x) + "\n"

    def convertir(self, texte: str) -> str:
        texte = COMMENTAIRE.sub("", texte)
        lignes = texte.split("\n")
        sortie: list[str] = []
        i = 0
        while i < len(lignes):
            ligne = lignes[i]
            s = ligne.strip()
            if not s:
                i += 1
                continue
            if s.startswith("```"):
                j = i + 1
                while not lignes[j].strip().startswith("```"):
                    j += 1
                sortie.append(r"\par\vspace{2pt}\begin{Verbatim}" + "\n" + "\n".join(lignes[i + 1:j]) + "\n" + r"\end{Verbatim}" + "\n")
                i = j + 1
                continue
            m = re.match(r"^(#{1,2})\s+(?:\d+(?:\.\d+)?\.?\s+)?(.*)$", s)
            if m:
                cmd = "section" if len(m.group(1)) == 1 else "subsection"
                suite = next((l.strip() for l in lignes[i + 1:] if l.strip()), "")
                if suite.startswith("|"):  # pas de titre orphelin au-dessus d'un tableau
                    sortie.append(r"\needspace{14\baselineskip}")
                sortie.append(rf"\{cmd}{{{en_ligne(m.group(2))}}}" + "\n")
                i += 1
                continue
            m = re.match(r"^!\[([^\]]*)\]\(([^)]+)\)$", s)
            if m:
                sortie.append(self.figure_tex(m.group(1), m.group(2)))
                i += 1
                continue
            if s.startswith("|"):
                bloc = []
                while i < len(lignes) and lignes[i].strip().startswith("|"):
                    bloc.append([c.strip() for c in lignes[i].strip().strip("|").split("|")])
                    i += 1
                bloc = [l for l in bloc if not all(re.fullmatch(r":?-{3,}:?", c) for c in l)]
                sortie.append(self.tableau_tex(bloc))
                continue
            if s.startswith(">"):
                note = []
                while i < len(lignes) and lignes[i].strip().startswith(">"):
                    note.append(lignes[i].strip().lstrip(">").strip())
                    i += 1
                t = en_ligne(" ".join(note))
                t = re.sub(r"^\\textbf\{([^}]*)\.\}\s*", r"\\textsc{\\color{ink}\1}\\\\[2pt] ", t)
                sortie.append(r"\side{" + t + "}%\n")
                continue
            m = re.match(r"^(- |\d+\. )", s)
            if m:
                env = "itemize" if s.startswith("- ") else "enumerate"
                items: list[str] = []
                while i < len(lignes) and lignes[i].strip():
                    l = lignes[i].strip()
                    if re.match(r"^(- |\d+\. )", l):
                        items.append(re.sub(r"^(- |\d+\. )", "", l))
                    else:
                        items[-1] += " " + l
                    i += 1
                sortie.append(rf"\begin{{{env}}}" + "\n" + "\n".join(r"\item " + en_ligne(t) for t in items)
                              + "\n" + rf"\end{{{env}}}" + "\n")
                continue
            para = []
            while i < len(lignes) and lignes[i].strip() and not re.match(r"^(#|\||!\[|```|- |\d+\. |>)", lignes[i].strip()):
                para.append(lignes[i].strip())
                i += 1
            p = en_ligne(" ".join(para))
            if para and para[0].startswith(r"\*"):
                p = r"{\footnotesize " + p + "}"
            sortie.append(p + "\n")
        return "\n".join(sortie)


def document(corps: str, couverture: str) -> str:
    lien_affiche = LIEN.replace("https://", "")
    couv = (COUVERTURE_COMMUNE % {"lien": LIEN, "lien_affiche": lien_affiche}
            + COUVERTURES[couverture] % {"capture": CAPTURE_COUVERTURE})
    sommaire = (r"\newpage" "\n"
                r"{\fontsize{14.5}{17}\selectfont\bfseries Sommaire\par}\vspace{6pt}" "\n"
                r"\begingroup\setlength{\parskip}{0pt}\sommaire\endgroup" "\n"
                r"\vspace{14pt}\noindent\hspace*{-36mm}\rule{\fullw}{0.3pt}\par\vspace{5pt}" "\n"
                r"{\fontsize{12}{15}\selectfont\bfseries En bref\par}\vspace{2pt}" + EN_BREF +
                r"\newpage" "\n")
    return (PREAMBULE + r"\begin{document}\fontsize{9.4}{11.8}\selectfont\emergencystretch=1.5em " "\n" + couv + sommaire
            + corps + "\n" + r"\end{document}" + "\n")


# ---------------------------------------------------------------- construction

def logo_pdf(chrome: str) -> Path:
    cible = BUILD / "logo.pdf"
    svg = (DOCS / "img" / "logo.svg").read_text(encoding="utf-8")
    vb = re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"', svg)
    l, h = vb.group(1), vb.group(2)
    html = BUILD / "logo.html"
    html.write_text(f"<!doctype html><html><head><meta charset='utf-8'><style>@page{{size:{l}px {h}px;margin:0}}"
                    f"html,body{{margin:0}}svg{{display:block;width:{l}px;height:{h}px}}</style></head><body>{svg}</body></html>",
                    encoding="utf-8")
    subprocess.run([chrome, "--headless", "--disable-gpu", "--no-pdf-header-footer",
                    f"--print-to-pdf={cible}", html.as_uri()], check=True, capture_output=True)
    html.unlink()
    return cible


def lualatex(nom: str) -> Path:
    for _ in range(3):
        r = subprocess.run(["lualatex", "-interaction=nonstopmode", "-halt-on-error", f"{nom}.tex"],
                           cwd=BUILD, capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode:
            journal = (BUILD / f"{nom}.log").read_text(encoding="utf-8", errors="replace")
            erreurs = [l for l in journal.splitlines() if l.startswith("!")][:5]
            raise SystemExit(f"lualatex a échoué : {erreurs}")
    return BUILD / f"{nom}.pdf"


def construire(couverture: str, chrome: str) -> Path:
    BUILD.mkdir(exist_ok=True)
    if not (BUILD / "logo.pdf").exists():
        logo_pdf(chrome)
    corps = Convertisseur().convertir(assembler())
    nom = f"rapport_{couverture}"
    (BUILD / f"{nom}.tex").write_text(document(corps, couverture), encoding="utf-8")
    return lualatex(nom)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--couverture", choices=sorted(COUVERTURES), default="A",
                        help="A classique (défaut), B bandeau, C pleine image")
    parser.add_argument("--apercus", metavar="DOSSIER",
                        help="écrit couverture-A.png, -B.png, -C.png (page 1, 100 dpi) dans DOSSIER")
    parser.add_argument("--chrome", default=str(CHROME_WINDOWS) if CHROME_WINDOWS.exists()
                        else (shutil.which("google-chrome") or shutil.which("chromium") or "chrome"))
    args = parser.parse_args()

    if args.apercus:
        import pymupdf
        dossier = Path(args.apercus)
        dossier.mkdir(parents=True, exist_ok=True)
        for v in sorted(COUVERTURES):
            pdf = construire(v, args.chrome)
            pymupdf.open(pdf)[0].get_pixmap(dpi=100).save(dossier / f"couverture-{v}.png")
            print(dossier / f"couverture-{v}.png", "écrit")
    pdf = construire(args.couverture, args.chrome)
    sortie = ICI / "rapport.pdf"
    shutil.copyfile(pdf, sortie)
    print(f"{sortie} écrit (couverture {args.couverture})")


if __name__ == "__main__":
    sys.exit(main())
