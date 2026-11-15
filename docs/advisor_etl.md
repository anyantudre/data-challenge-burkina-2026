# Avis d'architecte : ETL du Défi 1

Rédigé le samedi 14 novembre 2026 après lecture du dépôt. Les hypothèses non vérifiées sont marquées **[H]**.

## 1. Critique de l'existant

**Ce qui est bon et qu'on garde.** Bronze immuable avec manifeste (URL, licence, SHA-256), silver Parquet, dbt avec tests, table de passage COD-AB et drapeau `is_estimated`, parseur INSD qui écarte au lieu de deviner et écrit un journal, test CI du marqueur caché, contrat d'API écrit. C'est exactement ce que notent « rigueur » et « reproductibilité ».

**Ce qui manque, par ordre de gravité.**
1. **La cible n'est pas dans l'entrepôt.** Ni le tableau I.8 des annuaires DGESS, ni l'Excel principal (source imposée) ne sont ingérés. Tout le reste est secondaire tant que ce n'est pas fait.
2. **`make build` ne reconstruit pas l'entrepôt.** La cible `ingest` n'appelle que `hdx_codab` et `hdx_codps` ; INSD, WorldPop et AlphaEarth sont lancés à la main. Le DAG Airflow a le même trou. Le README annonce 2 sources et le port 3000 (le Makefile dit 3017).
3. **Aucun script d'export des dépôts**, pas de dictionnaire généré, pas de journal de nettoyage unifié (seul `insd_education_parse_log.json` existe). Or les dépôts sont classés automatiquement.
4. **Pas de table de features** : le membre 2 n'a rien pour modéliser.
5. `fct_indicator` est un EAV : le sexe est codé dans l'identifiant (`_filles`), il n'y a ni classe ni sexe en dimension. Le grain de I.8 (province × année × classe × sexe × 3 taux) n'y entre pas proprement, et le scientifique devrait tout pivoter.
6. Tout est projeté dans le découpage 2025, et les taux des anciennes provinces sont recopiés vers les nouvelles. Pour l'affichage c'est correct, pour modéliser c'est fabriquer des lignes.
7. La CI ne fait que `dbt parse` (pas de données) : aucun test de qualité ne tourne réellement.
8. Anonymat : `docs/principes_data_engineering.md` cite un dépôt GitHub personnel, donc `git archive` l'emporterait.

**Trop pour 4 jours.** Le DAG Airflow (le garder comme illustration, zéro minute de plus), les 64 bandes AlphaEarth, la prévision par commune (la cible n'existe qu'en province), Docker, une API hébergée. La répartition au prorata de la surface est fragile : la remplacer par un poids WorldPop 5-14 ans, déjà disponible par commune.

## 2. Conception recommandée

**Couches (EtLT).** `bronze` (fichiers d'origine + manifeste, y compris les fichiers déposés à la main dans `data/raw/challenge`, à faire entrer dans le manifeste) → `silver` (un Parquet par tableau source, découpage d'origine, format long, chaque ligne porte `source_id` et `page` ou `feuille!cellule`) → `gold` dbt (étoile) → `serving` (JSON de la carte, table de features, zips de dépôt).

**Grain canonique : ancienne province (45) × année scolaire (année de début) × classe × sexe.** C'est le grain natif de la cible, on ne modélise jamais plus fin.

