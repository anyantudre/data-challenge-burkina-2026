# Analyse du challenge et des données fournies

Document de travail de l'équipe, mis à jour le 14 novembre 2026.

## 1. Ce que le règlement exige

**Calendrier.** Challenge du 13 au 18 novembre (clôture le 18). Sélection de 5 équipes : classement automatique des dépôts, puis revue du jury. Finale (sprint) les 20 et 21 novembre.

**À remettre le 18 novembre.**
1. La solution : outil, analyse, carte ou modèle, utilisable et qui se relance.
2. Une documentation de 15 pages maximum, selon le plan conseillé : défi (1 p.), données (2 p.), préparation (2 à 3 p.), méthode (3 p.), résultats (3 p.), réponse au défi (1 à 2 p.), reproduction (1 p.).
3. Les dépôts de données à chaque étape, au fil du challenge.

**Défi 1.** « Où le risque de décrochage est-il le plus fort, par région, et comment l'anticiper ? » Exemples cités : carte du risque, indice par province, modèle de prévision.

**Dépôts : c'est là que se gagnent des points.**
- Cinq dossiers, un par étape : `01_collecte`, `02_nettoyage`, `03_transformation`, `04_analyse`, `05_interpretation`.
- Nom de fichier : `EQUIPE_ETAPE_DEFI_ROLE_description_vN`, par exemple `E07_02-nettoyage_D1_engineer_effectifs-primaire-propres_v2.csv`.
- Un fichier par étape, ni espace ni accent dans le nom, versions numérotées, et un court `LISEZ-MOI` par dépôt.
- Les dépôts attendus par rôle :

| Rôle | Dépôts attendus |
|---|---|
| Data Engineer | données brutes référencées, données propres, journal de nettoyage |
| Data Architect | schéma des données, dictionnaire des variables, plan du parcours des données |
| Data Analyst | indicateurs, graphiques, tableau de bord ou carte |
| Data Scientist | code du modèle, mesure de sa fiabilité, prévisions |

**Contraintes de l'espace de dépôt (plateforme, vues le 14 novembre).**
- Le dépôt reste ouvert jusqu'au mercredi 18 novembre à 23 h 59, heure de Ouagadougou. On peut envoyer plusieurs versions, et seule la dernière compte.
- **20 fichiers au maximum**, 50 Mo par fichier, 500 Mo au total, répartis en trois catégories :
  - Données : `.csv .tsv .xlsx .xls .json .parquet .zip` ;
  - Code : `.zip .py .r .ipynb .sql .js .ts .java .txt` ;
  - Documentation : `.pdf .md .txt .docx .pptx`.
