"""Mooré interface strings: web/src/messages/fr/*.json -> web/src/messages/mos/*.json.

    .venv-moore/Scripts/python -m pipeline.moore.traduire_ui [--fr-dir DIR] [--ns common shell ...]

Rerun after every change of the French messages. Rules:
- the glossary (pipeline/moore/glossaire.json) is applied first, to whole values;
- keys of `ne_pas_traduire` and values the checks reject are left out of the Mooré file, so the
  interface falls back to French key by key;
- values longer than `longueur_max` are translated sentence by sentence (split on sentence ends,
  each sentence checked, then rejoined); a value of several sentences rejected as a whole is retried
  once that way;
- placeholders such as {count} or {annee} are swapped for sentinels during translation and must come
  back exactly once;
- a group of `groupes_distincts` whose Mooré values collide stays entirely in French.
The report goes to data/work/moore/ui_rapport.json (not served). Needs MOORE_MT_REPO and HF_TOKEN in
the shell, and a GPU for speed.
"""

from __future__ import annotations

import argparse
import fnmatch
import json
import re
import sys
from pathlib import Path

from pipeline.moore.mt import NOMS_SENTINELLES, SENTINELLES, trigramme_repete

ROOT = Path(__file__).resolve().parents[2]
MESSAGES = ROOT / "web" / "src" / "messages"
GLOSSAIRE = Path(__file__).with_name("glossaire.json")
RAPPORT = ROOT / "data" / "work" / "moore" / "ui_rapport.json"
PLACEHOLDER = re.compile(r"\{(\w+)\}")
NUMERIQUES = {"count", "n", "annee", "year", "rang", "rank", "total", "valeur", "value", "pct", "taux"}
NON_MOORE = set("éèêëàâäîïôöùûüçœæ")  # French letters that never occur in Mooré spelling


def norm(s: str) -> str:
    return re.sub(r"[\s.!?:;,…]+$", "", s.replace(" ", " ").strip().lower())


def capitaliser(mos: str, fr: str) -> str:
    return mos[:1].upper() + mos[1:] if fr[:1].isupper() else mos


def sonde(fr: str, essai: int) -> tuple[str, dict[str, str]]:
    """French value with sentinels in place of the placeholders, and sentinel -> placeholder."""
    noms = NOMS_SENTINELLES[essai % len(NOMS_SENTINELLES)]
    nums = SENTINELLES[essai % len(SENTINELLES)]
    back, i_nom, i_num = {}, 0, 0

    def sub(m: re.Match) -> str:
        nonlocal i_nom, i_num
        if m.group(1).lower() in NUMERIQUES:
            s = str(nums[i_num % len(nums)])
            i_num += 1
        else:
            s = noms[i_nom % len(noms)]
            i_nom += 1
        back[s] = m.group(0)
        return s

    return PLACEHOLDER.sub(sub, fr.replace(" ", " ")), back


def restaurer(sortie: str, back: dict[str, str]) -> str | None:
    for s in back:
        if len(re.findall(rf"(?<![\w,.]){re.escape(s)}(?![\w,])", sortie)) != 1:
            return None
    if not back:
        return sortie
    pat = re.compile(r"(?<![\w,.])(" + "|".join(re.escape(s) for s in back) + r")(?![\w,])")
    return pat.sub(lambda x: back[x.group(1)], sortie)


def chiffres(s: str) -> list[str]:
    """Numbers of a value outside its placeholders (2023/24, 10, 0,5), sorted."""
    return sorted(re.findall(r"\d+(?:[.,/]\d+)*", PLACEHOLDER.sub(" ", s)))