| Table | Grain | Contenu |
|---|---|---|
| `dim_province` | ancienne province (clé stable `province_pcode_old`) | nom normalisé, `region13_pcode`, `region17_pcode`, `est_scindee`, date de validité de la réforme (2025-08-01) |
| `bridge_province_2025` | ancienne × nouvelle province (47 lignes) | `poids` (WorldPop 5-14), 1,0 sauf Soum et Tapoa |
| `dim_annee_scolaire` | année | `annee`, libellé `2017/18`, `session_cep = annee + 1` |
| `dim_classe`, `dim_sexe`, `dim_indicateur`, `dim_source` | - | CP1..CM2 ordonnées ; G/F/T ; définition, unité, formule ; manifeste |
| `fct_flux_scolaire` | province × année × classe × sexe | `taux_promotion`, `taux_redoublement`, `taux_abandon_publie`, `taux_abandon_brut`, `est_ecrete` |
| `fct_effectifs` | province × année × sexe (× classe si l'annuaire le donne **[H]**) | élèves, enseignants, salles, écoles |
| `fct_region_dgess` | région 13 × année × sexe × indicateur | Excel principal + tableaux de bord (dont causes d'abandon) |
| `fct_contexte` | province × année × indicateur | écoles fermées (ESU, INSD), PDI, population 5-14, pauvreté |
| `mart_abandon_province` | province × année × sexe | taux d'abandon du cycle (cible) et survie reconstituée |
| `feat_province_annee` | province × année × sexe | table du scientifique |
| `fct_indicator` | inchangé, devient une **vue** sur les faits typés + prévisions | ce que lit l'API |

**Réforme 13 → 17.** La province est la clé stable ; la région n'est qu'un attribut à deux versions. Toute série régionale à 17 se **recalcule depuis les provinces** (comptes sommés, taux pondérés par les effectifs), jamais par ventilation d'un taux régional. Les séries de l'Excel (13 régions) restent en 13 et servent de contrôle. Les 4 provinces issues de Soum et Tapoa héritent du taux de la province mère avec `is_estimated = true` ; les comptes sont répartis par le pont. **[H]** chaque nouvelle région est une réunion de provinces entières ; à tester sur COD-AB.

**Cible.**
- Garder trois colonnes : `taux_abandon_publie`, `taux_abandon_brut = 100 - promotion - redoublement` (signé) et `est_ecrete` (publié = 0 et brut < 0). Vérifier ce soir sur 20 cellules que l'écrêtage est bien l'explication **[H]**. Un brut négatif n'est pas une erreur : c'est une entrée nette d'élèves (transferts, déplacés), à garder comme signal.
- Cible principale `y` : taux d'abandon du cycle = moyenne des taux bruts par classe pondérée par les effectifs de la classe l'année t, calculée sur CP1 à CM1, puis écrêtée à 0 **au niveau agrégé**. CM2 à part : sa sortie se confond avec le passage au post-primaire **[H]**. Sans effectifs par classe et province, moyenne simple et on le dit.
- Indicateur secondaire pour l'analyste : survie CP1 → CM2 par cohorte reconstituée (méthode UNESCO). Plus parlant sur une carte, mais trop sensible aux zéros pour servir de cible.
- Vérifier à quelle transition se rapporte le taux de l'annuaire N (N-1 → N ou N → N+1) **[H]** et stocker `annee_flux` explicitement : toute la question de fuite en dépend.

**Table de features.** Clé `(province_pcode_old, annee, sexe)`. `y_abandon` = flux de t vers t+1. Features connues à la rentrée t : abandon et redoublement décalés (t-1, t-2), élèves par maître et par salle en t, écoles fermées et PDI à date fixe (dernier relevé ≤ 31 octobre de t, la même règle chaque année), population 5-14, pauvreté, région. Colonnes `split` (`train`, `test`, `predict`) et `label_disponible` ; les lignes 2025 sont présentes avec `y` nul pour la prévision. Environ 45 × 7 × 3 ≈ 950 lignes : prévenir le membre 2 que c'est un problème à petit n, où la référence « persistance » sera dure à battre.

**Service.** L'API FastAPI reste pour le local. Pour l'adresse publique, exporter les réponses en JSON statiques (`make export-web`) et héberger le front en statique sous un nom neutre. La carte sert : taux observé, prévision avec intervalle, rang, drapeaux « estimé » et « écrêté », bascule 13/17 régions.

**Dépôts.** `python -m pipeline.export_depots --equipe EXX --version N` produit `depots/` : 5 zips, chacun avec son `LISEZ-MOI`, des fichiers internes au nommage imposé, et rien d'écrit à la main.

| Zip | Contenu généré |
|---|---|
| `01_collecte` | manifeste consolidé des sources (CSV), fiches sources, plan du parcours des données |
| `02_nettoyage` | tables silver en CSV, `journal_nettoyage.csv`, rapport de qualité |
| `03_transformation` | marts, schéma en étoile (diagramme), dictionnaire tiré de `schema.yml` et `dim_indicateur` |
| `04_analyse` | indicateurs, table de features, graphiques, code du modèle, métriques de backtest |
| `05_interpretation` | prévisions 2025/26 avec intervalles, classement des provinces, fiches |

Plus le PDF de 15 pages, le code (`git archive`) et la déclaration d'IA : 8 fichiers sur 20.

## 3. Qualité des données

**Expectations (tests dbt ou assertions Python, bloquantes sauf mention).**
- Complétude : 45 provinces × 6 classes × 3 sexes par année ; aucune année manquante entre 2017 et 2024.
- Domaine : taux dans [0, 100] ; promotion > 100 signalée, non supprimée.
- Cohérence interne : promotion + redoublement + abandon publié = 100 à ±0,2 quand l'abandon n'est pas écrêté ; G + F = T sur les effectifs ; T compris entre G et F sur les taux.
- Unicité de la clé de grain ; intégrité vers toutes les dimensions ; une seule région par province et par découpage.
- Saut d'une année sur l'autre supérieur à 15 points : avertissement et revue à la main.
- Aucune ligne ni en-tête contenant le texte des notes cachées ; le test parcourt aussi le contenu des zips.

**Contrôles croisés.**
- Effectifs par province sommés en 13 régions = Feuil1 de l'Excel (écart < 0,5 %).
- Taux d'abandon provinciaux pondérés = taux régionaux des tableaux de bord (±0,5 point).
- PDF contre CSV jumeau du Data Pack, cellule par cellule : accord ≥ 99 %, chaque écart journalisé et tranché en relisant le PDF.
- Écoles fermées ESU contre INSD sur 2021-2024 (ordre de grandeur).

**Journal de nettoyage** (`journal_nettoyage.csv`, une ligne par règle et par emplacement, alimenté par tous les parseurs) : `run_id, source_id, fichier, emplacement, etape, regle_id, action (retire | corrige | ecarte | signale | estime), valeur_avant, valeur_apres, n_lignes, motif`. Un résumé par règle ouvre le `LISEZ-MOI` de `02_nettoyage`.

## 4. Orchestration et reproductibilité

- **Makefile, pas Airflow.** `make all` = `ingest` (toutes les sources) → `transform` → `features` → `export-web` → `depots`. Le DAG appelle les mêmes cibles ou disparaît ; le présenter comme la cible de production pour le rafraîchissement annuel.
- **Deux entrées pour le jury** : `make all` depuis le bronze, et `make demo` qui repart des silver livrés dans `02_nettoyage` (2 minutes, sans PDF ni compte Earth Engine). `PY` est fixé sur `.venv/Scripts` : détecter l'OS, le jury sera sous Linux ou macOS.
- **Idempotence** : réécriture complète de chaque table, saut si le SHA-256 est inchangé, test « deux exécutions donnent les mêmes comptes de lignes ».
- **CI** : jeu de fixtures synthétiques minuscule pour que `dbt build` tourne vraiment, plus le test du marqueur et un test d'anonymat.
- **Dépôt à l'aveugle** : `git archive` avec `.gitattributes export-ignore` sur `docs/principes_data_engineering.md`, `docs/organisation_equipe.md` et `.github/` ; test qui cherche noms, pseudos et chemins `Users\` dans tous les zips.

## 5. Risques et chemin critique

| Risque | Parade |
|---|---|
| Le parseur PDF de I.8 prend plus d'un jour | v0 ce soir depuis le CSV jumeau (notes retirées), même schéma ; le PDF le remplace ensuite |
| Mise en page 2017/18 différente | parseur écrit pour 2018/19 à 2024/25 ; 2017/18 pris du CSV et relu à la main (1 h), ou écarté |
| Chiffres OCR des rapports ESU | ne garder que les totaux province qui se recoupent avec le total régional, sinon écarter et journaliser |
| Le sens de l'écrêtage ou de l'année de flux est mal compris | vérification manuelle ce soir, avant que le membre 2 ne modélise |
| Débordement de périmètre | ordre de coupe : AlphaEarth, prévision par commune, pauvreté et EDS, OSM, Docker, audio réduit à 3 fiches |

| Jour | Membre 1 | Livré au membre 2 |
|---|---|---|
| Sam. 14 soir | I.8 depuis le CSV jumeau, `dim_province`, schéma figé ; corriger `make ingest` | **`feat_province_annee` v0** : cible + décalages + features INSD déjà en base |
| Dim. 15 | parseur PDF de I.8, comparaison PDF/CSV, Excel principal, `fct_flux_scolaire`, contrôles croisés ; question du code d'équipe à 17 h | v1 le soir, cible validée |
| Lun. 16 | effectifs, enseignants et salles des annuaires ; ESU et PDI ; `export_depots` ; premier dépôt le soir | v2 à midi avec le contexte |
| Mar. 17 | prévisions sur la carte, export statique, adresse neutre, `make all` sur clone propre | **gel des features à midi** |
| Mer. 18 | sections 2, 3 et 7 du rapport, contrôle d'anonymat, dépôt final avant 20 h | - |

## 6. Décisions à prendre

1. **Géographie de modélisation.** 45 anciennes provinces ou 47 nouvelles. → **45** : grain natif de la cible, aucune ligne inventée ; les 47 ne servent qu'à l'affichage, avec drapeau.
2. **Définition de la cible.** Taux publié, taux brut signé, ou survie de cohorte. → **Taux du cycle CP1-CM1 pondéré, sur le brut, écrêté après agrégation** ; survie en indicateur de carte.
3. **v0 ce soir.** CSV jumeau ou attendre le parseur PDF. → **CSV ce soir** : le membre 2 gagne une journée et le schéma ne changera pas.
4. **Modèle de données.** Garder l'EAV seul ou ajouter des faits typés. → **Faits typés, `fct_indicator` en vue** : l'API ne change pas et le schéma devient défendable devant le jury.
5. **Service public.** FastAPI hébergée ou export statique. → **Statique** : pas de serveur à tenir en vie pendant l'évaluation, adresse neutre facile.
6. **Orchestration.** Makefile ou Airflow. → **Makefile** ; le DAG reste comme illustration alignée, sans y passer de temps.
7. **Périmètre.** AlphaEarth, communes, audio en mooré. → **Geler AlphaEarth et les communes ; audio limité à 3 à 5 fiches mardi**, puisqu'il est promis dans la note d'intention.
8. **Forme des dépôts.** 5 zips par étape ou un fichier par rôle et par étape (20, donc hors limite). → **5 zips, rôle dans le nom des fichiers internes** ; faire confirmer dimanche avec le code d'équipe.
