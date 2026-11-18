# web : atlas du risque de décrochage scolaire

Front Next.js (App Router, TypeScript) de la plateforme. Carte choroplèthe Leaflet par région (découpage 2025 ou 13 régions d'avant 2025), province ou commune, curseur d'années (observé / prévision), volet d'unité avec série, intervalle de prévision et résumé audio, fiche imprimable A4 par unité. Le contrat d'API est dans `../docs/api-contract.md`.

## Lancer

```bash
cd web
npm install
npm run dev -- -p 3017   # http://localhost:3017 (ou `make web` depuis la racine)
```

Autres commandes : `npm run build`, `npm start`, `npm run lint`.

## Variables d'environnement

Voir `.env.example` (copier en `.env.local`).

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | URL de base de l'API FastAPI. Mettre `/api` pour passer par le proxy Next (pas de CORS). |
| `API_PROXY_TARGET` | `http://localhost:8000` | Cible du proxy `/api/*` (utilisé seulement si `NEXT_PUBLIC_API_URL=/api`). |
| `NEXT_PUBLIC_DEMO_FALLBACK` | `1` en `next dev`, `0` ailleurs | `1` autorise le repli sur les données de démonstration quand l'API est injoignable. Jamais en production. `NEXT_PUBLIC_USE_FIXTURES` reste lu comme ancien nom. |
| `STATIC_EXPORT` | absent | `1` : export statique dans `web/out` (`output: 'export'`), sans proxy `/api`. |
| `NEXT_PUBLIC_TILE_URL`, `NEXT_PUBLIC_TILE_ATTRIBUTION` | tuiles OpenStreetMap | Fond de carte. CARTO Positron demande désormais une clé d'API. |

L'API autorise en CORS `http://localhost:3000` et `http://localhost:3017` (variable `CORS_ORIGINS`). Sur un autre port, utiliser `NEXT_PUBLIC_API_URL=/api`. Sous Git Bash, préfixer par `MSYS_NO_PATHCONV=1`, sinon `/api` est réécrit en chemin Windows.

## Niveaux et indicateurs

Le sélecteur propose « Régions (2025, 17) », « Régions (avant 2025, 13) », « Provinces (47) » et « Communes (351) » (paramètre d'URL `level=region|region13|province|commune`). Les 13 anciennes régions ont des codes préfixés `R13_BFxx`, traités comme des identifiants opaques. La liste des indicateurs ne montre que ceux qui existent au niveau choisi : les indicateurs du fichier officiel de la DGESS, publiés dans les 13 anciennes régions, n'apparaissent qu'avec `region13`.

Si l'indicateur demandé (`ind`) n'existe pas au niveau choisi, la carte affiche le plus proche (`src/lib/indicators.ts` : même indicateur sans le sexe, puis même famille, par exemple indice de parité du TBS → TBS ; à défaut le premier) et une note le signale. Le paramètre `ind` reste dans l'URL : en revenant à un niveau où il existe, on le retrouve.

Si l'API ne sert pas encore `region13` (aucun indicateur ne liste ce niveau, ou `/geo/region13` répond 404/422), l'option est masquée et une note l'indique ; un lien `level=region13` retombe sur les régions 2025.

## Fiche imprimable

`/fiche/{pcode}` (composant client, `src/components/fiche/`) lit `/units/{pcode}` et `/indicators` et met en page une feuille A4 portrait : identité (niveau, rattachements, ancien découpage), chiffres clés de la dernière année observée (abandon ensemble / filles / garçons, redoublement, élèves par enseignant, écoles fermées, déplacés internes quand la série existe) avec unité et source (`source` de `/indicators`), courbe du taux d'abandon avec prévision et intervalle s'il y a des lignes `kind = "forecast"`, bloc « Classe de risque » si la carte contient `fiche`, résumé audio si elle contient `audio` (lecteur HTML5, textes français et mooré dessous), pied de page avec les sources. Le bouton « Imprimer / PDF » appelle `window.print()` ; la feuille d'impression (`@page` A4, marges 14 mm, dans `globals.css`) masque la barre d'outils et le lecteur audio, et aucune tuile de carte n'est imprimée. Le volet d'unité de l'atlas donne le lien « Fiche imprimable » et, si `audio` existe, le même lecteur.

L'URL audio renvoyée par l'API (`/audio/…`) est résolue sur `NEXT_PUBLIC_API_URL`.

## Données de démonstration

En développement, si l'API est injoignable, le client (`src/lib/api.ts`) lit les fichiers de `public/fixtures/` et la page affiche « Données de démonstration ». Ces fichiers sont synthétiques : une grille d'unités fictives (« Région démo 01 », codes `BFZ…`; anciennes régions « Ancienne région démo 01 », codes `R13_BFY…`) avec des valeurs inventées, dont un indicateur présent seulement en `region13` (`tbs_demo`). Toutes les provinces ont un bloc `fiche` fictif ; seule `BFZ0101` a un `audio`, qui est un bip synthétique (`public/fixtures/audio/BFZ0101.wav`) avec des textes marqués « [Démo] ». Ils ne reflètent aucune statistique ni aucune limite réelle. Pour les régénérer : `node scripts/make-fixtures.mjs`.

Hors développement (`next build`, export statique), le repli est coupé : aucun chiffre de démonstration n'est jamais affiché. Une API injoignable, ou un hébergeur qui répond 502, 503 ou 504 pendant son démarrage, met le client en état « réveil » : la coquille affiche « Réveil du serveur de données, jusqu'à une minute » et le client réessaie seul, avec un délai qui double (1, 2, 4, 8, 16 s) pendant 90 s au plus. Passé ce délai, un bouton « Réessayer » relance l'attente. État partagé : `useApiStatus()` dans `src/lib/api.ts`.

## Coquille et navigation

`src/components/shell/` porte la coquille commune aux pages :

- `AppShell` : rail de navigation à gauche (56 px replié, 288 px déplié ; en colonne à partir de 1280 px, en surcouche de 1024 à 1279 px), colonne centrale, colonne droite facultative, barre basse de 5 entrées sous 1024 px. État déplié dans l'URL (`nav=1`) et en préférence locale (écrans larges seulement). Échap ferme la surcouche ou le tiroir et rend le focus au bouton qui l'a ouvert. Lien d'évitement, bannière « Traduction automatique » en mooré, ligne d'état du réveil de l'API.
- `SideNav` et `navTree.ts` : arbre Atlas, Décider, Assistant, Fiches, Méthode ; une section dépliable par bouton, flèches haut et bas, droite et gauche, Début et Fin ; `aria-current` calculé depuis l'URL et le bus de carte.
- `RightTabs` : onglets génériques (`role="tablist"`, flèches), onglet actif = `onglet` du bus de carte (donc dans l'URL), repliable en bande de 45 px, feuille basse à trois hauteurs sous 1024 px.
- `LangSwitch` : Français / Mooré (`lang=mos` dans l'URL).

Les pages `/methode` et `/fiches` sont dans la coquille ; `/fiche/{pcode}` n'en a pas (impression A4).

## Hébergement

Le front ne contient aucune donnée : il se construit depuis git en site statique. Les données ne vont que dans l'image de l'API, poussée vers un registre **privé**, jamais public.

1. Paquet de service (depuis la racine du dépôt, données construites) :
   ```bash
   make corpus                                # corpus de l'assistant, exigé par l'étape suivante
   make serve-bundle                          # = python scripts/export_serving.py -> data/serving/, jamais dans git
   ```
   Il contient `serving.duckdb` (fct_indicator, dim_unit, dim_indicator), les GeoJSON, les audios mooré complets, les deux résumés du modèle, le corpus de l'assistant (sans lui, le script s'arrête), `SHA256SUMS` et `manifest.json`. Le script refuse le paquet si un fichier contient un marqueur de note cachée ou un nom de `DEPOT_MOTS_INTERDITS`. `python scripts/export_serving.py --scan web/out` fait le même contrôle sur l'export statique.
2. Image de l'API :
   ```bash
   docker build -f Dockerfile.api -t atlas-api .
   docker run --rm -p 8000:8000 -e CORS_ORIGINS=http://localhost:3000 atlas-api
   curl http://localhost:8000/health
   ```
   Puis `docker tag` et `docker push` vers le registre privé (identifiants du registre déclarés dans l'hébergeur, jamais dans le dépôt). Les clés (`ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`) sont des variables d'environnement du service. Le secours Gemini passe par l'offre gratuite de Google, qui peut se servir des échanges pour améliorer ses produits ; la page Méthode le dit aux lecteurs. Réglages en ligne : `AGENT_PROVIDERS=anthropic,gemini,groq`, `AGENT_GEMINI=1`, `MOORE_MT_URL` vide.
3. Front statique :
   ```bash
   STATIC_EXPORT=1 NEXT_PUBLIC_API_URL=https://<api> NEXT_PUBLIC_DEMO_FALLBACK=0 npm run build   # web/out
   ```
   Une page par région et par province (`/fiche/BF6403/index.html`) : la liste des codes vient de `/geo` au moment du build, ou de `src/app/fiche/[pcode]/pcodes.json` (codes officiels COD-AB, aucune valeur) si l'API ne répond pas.
4. `render.yaml` décrit les deux services (site statique et service web à partir de l'image privée) avec des noms neutres ; remplacer `REGISTRE_PRIVE` par l'adresse du registre et ajuster `CORS_ORIGINS` et `NEXT_PUBLIC_API_URL` aux adresses réelles.
5. Contrôles avant ouverture : `curl /health` et `/agent/status`, une question de bout en bout depuis le site, `export_serving.py --scan web/out`.

Le service gratuit s'endort après un moment sans visite : le premier appel peut prendre jusqu'à une minute, d'où l'état « réveil » du front.

## Organisation

- `src/app/` : layout (polices Unbounded pour les titres et Onest pour le texte, sous-ensembles avec les lettres du mooré), pages.
- `src/components/Atlas.tsx` : état de la vue (paramètres d'URL `ind`, `level`, `year`, `unit`), caches GeoJSON par niveau et valeurs par indicateur × niveau.
- `src/components/ChoroplethMap.tsx` : carte Leaflet chargée par `next/dynamic` sans SSR ; la géométrie est montée une fois par niveau, les changements d'année ou d'indicateur ne font que recolorer.
- `src/components/YearStrip.tsx`, `Legend.tsx`, `UnitPanel.tsx`, `AudioSummary.tsx` : bande des années, légende, volet d'unité, lecteur audio.
- `src/app/fiche/[pcode]/` et `src/components/fiche/` : fiche imprimable.
- `src/lib/indicators.ts` : choix de l'indicateur le plus proche selon le niveau, indicateurs clés de la fiche ; `src/lib/series.ts` : lignes de graphique observé / prévision / intervalle.
- `src/lib/classify.ts` : taux d'abandon en 4 classes de risque fixes (moins de 5 %, 5 à 10, 10 à 20, 20 et plus, lues sur la valeur affichée à une décimale), les mêmes pour les années observées et la prévision ; autres indicateurs en 5 classes par quantiles des valeurs observées de toutes les années (au niveau affiché), pour que les couleurs restent comparables d'une année à l'autre. La bande des années ne propose que les années présentes à ce niveau.

Les unités sans valeur sont hachurées (« pas de donnée »). Les valeurs `is_estimated` (provinces créées en 2025, réparties depuis l'ancien découpage) ont un contour pointillé et une note dans l'infobulle et la fiche.
