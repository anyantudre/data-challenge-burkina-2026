# 2. Les données

## 2.1 Sources utilisées

Nous partons des fichiers remis par les organisateurs (fichier principal et Data Pack). Une source extérieure n'est ajoutée que si elle est publique, sous licence ouverte et utile à une question précise. Chaque fichier lu est copié tel quel dans la couche bronze, avec son adresse d'origine, sa licence et son empreinte SHA-256.

| Source | Producteur, publication | Années | Maille | Licence indiquée | Usage dans la solution |
|---|---|---|---|---|---|
| Fichier principal du challenge (Excel) | DGESS (MEBAPLN), *Données statistiques préscolaire et primaire 2016-2025*, remis le 9 nov. 2026 | 2015/16 à 2024/25 | 13 anciennes régions, national | non précisée ; usage réservé au concours | contrôle des totaux régionaux, indicateurs régionaux de l'atlas |
| Annuaires statistiques du primaire (PDF, Data Pack) | DGESS (MEBAPLN), CNS 521 à 526, 529 et 530 | annuaires 2017/18 à 2024/25, soit les abandons de 2016/17 à 2023/24 | 45 provinces × classe × sexe | usage réservé au concours | **cible du modèle** (taux d'abandon), effectifs, enseignants, salles, écoles |
| Annuaires statistiques régionaux 2024 (PDF) | INSD, directions régionales, mai 2026 | 2013/14 à 2023/24 | commune, province | non précisée par le producteur | indicateurs par commune et par province de l'atlas (effectifs, TBS, achèvement, CEP) |
| Limites administratives COD-AB v03 | OCHA, via HDX, valide depuis le 1er août 2025 | 2025 | 17 régions, 47 provinces, 351 communes | CC BY-IGO | carte, passage entre ancien et nouveau découpage |
| Population COD-PS | OCHA, via HDX | 2023, 2024 | 45 anciennes provinces × sexe × âge | CC BY-IGO | population de 5 à 14 ans par province |
| Structures par âge et sexe R2025A, 100 m | WorldPop, Université de Southampton | 2020 à 2026 | commune | CC BY 4.0 | population de 5 à 14 ans par commune, poids de répartition vers 2025 |
| Plongements satellitaires annuels (AlphaEarth) | Google et Google DeepMind, catalogue Earth Engine | 2017 à 2025 | commune | CC BY 4.0 | 8 variables du modèle (composantes principales) |
| Personnes déplacées internes (Data Pack) | CONASUR, via HDX | 46 situations, janv. 2019 à mars 2023 | commune, servie par province | usage réservé au concours | variable de contexte |
| Profils régionaux de pauvreté (Data Pack) | INSD | 2019 | 34 provinces | usage réservé au concours | variable de contexte |

Deux sources sont lues et nettoyées sans entrer dans l'entrepôt : les rapports mensuels de l'éducation en situation d'urgence (ST-ESU, nov. 2021 à févr. 2026) et l'EDS 2021. Les écoles fermées viennent des annuaires de l'INSD, qui citent ces rapports. ACLED a été écarté pour sa licence, qui restreint l'usage en apprentissage automatique et interdit la redistribution.

La fiche de chaque source (`docs/sources/`) donne l'adresse exacte, le mode d'extraction et les contrôles.

## 2.2 Limites

- **Huit années observées.** Les taux d'abandon par province couvrent 2016/17 à 2023/24. L'abandon d'une année n'est publié que dans l'annuaire de l'année suivante : aucune valeur n'existe encore pour 2024/25, l'année que nous prévoyons.
- **Deux découpages.** Toutes les séries publiées sont dans l'ancien découpage (45 provinces, 13 régions). La carte suit celui de 2025 (47 provinces, 17 régions). Les Soum et Tapoa ont été scindés en deux : leurs quatre nouvelles provinces n'ont pas de série propre et reprennent la valeur de la province d'origine, avec la mention « estimée ».
- **Le taux publié suit la convention du producteur.** Quand le calcul par flux donne un taux négatif, la DGESS publie 0. C'est le cas de 764 valeurs sur 5 400 (classes CP1 à CM1, 14 %). Les fermetures d'écoles pour insécurité sont comptées comme abandons. Nous gardons ces conventions et calculons à côté un taux recalculé, signé, pour contrôle.
- **Valeurs non retenues par les contrôles de cohérence.** Dans les annuaires de l'INSD, environ 3 100 valeurs figurent deux fois avec des chiffres différents, souvent à cause d'une année d'en-tête répétée. Nous les laissons de côté plutôt que de choisir. Sur 8 901 comparaisons entre la somme des communes et le total imprimé de la province, 552 dépassent 2 % d'écart : elles sont listées dans le journal de lecture, sans correction.
- **Contexte incomplet.** Les déplacés s'arrêtent à la situation de mars 2023, la pauvreté n'a qu'une date (2019) et couvre 34 provinces sur 45. Les écoles fermées sont publiées par année civile, sans date de mesure confirmée : elles restent hors des modèles (partie 4.8).
- **Populations estimées.** COD-PS et WorldPop sont des projections et des modèles, pas des recensements. Les deux concordent à 1,5 % près au niveau national pour les 5 à 14 ans, mais ne voient sans doute pas les déplacements récents.

<!-- SOURCES DES CHIFFRES
- Règle de choix des sources, sources lues non utilisées, ACLED écarté : docs/sources_donnees.md, sections 1 et 3.
- Bronze, adresse, licence, SHA-256 : pipeline/common/bronze.py et pipeline/common/clean.py (register_local, champ licence et sha256 du manifest.json) ; docs/strategie_etl.md, section 2.
- Fichier principal, 9 nov. 2026, 2015/16 à 2024/25, 13 régions, licence non précisée : docs/sources/dgess_excel.md ; data/warehouse.duckdb, fct_region_dgess, annee min 2015 max 2024.
- Annuaires CNS 521 à 530, années 2017/18 à 2024/25, licence usage réservé au concours : docs/sources/dgess_annuaires.md (en-tête et tableau CNS). Abandons 2016/17 à 2023/24 : mart_abandon_province, annee min 2016 max 2023, 1 080 lignes = 45 × 8 × 3.
- INSD, mai 2026, 2013/14 à 2023/24, licence non précisée : docs/sources/insd_annuaires.md ; README.md, tableau Sources intégrées.
- COD-AB v03, 1er août 2025, CC BY-IGO, 17 / 47 / 351 : docs/sources/hdx_codab.md ; dim_unit (region 17, province 47, commune 351, region13 13).
- COD-PS 2023 et 2024, CC BY-IGO : docs/sources/hdx_codps.md.
- WorldPop R2025A, 2020 à 2026, CC BY 4.0 : docs/sources/worldpop.md ; poids du pont : bridge_province_2025 (47 lignes, 4 poids différents de 1).
- AlphaEarth, Google et Google DeepMind, CC BY 4.0, 2017 à 2025 : docs/sources/alphaearth.md ; 8 composantes : pipeline/model/contrat.py, FEATURES["satellite"].
- PDI : data/silver/pdi_commune.parquet, date_situation min 2019-01-27, max 2023-03-31, 46 dates distinctes ; licence « Usage réservé au concours » : docs/sources/contexte.md (register_local).
- Pauvreté : fct_contexte, indicator_id = incidence_pauvrete, 34 provinces, annee 2019.
- 764 valeurs publiées à 0 sur 5 400 : fct_flux_scolaire, classe <> 'CM2', taux_abandon = 0 (requête en lecture seule sur data/warehouse.duckdb).
- Taux recalculé signé : docs/strategie_etl.md, décision 1 ; pipeline/ingest/dgess_flux_recalcule.py.
- Environ 3 100 valeurs en double non concordantes, 552 sur 8 901 contrôles à 2 % : docs/sources/insd_annuaires.md, Quality rules ; data/silver/insd_education_parse_log.json, report.sum_checks = 8901, sum_checks_failed = 552.
- Déplacés jusqu'en mars 2023, pauvreté 2019 : docs/strategie_etl.md, section 3 (fct_contexte).
- Écart WorldPop / COD-PS de 1,5 % au plus : docs/sources_donnees.md, source 12 ; docs/sources/worldpop.md (ratios 1.002 et 0.987).
-->
