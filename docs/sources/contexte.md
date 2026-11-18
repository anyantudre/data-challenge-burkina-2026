# Sources de contexte : écoles fermées (ESU), PDI, pauvreté, EDS 2021

Modules : `pipeline/ingest/esu.py`, `pipeline/ingest/pdi.py`, `pipeline/ingest/contexte_regional.py`.
Sorties : `data/silver/esu_fermetures.parquet`, `data/silver/pdi_commune.parquet`, `data/silver/contexte_province.parquet`.
Tests : `tests/test_contexte.py` (ignorés si les tables ne sont pas construites).

Tous les fichiers lus sont copiés dans `data/bronze/<esu|pdi|contexte>/` par `register_local`, avec l'URL d'origine prise dans `00_Documentation_et_Referentiels/manifeste_telechargements.csv` et la licence « Usage réservé au concours ». Les CSV du Data Pack contiennent des notes cachées : elles sont retirées par `strip_note` et chaque retrait est inscrit dans `data/silver/journal_nettoyage.csv` (sources `esu`, `pdi`, `contexte_regional`).

## 1. Rapports mensuels ESU (ST-ESU puis DGESS, MEBAPLN)

Dossier `01_Education_MENAPLN_DGESS/ESU_Rapports_mensuels`, 24 rapports de novembre 2021 à février 2026 (ReliefWeb). Le 25e fichier, `Tableau_de_bord_général_sur_lenregistrement_des_PDI_au_31_janvier_2022.pdf`, porte sur les PDI : il est exclu.

### Méthode

| Rapports | Lecture | `methode` |
|---|---|---|
| nov. 2021 à mai 2022 (6), janv. et févr. 2026 (2) | couche texte du PDF (PyMuPDF), lignes reconstituées par hauteur | `texte` |
| déc. 2022 à mai 2025 (16) | PDF scannés sans couche texte : CSV jumeau OCR du Data Pack | `OCR` |

Ce qui est extrait :
- **Tableaux par province** (Tableau 1 « établissements fermés », Tableau 2 ou 3 « établissements rouverts ») : par ordre d'enseignement (préscolaire, primaire, post-primaire et secondaire), lignes province, lignes « Total » de région, lignes « TOTAL <ordre> » et « TOTAL GENERAL ». Chaque ligne doit donner 7 nombres : structures, élèves F / G / T, enseignants F / H / T. Quand une cellule contient plusieurs nombres (« 3 988 4 011 7 999 »), toutes les lectures permises par le séparateur de milliers sont essayées ; la ligne n'est gardée que si **une seule** lecture vérifie F + G = T et F + H = T. Aucun chiffre n'est corrigé : une cellule non numérique (« 17, », « O0 », « #4 ») fait rejeter la ligne.
- **Texte** : stock national d'établissements fermés (« le nombre d'établissements fermés passe de X à Y », « X structures éducatives sont fermées »), élèves et enseignants affectés, stock national rouvert ; et pour 2021-2023, le paragraphe « situation par région » (établissements, élèves, filles, enseignants, femmes, tous ordres confondus).
- **2026** (17 nouvelles régions, réouvertures seulement) : Tableau 2 « ensemble des structures rouvertes » par région 2025 (`level = region17`, code dans `pcode_2025`).

