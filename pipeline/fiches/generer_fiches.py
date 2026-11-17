"""Audio fiches in French for every province, region and former region, written from fixed templates.

No free text generation: every number comes from the warehouse (fct_indicator), every sentence from
one of the templates below, so the text can be checked and translated once per template.

Each template has three renderings:
- `fr`: the text shown on screen (years as 2023/24, one decimal, French spacing before % and :);
- the spoken French form (`text_oral`), derived from `fr` with numbers in words;
- `mt`: the French source sent to the translation model, with markers {N1} {N2} {NOM} {REGION}
  {ANCIENNE}. Rates are rounded to whole pupils per hundred and years are left out, so the Mooré
  text carries no digit (the Mooré speech front end drops digits silently).

Outputs:
- data/gold/audio/<pcode>.json: {lang, text_fr, text_oral, pcode, level, annee} (served on /audio;
  the translation and voice steps add text_mos, src_hash, file, voice, synthetic);
- data/work/moore/segments.json: template ids and parameters per fiche, read by the translation
  step (not served).
"""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
OUT = DATA / "gold" / "audio"
WORK = DATA / "work" / "moore"

NB = " "  # espace insécable avant % : ; ! ?
DROPOUT = "abandon_primaire"
DROPOUT_HIGH = 50.0
DROPOUT_NEAR_ZERO = 1.0
# Risk classes of the forecast rate, same thresholds as the API (api/main.py).
RISK_CLASSES = [(5.0, "faible"), (10.0, "modere"), (20.0, "eleve")]
RISK_LABEL = {"faible": "faible", "modere": "modéré", "eleve": "élevé", "tres_eleve": "très élevé"}

LEVEL_NOUN = {"province": "province", "region": "région", "region13": "ancienne région"}

# id -> (screen text, translation source). Screen markers are filled by `rendre_fr`, translation
# markers by the Mooré step (pipeline/fiches/audio_moore.py).
TEMPLATES: dict[str, dict[str, str]] = {
    "intro_province": {
        "fr": "Province {NOM}, région {REGION}.",
        "mt": "Province {NOM}, région {REGION}.",
    },
    "intro_region": {
        "fr": "Région {NOM}.",
        "mt": "Région {NOM}.",
    },
    "intro_region13": {
        "fr": "Ancienne région {NOM}, dans le découpage en treize régions d'avant 2025.",
        "mt": "Ancienne région {NOM}, dans l'ancien découpage du pays.",
    },
    "taux": {
        "fr": "Pendant l'année scolaire {ANNEE}, {TAUX} des élèves du primaire n'ont pas été retrouvés "
              "à l'école l'année suivante.",
        "mt": "Pendant la dernière année scolaire mesurée, environ {N1} élèves du primaire sur cent n'ont "
              "pas été retrouvés à l'école l'année suivante.",
    },
    "taux_non_fiable": {
        "fr": "Pour l'année scolaire {ANNEE}, le taux d'abandon publié est une donnée non fiable.",
        "mt": "Pour la dernière année scolaire mesurée, le taux d'abandon publié n'est pas fiable.",
    },
    "sexe": {
        "fr": "Chez les filles" + NB + ": {TAUX_F}. Chez les garçons" + NB + ": {TAUX_G}.",
        "mt": "Chez les filles, environ {N1} sur cent. Chez les garçons, environ {N2} sur cent.",
    },
    "prec_egal": {
        "fr": "C'est presque le même niveau que l'année précédente ({TAUX_PREC}).",
        "mt": "C'est presque le même niveau que l'année précédente, le taux a peu changé.",
    },
    "prec_plus": {
        "fr": "C'est plus que l'année précédente, où le taux était de {TAUX_PREC}.",
        "mt": "C'est plus que l'année précédente, où le taux était d'environ {N1} sur cent.",
    },
    "prec_moins": {
        "fr": "C'est moins que l'année précédente, où le taux était de {TAUX_PREC}.",
        "mt": "C'est moins que l'année précédente, où le taux était d'environ {N1} sur cent.",
    },
    "prec_non_fiable": {
        "fr": "Le taux de l'année précédente est une donnée non fiable" + NB + ": la comparaison n'est pas faite.",
        "mt": "Le taux de l'année précédente n'est pas fiable, donc on ne compare pas.",
    },
    "estime_province": {
        "fr": "Ces chiffres sont estimés" + NB + ": ils reprennent ceux de l'ancienne province {ANCIENNE}, "
              "partagée lors du nouveau découpage.",
        "mt": "Ces chiffres sont des estimations : ce sont ceux de l'ancienne province {ANCIENNE}, "
              "partagée en deux.",
    },
    "estime_region": {
        "fr": "Ces chiffres sont estimés" + NB + ": ils reprennent ceux de l'ancienne province dont la "
              "région est issue.",
        "mt": "Ces chiffres sont estimés : ils reprennent ceux de l'ancienne province dont la région est issue.",
    },
    **{
        f"prevision_{c}": {
            "fr": "Prévision pour {ANNEE_P}" + NB + ": environ {TAUX_P}, soit un risque " + RISK_LABEL[c] + ".",
            "mt": "Pour l'année scolaire suivante, la prévision donne environ {N1} élèves sur cent, soit un risque "
                  + RISK_LABEL[c] + ".",
        }
        for c in RISK_LABEL
    },
    "ordre_grandeur": {
        "fr": "C'est un ordre de grandeur, pas une mesure.",
        "mt": "C'est un ordre de grandeur, pas une mesure.",
    },
    "encadrement": {
        "fr": "Il y a en moyenne {N} élèves par enseignant.",
        "mt": "Il y a en moyenne {N1} élèves par enseignant.",
    },
    "fermees": {
        "fr": "Au dernier relevé disponible avant cette année scolaire ({ANNEE_F}), {N} écoles primaires "
              "étaient fermées pour raison de sécurité.",
        "mt": "Au dernier relevé disponible, {N1} écoles primaires étaient fermées pour raison de sécurité.",
    },
    "conclusion": {
        "fr": "Parents, enseignants et responsables locaux" + NB + ": chaque enfant gardé à l'école compte.",
        "mt": "Parents, enseignants et responsables locaux : chaque enfant gardé à l'école compte.",
    },
}


