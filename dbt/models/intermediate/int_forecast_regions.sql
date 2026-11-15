-- Forecast dropout for the 13 former and the 17 new regions, rebuilt from the province forecasts
-- with the same weights as the observed rates (pupils at the start of the forecast year, times the
-- population share for split provinces). Intervals do not add up across provinces: regions get
-- the value only.
with f as (
    select f.province_pcode_old, f.annee, f.sexe, f.indicator_id, f.value, e.eleves
    from {{ ref('stg_forecast_province') }} f
    join {{ ref('fct_effectifs') }} e
      on e.province_pcode_old = f.province_pcode_old and e.annee = f.annee
     and e.classe = 'ENSEMBLE' and e.sexe = f.sexe
),
old_region as (
    select distinct province_pcode_old, region13_pcode from {{ ref('dim_province') }}
)
select 'region13' as level, 'R13_' || o.region13_pcode as pcode, f.annee, f.indicator_id,
       round(sum(f.value * f.eleves) / sum(f.eleves), 2) as value,
       false as is_estimated
from f join old_region o using (province_pcode_old)
group by all
union all
select 'region', b.region_pcode, f.annee, f.indicator_id,
       round(sum(f.value * f.eleves * b.poids) / sum(f.eleves * b.poids), 2),
       bool_or(b.poids < 1)
from f join {{ ref('bridge_province_2025') }} b using (province_pcode_old)
group by all