Indicateurs : `ecoles_fermees`, `eleves_affectes`, `eleves_affectes_filles`, `enseignants_affectes`, `enseignants_affectes_femmes`, et les mêmes pour les écoles rouvertes (`ecoles_rouvertes`, `eleves_ecoles_rouvertes`, ...). Le suffixe `_mois` marque les tableaux qui ne donnent que les fermetures ou réouvertures **du mois** (à partir d'octobre 2023, colonne `regime = mois`) ; avant, les tableaux sont des stocks cumulés (`regime = stock`).

### Contrôles (`controle_ok`)

- somme des provinces = ligne « Total » de la région ;
- somme des régions = « TOTAL <ordre> » national ;
- régions du texte = national du texte (quand la liste des régions est complète) ;
- national du texte = « TOTAL GENERAL » du tableau ;
- filles ≤ élèves et femmes ≤ enseignants dans le texte.

`True` : tous les contrôles possibles passent. `False` : au moins un échoue (pour l'OCR, c'est souvent une province illisible qui manque dans la somme, pas forcément une valeur fausse). Vide : rien à comparer.

### Couverture (exécution du 14 novembre 2026, 5 519 lignes)

| Date | Méthode | Lignes | Provinces avec écoles fermées | contrôle vrai / faux / vide |
|---|---|---:|---:|---|
| 2021-11-30 | texte | 655 | 22 | 641 / 0 / 14 |
| 2021-12-31 | texte | 598 | 24 | 572 / 13 / 13 |
| 2022-01-31 | texte | 627 | 24 | 613 / 0 / 14 |
| 2022-03-31 | texte | 725 | 25 | 679 / 0 / 46 |
| 2022-04-30 | texte | 667 | 25 | 661 / 0 / 6 |
| 2022-05-31 | texte | 687 | 26 | 681 / 0 / 6 |
| 2022-12-31 | OCR | 79 | 2 | 0 / 60 / 19 |
| 2023-01-31 | OCR | 104 | 4 | 4 / 60 / 40 |
| 2023-02-28 | OCR | 302 | 13 | 18 / 107 / 128 |
| 2023-03-31 | OCR | 92 | 4 | 2 / 30 / 60 |
| 2023-04-30 | OCR | 227 | 5 | 43 / 137 / 47 |
| 2023-05-31 | OCR | 0 | 0 | - |
| 2023-10-31 | OCR | 344 | 9 (du mois) | 189 / 125 / 30 |
| 2023-11-30 | OCR | 1 | 0 | 0 / 0 / 1 |
| 2023-12-31 | OCR | 55 | 0 | 7 / 23 / 25 |
| 2024-01-31 | OCR | 5 | 0 | 0 / 0 / 5 |
| 2024-02-29 | OCR | 25 | 0 | 0 / 0 / 25 |
| 2024-03-31 | OCR | 20 | 0 | 0 / 0 / 20 |
| 2024-04-30 | OCR | 170 | 0 | 24 / 131 / 15 |
| 2024-05-31 | OCR | 30 | 0 | 0 / 30 / 0 |
| 2024-11-30 | OCR | 25 | 0 | 1 / 14 / 10 |
| 2025-05-31 | OCR | 0 | 0 | - |
| 2026-01-31 | texte | 65 | 0 (région 2025) | 65 / 0 / 0 |
| 2026-02-28 | texte | 65 | 0 (région 2025) | 65 / 0 / 0 |

Stock national d'établissements fermés lu dans le texte : 2 923 (nov. 2021), 3 280, 3 405, 3 664, 4 148, 4 258 (mai 2022), 6 253 (déc. 2022), 6 383, 6 134, 6 334, 6 136 (avr. 2023), 5 330 (déc. 2023), 5 365, 5 336, 5 319 (mars 2024). Les six rapports texte sont complets et cohérents : toutes leurs lignes de tableau passent les contrôles.

### Limites

- Les tableaux OCR sont très dégradés (lignes coupées, chiffres collés, « O0 » pour 00) : on garde peu de lignes province pour 2022-2024. Utiliser le stock national du texte et les lignes `controle_ok = True`.
- Mai 2023 et mai 2025 : aucune valeur sûre (texte OCR désordonné).
- À partir d'octobre 2023, les tableaux ne donnent que les fermetures **du mois** ; le stock n'existe qu'au niveau national, dans le texte. Depuis mars 2024 (DGESS), les rapports ne publient plus les fermetures, seulement les réouvertures et délocalisations.
- Valeurs non retenues par les contrôles de cohérence, gardées telles quelles et signalées : Cascades, décembre 2021 (« 2 775 élèves dont 5 589 filles ») ; somme des régions du texte ≠ national en décembre 2021 (élèves) et mars 2022 (écart de 2 établissements).
- Le stock rouvert de janvier 2024 lu dans ce rapport (1 288) diffère de celui que cite le rapport de février 2024 pour fin janvier (1 195).
- Les colonnes élèves sont supposées dans l'ordre Filles, Garçons, Total (vrai pour tous les en-têtes lus) ; en 2026 l'ordre est Garçons, Filles : ces tableaux ont leur propre lecteur.

## 2. Personnes déplacées internes (CONASUR, via OCHA HDX)

Dossier `03_Conditions_de_Vie_et_Emploi/PDI_CONASUR`, 20 fichiers Excel d'origine.

### Méthode

- Trois mises en page : feuilles « Tableau » au format HDX (une ligne par commune ou site et par date, colonne `date donnnée`), feuilles de situation CONASUR (bloc titre avec la date, puis Régions / Provinces / Communes / … / Total), et le fichier d'incidents GCORR de mai 2025, **exclu** car il décrit des déplacements (flux), pas le nombre de PDI présents.
- Rattachement des communes : par nom (ancienne province + commune) sur `crosswalk_commune.parquet`, puis sur les anciens noms de la feuille `PCODES` du fichier de mars 2022, puis par orthographe proche dans la même province (ratio ≥ 0,8, sans ex aequo, journalisé), enfin par le P-code du fichier. Les P-codes des feuilles HDX sont parfois décalés (Baraboule codé BF460301) : le nom l'emporte, et chaque désaccord est journalisé (238 cas). Alias explicites : Coalla → Koala, Gourcy → Goursi, Gounghin → Gounguen, Fada → Fada-Ngourma, arrondissements 1 à 7 de Bobo-Dioulasso → Bobo-Dioulasso. Seule « Sissili / Sibi » (7 lignes) reste non rattachée.
- Les sites et villages d'une même commune et d'une même date sont additionnés.
- `pdi_total` = « Total Individus » ou « Nombre total de PDI ». `pdi_enfants` = colonne CONASUR « Total Enfants » (moins de 5 ans + plus de 5 ans) ; **l'âge maximal n'est pas précisé dans les fichiers**. Quand la copie retenue n'a pas d'enfants, on les prend dans un autre fichier de la même date seulement si le total de la commune y est identique (`source_enfants`).
- Dédoublonnage : une date n'est prise que dans un seul fichier, le plus récent qui la contient. Ici `idps4.xlsx` (historique jusqu'au 31 mars 2023) fournit les 46 dates.