def pct(v: float) -> str:
    return f"{v:.1f}".replace(".", ",") + NB + "%"


def annee(t: int) -> str:
    """School year t/t+1 as written on screen: 2023/24."""
    return f"{t}/{str(t + 1)[2:]}"


def par_cent(v: float) -> int:
    """Rate rounded to whole pupils per hundred, at least one (the Mooré text says 'about')."""
    return max(1, round(v))


def fiable(v: float | None) -> bool:
    """Observed dropout rates published at 0 (clipped) or at 50 % and more are flagged, as in the API;
    a rate below 1 % is left out of any comparison too (the API flags it after a 0: same effect of
    pupils coming back), so the summary never compares with a value the screen calls flagged."""
    return v is not None and DROPOUT_NEAR_ZERO <= v < DROPOUT_HIGH


def risque(v: float) -> str:
    return next((c for bound, c in RISK_CLASSES if v < bound), "tres_eleve")


def segments(r: dict) -> list[dict]:
    """Template ids and parameters of one fiche. `r` holds the unit and its warehouse values."""
    t = r["annee"]
    seg: list[dict] = []
    if r["level"] == "province":
        seg.append({"t": "intro_province", "p": {"NOM": r["nom"], "REGION": r["region"]}})
    else:
        seg.append({"t": f"intro_{r['level']}", "p": {"NOM": r["nom"]}})
    cur = r.get("abandon_t")
    if fiable(cur):
        seg.append({"t": "taux", "p": {"ANNEE": t, "TAUX": cur}})
        f, g = r.get("abandon_f"), r.get("abandon_g")
        if fiable(f) and fiable(g):
            seg.append({"t": "sexe", "p": {"TAUX_F": f, "TAUX_G": g}})
        prev = r.get("abandon_prev")
        if prev is not None:
            if not fiable(prev):
                seg.append({"t": "prec_non_fiable", "p": {}})
            else:
                diff = cur - prev
                kind = "prec_egal" if abs(diff) < 1 else "prec_plus" if diff > 0 else "prec_moins"
                seg.append({"t": kind, "p": {"TAUX_PREC": prev}})
    elif cur is not None:
        seg.append({"t": "taux_non_fiable", "p": {"ANNEE": t}})
    if r.get("estime"):
        if r["level"] == "province" and r.get("ancienne"):
            seg.append({"t": "estime_province", "p": {"ANCIENNE": r["ancienne"]}})
        else:
            seg.append({"t": "estime_region", "p": {}})
    fc = r.get("prevision")
    if fc is not None:
        seg.append({"t": f"prevision_{risque(fc)}", "p": {"ANNEE_P": t + 1, "TAUX_P": fc}})
        seg.append({"t": "ordre_grandeur", "p": {}})
    if r.get("epm") is not None:
        seg.append({"t": "encadrement", "p": {"N": round(r["epm"])}})
    if r.get("fermees"):
        seg.append({"t": "fermees", "p": {"ANNEE_F": r["annee_fermees"], "N": int(r["fermees"])}})
    seg.append({"t": "conclusion", "p": {}})
    return seg


def rendre_fr(seg: dict) -> str:
    """Screen text of one segment."""
    p = seg["p"]
    vals = {}
    for k, v in p.items():
        if k.startswith("TAUX"):
            vals[k] = pct(v)
        elif k in ("ANNEE", "ANNEE_P"):
            vals[k] = annee(v)
        else:
            vals[k] = str(v)
    return TEMPLATES[seg["t"]]["fr"].format(**vals)


