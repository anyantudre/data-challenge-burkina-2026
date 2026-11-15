-- One row per unit, year and indicator: what the API and the map read.
-- Logically a view over the typed facts and marts (decision 5 of docs/strategie_etl.md),
-- materialised as a table so the warehouse stays self-contained: a DuckDB view would re-read
-- the silver Parquet files (relative paths) at every API request.
-- Model forecasts are appended with kind = 'forecast' and their prediction interval in lo / hi
-- (province only; regions are rebuilt from the provinces, without interval).
with pop as (
    select level, pcode, year,
           sum(pop_5_14) as total,
           sum(pop_5_14) filter (where sex = 'F') as girls,
           bool_or(is_estimated) as is_estimated
    from {{ ref('int_population_school_age') }}
    group by all
),

wp as (
    select level, pcode, year,
           sum(pop_5_14) as total,
           sum(pop_5_14) filter (where sex = 'F') as girls
    from {{ ref('int_worldpop_school_age') }}
    group by all
),

area as (
    select level, pcode, area_sqkm from {{ ref('stg_admin_area') }}
)

select level, pcode, year, 'pop_5_14' as indicator_id,
       round(total) as value, null::double as lo, null::double as hi,
       'observed' as kind, is_estimated
from pop
union all
select level, pcode, year, 'share_girls_5_14',
       round(100 * girls / total, 2), null, null, 'observed', is_estimated
from pop
union all
select p.level, p.pcode, p.year, 'density_5_14',
       round(p.total / a.area_sqkm, 2), null, null, 'observed', p.is_estimated
from pop p
join area a using (level, pcode)
union all
select level, pcode, year, 'wp_pop_5_14', round(total), null, null, 'observed', false
from wp
union all
select level, pcode, year, 'wp_share_girls_5_14', round(100 * girls / total, 2), null, null, 'observed', false
from wp
union all
select w.level, w.pcode, w.year, 'wp_density_5_14',
       round(w.total / a.area_sqkm, 2), null, null, 'observed', false
from wp w
join area a using (level, pcode)
union all
select level, pcode, year, indicator_id, value, null, null, 'observed', is_estimated
from {{ ref('int_insd_indicators') }}
union all
-- DGESS dropout by province: former provinces mapped to 2025 provinces (split ones copy
-- the value of their former province and are flagged as estimated)
select 'province', m.province_pcode, a.annee,
       case a.sexe when 'T' then 'abandon_primaire' when 'F' then 'abandon_primaire_filles' else 'abandon_primaire_garcons' end,
       a.abandon_cycle, null, null, 'observed', p.est_scindee
from {{ ref('mart_abandon_province') }} a
join {{ ref('dim_province') }} p using (province_pcode_old)
join (select distinct province_pcode_old_from_commune as province_pcode_old, province_pcode
      from {{ ref('stg_admin_commune') }}) m using (province_pcode_old)
union all
select 'province', m.province_pcode, a.annee, 'redoublement_primaire',
       a.redoublement_cycle, null, null, 'observed', p.est_scindee
from {{ ref('mart_abandon_province') }} a
join {{ ref('dim_province') }} p using (province_pcode_old)
join (select distinct province_pcode_old_from_commune as province_pcode_old, province_pcode
      from {{ ref('stg_admin_commune') }}) m using (province_pcode_old)
where a.sexe = 'T'
union all
-- dropout and repetition for the 13 former and the 17 new regions, rebuilt from provinces
select level, pcode, annee,
       case sexe when 'T' then 'abandon_primaire' when 'F' then 'abandon_primaire_filles' else 'abandon_primaire_garcons' end,
       abandon, null, null, 'observed', is_estimated
from {{ ref('int_abandon_regions') }}
union all
select level, pcode, annee, 'redoublement_primaire', redoublement, null, null, 'observed', is_estimated
from {{ ref('int_abandon_regions') }}
where sexe = 'T'
union all
-- context by 2025 province: counts split with the population bridge, rates copied
select 'province', b.province_pcode, c.annee,
       case c.indicator_id when 'ecoles_fermees_primaire' then 'ecoles_fermees_primaire_province'
                           else c.indicator_id end,
       case when c.indicator_id = 'incidence_pauvrete' then c.value else round(c.value * b.poids) end,
       null, null, 'observed', b.poids < 1 or c.depuis_region
from {{ ref('fct_contexte') }} c
join {{ ref('bridge_province_2025') }} b using (province_pcode_old)
union all
-- official DGESS file, published in the 13 former regions
select 'region13', 'R13_' || region_pcode_old, annee,
       indicator_id || case sexe when 'F' then '_filles' when 'G' then '_garcons' else '' end,
       value, null, null, 'observed', false
from {{ ref('fct_region_dgess') }}
where region_pcode_old <> 'BF' and statut = 'ENSEMBLE' and milieu = 'ENSEMBLE' and classe = 'ENSEMBLE'
union all
-- model forecasts: former provinces mapped to 2025 provinces like the observed rates (split ones
-- copy the forecast and interval of their former province and are flagged as estimated)
select 'province', m.province_pcode, f.annee, f.indicator_id, f.value, f.lo, f.hi, 'forecast', p.est_scindee
from {{ ref('stg_forecast_province') }} f
join {{ ref('dim_province') }} p using (province_pcode_old)
join (select distinct province_pcode_old_from_commune as province_pcode_old, province_pcode
      from {{ ref('stg_admin_commune') }}) m using (province_pcode_old)
union all
select level, pcode, annee, indicator_id, value, null, null, 'forecast', is_estimated
from {{ ref('int_forecast_regions') }}