def controles(mos: str, fr: str) -> list[str]:
    err = []
    if not mos.strip():
        err.append("vide")
    if set(mos.lower()) & NON_MOORE:
        err.append("lettre francaise")
    if trigramme_repete(PLACEHOLDER.sub("X", mos)):
        err.append("trigramme")
    if sorted(PLACEHOLDER.findall(mos)) != sorted(PLACEHOLDER.findall(fr)):
        err.append("marqueurs")
    # Numbers, school years and rate thresholds must survive the translation (« 10 % » once
    # came back as « koabg zugu », a hundred); otherwise the French value is kept.
    if chiffres(mos) != chiffres(fr):
        err.append("chiffres")
    # A template made of placeholders and a separator (« {a} à {b} ») is not translated: the
    # separator is what tells a range from two values.
    if len(re.sub(r"[\W\d_]", "", PLACEHOLDER.sub("", fr))) < 4 and mos.strip() != fr.strip():
        err.append("gabarit")
    lf = len(PLACEHOLDER.sub("", fr))
    ratio = len(PLACEHOLDER.sub("", mos)) / max(1, lf)
    if lf >= 12 and not 0.4 <= ratio <= 3.0:
        err.append(f"longueur {ratio:.2f}")
    return err


# Sentence end: . ! ? or … followed by a space and a capital, a digit, an opening quote or bracket,
# or a placeholder.
FIN_PHRASE = re.compile(r"(?<=[.!?…])\s+(?=[«(\"A-ZÀ-ÖØ-Þ0-9{])")


def phrases(v: str) -> list[str]:
    return [p for p in FIN_PHRASE.split(v.strip()) if p.strip()]


def traduire_phrases(tr, vals: dict[str, str], termes: dict[str, str], essais: int = 3) -> dict[str, tuple[str | None, str]]:
    """Sentence by sentence translation of `vals`: key -> (Mooré or None, report).

    Each sentence goes through the glossary, the placeholder sentinels and the checks of a short
    value (up to `essais` sentinel sets); the rejoined value is checked again as a whole, except for
    the repeated trigram, checked within each sentence (two sentences may share three words).
    """
    morceaux = {k: phrases(v) for k, v in vals.items()}
    faites: dict[str, str] = {}
    erreurs: dict[str, str] = {}
    a_faire = []
    for p in dict.fromkeys(p for ps in morceaux.values() for p in ps):
        if not re.search(r"[A-Za-zÀ-ÿ]", PLACEHOLDER.sub("", p)):
            faites[p] = p
        elif norm(p) in termes:
            faites[p] = capitaliser(termes[norm(p)], p)
        else:
            a_faire.append(p)
    for e in range(essais):
        if not a_faire:
            break
        sondes = {p: sonde(p, e) for p in a_faire}
        sorties = tr.traduire([sondes[p][0] for p in a_faire])
        reste = []
        for p, o in zip(a_faire, sorties):
            mos = restaurer(o, sondes[p][1])
            errs = ["marqueurs"] if mos is None else controles(mos, p)
            if errs:
                reste.append(p)
                erreurs[p] = ", ".join(errs) + f" ({o})"
            else:
                faites[p] = mos
        a_faire = reste
    out: dict[str, tuple[str | None, str]] = {}
    for k, ps in morceaux.items():
        manque = [p for p in ps if p not in faites]
        if manque:
            out[k] = (None, f"phrase rejetee {len(manque)}/{len(ps)} : {erreurs.get(manque[0], '')}")
            continue
        mos = " ".join(faites[p] for p in ps)
        errs = [x for x in controles(mos, vals[k]) if x != "trigramme"]
        out[k] = (None, "phrases : " + ", ".join(errs)) if errs else (mos, f"traduite phrase par phrase ({len(ps)})")
    return out


def exclue(key: str, motifs: list[str]) -> bool:
    return any(fnmatch.fnmatchcase(key, m) for m in motifs)


