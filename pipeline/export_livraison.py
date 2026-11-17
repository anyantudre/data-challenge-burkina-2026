"""Export the gold tables the data scientist works on (Parquet + CSV) and zip them with a README."""

from __future__ import annotations

import sys
import zipfile
from datetime import date

import duckdb

from pipeline.common.bronze import DATA, GOLD

TABLES = {
    "feat_province_annee": "Table de travail : 1 ligne = ancienne province x année scolaire x sexe (cible + variables).",
    "mart_abandon_province": "Taux d'abandon du cycle CP1-CM1 par province x année x sexe (publié pondéré, simple, recalculé).",
    "fct_flux_scolaire": "Taux publiés par province x transition x classe x sexe, avec le taux recalculé signé.",
    "fct_effectifs": "Élèves et redoublants par province x année x classe x sexe ; écoles, salles, enseignants (lignes ENSEMBLE x T).",
    "fct_contexte": "Contexte par province x année : écoles fermées (INSD/ESU), déplacés internes (CONASUR), pauvreté 2019.",
    "fct_region_dgess": "Fichier principal DGESS remis en format long : 13 régions + national, 2015-2024.",
    "dim_province": "45 anciennes provinces : nom, région 13, régions et provinces 2025, scission.",
    "dim_indicator": "Définition, unité et source de chaque indicateur.",
}

README = """LIVRAISON {version} - tables de travail (Défi 1)
Générée le {today} par `python -m pipeline.export_livraison {version}`.

Clé province : `province_pcode_old` (45 anciennes provinces, P-codes HDX COD-AB).

CONVENTION D'ANNÉE (vérifiée sur les effectifs, voir docs/sources/dgess_annuaires.md) :
- L'annuaire DGESS de l'année scolaire N publie les flux de la transition N-1 -> N.
- Dans fct_flux_scolaire : `annee` = N (annuaire), `annee_debut` = N-1.
- Dans mart_abandon_province et feat_province_annee : `annee` = t = l'année scolaire PENDANT
  laquelle les élèves abandonnent (transition t -> t+1, publiée dans l'annuaire t+1).
- Dans fct_effectifs : `annee` = année scolaire de l'annuaire (rentrée).

{tables}

feat_province_annee :
- y_abandon = taux d'abandon publié du cycle CP1-CM1 pendant l'année t, pondéré par les élèves
  de chaque classe à la rentrée de t (méthode : {methode}).
- y_abandon_recalcule = même taux reconstitué à partir des effectifs et redoublants (méthode UNESCO),
  signé (peut être négatif : entrées nettes d'élèves). Vide quand l'effectif de la province varie
  de plus d'un facteur 2 d'une année à l'autre (fermetures ou réouvertures d'écoles).
- split : train = 2016 à 2022, test = 2023 (année 2023/24, publiée dans l'annuaire 2024/25),
  predict = 2024 (année 2024/25, y_abandon vide).
- Variables connues à la rentrée de t : *_lag1 / *_lag2 (années t-1, t-2), élèves, élèves par
  maître et par salle, écoles, population 5-14 ans (WorldPop, 2020 et après).
- Satellite : ae_pc1 à ae_pc8 = 8 composantes d'une ACP des embeddings AlphaEarth par province,
  image de l'année civile t-1 (complète avant la rentrée de t). L'ACP est apprise sur les images
  2017-2021 seulement (années d'entraînement) : pas de fuite vers le test. 94 % de variance gardée.
  Disponible de 2018 à 2024. À garder seulement si cela améliore la prévision de 2023.
- Contexte (fct_contexte) :
  * ecoles_fermees / part_ecoles_fermees : écoles primaires fermées pour insécurité (annuaires
    régionaux INSD, source rapports ESU). Publié seulement pour certaines régions (au plus 15
    provinces par an) : une valeur vide veut dire « non publié », pas forcément zéro.
  * pdi, pdi_enfants, pdi_pour_1000_enfants_5_14 : déplacés internes (CONASUR), dernière situation
    au plus tard le 31 octobre de t. La dernière situation par commune date de mars 2023 :
    2023 et 2024 portent donc la même valeur.
  * pauvrete : incidence de la pauvreté 2019 (profils régionaux), constante dans le temps ;
    34 provinces publiées, valeur régionale ailleurs, vide pour Boucle du Mouhoun, Cascades, Centre-Est.

Points d'attention :
- Pendant l'année 2021/22, certaines provinces dépassent 50 % d'abandon (Komandjari, Banwa) :
  ce sont des écoles fermées pour insécurité, comptées comme abandons. C'est un choc réel.
- La DGESS ramène à 0 les abandons négatifs (part_ecretees_lag1) : le taux publié surestime
  légèrement la promotion ces années-là.
- Les données sont réservées au concours : ne pas les publier ni les mettre dans git.
"""


def run(version: str = "v0") -> str:
    out = GOLD / f"livraison_{version}"
    out.mkdir(parents=True, exist_ok=True)
    with duckdb.connect(str(DATA / "warehouse.duckdb"), read_only=True) as con:
        # Count each method: most rows are weighted by pupils, the simple mean only fills rows whose
        # pupil counts are missing (min() picked the rarer one alphabetically).
        counts = con.execute(
            "select methode, count(*) from mart_abandon_province group by 1 order by 2 desc"
        ).fetchall()
        methode = ", ".join(f"{m} pour {n} lignes" for m, n in counts)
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