def params_mt(seg: dict) -> dict:
    """Parameters of the translation source: names as is, rates as whole numbers per hundred."""
    out = {}
    n = 0
    for k, v in seg["p"].items():
        if k in ("NOM", "REGION", "ANCIENNE"):
            out[k] = v
        elif k.startswith("TAUX") or k == "N":
            n += 1
            out[f"N{n}"] = par_cent(v) if k.startswith("TAUX") else int(v)
    return out


def rendre_mt(seg: dict) -> str:
    """French translation source of one segment, numbers in digits (for the report only)."""
    return TEMPLATES[seg["t"]]["mt"].format(**params_mt(seg))


def oral(text: str) -> str:
    """Spoken French form of a screen text: years, rates and counts in words, plain spaces."""
    from pipeline.fiches.nombres_moore import francais

    def an(m: re.Match) -> str:
        return f"{francais(int(m.group(1)))}, {francais(int(m.group(1)) + 1)}"

    def taux(m: re.Match) -> str:
        e, d = m.group(1), m.group(2)
        return f"{francais(int(e))} virgule {francais(int(d))} pour cent"

    s = re.sub(r"\b(\d{4})/\d{2}\b", an, text)
    s = re.sub(r"(\d+),(\d)\s?%", taux, s)
    s = re.sub(r"\d+", lambda m: francais(int(m.group(0))), s)
    return s.replace(NB, " ")


def texte(segs: list[dict]) -> str:
    return " ".join(rendre_fr(s) for s in segs)


def src_hash(text_fr: str) -> str:
    return hashlib.sha256(text_fr.encode("utf-8")).hexdigest()[:16]


QUERY = """
with obs as (
    select level, pcode,
           max(value) filter (where indicator_id = 'abandon_primaire' and year = $t) as abandon_t,
           max(value) filter (where indicator_id = 'abandon_primaire_filles' and year = $t) as abandon_f,
           max(value) filter (where indicator_id = 'abandon_primaire_garcons' and year = $t) as abandon_g,
           max(value) filter (where indicator_id = 'abandon_primaire' and year = $t - 1) as abandon_prev,
           bool_or(is_estimated) filter (where indicator_id = 'abandon_primaire' and year = $t) as estime,
           max(value) filter (where indicator_id = 'eleves_par_maitre_primaire' and year = $t) as epm,
           max(value) filter (where indicator_id = 'ecoles_fermees_primaire_province' and year = $t - 1)
               as fermees
    from fct_indicator
    where kind = 'observed' and level in ('province', 'region', 'region13')
    group by level, pcode
),
fc as (
    select level, pcode, value as prevision, is_estimated as fc_estime from fct_indicator
    where kind = 'forecast' and indicator_id = 'abandon_primaire' and year = $t + 1
)
select u.level, u.pcode, u.name as nom, u.region_name as region, u.former_province_name as ancienne,
       obs.abandon_t, obs.abandon_f, obs.abandon_g, obs.abandon_prev, coalesce(obs.estime, false) as estime,
       obs.epm, obs.fermees, fc.prevision
from dim_unit u
left join obs using (level, pcode)
left join fc using (level, pcode)
where u.level in ('province', 'region', 'region13')
order by u.level, u.pcode
"""


def lignes(con) -> tuple[int, list[dict]]:
    t = con.execute(
        "select max(year) from fct_indicator where indicator_id = ? and kind = 'observed'", [DROPOUT]
    ).fetchone()[0]
    cur = con.execute(QUERY, {"t": t})
    cols = [d[0] for d in cur.description]
    rows = [dict(zip(cols, row)) for row in cur.fetchall()]
    for r in rows:
        r["annee"] = t
        r["annee_fermees"] = t - 1  # closures of calendar year t-1: known before the school year starts
    return t, rows


def run() -> dict:
    import duckdb

    OUT.mkdir(parents=True, exist_ok=True)
    WORK.mkdir(parents=True, exist_ok=True)
    with duckdb.connect(str(DATA / "warehouse.duckdb"), read_only=True) as con:
        t, rows = lignes(con)
    all_segs = {}
    for r in rows:
        segs = segments(r)
        text = texte(segs)
        path = OUT / f"{r['pcode']}.json"
        meta = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        if meta.get("text_fr") != text:  # new French text: the translation and audio must be redone
            stale = meta.get("file")
            if stale and (OUT / stale).exists():
                (OUT / stale).unlink()
            meta = {"lang": "mos", "text_fr": text}
        meta.update({"text_oral": oral(text), "pcode": r["pcode"], "level": r["level"], "annee": t})
        path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
        all_segs[r["pcode"]] = {"level": r["level"], "src_hash": src_hash(text), "segments": segs}
    (WORK / "segments.json").write_text(json.dumps(all_segs, ensure_ascii=False, indent=1), encoding="utf-8")
    return {"fiches": len(rows), "annee": t, "par_niveau": {lv: sum(r["level"] == lv for r in rows)
                                                              for lv in LEVEL_NOUN}}


if __name__ == "__main__":
    print(run())
