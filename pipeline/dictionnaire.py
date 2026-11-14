"""Data dictionary of the warehouse (dim_*, fct_*, mart_*, feat_*) and of the silver Parquet files.

    python -m pipeline.dictionnaire

writes data/gold/dictionnaire_donnees.csv and docs/dictionnaire_donnees.md. Column descriptions
come from dbt/models/schema.yml when a column has one, else from the curated dictionary below.
The column list and types are always read from the data itself, so the dictionary never drifts.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import duckdb
import pandas as pd
import yaml

from pipeline.common.bronze import DATA, GOLD, ROOT, SILVER

WAREHOUSE = DATA / "warehouse.duckdb"
SCHEMA_YML = ROOT / "dbt" / "models" / "schema.yml"
OUT_CSV = GOLD / "dictionnaire_donnees.csv"
OUT_MD = ROOT / "docs" / "dictionnaire_donnees.md"
PREFIXES = ("dim_", "fct_", "mart_", "feat_")
FIELDS = ["couche", "table", "colonne", "type", "description", "unite", "source", "grain", "origine_description"]

SRC_DGESS_FLUX = "DGESS/MEBAPLN, annuaires statistiques du primaire 2017/18 à 2024/25 (CNS 521-526, 529, 530), tableau des taux de promotion, redoublement et abandon"
SRC_DGESS_XLSX = "DGESS/MEBAPLN, Données statistiques préscolaire et primaire 2016-2025 (fichier principal du challenge)"
SRC_CODAB = "OCHA/HDX, COD-AB Burkina Faso v03 (2025), CC BY-IGO"
SRC_CODPS = "OCHA/HDX, COD-PS population 2023-2024, CC BY-IGO"
SRC_WORLDPOP = "WorldPop R2025A, structures par âge et sexe 100 m, CC BY 4.0"
SRC_INSD = "INSD, annuaires statistiques régionaux 2024 (chapitre éducation)"
SRC_ALPHA = "Google DeepMind / Earth Engine, Satellite Embedding V1 annuel (AlphaEarth)"

# table -> (description, grain, source)
TABLES: dict[str, tuple[str, str, str]] = {
    "dim_province": (
        "Les 45 anciennes provinces, clé stable de toutes les séries DGESS, avec leur région avant et après la réforme de 2025.",
        "1 ligne = 1 ancienne province (45)", SRC_CODAB),
    "dim_annee_scolaire": (
        "Calendrier des années scolaires : année de début, libellé et session du CEP correspondante.",
        "1 ligne = 1 année scolaire (2013/14 à 2030/31)", "construite (convention du projet)"),
    "dim_indicator": (
        "Définition, unité et source de chaque indicateur publié dans fct_indicator.",
        "1 ligne = 1 indicateur", "seed dbt (dbt/seeds/dim_indicator.csv)"),
    "dim_unit": (
        "Unités administratives du découpage 2025 (17 régions, 47 provinces, 351 communes) avec leurs parents et leurs anciens noms.",
        "1 ligne = 1 unité administrative", SRC_CODAB),
    "fct_flux_scolaire": (
        "Taux de promotion, de redoublement et d'abandon publiés par la DGESS, par ancienne province, année, classe et sexe.",
        "1 ligne = ancienne province × année scolaire × classe × sexe", SRC_DGESS_FLUX),
    "fct_region_dgess": (
        "Fichier principal DGESS remis en format long : effectifs, nouveaux inscrits, TBA, TBS, TAP, CEP, indices de parité et écoles.",
        "1 ligne = ancienne région (13) ou national × année × indicateur × sexe × statut × milieu × classe", SRC_DGESS_XLSX),
    "fct_indicator": (
        "Valeurs des indicateurs par unité administrative 2025 et par année ; lue par l'API et la carte. Les prévisions y seront ajoutées (kind = forecast).",
        "1 ligne = unité administrative × année × indicateur × type de valeur",
        f"{SRC_CODPS} ; {SRC_WORLDPOP} ; {SRC_INSD} ; {SRC_DGESS_FLUX}"),
    "mart_abandon_province": (
        "Taux d'abandon et de redoublement du cycle CP1-CM1 par ancienne province : cible du modèle.",
        "1 ligne = ancienne province × année scolaire × sexe", SRC_DGESS_FLUX),
    "feat_province_annee": (
        "Table de travail du data scientist : cible, historique et variables de contexte, y compris l'année à prévoir (2025/26).",
        "1 ligne = ancienne province × année scolaire × sexe (2017 à 2025)", f"{SRC_DGESS_FLUX} ; {SRC_CODPS}"),
    "feat_alphaearth_commune": (
        "Moyenne par commune des 64 dimensions de l'embedding satellite annuel AlphaEarth.",
        "1 ligne = commune × année", SRC_ALPHA),
    # silver
    "admin_region": ("Limites des 17 régions 2025.", "1 ligne = 1 région", SRC_CODAB),
    "admin_province": ("Limites des 47 provinces 2025.", "1 ligne = 1 province", SRC_CODAB),
    "admin_commune": ("Limites des 351 communes 2025.", "1 ligne = 1 commune", SRC_CODAB),
    "crosswalk_commune": (
        "Table de passage commune 2025 ↔ ancienne commune, ancienne province et ancienne région.",
        "1 ligne = 1 commune 2025", SRC_CODAB),
    "dgess_flux": (
        "Taux de promotion, redoublement et abandon lus dans les annuaires DGESS, provinces et totaux régionaux.",
        "1 ligne = niveau (province ou région) × unité × année × classe × sexe", SRC_DGESS_FLUX),
    "dgess_flux_pdf": (
        "Mêmes taux que dgess_flux, lus directement dans les PDF des annuaires DGESS (le CSV du Data Pack sert de contrôle), avec le total national.",
        "1 ligne = niveau (national, région ou province) × unité × année × classe × sexe", SRC_DGESS_FLUX),
    "dgess_effectifs": (
        "Effectifs, redoublants, écoles, salles, groupes pédagogiques et enseignants lus dans les annuaires DGESS (PDF).",
        "1 ligne = niveau (national, région ou province) × unité × année × classe × sexe", SRC_DGESS_FLUX.split(", tableau")[0]),
    "contexte_province": (
        "Variables de contexte par province ou région (pauvreté, mariage précoce...) lues dans les profils de pauvreté INSD et l'EDS 2021.",
        "1 ligne = niveau × unité × année de référence × indicateur",
        "INSD, profils régionaux de pauvreté ; INSD/DHS, EDS 2021 (Data Pack)"),
    "dgess_region": (
        "Fichier principal DGESS en format long, notes cachées retirées.",
        "1 ligne = région (13) ou national × année × indicateur × sexe × statut × milieu × classe", SRC_DGESS_XLSX),
    "insd_education_raw": (
        "Valeurs brutes lues dans le chapitre éducation des annuaires INSD, avant rattachement aux P-codes.",
        "1 ligne = entité lue × indicateur × année × sexe", SRC_INSD),
    "insd_education_commune": (
        "Indicateurs d'éducation INSD par commune, rattachés aux P-codes.",
        "1 ligne = commune × année × indicateur × sexe", SRC_INSD),
    "insd_education_province": (
        "Indicateurs d'éducation INSD par ancienne province (TBA, TBS, TAP, effectifs...).",
        "1 ligne = ancienne province × année × indicateur × sexe", SRC_INSD),
    "population_province_old": (
        "Population par ancienne province, sexe et tranche d'âge.",
        "1 ligne = ancienne province × année × sexe × tranche d'âge", SRC_CODPS),
    "worldpop_commune": (
        "Population WorldPop agrégée par commune, sexe et tranche d'âge (5-9 et 10-14 ans).",
        "1 ligne = commune × année × sexe × tranche d'âge", SRC_WORLDPOP),
    "alphaearth_commune": (
        "Embedding satellite AlphaEarth moyenné par commune.", "1 ligne = commune × année", SRC_ALPHA),
}

# Column descriptions shared by several tables: (description, unit)
COMMON: dict[str, tuple[str, str]] = {
    "province_pcode_old": ("P-code HDX de l'ancienne province (45 provinces, découpage avant 2025) ; clé de jointure des séries DGESS", ""),
    "province_nom": ("Nom de l'ancienne province", ""),
    "region13_pcode": ("P-code de l'ancienne région (13 régions)", ""),
    "region13_nom": ("Nom de l'ancienne région (13 régions)", ""),
    "region17_pcodes": ("P-code(s) de la ou des régions 2025 (17 régions) qui couvrent la province, séparés par des virgules", ""),
    "region_pcode_old": ("P-code de l'ancienne région (13) ; « BF » pour le total national", ""),
    "region_name_old": ("Nom de l'ancienne région (13)", ""),
    "province_name_old": ("Nom de l'ancienne province", ""),
    "est_scindee": ("Vrai si la province a été scindée par la réforme de 2025 (Soum, Tapoa) ; ses valeurs 2025 sont alors estimées", "booléen"),
    "annee": ("Année de début de l'année scolaire (2024 = 2024/25) ; une session du CEP de l'année Y est rangée en Y-1", "année"),
    "year": ("Année (de début de l'année scolaire pour les indicateurs scolaires, civile pour la population)", "année"),
    "sexe": ("Sexe : G (garçons), F (filles), T (total)", ""),
    "sex": ("Sexe : M ou G (garçons), F (filles), T (total)", ""),
    "classe": ("Classe du primaire : CP1, CP2, CE1, CE2, CM1, CM2 (ENSEMBLE si toutes classes)", ""),
    "source": ("Localisation de la valeur dans le fichier d'origine (fichier:page:ligne ou feuille!cellule)", ""),
    "source_file": ("Fichier PDF d'origine", ""),
    "page": ("Page du PDF d'origine", ""),
    "table_title": ("Titre du tableau lu dans le PDF", ""),
    "commune_pcode": ("P-code HDX de la commune (découpage 2025)", ""),
    "pcode": ("P-code HDX de l'unité administrative", ""),
    "pcode_old": ("P-code de l'unité dans l'ancien découpage", ""),
    "level": ("Niveau administratif : region, province ou commune", ""),
    "name": ("Nom de l'unité administrative", ""),
    "name_old": ("Ancien nom de l'unité", ""),
    "area_sqkm": ("Surface officielle", "km²"),
    "valid_on": ("Date de validité du découpage (HDX)", "date"),
    "version": ("Version du jeu COD-AB", ""),
    "geometry": ("Géométrie (polygones WGS 84)", ""),
    "adm1_pcode": ("P-code de la région 2025", ""),
    "adm1_name": ("Nom de la région 2025", ""),
    "adm2_pcode": ("P-code de la province 2025", ""),
    "adm2_name": ("Nom de la province 2025", ""),
    "indicator": ("Identifiant de l'indicateur", ""),
    "indicator_id": ("Identifiant de l'indicateur (voir dim_indicator)", ""),
    "value": ("Valeur de l'indicateur", "selon l'indicateur"),
    "region_old": ("Ancienne région de l'annuaire INSD", ""),
    "province_old": ("Ancienne province telle qu'écrite dans l'annuaire INSD", ""),
    "commune_name_raw": ("Nom de la commune tel qu'imprimé dans l'annuaire", ""),
    "year_label": ("Libellé d'année tel qu'imprimé (ex. 2022/2023)", ""),
    "entity_raw": ("Libellé de ligne lu dans le tableau (commune, province ou total)", ""),
    "seq": ("Numéro d'ordre de la ligne dans le tableau", ""),
    "base_indicator": ("Indicateur de base avant découpage par sous-catégorie", ""),
    "kind": ("Nature de la valeur", ""),
    "population": ("Population", "habitants"),
    "age_from": ("Âge de début de la tranche", "ans"),
    "age_to": ("Âge de fin de la tranche", "ans"),
    "release": ("Version de la publication WorldPop", ""),
    "pop_5_14": ("Population de 5 à 14 ans", "habitants"),
    "taux_promotion": ("Taux de promotion publié : part des élèves de la classe passés en classe supérieure", "%"),
    "taux_redoublement": ("Taux de redoublement publié", "%"),
    "taux_abandon": ("Taux d'abandon publié ; ramené à 0 par le producteur quand le calcul par flux est négatif", "%"),
    "est_ecrete": ("Vrai si le taux d'abandon publié vaut 0 alors que la promotion est connue (valeur probablement écrêtée)", "booléen"),
}

# Table-specific descriptions, override COMMON: table -> col -> (description, unit)
COLUMNS: dict[str, dict[str, tuple[str, str]]] = {
    "dim_province": {
        "province_nom": ("Nom normalisé de l'ancienne province (nom 2025 si le territoire est inchangé)", ""),
        "provinces_2025": ("P-code(s) des provinces 2025 issues de l'ancienne province, séparés par des virgules", ""),
    },
    "dim_annee_scolaire": {
        "annee": ("Année de début de l'année scolaire (clé)", "année"),
        "libelle": ("Libellé de l'année scolaire, ex. 2024/25", ""),
        "session_cep": ("Année de la session du CEP qui clôt cette année scolaire", "année"),
    },
    "dim_indicator": {
        "label": ("Libellé de l'indicateur", ""),
        "unit": ("Unité de l'indicateur", ""),
        "source": ("Producteur et publication de la donnée", ""),
        "higher_is_worse": ("Vrai si une valeur plus élevée signale une situation plus défavorable (pour la carte)", "booléen"),
        "description": ("Définition ou formule de l'indicateur", ""),
    },
    "dim_unit": {
        "region_pcode": ("P-code de la région 2025 parente (vide pour une région)", ""),
        "region_name": ("Nom de la région 2025 parente", ""),
        "province_pcode": ("P-code de la province 2025 parente (communes seulement)", ""),
        "province_name": ("Nom de la province 2025 parente", ""),
        "former_region_name": ("Nom de l'ancienne région (13) de rattachement", ""),
        "former_province_name": ("Nom de l'ancienne province de rattachement", ""),
    },
    "fct_flux_scolaire": {
        "classe": ("Classe du primaire : CP1 à CM2 (CM2 : redoublement seulement, pas de promotion ni d'abandon publiés)", ""),
        "taux_promotion": ("Taux de promotion publié vers la classe supérieure", "%"),
        "taux_redoublement": ("Taux de redoublement publié", "%"),
        "taux_abandon": ("Taux d'abandon publié (promotion + redoublement + abandon = 100) ; ramené à 0 quand le calcul par flux est négatif", "%"),
        "source": ("Fichier de l'annuaire et localisation (page, ligne) de la valeur", ""),
    },
    "fct_region_dgess": {
        "region_pcode_old": ("P-code de l'ancienne région (13) ; « BF » pour le total national", ""),
        "indicator_id": ("Indicateur : effectif_primaire, nouveaux_inscrits_cp1, tba_primaire, tbs_primaire, taux_achevement_primaire, taux_reussite_cep, ips_tba/tbs/tap_primaire, ecoles_primaire", ""),
        "statut": ("Statut de l'école : PUBLIC, PRIVE, ENSEMBLE (TOTAL dans certaines feuilles)", ""),
        "milieu": ("Milieu : URBAIN, RURAL ou ENSEMBLE", ""),
        "classe": ("Classe (CP1 à CM2) ou ENSEMBLE", ""),
        "value": ("Valeur : effectif (élèves), nombre d'écoles, taux en % ou indice de parité (sans unité) selon indicator_id", "selon l'indicateur"),
        "source": ("Feuille et cellule du fichier principal (ex. Feuil1!D36)", ""),
    },
    "fct_indicator": {
        "level": ("Niveau administratif 2025 : region, province ou commune", ""),
        "pcode": ("P-code HDX de l'unité (découpage 2025), voir dim_unit", ""),
        "year": ("Année de début de l'année scolaire (indicateurs scolaires) ou année civile (population)", "année"),
        "value": ("Valeur de l'indicateur, dans l'unité donnée par dim_indicator.unit", "voir dim_indicator"),
        "lo": ("Borne basse de l'intervalle de prévision (vide pour une valeur observée)", "voir dim_indicator"),
        "hi": ("Borne haute de l'intervalle de prévision (vide pour une valeur observée)", "voir dim_indicator"),
        "kind": ("observed (valeur observée) ou forecast (prévision du modèle)", ""),
        "is_estimated": ("Vrai si la valeur est estimée (province scindée, répartition au prorata) et non lue directement", "booléen"),
    },
    "mart_abandon_province": {
        "abandon_cycle": ("Taux d'abandon du cycle CP1-CM1 : moyenne des taux publiés des 5 classes (v0 non pondérée)", "%"),
        "redoublement_cycle": ("Taux de redoublement du cycle CP1-CM1 : moyenne des 5 classes", "%"),
        "part_classes_ecretees": ("Part des 5 classes dont le taux d'abandon publié vaut 0 (écrêté)", "proportion 0-1"),
        "promotion_cm1": ("Taux de promotion du CM1 vers le CM2", "%"),
        "methode": ("Méthode de calcul du taux du cycle (moyenne_simple_cp1_cm1 en v0)", ""),
    },
    "feat_province_annee": {
        "province_pcode_old": ("Clé : P-code HDX de l'ancienne province (45)", ""),
        "est_scindee": ("Vrai si la province a été scindée en 2025 (Soum, Tapoa)", "booléen"),
        "annee": ("Année de début de l'année scolaire (2017 à 2025)", "année"),
        "y_abandon": ("Cible : taux d'abandon publié du cycle CP1-CM1 de l'année ; vide pour 2025 (année à prévoir)", "%"),
        "y_abandon_recalcule": ("Taux d'abandon signé reconstitué par la méthode des cohortes (vide en v0)", "%"),
        "part_classes_ecretees": ("Part des classes de l'année dont l'abandon publié vaut 0", "proportion 0-1"),
        "abandon_lag1": ("Taux d'abandon du cycle de l'année t-1", "%"),
        "abandon_lag2": ("Taux d'abandon du cycle de l'année t-2", "%"),
        "redoublement_lag1": ("Taux de redoublement du cycle de l'année t-1", "%"),
        "part_ecretees_lag1": ("Part des classes écrêtées de l'année t-1", "proportion 0-1"),
        "promotion_cm1_lag1": ("Taux de promotion du CM1 de l'année t-1", "%"),
        "pop_5_14": ("Population de 5 à 14 ans de la province pour le sexe de la ligne (COD-PS)", "habitants"),
        "eleves_par_maitre": ("Élèves par enseignant (vide en v0, à compléter)", "élèves/enseignant"),
        "eleves_par_salle": ("Élèves par salle de classe (vide en v0, à compléter)", "élèves/salle"),
        "ecoles_fermees": ("Écoles fermées pour insécurité au dernier relevé avant la rentrée (vide en v0)", "écoles"),
        "pdi": ("Personnes déplacées internes (vide en v0)", "personnes"),
        "pauvrete": ("Incidence de la pauvreté (vide en v0)", "%"),
        "split": ("Jeu de données : train (années ≤ 2023), test (2024), predict (2025)", ""),
        "label_disponible": ("Vrai si la cible y_abandon est connue", "booléen"),
        "version_table": ("Version du contrat de la table (v0, v1...)", ""),
    },
    "feat_alphaearth_commune": {"year": ("Année de l'image satellite", "année")},
    "alphaearth_commune": {"year": ("Année de l'image satellite", "année")},
    "dgess_flux": {"level": ("Niveau : province ou region (total régional imprimé dans l'annuaire)", "")},
    "dgess_flux_pdf": {"level": ("Niveau : national, region ou province", "")},
    "dgess_effectifs": {
        "level": ("Niveau : national, region ou province", ""),
        "eleves": ("Élèves inscrits", "élèves"),
        "redoublants": ("Élèves redoublants", "élèves"),
        "ecoles": ("Nombre d'écoles", "écoles"),
        "salles": ("Nombre de salles de classe", "salles"),
        "groupes_pedagogiques": ("Nombre de groupes pédagogiques (classes physiques)", "groupes"),
        "enseignants": ("Nombre d'enseignants", "enseignants"),
    },
    "contexte_province": {
        "level": ("Niveau : province ou region", ""),
        "annee_reference": ("Année de référence de l'enquête ou du profil", "année"),
        "value": ("Valeur de l'indicateur (% pour les incidences et parts)", "selon l'indicateur"),
        "libelle_source": ("Libellé de l'unité tel qu'imprimé dans la publication", ""),
        "note": ("Méthode ou réserve signalée par la publication", ""),
    },
    "dgess_region": {
        "statut": ("Statut de l'école : PUBLIC, PRIVE, ENSEMBLE", ""),
        "milieu": ("Milieu : URBAIN, RURAL ou ENSEMBLE", ""),
    },
    "crosswalk_commune": {
        "commune_name": ("Nom de la commune 2025", ""),
        "province_pcode": ("P-code de la province 2025", ""),
        "province_name": ("Nom de la province 2025", ""),
        "region_pcode": ("P-code de la région 2025", ""),
        "region_name": ("Nom de la région 2025", ""),
        "commune_pcode_old": ("P-code de la commune dans l'ancien découpage", ""),
    },
    "insd_education_raw": {"kind": ("Type de ligne lue : commune, province, region ou total", "")},
}


def _alpha(col: str) -> tuple[str, str] | None:
    if len(col) == 3 and col[0] == "A" and col[1:].isdigit():
        return (f"Dimension {int(col[1:])} de l'embedding AlphaEarth, moyenne sur la commune (variable abstraite, sans unité)", "sans unité")
    return None


def _schema_yml() -> tuple[dict[str, str], dict[tuple[str, str], str]]:
    """Model and column descriptions declared in dbt/models/schema.yml."""
    if not SCHEMA_YML.exists():
        return {}, {}
    spec = yaml.safe_load(SCHEMA_YML.read_text(encoding="utf-8")) or {}
    models, cols = {}, {}
    for m in spec.get("models", []) or []:
        if m.get("description"):
            models[m["name"]] = m["description"]
        for c in m.get("columns", []) or []:
            if c.get("description"):
                cols[(m["name"], c["name"])] = c["description"]
    return models, cols


def _describe(table: str, col: str, yml_cols: dict) -> tuple[str, str, str]:
    """(description, unit, origin) for one column."""
    unit = COLUMNS.get(table, {}).get(col, COMMON.get(col, ("", "")))[1]
    if (table, col) in yml_cols:
        return yml_cols[(table, col)], unit, "dbt schema.yml"
    hit = COLUMNS.get(table, {}).get(col) or COMMON.get(col) or _alpha(col)
    if hit:
        return hit[0], hit[1], "dictionnaire du projet"
    return "à documenter", "", "manquante"


def _short_type(t: str) -> str:
    return "GEOMETRY" if t.upper().startswith("GEOMETRY") else t


def collect(warehouse: Path = WAREHOUSE, silver: Path = SILVER) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Return (columns, tables) data frames describing the warehouse and silver tables."""
    yml_models, yml_cols = _schema_yml()
    rows, tables = [], []

    def add_table(layer: str, table: str, cols: list[tuple[str, str]], n_rows: int | None):
        desc, grain, src = TABLES.get(table, (yml_models.get(table, "à documenter"), "à documenter", "à documenter"))
        tables.append({"couche": layer, "table": table, "description": desc, "grain": grain,
                       "source": src, "lignes": n_rows, "colonnes": len(cols)})
        for col, typ in cols:
            d, u, origin = _describe(table, col, yml_cols)
            rows.append({"couche": layer, "table": table, "colonne": col, "type": _short_type(typ),
                         "description": d, "unite": u, "source": src, "grain": grain,
                         "origine_description": origin})

    if warehouse.exists():
        with duckdb.connect(str(warehouse), read_only=True) as con:
            names = [r[0] for r in con.execute(
                "select table_name from information_schema.tables where table_schema = 'main' order by 1").fetchall()]
            for t in [n for n in names if n.startswith(PREFIXES)]:
                cols = con.execute(
                    "select column_name, data_type from information_schema.columns "
                    "where table_schema = 'main' and table_name = ? order by ordinal_position", [t]).fetchall()
                try:
                    n = con.execute(f'select count(*) from "{t}"').fetchone()[0]
                except duckdb.Error:
                    n = None
                add_table("gold (entrepôt)", t, cols, n)
    if silver.exists():
        con = duckdb.connect()
        for f in sorted(silver.glob("*.parquet")):
            src = f.as_posix().replace("'", "''")
            cols = [(c[0], c[1]) for c in con.execute(f"describe select * from read_parquet('{src}')").fetchall()]
            n = con.execute(f"select count(*) from read_parquet('{src}')").fetchone()[0]
            add_table("silver", f.stem, cols, n)
        con.close()
    return pd.DataFrame(rows, columns=FIELDS), pd.DataFrame(tables)


