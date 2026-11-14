-- INSD regional yearbooks 2024, education tables by commune.
-- A value printed twice is kept only when both copies agree.
select commune_pcode, year, indicator, sex, min(value) as value
from read_parquet('{{ var("silver") }}/insd_education_commune.parquet')
where commune_pcode is not null and value is not null
group by all
having min(value) = max(value)
