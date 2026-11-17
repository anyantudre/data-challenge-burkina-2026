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
        "Valeurs des indicateurs par unité administrative 2025 et par année ; lue par l'API et la carte. Les prévisions du modèle y figurent (kind = forecast), par province, région et ancienne région.",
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
    "level": ("Niveau administratif : region, province, commune ou region13 (ancienne région)", ""),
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
        "level": ("Niveau administratif : region, province, commune (découpage 2025) ou region13 (ancienne région)", ""),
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
        "eleves_par_maitre": ("Élèves par enseignant", "élèves/enseignant"),
        "eleves_par_salle": ("Élèves par salle de classe", "élèves/salle"),
        "ecoles_fermees": ("Écoles primaires fermées pour insécurité, année civile t-1", "écoles"),
        "pdi": ("Personnes déplacées internes, dernière situation connue à la rentrée", "personnes"),
        "pauvrete": ("Incidence de la pauvreté (2019, la même toutes les années)", "%"),
        "split": ("Jeu de données : train (annee ≤ 2022), test (2023, soit 2023/24), predict (2024, soit 2024/25)", ""),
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

# --- tables added after v0 (effectifs, recalculated flows, context, satellite PCA, regions) ---
SRC_ESU = "ST-ESU / MEBAPLN, rapports statistiques mensuels de l'éducation en situation d'urgence (nov. 2021 à fév. 2026, Data Pack)"
SRC_PDI = "CONASUR / OCHA HDX, situation des personnes déplacées internes par commune (2019 à 2023, Data Pack)"
TABLES.update({
    "fct_effectifs": ("Élèves et redoublants par classe ; écoles, salles, groupes pédagogiques et enseignants sur les lignes ENSEMBLE × T.",
                      "1 ligne = ancienne province × année scolaire × classe (CP1 à CM2, ENSEMBLE) × sexe", SRC_DGESS_FLUX.split(", tableau")[0]),
    "fct_contexte": ("Contexte connu à la rentrée : écoles primaires fermées, déplacés internes, pauvreté 2019.",
                     "1 ligne = ancienne province × année scolaire × indicateur", f"{SRC_INSD} ; {SRC_PDI} ; INSD, profils régionaux de pauvreté"),
    "bridge_province_2025": ("Pont entre les 45 anciennes provinces et les 47 provinces de 2025, pondéré par la population de 5 à 14 ans.",
                             "1 ligne = ancienne province × province 2025", f"{SRC_CODAB} ; {SRC_WORLDPOP}"),
    "alphaearth_province_pca": ("Embeddings satellite résumés par ancienne province : 8 composantes d'une ACP apprise sur les années d'entraînement seulement.",
                                "1 ligne = ancienne province × année civile de l'image", SRC_ALPHA),
    "dgess_flux_recalcule": ("Taux de promotion, redoublement et abandon reconstitués à partir des effectifs et redoublants (méthode UNESCO), non écrêtés.",
                             "1 ligne = ancienne province × transition (annee_depart → annee) × classe × sexe", SRC_DGESS_FLUX.split(", tableau")[0]),
    "esu_fermetures": ("Écoles fermées et rouvertes, élèves et enseignants affectés, lus dans les rapports mensuels ESU (texte ou OCR contrôlé).",
                       "1 ligne = rapport × niveau × unité × ordre d'enseignement × indicateur", SRC_ESU),
    "pdi_commune": ("Personnes déplacées internes et enfants déplacés par commune d'accueil et date de situation.",
                    "1 ligne = commune 2025 × date de situation", SRC_PDI),
})
TABLES["forecast_province"] = ("Copie en silver de la prévision du modèle (data/gold/forecast_province.parquet), lue par dbt pour fct_indicator.",
                               "1 ligne = ancienne province × année prévue × sexe × indicateur",
                               "Modèle de prévision du projet (pipeline/model/entrainement.py)")
COLUMNS["forecast_province"] = {
    "value": ("Taux d'abandon prévu", "%"),
    "lo": ("Borne basse de l'intervalle de prévision à 80 %", "%"),
    "hi": ("Borne haute de l'intervalle de prévision à 80 %", "%"),
    "model": ("Nom du modèle retenu", ""),
}
TABLES["dim_unit"] = ("Unités administratives : découpage 2025 (17 régions, 47 provinces, 351 communes) et 13 anciennes régions (niveau region13, codes préfixés R13_).",
                      "1 ligne = 1 unité administrative", SRC_CODAB)
