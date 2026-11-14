-- COD-PS population, former 45 provinces, long format.
select
    cast(year as integer) as year,
    province_pcode_old,
    province_name_old,
    sex,
    cast(age_from as integer) as age_from,
    cast(age_to as integer) as age_to,
    cast(population as bigint) as population
from read_parquet('{{ var("silver") }}/population_province_old.parquet')
