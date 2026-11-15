# web : atlas du risque de décrochage scolaire

Front Next.js (App Router, TypeScript) de la plateforme. Carte choroplèthe Leaflet par région (découpage 2025 ou 13 régions d'avant 2025), province ou commune, curseur d'années (observé / prévision), volet d'unité avec série, intervalle de prévision et résumé audio, fiche imprimable A4 par unité. Le contrat d'API (v0 et ajouts v1) est dans `../docs/api-contract.md`.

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
| `NEXT_PUBLIC_USE_FIXTURES` | `0` | `1` autorise le repli sur les données de démonstration hors `next dev`. |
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

En production (`next build` / `next start`), le repli est désactivé : une API injoignable donne un message d'erreur.

## Organisation

- `src/app/` : layout (polices Source Serif 4 et Source Sans 3), page.
- `src/components/Atlas.tsx` : état de la vue (paramètres d'URL `ind`, `level`, `year`, `unit`), caches GeoJSON par niveau et valeurs par indicateur × niveau.
- `src/components/ChoroplethMap.tsx` : carte Leaflet chargée par `next/dynamic` sans SSR ; la géométrie est montée une fois par niveau, les changements d'année ou d'indicateur ne font que recolorer.
- `src/components/YearSlider.tsx`, `Legend.tsx`, `UnitDrawer.tsx`, `AudioSummary.tsx` : curseur, légende, volet d'unité (Recharts), lecteur audio.
- `src/app/fiche/[pcode]/` et `src/components/fiche/` : fiche imprimable.
- `src/lib/indicators.ts` : choix de l'indicateur le plus proche selon le niveau, indicateurs clés de la fiche ; `src/lib/series.ts` : lignes de graphique observé / prévision / intervalle.
- `src/lib/classify.ts` : 5 classes par quantiles, calculées sur toutes les années de l'indicateur (au niveau affiché) pour que les couleurs restent comparables d'une année à l'autre. Le curseur ne propose que les années présentes à ce niveau.

Les unités sans valeur sont hachurées (« pas de donnée »). Les valeurs `is_estimated` (provinces créées en 2025, réparties depuis l'ancien découpage) ont un contour pointillé et une note dans l'infobulle et la fiche.
