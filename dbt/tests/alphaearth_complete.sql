-- Every commune has one embedding per year, and no band is missing.
with per_year as (
    select year, count(distinct commune_pcode) as n, count(*) as rows
    from {{ ref('feat_alphaearth_commune') }}
    group by year
)
select * from per_year where n <> 351 or rows <> 351
union all
select year, 0, 0 from {{ ref('feat_alphaearth_commune') }}
where A00 is null or A31 is null or A63 is null
