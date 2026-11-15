# API contract (v0)

Base URL in development: `http://localhost:8000`. All responses are JSON. Codes use the HDX COD-AB v03 pcodes (`BF62` region, `BF6201` province, `BF620101` commune).

## `GET /health`
`{"status": "ok", "version": "0.1.0"}`

## `GET /geo/{level}`
`level` is `region`, `province` or `commune`. Returns a GeoJSON FeatureCollection. Each feature has `properties.pcode`, `properties.name` and the parent codes (`adm1_pcode`, `adm1_name`, `adm2_pcode`, `adm2_name` when relevant).

## `GET /indicators`
List of available indicators.

```json
[
  {"id": "pop_density", "label": "Densité de population", "unit": "hab./km²",
   "levels": ["region", "province", "commune"], "years": [2024],
   "source": "COD-PS, HDX", "higher_is_worse": false}
]
```

## `GET /indicators/{id}/values?level=province`
One row per unit and year. `lo` and `hi` are the bounds of the prediction interval; they are `null` for observed values. `kind` is `observed` or `forecast`. `is_estimated` is `true` when the value had to be moved from the former division by surface share (provinces split in 2025); the UI should flag it. `note` is a short French explanation of an unusual observed dropout rate (a rate published as 0 after the DGESS clipped a negative value, or a rate of 50 % or more), otherwise `null`. `risk_class` is the risk class of a forecast dropout rate (`faible` below 5 %, `modéré` 5 to 10 %, `élevé` 10 to 20 %, `très élevé` 20 % and above), `null` for observed rows. Rows in `/units/{pcode}` series carry the same fields.

```json
{
  "indicator": "pop_density", "level": "province",
  "rows": [
    {"pcode": "BF6201", "year": 2024, "value": 41.2, "lo": null, "hi": null, "kind": "observed", "is_estimated": false, "note": null}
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
  "series": {"pop_density": [{"year": 2024, "value": 41.2, "lo": null, "hi": null, "kind": "observed"}]}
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
- `"audio": {"lang": "mos", "url": "/audio/BF6201.mp3", "text_fr": "...", "text_mos": "..."}`
  (static file served by the API under `/audio/`); absent when no audio exists yet.
- `"fiche": {"risk_class": "élevé", "rank": 7, "n": 47, "year": 2024}` for units that have a forecast of `abandon_primaire` (provinces and regions): risk class of the forecast rate and rank among the units of the same level (highest rate first, ties share the rank); `null` otherwise.