def _md_cell(v) -> str:
    return "" if v is None or (isinstance(v, float) and pd.isna(v)) else str(v).replace("|", "\\|").replace("\n", " ")


def to_markdown(cols: pd.DataFrame, tables: pd.DataFrame) -> str:
    out = [
        "# Dictionnaire des données",
        "",
        "Généré par `python -m pipeline.dictionnaire` à partir de l'entrepôt DuckDB et des fichiers silver : "
        "la liste des colonnes et leurs types sont lus dans les données. Les descriptions viennent de "
        "`dbt/models/schema.yml` quand elles y figurent, sinon du dictionnaire tenu dans le script.",
        "",
        "Convention : `annee` = année de début de l'année scolaire (2024 = 2024/25). "
        "Clé province : `province_pcode_old` (45 anciennes provinces, P-codes HDX COD-AB).",
        "",
        "## Tables",
        "",
        "| Couche | Table | Lignes | Colonnes | Grain |",
        "|---|---|---:|---:|---|",
    ]
    for t in tables.itertuples():
        out.append(f"| {t.couche} | `{t.table}` | {_md_cell(t.lignes)} | {t.colonnes} | {_md_cell(t.grain)} |")
    for t in tables.itertuples():
        out += ["", f"## `{t.table}` ({t.couche})", "", _md_cell(t.description), "",
                f"- Grain : {_md_cell(t.grain)}", f"- Source : {_md_cell(t.source)}",
                f"- Lignes : {_md_cell(t.lignes)}", "",
                "| Colonne | Type | Unité | Description |", "|---|---|---|---|"]
        sub = cols[(cols.table == t.table) & (cols.couche == t.couche)]
        if t.table.endswith("alphaearth_commune"):
            # 64 embedding columns: one line instead of 64
            emb = sub[sub.colonne.str.fullmatch(r"A\d\d")]
            sub = sub[~sub.index.isin(emb.index)]
            for c in sub.itertuples():
                out.append(f"| `{c.colonne}` | {c.type} | {_md_cell(c.unite)} | {_md_cell(c.description)} |")
            if len(emb):
                out.append(f"| `A00` à `A{len(emb) - 1:02d}` | DOUBLE | sans unité | Les {len(emb)} dimensions de l'embedding AlphaEarth, moyennes sur la commune |")
        else:
            for c in sub.itertuples():
                out.append(f"| `{c.colonne}` | {c.type} | {_md_cell(c.unite)} | {_md_cell(c.description)} |")
    return "\n".join(out) + "\n"


def write(out_csv: Path = OUT_CSV, out_md: Path = OUT_MD, warehouse: Path = WAREHOUSE,
          silver: Path = SILVER) -> tuple[pd.DataFrame, pd.DataFrame]:
    cols, tables = collect(warehouse, silver)
    out_csv.parent.mkdir(parents=True, exist_ok=True)
    out_md.parent.mkdir(parents=True, exist_ok=True)
    cols.to_csv(out_csv, sep=";", index=False, encoding="utf-8")
    out_md.write_text(to_markdown(cols, tables), encoding="utf-8")
    return cols, tables


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--csv", type=Path, default=OUT_CSV)
    ap.add_argument("--md", type=Path, default=OUT_MD)
    a = ap.parse_args()
    cols, tables = write(a.csv, a.md)
    missing = cols[cols.origine_description == "manquante"]
    print(f"{len(tables)} tables, {len(cols)} colonnes -> {a.csv} et {a.md}")
    if len(missing):
        print(f"{len(missing)} colonnes sans description :")
        print(missing[["table", "colonne"]].to_string(index=False))


if __name__ == "__main__":
    main()
