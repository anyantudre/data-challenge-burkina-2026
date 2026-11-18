# API contract

Base URL in development: `http://localhost:8000`. All responses are JSON. Codes use the HDX COD-AB v03 pcodes (`BF62` region, `BF6201` province, `BF620101` commune).

## `GET /health`
`{"status": "ok", "version": "0.2.0"}`

## `GET /geo/{level}`
`level` is `region`, `province` or `commune`. Returns a GeoJSON FeatureCollection. Each feature has `properties.pcode`, `properties.name` and the parent codes (`adm1_pcode`, `adm1_name`, `adm2_pcode`, `adm2_name` when relevant).

## `GET /indicators`
List of available indicators.

```json
[
  {"id": "density_5_14", "label": "Densité des 5 à 14 ans", "unit": "hab./km²",
   "levels": ["province", "region"], "years": [2023, 2024],
   "source": "COD-PS 2023-2024 et COD-AB v03, HDX", "higher_is_worse": false}
]
```

## `GET /indicators/{id}/values?level=province`
One row per unit and year. `lo` and `hi` are the bounds of the prediction interval; they are `null` for observed values. `kind` is `observed` or `forecast`. `is_estimated` is `true` when the value had to be moved from the former division (provinces split in 2025: a rate is copied from the former province, a count is split with the WorldPop 5-14 population weights of `bridge_province_2025`); the UI should flag it. `note` is a short French explanation of an unusual observed value, otherwise `null`: a dropout rate published as 0 after the DGESS clipped a negative value, a dropout rate of 50 % or more, or (since v2) an implausible completion rate (see below). `risk_class` is the risk class of a forecast dropout rate (`faible` below 5 %, `modéré` 5 to 10 %, `élevé` 10 to 20 %, `très élevé` 20 % and above), `null` for observed rows. Rows in `/units/{pcode}` series carry the same fields.

```json
{
  "indicator": "density_5_14", "level": "province",
  "rows": [
    {"pcode": "BF6201", "year": 2024, "value": 21.08, "lo": null, "hi": null, "kind": "observed", "is_estimated": false, "note": null}
  ]
}
```

## `GET /units/{pcode}`
Card for one unit: identity, parents, and every indicator series available for it.

```json
{
  "pcode": "BF6201", "name": "Balé", "level": "province",
  "parents": [{"level": "region", "pcode": "BF62", "name": "Bankui"}],
  "former": {"province": "Balé", "region": "Boucle du Mouhoun"},
  "series": {"density_5_14": [{"year": 2024, "value": 21.08, "lo": null, "hi": null, "kind": "observed"}]}
}
```

## v1 additions (14 Nov 2026)

### Level `region13`
The 13 former regions (before the August 2025 reform). Their HDX codes overlap with the 2025 region codes (BF47 is a former AND a new region), so the API prefixes them: `pcode` = `R13_BF13`, `R13_BF46` ... `R13_BF57`.
- `GET /geo/region13`: GeoJSON of the 13 former regions (dissolved from the communes).
- `GET /indicators/{id}/values?level=region13`: values of the official DGESS file (main Excel),
  which is published in the 13 former regions (enrolment, TBA, TBS, completion rate, CEP, parity
  indices, schools), plus dropout and repetition rebuilt from the provinces.
- `GET /indicators` lists `region13` in `levels` for those indicators.
- `GET /units/{pcode}` works for a former region code; `level` is `region13`.

### Unit card extras
`GET /units/{pcode}` also returns, when available:
- `"audio": {"lang": "mos", "url": "/audio/BF6201.mp3?v=3f2a9c1d0b7e", "text_fr": "...", "text_mos": "..."}`
  (static file served by the API under `/audio/`; `?v=` changes when the file is regenerated, so a
  browser never replays an older recording); absent when no audio exists yet.
- `"fiche": {"risk_class": "élevé", "rank": 7, "tie": false, "n": 47, "year": 2024}` for units that have a forecast of `abandon_primaire` (provinces and regions): risk class of the forecast rate and rank among the units of the same level (highest displayed rate first, read on the value rounded to one decimal; ties share the rank and `tie` is `true`); `null` otherwise.

## v2 additions (16 Nov 2026)

All additions are backward compatible: no field was removed or renamed. `GET /health` reports `"version": "0.2.0"`.

### CORS
`allow_methods` is `GET, POST` (POST for the assistant routes), `allow_headers` is `Content-Type`. Allowed origins still come from `CORS_ORIGINS` (comma-separated).

### Completion-rate plausibility note
For `taux_achevement_primaire`, `taux_achevement_primaire_filles` and `taux_achevement_primaire_garcons`, observed rows get a `note` (same field as the dropout notes) when:
- the value is below 10 %: `"Valeur très basse (moins de 10 %) : à vérifier avant toute comparaison. ..."`;
- or it moves by more than 50 % (relative) from the value of the year before: `"Variation de plus de 50 % par rapport à l'année précédente : à vérifier avant de comparer les années."`.