### Contrôle croisé

Pour chaque date présente dans plusieurs fichiers, le total national de chaque copie écartée a été comparé à la copie retenue : 235 comparaisons sur 238 sont identiques. Les écarts : 31 mars 2022 (+0,05 % dans deux fichiers) et 30 avril 2022 dans le fichier non nettoyé (1 902 150 contre 1 520 012 après nettoyage CONASUR). `idps4.xlsx` garde les deux chiffres sous deux dates : **28 avril 2022 = avant nettoyage**, 30 avril 2022 = après nettoyage.

### Couverture

9 987 lignes, 46 dates du 27 janvier 2019 au 31 mars 2023, 328 communes au moins une fois. 301 communes au 31 mars 2023, pour 2 062 534 PDI. Enfants disponibles pour 7 dates de 2020-2021 et pour toutes les dates à partir de septembre 2021, sauf exceptions par commune.

### Limites

Aucune situation par commune après mars 2023 dans le Data Pack (le gouvernement a cessé la publication). Les 51 lignes à 0 sont des communes listées avant leur premier PDI enregistré.

## 3. Pauvreté par province : profils régionaux de pauvreté (INSD)

- Fichiers : `03_Conditions_de_Vie_et_Emploi/Profils_pauvrete_regionaux/PROFIL_DE_PAUVRETE_*_VF.pdf` (10 régions), site insd.bf (février 2024).
- Tableau lu : annexe « Tableau 2 : Pauvreté selon les provinces » (incidence P0, contribution C0, profondeur P1, sévérité P2 pour le Nord et les Hauts-Bassins). Pages PDF : Centre-Nord 55, Centre-Ouest 51, Centre-Sud 51, Est 49, Hauts-Bassins 53, Nord 53, Plateau-Central 51, Sahel 49, Sud-Ouest 55. Le Centre n'a qu'une province (Kadiogo) : l'incidence vient du Tableau 1, ligne Ensemble (p. 53), confirmée par le texte (6,4 %).
- Année de référence : 2019. La consommation de l'EHCVM 2018 est estimée sur la base du RGPH 2019 (estimation sur petits domaines, cartographie de la pauvreté de 2022).
- Contrôle : pour chaque région, les parts de population déduites (C0 × P0 région / P0 province) totalisent entre 99,8 et 100,1 %, et l'incidence régionale est comprise entre le minimum et le maximum des provinces.
- Couverture : 34 provinces sur 45, 10 régions sur 13. Il n'y a pas de profil pour la Boucle du Mouhoun, les Cascades et le Centre-Est.
- Limites : une seule date ; profondeur du Centre non retenue (annexe illisible : 12 contre 1,2 dans le texte) ; taux urbain et rural par région non retenus (libellés inversés dans l'annexe du Nord). Le rapport général EHCVM 2021 ne donne pas l'incidence par région ni par province : il n'est pas utilisé.

## 4. Mariage précoce et fréquentation scolaire par région : EDS 2021 (FR378)

- Fichier : `03_Conditions_de_Vie_et_Emploi/EDS_2021_Rapport_final_DHS_FR378.pdf` (INSD et ICF, DHS Program).
- Tableaux lus (page PDF / page imprimée) :
  - Tableau 2.12, p. 87 / 41 : taux net de fréquentation scolaire, primaire et secondaire, garçons, filles et ensemble ;
  - Tableau 4.5, p. 153 / 107 : âge médian à la première union des femmes de 20-49 et 25-49 ans ;
  - Tableau 5.12, p. 178 / 132 : femmes de 15-19 ans ayant déjà eu une naissance vivante, ou ayant déjà été enceintes ;
  - Tableau 4.4, p. 152 / 106 : femmes de 20-24 ans en union avant 15 ans (7,8 %) et avant 18 ans (38,2 %), au niveau national seulement.
- Le rapport ne publie pas la part des femmes de 20-24 ans mariées avant 18 ans par région. On la remplace par l'âge médian à la première union et par la grossesse précoce.
- Couverture : 13 anciennes régions et le national, année 2021. Le Sahel et l'Est n'ont été couverts qu'en partie (sécurité) : valeurs à lire avec prudence (colonne `note`).
- Contrôle : valeurs entre 0 et 100 (âges entre 10 et 35), valeur nationale présente et comprise entre le minimum et le maximum des régions.
