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
One row per unit and year. `lo` and `hi` are the bounds of the prediction interval; they are `null` for observed values. `kind` is `observed` or `forecast`. `is_estimated` is `true` when the value had to be moved from the former division by surface share (provinces split in 2025); the UI should flag it. Rows in `/units/{pcode}` series carry the same fields.

```json
{
  "indicator": "pop_density", "level": "province",
  "rows": [
    {"pcode": "BF6201", "year": 2024, "value": 41.2, "lo": null, "hi": null, "kind": "observed", "is_estimated": false}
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
