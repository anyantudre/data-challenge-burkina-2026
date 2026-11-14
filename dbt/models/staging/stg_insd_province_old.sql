-- INSD regional yearbooks 2024, education rates by former province.
select province_pcode_old, year, indicator, sex, min(value) as value
from read_parquet('{{ var("silver") }}/insd_education_province.parquet')
where province_pcode_old is not null and value is not null
group by all
having min(value) = max(value)
