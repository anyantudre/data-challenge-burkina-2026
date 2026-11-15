-- Model forecasts by former province, school year and sex (pipeline/ingest/forecast.py checks the
-- contract; the table is empty until the model has run). annee = school year being forecast.
select
    province_pcode_old,
    cast(annee as integer) as annee,
    sexe,
    indicator_id,
    cast(value as double) as value,
    cast(lo as double) as lo,
    cast(hi as double) as hi,
    model
from read_parquet('{{ var("silver") }}/forecast_province.parquet')
