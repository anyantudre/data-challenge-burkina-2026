# web — atlas du risque de décrochage scolaire

Front Next.js (App Router, TypeScript) de la plateforme. Carte choroplèthe Leaflet par région, province ou commune, curseur d'années (observé / prévision), fiche d'unité avec série et intervalle de prévision. Le contrat d'API est dans `../docs/api-contract.md`.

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

## Données de démonstration

En développement, si l'API est injoignable, le client (`src/lib/api.ts`) lit les fichiers de `public/fixtures/` et la page affiche « Données de démonstration ». Ces fichiers sont synthétiques : une grille d'unités fictives (« Région démo 01 », codes `BFZ…`) avec des valeurs inventées. Ils ne reflètent aucune statistique ni aucune limite réelle. Pour les régénérer : `node scripts/make-fixtures.mjs`.

En production (`next build` / `next start`), le repli est désactivé : une API injoignable donne un message d'erreur.

## Organisation

- `src/app/` : layout (polices Source Serif 4 et Source Sans 3), page.
- `src/components/Atlas.tsx` : état de la vue (paramètres d'URL `ind`, `level`, `year`, `unit`), caches GeoJSON par niveau et valeurs par indicateur × niveau.
- `src/components/ChoroplethMap.tsx` : carte Leaflet chargée par `next/dynamic` sans SSR ; la géométrie est montée une fois par niveau, les changements d'année ou d'indicateur ne font que recolorer.
- `src/components/YearSlider.tsx`, `Legend.tsx`, `UnitDrawer.tsx` : curseur, légende, fiche d'unité (Recharts).
- `src/lib/classify.ts` : 5 classes par quantiles, calculées sur toutes les années de l'indicateur pour que les couleurs restent comparables d'une année à l'autre.

Les unités sans valeur sont hachurées (« pas de donnée »). Les valeurs `is_estimated` (provinces créées en 2025, réparties depuis l'ancien découpage) ont un contour pointillé et une note dans l'infobulle et la fiche.