A flagged year is not used as the reference of the next one, so the return to a normal level after an outlier is not flagged. Values are never changed or hidden; the UI should not rank on a value with a note without saying so. The note texts use a non-breaking space (U+00A0) before `:` and `%`, as do the two dropout notes since v2.

### `fiche.instable` and `fiche.annees_signalees`
`GET /units/{pcode}` → `fiche` (when the unit has a dropout forecast) gains two fields:

```json
"fiche": {"risk_class": "très élevé", "rank": 1, "n": 47, "year": 2024,
          "annees_signalees": [2018, 2019, 2021, 2022], "instable": true}
```

- `annees_signalees`: years of the observed `abandon_primaire` series that carry a `note` (clipped to 0, or 50 % and above);
- `instable`: `true` when there are at least 2 such years. The forecast is the median of the province's past rates, so it is then a weak guide: the UI shows « prévision instable ».

The helpers `_query`, `_note`, `_risk` and `_forecast_card` keep their signatures; `_forecast_card` itself does not add these two fields (they are computed from the series in `/units`).

### `GET /model?sexe=T`
Summary of the dropout model, read from `data/gold/modele_evaluation.json` (`make model`) and `data/gold/residus_backtest.json` (`make residus`), in the folder `MODEL_DIR` (default `data/gold`). `404` when the model has not been trained. `sexe` is `T` (default), `F` or `G` and selects the test scores and points shown.

```json
{
  "modele_retenu": "mediane_province", "sexe": "T",
  "annees_backtest": [2020, 2021, 2022], "annee_test": 2023, "annee_prevision": 2024,
  "candidats": [
    {"model": "mediane_province", "retenu": true, "mae_backtest": 12.73,
     "test": {"n": 45, "mae": 4.12, "rmse": 6.79, "biais": 1.80, "spearman": 0.565,
              "rappel_top10": 0.7, "mae_pondere": 2.23}}
  ],
  "intervalle": {"niveau": 0.8, "echelle": "log1p", "q_lo": -1.374, "q_hi": 1.023,
                 "annees_calibration": [2021, 2022, 2023], "largeur_mediane": 25.6},
  "intervalle_test": {"q_lo": -1.001, "q_hi": 1.276, "annees_calibration": [2020, 2021, 2022],
                      "couverture": 0.911, "largeur_mediane": 33.0},
  "residus": {"echelle": "log1p", "probs": [0.0, 0.05, "...", 1.0], "quantiles": ["21 values"],
              "n": 405, "annees_calibration": [2021, 2022, 2023], "modele": "mediane_province"},
  "points_test": [{"province_pcode_old": "BF1300", "province_nom": "Kadiogo", "annee": 2023, "sexe": "T",
                   "observe": 5.27, "prevu": 5.01}],
  "sources": ["data/gold/modele_evaluation.json", "data/gold/residus_backtest.json"]
}
```

- `candidats`: the 6 candidates in the order of the evaluation file; `test` is `null` for a sex absent from the file. Non-finite numbers (NaN) are sent as `null`.
- `intervalle`: the interval of the published forecast (`lo`, `hi` in `/indicators/.../values`): `lo = expm1(log1p(value) + q_lo)`, `hi = expm1(log1p(value) + q_hi)`, clipped to [0, 100]. The same pair applies to every province.
- `residus`: 21 quantiles (probabilities 0, 0.05, ..., 1) of the log1p residuals `log1p(observed) - log1p(predicted)` of the rolling backtest of the retained model, on the calibration years of the forecast, all sexes pooled (the same residuals as `q_lo`, `q_hi`: `quantiles[2]` = `q_lo` and `quantiles[18]` = `q_hi` when they are of the right sign, checked to 1e-9 by `make residus`). `null` until `make residus` has run. To draw ranks: for each draw, `log1p(value) + r` with `r` sampled from this distribution, the same `r` law for every province, errors assumed independent.
- `points_test`: observed and predicted rate of the retained model for the test year (2023/24), by former province (45), for the requested sex, model fitted on the train years only. Empty until `make residus` has run.

### Context series: real observations only
`pdi_total` and `pdi_enfants` stop at 2023 (last own situation, March 2023): the 2024 rows, which repeated 2023, are gone. `incidence_pauvrete` has one row per province, `year` = 2019 (the survey year), instead of the same value repeated from 2016 to 2024. `ecoles_fermees_primaire_province` keeps the calendar year of the yearbook; for school year t, the situation known at the start of the year is the one of t-1.

### Assistant routes
When the package `api.agent` (module `api.agent.router`, object `router`) is installed, its routes are mounted on the same app (`POST /agent/chat`, `GET /agent/status`, `POST /agent/translate`, contract in docs/agent-contract.md). When it is absent or one of its imports fails with `ImportError`, the API starts without them (a warning is logged) and those paths answer `404`. The router is imported after every helper of `api.main` is defined, so `from api.main import _query, _note, _risk, _forecast_card` works inside it.
