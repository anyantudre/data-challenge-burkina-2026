-- Dropout and repetition of the primary cycle for the 13 former regions and the 17 regions of
-- 2025, rebuilt from the 45 provinces and weighted by pupils (x population share for split
-- provinces). annee = school year during which pupils dropped out (as in mart_abandon_province).
with a as (
    select m.province_pcode_old, m.annee, m.sexe, m.abandon_cycle, m.redoublement_cycle, e.eleves
    from {{ ref('mart_abandon_province') }} m
    join {{ ref('fct_effectifs') }} e
      on e.province_pcode_old = m.province_pcode_old and e.annee = m.annee
     and e.classe = 'ENSEMBLE' and e.sexe = m.sexe
),
old_region as (
    select distinct province_pcode_old, region13_pcode from {{ ref('dim_province') }}
)
select 'region13' as level, 'R13_' || o.region13_pcode as pcode, a.annee, a.sexe,
       round(sum(a.abandon_cycle * a.eleves) / sum(a.eleves), 2) as abandon,
       round(sum(a.redoublement_cycle * a.eleves) / sum(a.eleves), 2) as redoublement,
       false as is_estimated
from a join old_region o using (province_pcode_old)
group by all
union all
select 'region', b.region_pcode, a.annee, a.sexe,
       round(sum(a.abandon_cycle * a.eleves * b.poids) / sum(a.eleves * b.poids), 2),
       round(sum(a.redoublement_cycle * a.eleves * b.poids) / sum(a.eleves * b.poids), 2),
       bool_or(b.poids < 1)
from a join {{ ref('bridge_province_2025') }} b using (province_pcode_old)
group by all