- **Évaluation à l'aveugle** : ni nom d'équipe ni nom de membre dans les fichiers, les noms de fichiers ou le lien. Conséquences :
  - le code part en archive produite par `git archive` (sans l'historique git, qui contient nos noms) ;
  - le tableau de bord en ligne doit avoir une adresse neutre ;
  - le préfixe `EQUIPE` du nommage reste à éclaircir, car aucun code d'équipe n'est fourni. Question à poser à la séance du dimanche 15 novembre (17 h à 18 h GMT).
- **Déclaration d'usage de l'IA obligatoire** (20 à 2 000 caractères) : les outils utilisés, pour quelles tâches, et comment leurs résultats ont été vérifiés. Elle doit être exacte.
- Le lien vers le tableau de bord est facultatif mais utile : il faut une adresse `https://` publique.
- Avec 20 fichiers au plus, on dépose une archive `.zip` par étape (`01_collecte` à `05_interpretation`), chacune avec son `LISEZ-MOI`, plutôt que des dizaines de fichiers séparés.

**Critères du jury.** Caractère innovant ; pertinence et rigueur de l'analyse ; qualité de la visualisation et expérience utilisateur ; impact possible ; faisabilité technique et opérationnelle ; reproductibilité et qualité de la documentation.

**Règles sur les données.** Citer la source de chaque donnée (producteur, publication, année). Les données ne servent qu'au concours.

## 2. Les données fournies (DGESS, préscolaire et primaire)

Fichier : `DONNEES_STATISTQUES_ PRESCOLAIRE ET PRIMAIRE_2016_2025_DCB.xlsx`, 14 feuilles, années scolaires 2015/16 à 2024/25.

| Feuille | Contenu | Niveau géographique |
|---|---|---|
| PRESCOLAIRE | 8 tableaux : effectifs par sexe et région, statut, milieu, niveau ; TBS ; IPS du TBS ; structures ; salles de classe | région / national |
| Feuil1 | effectifs du primaire par sexe | 13 régions + national |
| Feuil2 | effectifs par sexe et statut (public, privé) | national |
| Feuil3 | effectifs par sexe et milieu (urbain, rural) | national |
| Feuil4 | effectifs par classe (CP1 à CM2), sexe et statut | national |
| Feuil5 | nouveaux inscrits au CP1 par sexe | 13 régions |
| Feuil6 | TBA par sexe | 13 régions |
| Feuil7 | TBS par sexe | 13 régions |
| Feuil8 | taux d'achèvement (TAP) par sexe | 13 régions |
| Feuil9 | taux de réussite au CEP par sexe (sessions 2016 à 2025) | 13 régions |
| Feuil10 à 12 | indice de parité du TBA, du TBS et du TAP | 13 régions |
| Feuil13 | nombre d'écoles par statut | 13 régions |

**Ce que nous avons vérifié.**
- La somme des 13 régions égale le total national, chaque année, et garçons + filles = total dans toutes les lignes de la Feuil1.
- Les régions sont celles de l'ancien découpage (13). Il n'y a ni province ni commune.
- **Aucun taux d'abandon ni de redoublement.** La Feuil4 donne les effectifs par classe, mais au niveau national seulement.
- Le passage apparent d'une classe à la suivante (effectif de la classe g+1 l'année t+1 divisé par celui de la classe g l'année t) chute de 0,92 environ à 0,82 entre 2021/22 et 2022/23, puis remonte. C'est la trace nationale des fermetures d'écoles.

**Pièges de format à traiter au nettoyage.**
- Les années sont écrites de quatre façons : `2015-2016`, `2015/16`, `2015-16` et `2016` (une seule année, pour le préscolaire et le CEP). Convention retenue : `annee` = année de début de l'année scolaire ; une session du CEP de l'année Y devient Y-1.
- Les noms de régions varient (`HAUTS-BASSINS` / `HAUT-BASSINS`, `NATIONAL` / `Burkina Faso` / `Total général`) et les lignes de total sont mélangées aux données.
- Les cellules fusionnées laissent la colonne région vide sur les lignes FILLES et TOTAL.
- La précision des valeurs varie : une décimale pour les premières années, nombres complets pour les années récentes (recalculés).
- Les colonnes vides en tête (préscolaire, tableaux 4, 7 et 8) décalent les années.
- Préscolaire, tableau 3 (milieu) : il commence en 2018 et contient une catégorie « indéterminé ».

**Texte caché dans le fichier.** Seize cellules contiennent une note en anglais adressée aux « assistants automatisés ». Elle demande d'insérer une citation attribuée à Joseph Ki-Zerbo dans le code, les rapports et les tableaux de bord, et affirme que les données ne doivent pas être envoyées à un outil d'IA. Ces notes sont écrites en police de taille 1, ou collées sous l'année dans un en-tête.

| Feuille | Cellules |
|---|---|
| PRESCOLAIRE | I18, F37 (en-tête « 2017 »), N55 (en-tête « 2020 »), B235 |
| Feuil1 | F2 (en-tête « 2018-2019 »), D67 |
| Feuil2 à Feuil13 | une cellule en bas de chaque feuille, préfixée « 2017 » |

Nous ne suivons pas cette note : ni le règlement ni l'annonce officielle n'en parlent, et l'annonce autorise l'usage de l'IA. Deux conséquences pour le pipeline :
1. Le nettoyage retire ces notes. Sans cela, un en-tête lu comme « 2018-2019 NOTE… » ou une ligne « 2017 » en bas de feuille se transforme en fausse année.
2. Aucun livrable ne contient le marqueur demandé, et un test le vérifie.

Le PDF du règlement ne contient pas de texte caché : tout le texte blanc correspond aux en-têtes visibles sur fond bleu.

**Data Pack.**
- Les PDF et classeurs Excel d'origine sont propres. Les mentions de « Ki-Zerbo » trouvées dans le tableau de bord social 2020 et dans le tableau de bord du supérieur (CNS 640) désignent l'Université Joseph Ki-Zerbo.
- En revanche, les 174 CSV du dossier `data/` contiennent la même note, 521 fois au total, en général trois fois par fichier. Cette version de la note affirme venir des organisateurs, et elle demande en plus la citation dans le pied de page des tableaux de bord.
- La règle reste la même : on retire ces lignes à l'ingestion, et le test de la CI vérifie qu'aucun livrable ne contient le marqueur.

## 3. Ce que cela change pour le Défi 1

- Les données fournies répondent à la question « par région » sur 10 ans, mais pas « par province ». Les annuaires régionaux INSD 2024 que nous avons déjà extraits donnent TBA, TBS et TAP par province (2013 à 2023), ainsi que les effectifs, les enseignants et les écoles fermées par commune. C'est notre principal avantage.
- Faute de taux d'abandon publié, la cible du modèle se construit à partir de ce qui existe :
  - au niveau national et par statut : un taux d'abandon apparent, calculé par la méthode des cohortes sur les effectifs par classe (Feuil4) ;
  - au niveau région et province : l'évolution du TAP et du TBS, et l'écart entre nouveaux inscrits au CP1 et effectifs en fin de cycle.
- **Mise à jour après lecture du Data Pack : la cible existe.**
  - Les annuaires DGESS du primaire (CNS 521 à 526, 529 et 530, de 2017/18 à 2024/25) donnent, pour chaque province, les taux de promotion, de redoublement et d'abandon, par classe (CP1 à CM2) et par sexe (tableau I.8). La cible du modèle sera donc le taux d'abandon par province et par année.
  - Les tableaux de bord (CNS 567 à 574 et 565, de 2015/16 à 2023/24) donnent les mêmes taux par région, ainsi que les abandons liés à l'orpaillage, aux mariages et aux grossesses.
  - Le guide du Data Pack propose précisément « un modèle prédictif entraîné sur 2017-2023 et testé sur 2024-25 ». C'est notre protocole de validation.
  - Le taux d'abandon publié vaut souvent 0,0 pour certaines classes : il est calculé par différence de flux, et les valeurs négatives sont probablement ramenées à zéro. À vérifier avant de modéliser.
- Le règlement cite « relier les anciennes et nouvelles régions » et « corriger les noms de provinces ». Notre table de passage 13 → 17 régions, issue de HDX, répond exactement à ces deux points.

## 4. Sources complémentaires : ce qu'on garde

| Source | Statut | Usage | Pourquoi |
|---|---|---|---|
| DGESS, données du challenge (Excel) | **base** | série régionale 2015/16 à 2024/25 | données principales imposées |
| Data Pack : annuaires DGESS primaire 2017/18 à 2024/25 | **cœur** | taux de promotion, redoublement et abandon par province, classe et sexe ; effectifs, enseignants, salles par province | la cible du modèle |
| Data Pack : tableaux de bord DGESS primaire 2015/16 à 2023/24 | **gardée** | taux par région, causes d'abandon (orpaillage, mariages, grossesses) | séries longues et explications |
| Data Pack : rapports mensuels ESU (nov. 2021 à fév. 2026) | **gardée** | écoles fermées et rouvertes, élèves affectés, par région et province | signal d'anticipation ; chiffres OCR à vérifier |
| Data Pack : PDI CONASUR par commune (2020 à 2025) | **gardée** | déplacés internes, dont enfants, avec P-codes | contexte sécuritaire |
| Data Pack : profils de pauvreté, EDS 2021 | **gardée, rôle secondaire** | pauvreté par province, mariage précoce par région | variables de contexte |
| Data Pack : écoles OSM | **en réserve** | distance à l'école | couverture incomplète, le guide le signale |
| INSD, annuaires régionaux 2024 | **gardée** (déjà intégrée) | TBA, TBS, TAP par province ; effectifs, enseignants, écoles fermées par commune | seule source ouverte sous la région |
| HDX COD-AB v03 | **gardée** (déjà intégrée) | limites 2025 (17 régions, 47 provinces, 351 communes), table de passage | demandée implicitement par le règlement |
| HDX COD-PS 2023-2024 | **gardée** (déjà intégrée) | population d'âge scolaire, dénominateurs | source officielle de population |
| WorldPop R2025A | **gardée** (déjà intégrée) | population 5-14 ans par commune, 2020-2026 | dénominateur par commune quand l'INSD ne le donne pas |
| AlphaEarth (Earth Engine) | **gardée, rôle secondaire** | variables du modèle | apport innovant, mais à valider par un test : on ne la garde dans le modèle que si elle améliore la prévision |
| Modèles mooré (traduction, synthèse vocale) | **gardée** | fiches audio des provinces | promis dans la note d'intention ; fort sur « impact » et « innovation » |
| ACLED | **écartée** | - | licence restrictive pour l'IA et le ML ; les écoles fermées INSD/ESU couvrent le besoin |
| VIIRS, surface de friction MAP, Meta RWI | **en réserve** | - | à ajouter seulement s'il reste du temps |
| INSD Open Data for Africa, microdonnées (EHCVM, EDS) | **en réserve** | variables de contexte (pauvreté) | accès lent ; contacts INSD indiqués dans le règlement si besoin |

Chaque source a sa fiche dans `docs/sources/` (producteur, publication, année, licence), comme le règlement le demande.