def traduire_espace(tr, fr: dict[str, str], gl: dict, essais: int = 3) -> tuple[dict[str, str], dict]:
    termes = {norm(k): v["mos"] for k, v in gl.get("termes", {}).items()}
    out, rapport = {}, {}
    a_traduire, longues = [], []
    for k, v in fr.items():
        if not isinstance(v, str):
            rapport[k] = "ignoree : pas une chaine"
        elif exclue(k, gl.get("ne_pas_traduire", [])):
            rapport[k] = "francais : exclue"
        elif not re.search(r"[A-Za-zÀ-ÿ]", PLACEHOLDER.sub("", v)):
            rapport[k] = "francais : rien a traduire"
        elif norm(v) in termes:
            out[k] = capitaliser(termes[norm(v)], v)
            rapport[k] = "glossaire"
        elif len(v) > gl.get("longueur_max", 160):
            longues.append(k)
        else:
            a_traduire.append(k)
    for e in range(essais):
        if not a_traduire:
            break
        sondes = {k: sonde(fr[k], e) for k in a_traduire}
        sorties = tr.traduire([sondes[k][0] for k in a_traduire])
        reste = []
        for k, o in zip(a_traduire, sorties):
            mos = restaurer(o, sondes[k][1])
            errs = ["marqueurs"] if mos is None else controles(mos, fr[k])
            if errs:
                reste.append(k)
                rapport[k] = "francais : " + ", ".join(errs) + f" ({o})"
            else:
                out[k] = mos
                rapport[k] = f"traduite (essai {e + 1})"
        a_traduire = reste
    # long values, and rejected values of several sentences (retried once), sentence by sentence
    reprises = [k for k in a_traduire if len(phrases(fr[k])) > 1]
    for k, (mos, why) in traduire_phrases(tr, {k: fr[k] for k in longues + reprises}, termes, essais).items():
        if mos is None:
            rapport[k] = "francais : " + ("" if k in longues else rapport[k] + " ; ") + why
        else:
            out[k] = mos
            rapport[k] = why
    # two different French values rendered by the same Mooré text would mislead: both stay in French
    par_mos: dict[str, set[str]] = {}
    for k, v in out.items():
        par_mos.setdefault(norm(v), set()).add(norm(fr[k]))
    for k in [k for k, v in out.items() if len(par_mos[norm(v)]) > 1]:
        del out[k]
        rapport[k] = "francais : meme moore qu'une autre valeur"
    for groupe in gl.get("groupes_distincts", []):
        presents = [k for k in groupe if k in fr]
        vals = [out.get(k) for k in presents]
        if presents and (None in vals or len(set(map(str.lower, vals))) < len(vals)):
            for k in presents:
                if k in out:
                    del out[k]
                    rapport[k] = "francais : groupe a valeurs confondues"
    return {k: out[k] for k in fr if k in out}, rapport


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--fr-dir", type=Path, default=MESSAGES / "fr")
    ap.add_argument("--out-dir", type=Path, default=MESSAGES / "mos")
    ap.add_argument("--ns", nargs="*", help="espaces de noms (par defaut : tous les fichiers fr)")
    a = ap.parse_args()
    from pipeline.moore.mt import Traducteur

    gl = json.loads(GLOSSAIRE.read_text(encoding="utf-8"))
    fichiers = sorted(a.fr_dir.glob("*.json"))
    if a.ns:
        fichiers = [f for f in fichiers if f.stem in a.ns]
    tr = Traducteur()
    a.out_dir.mkdir(parents=True, exist_ok=True)
    bilan, rapport_tot = {}, {}
    for f in fichiers:
        fr = json.loads(f.read_text(encoding="utf-8"))
        mos, rapport = traduire_espace(tr, fr, gl)
        (a.out_dir / f.name).write_text(json.dumps(mos, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        bilan[f.stem] = {"cles_fr": len(fr), "cles_mos": len(mos), "manquantes": len(fr) - len(mos)}
        rapport_tot[f.stem] = rapport
    RAPPORT.parent.mkdir(parents=True, exist_ok=True)
    RAPPORT.write_text(json.dumps(rapport_tot, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({"espaces": bilan, "memoire_gpu_max_go": round(tr.memoire_max(), 2)}, ensure_ascii=False,
                     indent=1))


if __name__ == "__main__":
    main()
