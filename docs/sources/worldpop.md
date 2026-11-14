# WorldPop age/sex structures (school-age population per commune)

Module: `pipeline/ingest/worldpop.py`. Output: `data/silver/worldpop_commune.parquet`.

## Source

- Producer: WorldPop, University of Southampton. Release **R2025A**, version v1, "Global2" age/sex structures 2015-2030.
- Licence: **CC BY 4.0** (https://hub.worldpop.org/data/licence.txt).
- Citation: Bondarenko M. et al. (2025). Estimates of 2015-2030 total number of people per grid square broken down by gender and age groupings at a resolution of 3 arc (approximately 100m at the equator), R2025A version v1. WorldPop, University of Southampton. doi:10.5258/SOTON/WP00841.
- Hub pages: `https://hub.worldpop.org/geodata/summary?id=83765` for 2015, then +1 per year up to `id=83780` for 2030 (2020 is 83770, 2026 is 83776). Hub category: "Individual countries 2015-2030 (100m resolution) R2025A v1" (alias `G2_CN_Age_R25A_100m`).
- Directory: `https://data.worldpop.org/GIS/AgeSex_structures/Global_2015_2030/R2025A/{year}/BFA/v1/100m/constrained/`
- Files used, per year: `bfa_{f|m}_{05|10}_{year}_CN_100m_R2025A_v1.tif` (about 48 MB each). `05` is ages 5-9, `10` is ages 10-14. Each cell holds a count of people (float), not a density.
- Only these 4 bands per year are downloaded, through `pipeline.common.bronze.fetch`, so each file has a sha256 entry in `data/bronze/worldpop/manifest.json`.

## Why the constrained 100 m variant

For R2025A, WorldPop publishes the 100 m age/sex grids for Burkina Faso **only** in the constrained variant (`CN`); the unconstrained one exists only at 1 km (`1km_ua`). Constrained grids put people only in cells mapped as built-up, which avoids spreading population over empty bush and gives sharper commune totals for small and peri-urban communes. Country totals are the same in both variants (both are matched to the same national estimates), so the choice changes the spatial split, not the national level.

## Method

- Communes: `data/silver/admin_commune.parquet` (COD-AB v03, 351 communes, EPSG:4326, same CRS as the rasters).
- Zonal sum with `exactextract`: each cell is weighted by the share of its area inside the commune, so cells cut by a boundary are split, not dropped or counted twice.
- Output is long format: `commune_pcode, year, sex (F/M), age_from, age_to, population (float), release`.
- Years: 2020-2026 by default; any year in 2015-2030 can be passed: `python -m pipeline.ingest.worldpop 2015 2016 ...`.
- The run fails if any commune has a null or zero value.

## Check against COD-PS

`compare_codps()` sums the national 5-14 population and divides it by the COD-PS total for the same year (`population_province_old.parquet`, 2023 and 2024). The two are not forced to agree; see the table below.

Run of 11 Nov 2026, years 2020-2026 (9,828 rows = 351 communes x 7 years x 2 sexes x 2 bands):

| year | WorldPop 5-14 | COD-PS 5-14 | ratio |
|------|--------------:|------------:|------:|
| 2020 | 5,965,251 | | |
| 2021 | 6,119,053 | | |
| 2022 | 6,251,943 | | |
| 2023 | 6,366,742 | 6,356,717 | 1.002 |
| 2024 | 6,453,410 | 6,536,727 | 0.987 |
| 2025 | 6,509,720 | | |
| 2026 | 6,535,576 | | |

The two sources agree within about 1.5%. WorldPop grows more slowly from 2023 to 2024 (+1.4%) than COD-PS (+2.8%). By sex, 2024: WorldPop F 3.18 M / M 3.28 M; COD-PS F 3.20 M / M 3.33 M.

Commune polygons capture 99.97% of each raster's total (2020 check); the rest sits in cells outside the COD-AB national outline. The smallest commune has about 1,650 children aged 5-14 in a year, the largest (Ouagadougou) about 628,000.

Runtime: about 38 minutes for 7 years, almost all of it downloading (28 files, about 1.4 GB, 0.5-2 MB/s). Zonal sums take a few seconds per file. Files already in bronze are reused, so a rerun only downloads new years.

## Known limits

- WorldPop totals are model outputs built on UN WPP-style national estimates and census-based age structures; they are not counts.
- The constrained mask depends on the building footprints used by WorldPop; communes with heavy displacement since 2022 (Sahel, Est, Nord) may be poorly reflected.
- Values are floats; round only at display time.
