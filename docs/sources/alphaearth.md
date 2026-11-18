# AlphaEarth satellite embeddings

- **Dataset:** `GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL` (Google Earth Engine), one 64-band image per year, 10 m, unit-length vectors.
- **Producer:** Google and Google DeepMind (AlphaEarth Foundations), distributed in the Earth Engine data catalog.
- **Licence:** CC BY 4.0, as stated in the Earth Engine catalog entry of the dataset.
- **What we keep:** the mean of each band over each of the 351 communes (COD-AB v03), years 2017-2025, computed at 100 m (`reduceRegions`, `tileScale=4`). Communes are simplified to about 100 m before upload.
- **Output:** `data/silver/alphaearth_commune.parquet` (commune_pcode, year, A00..A63), exposed by dbt as `feat_alphaearth_commune`. One year takes about one minute.
- **Run:** needs an Earth Engine account and a Cloud project registered for non-commercial use.

```bash
earthengine authenticate
EE_PROJECT=<project-id> python -m pipeline.ingest.alphaearth          # 2017-2025
EE_PROJECT=<project-id> python -m pipeline.ingest.alphaearth 2026      # one more year
```

- **Use:** model features only. A mean of unit vectors is shorter than 1; its norm says how uniform the commune's land cover is. The 64 bands are reduced by PCA fitted on training years only, to avoid leaking information from the test years.
