-- WorldPop 5-14 years by sex, at commune level and summed to provinces and regions.
with c as (
    select w.year, w.sex, w.population, s.commune_pcode, s.province_pcode, s.region_pcode
    from {{ ref('stg_worldpop_commune') }} w
    join {{ ref('stg_admin_commune') }} s using (commune_pcode)
    where w.age_from >= 5 and w.age_to <= 14
)
select 'commune' as level, commune_pcode as pcode, year, sex, sum(population) as pop_5_14 from c group by all
union all
select 'province', province_pcode, year, sex, sum(population) from c group by all
union all
select 'region', region_pcode, year, sex, sum(population) from c group by all
