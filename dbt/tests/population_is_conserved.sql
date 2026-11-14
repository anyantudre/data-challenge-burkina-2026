-- Moving population to the 2025 division must not create or lose people.
with src as (
    select year, sum(population) as pop
    from {{ ref('stg_population_old') }}
    where age_from >= 5 and age_to <= 14
    group by year
),
dst as (
    select year, sum(value) as pop
    from {{ ref('fct_indicator') }}
    where indicator_id = 'pop_5_14' and level = 'region'
    group by year
)
select src.year, src.pop, dst.pop
from src join dst using (year)
where abs(src.pop - dst.pop) > 0.001 * src.pop
