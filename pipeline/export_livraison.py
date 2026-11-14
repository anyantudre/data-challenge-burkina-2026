"""Export the gold tables the data scientist works on (Parquet + CSV) and zip them with a README."""

from __future__ import annotations

import sys
import zipfile
from datetime import date

import duckdb

from pipeline.common.bronze import DATA, GOLD

TABLES = {
    "feat_province_annee": "Table de travail : 1 ligne = ancienne province x année x sexe (cible + variables).",
    "fct_flux_scolaire": "Taux publiés par province x année x classe x sexe (promotion, redoublement, abandon).",
    "fct_region_dgess": "Fichier principal DGESS remis en format long : 13 régions + national, 2015-2024.",
    "dim_province": "45 anciennes provinces : nom, région 13, régions et provinces 2025, scission.",
    "dim_indicator": "Définition, unité et source de chaque indicateur.",
}

README = """LIVRAISON {version} - tables de travail (Défi 1)
Générée le {today} par `python -m pipeline.export_livraison {version}`.

Convention : `annee` = année de début de l'année scolaire (2024 = 2024/25).
Clé province : `province_pcode_old` (45 anciennes provinces, P-codes HDX COD-AB).

{tables}

feat_province_annee :
- y_abandon = taux d'abandon publié par la DGESS, cycle CP1-CM1 ({methode}).
- split : train = 2017 à 2023, test = 2024, predict = 2025 (y_abandon vide).
- Les variables *_lag1 / *_lag2 viennent des années t-1 et t-2 : connues à la rentrée de t.
- part_classes_ecretees : part des classes où la DGESS a ramené l'abandon à 0
  (promotion + redoublement + abandon = 100 toujours ; un 0 cache souvent une entrée nette d'élèves).
- Les colonnes vides (eleves_par_maitre, ecoles_fermees, pdi, pauvrete, y_abandon_recalcule)
  arrivent dans les versions suivantes, sans changement de nom.

Points d'attention :
- En 2022/23, certaines provinces dépassent 50 % d'abandon (Komandjari 100 %, Banwa 99 %) :
  ce sont des écoles fermées pour insécurité, comptées comme abandons. À traiter comme un choc,
  pas comme une erreur de saisie.
- Le sens exact du taux de l'annuaire N (transition N-1 -> N ou N -> N+1) sera confirmé dans la v1.
- Les données sont réservées au concours : ne pas les publier ni les mettre dans git.
"""


def run(version: str = "v0") -> str:
    out = GOLD / f"livraison_{version}"
    out.mkdir(parents=True, exist_ok=True)
    with duckdb.connect(str(DATA / "warehouse.duckdb"), read_only=True) as con:
        methode = con.execute("select min(methode) from mart_abandon_province").fetchone()[0]
        for t in TABLES:
            con.execute(f"copy {t} to '{(out / f'{t}.parquet').as_posix()}' (format parquet)")
            con.execute(f"copy {t} to '{(out / f'{t}.csv').as_posix()}' (header, delimiter ';')")
    lines = "\n".join(f"- {t}.parquet / .csv : {d}" for t, d in TABLES.items())
    (out / "LISEZ-MOI.txt").write_text(
        README.format(version=version, today=date.today().isoformat(), tables=lines, methode=methode),
        encoding="utf-8",
    )
    zpath = GOLD / f"livraison_{version}.zip"
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(out.iterdir()):
            z.write(f, f"livraison_{version}/{f.name}")
    return str(zpath)


if __name__ == "__main__":
    print(run(sys.argv[1] if len(sys.argv) > 1 else "v0"))