TABLES["feat_province_annee"] = ("Table de travail du data scientist : cible de l'année t, historique t-1 et t-2, offre scolaire, population, contexte et satellite.",
                                 "1 ligne = ancienne province × année scolaire (2016 à 2024) × sexe", f"{SRC_DGESS_FLUX} ; {SRC_INSD} ; {SRC_PDI} ; {SRC_WORLDPOP} ; {SRC_ALPHA}")
TABLES["mart_abandon_province"] = ("Abandon et redoublement du cycle CP1-CM1 pendant l'année t, pondérés par les élèves de chaque classe : cible du modèle.",
                                   "1 ligne = ancienne province × année scolaire (pendant laquelle les élèves abandonnent) × sexe", SRC_DGESS_FLUX)

_PCA = {f"ae_pc{k}": (f"Composante {k} de l'ACP des embeddings satellite (image de l'année t-1 pour la table de travail)", "sans unité") for k in range(1, 9)}
COLUMNS.setdefault("feat_province_annee", {}).update({
    "region17_pcodes": ("Région(s) 2025 de la province (plusieurs pour une province scindée)", ""),
    "est_scindee": ("Vrai si la province a été scindée en 2025 (Soum, Tapoa)", "booléen"),
    "annee": ("Année scolaire t (début) pendant laquelle les élèves abandonnent", "année"),
    "y_abandon": ("Cible : abandon publié du cycle CP1-CM1 pendant l'année t (annuaire t+1), pondéré par les élèves", "%"),
    "y_abandon_recalcule": ("Même taux reconstitué depuis les effectifs (signé) ; vide si l'effectif de la province varie de plus d'un facteur 2", "%"),
    "abandon_lag1": ("Abandon du cycle pendant l'année t-1", "%"),
    "abandon_lag2": ("Abandon du cycle pendant l'année t-2", "%"),
    "abandon_recalcule_lag1": ("Abandon reconstitué pendant l'année t-1", "%"),
    "redoublement_lag1": ("Redoublement du cycle pendant l'année t-1", "%"),
    "part_ecretees_lag1": ("Part des classes dont l'abandon publié a été ramené à 0 en t-1", "part (0-1)"),
    "promotion_cm1_lag1": ("Taux de promotion du CM1 en t-1", "%"),
    "ratio_effectif_lag1": ("Effectif de la province en t divisé par celui de t-1 (fermetures ou réouvertures)", "ratio"),
    "eleves": ("Élèves du primaire à la rentrée de t (du sexe de la ligne)", "élèves"),
    "eleves_par_maitre": ("Élèves par enseignant à la rentrée de t", "élèves/enseignant"),
    "eleves_par_salle": ("Élèves par salle de classe à la rentrée de t", "élèves/salle"),
    "ecoles": ("Écoles primaires à la rentrée de t", "écoles"),
    "ecoles_fermees": ("Écoles primaires fermées pour insécurité, année civile t-1 (le chiffre de l'année civile t tombe pendant l'année scolaire t) ; vide = non publié ; écarté des modèles", "écoles"),
    "part_ecoles_fermees": ("Écoles fermées / écoles de la province, les deux en t-1 ; écarté des modèles", "%"),
    "pdi": ("Personnes déplacées internes, dernière situation au plus tard le 31 octobre de t", "personnes"),
    "pdi_enfants": ("Enfants déplacés (définition CONASUR), même date", "enfants"),
    "pdi_pour_1000_enfants_5_14": ("Déplacés pour 1 000 enfants de 5 à 14 ans", "‰"),
    "pauvrete": ("Incidence de la pauvreté 2019 (province, sinon région)", "%"),
    "split": ("Jeu de données : train (années ≤ 2022), test (2023), predict (2024)", ""),
    **_PCA,
})
COLUMNS["alphaearth_province_pca"] = {"annee": ("Année civile de l'image satellite", "année"), **{k: (v[0].split(" (")[0], v[1]) for k, v in _PCA.items()}}
COLUMNS["fct_effectifs"] = COLUMNS.get("dgess_effectifs", {})
COLUMNS["fct_contexte"] = {
    "indicator_id": ("ecoles_fermees_primaire, pdi_total, pdi_enfants ou incidence_pauvrete", ""),
    "value": ("Valeur de l'indicateur", "selon l'indicateur"),
    "n_communes": ("Nombre de communes agrégées", "communes"),
    "depuis_region": ("Vrai si la valeur vient de la région et non de la province ; toujours faux aujourd'hui (pauvreté : valeurs des provinces seulement)", "booléen"),
    "date_situation": ("Date de la situation PDI retenue", "date"),
    "annee_reference": ("Année de la mesure : annee pour les séries annuelles, 2019 pour la pauvreté", "année"),
}
COLUMNS["bridge_province_2025"] = {"poids": ("Part de la population 5-14 ans de l'ancienne province vivant dans la province 2025", "part (0-1)")}
COLUMNS["fct_flux_scolaire"] = {
    **COLUMNS.get("fct_flux_scolaire", {}),
    "annee": ("Année de l'annuaire N (fin de la transition N-1 → N)", "année"),
    "annee_debut": ("Année scolaire de départ de la transition (N-1)", "année"),
    "taux_abandon_recalc": ("Abandon reconstitué depuis les effectifs (signé)", "%"),
    "ratio_effectif": ("Effectif total de la province en N / en N-1", "ratio"),
}
COLUMNS["mart_abandon_province"] = {
    **COLUMNS.get("mart_abandon_province", {}),
    "abandon_cycle": ("Abandon CP1-CM1 pondéré par les élèves de chaque classe", "%"),
    "abandon_cycle_simple": ("Abandon CP1-CM1, moyenne simple des classes", "%"),
    "abandon_cycle_recalcule": ("Abandon reconstitué pondéré (vide si l'effectif varie de plus d'un facteur 2)", "%"),
    "ratio_effectif": ("Variation d'effectif de la province sur la transition", "ratio"),
    "methode": ("pondere_effectifs ou moyenne_simple (effectifs manquants)", ""),
}
COLUMNS["dgess_flux_recalcule"] = {
    "annee": ("Année de fin de la transition (même convention que l'annuaire)", "année"),
    "annee_depart": ("Année de départ de la transition", "année"),
    "taux_promotion_recalc": ("Promotion reconstituée", "%"),
    "taux_redoublement_recalc": ("Redoublement reconstitué", "%"),
    "taux_abandon_recalc": ("Abandon reconstitué, signé", "%"),
    "ratio_effectif": ("Effectif total de la province à l'arrivée / au départ", "ratio"),
}
COLUMNS["esu_fermetures"] = {
    "date_rapport": ("Date de situation du rapport", "date"),
    "annee_scolaire": ("Année scolaire (début) du rapport", "année"),
    "regime": ("stock (situation cumulée) ou mois (variation du mois)", ""),
    "level": ("national, region, province ou region17 (rapports 2026)", ""),
    "pcode_2025": ("P-code 2025 (rapports 2026)", ""),
    "region_pcode_old": ("Ancienne région de la ligne", ""),
    "ordre_enseignement": ("Préscolaire, primaire, post-primaire, secondaire ou total", ""),
    "indicator": ("ecoles_fermees, eleves_affectes, enseignants_affectes, ecoles_rouvertes...", ""),
    "value": ("Valeur imprimée", "selon l'indicateur"),
    "methode": ("texte (PDF lisible) ou OCR (CSV du Data Pack, contrôlé)", ""),
    "origine": ("tableau ou phrase du rapport", ""),
    "controle_ok": ("Vrai si les sommes (provinces, régions, national, F+G=T) concordent ; vide si rien à comparer", "booléen"),
    "nom_lu": ("Libellé tel qu'imprimé", ""),
}
COLUMNS["pdi_commune"] = {
    "commune_pcode": ("P-code de la commune 2025", ""),
    "commune_pcode_old": ("P-code de la commune dans l'ancien découpage", ""),
    "date_situation": ("Date de la situation CONASUR", "date"),
    "pdi_total": ("Personnes déplacées internes accueillies", "personnes"),
    "pdi_enfants": ("Enfants déplacés (colonne CONASUR « Total Enfants »)", "enfants"),
    "source_enfants": ("Fichier d'où vient le nombre d'enfants s'il diffère de la source principale", ""),
    "enfants_definition": ("Définition des enfants selon CONASUR", ""),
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
