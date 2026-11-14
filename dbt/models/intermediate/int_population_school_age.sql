-- School-age population (5-14 years) by sex, moved to communes, then summed
-- to 2025 provinces and regions.
with old as (
    select year, province_pcode_old, sex, sum(population) as pop_5_14
    from {{ ref('stg_population_old') }}
    where age_from >= 5 and age_to <= 14
    group by all
),

commune as (
    select
        o.year,
        w.commune_pcode,
        w.province_pcode,
        w.region_pcode,
        o.sex,
        o.pop_5_14 * w.weight as pop_5_14,
        w.is_split
    from old o
    join {{ ref('int_commune_weight_old_province') }} w using (province_pcode_old)
)

select 'province' as level, province_pcode as pcode, year, sex,
       sum(pop_5_14) as pop_5_14, bool_or(is_split) as is_estimated
from commune group by all
union all
select 'region', region_pcode, year, sex,
       sum(pop_5_14), bool_or(is_split)
from commune group by all
