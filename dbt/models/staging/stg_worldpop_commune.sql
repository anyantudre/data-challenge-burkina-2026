-- WorldPop R2025A, population by commune, sex and 5-year band (5-9, 10-14).
select
    commune_pcode,
    cast(year as integer) as year,
    sex,
    cast(age_from as integer) as age_from,
    cast(age_to as integer) as age_to,
    cast(population as double) as population,
    release
from read_parquet('{{ var("silver") }}/worldpop_commune.parquet')
