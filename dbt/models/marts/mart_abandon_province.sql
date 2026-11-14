-- Primary-cycle dropout by former province, school year and sex: the target of the model.
-- annee = school year during which pupils dropped out (transition annee -> annee + 1,
-- published in the yearbook of annee + 1).
-- Weighted by the pupils of each grade at the start of the year (CP1..CM1; CM2 has no
-- published dropout). The signed rebuilt rate is kept only where the province total did
-- not jump (0.5 <= ratio_effectif <= 2): beyond, closures or reopenings make it meaningless.
with f as (
    select f.*, e.eleves
    from {{ ref('fct_flux_scolaire') }} f
    left join {{ ref('fct_effectifs') }} e
      on e.province_pcode_old = f.province_pcode_old and e.annee = f.annee_debut
     and e.classe = f.classe and e.sexe = f.sexe
    where f.classe in ('CP1', 'CP2', 'CE1', 'CE2', 'CM1')
)
select
    province_pcode_old,
    annee_debut as annee,
    sexe,
    round(case when count(eleves) = 5 then sum(taux_abandon * eleves) / sum(eleves)
               else avg(taux_abandon) end, 2) as abandon_cycle,
    round(avg(taux_abandon), 2) as abandon_cycle_simple,
    round(case when count(eleves) = 5 then sum(taux_redoublement * eleves) / sum(eleves)
               else avg(taux_redoublement) end, 2) as redoublement_cycle,
    round(case when count(eleves) = 5 and bool_and(ratio_effectif between 0.5 and 2)
               then sum(taux_abandon_recalc * eleves) / sum(eleves) end, 2) as abandon_cycle_recalcule,
    round(avg(case when est_ecrete then 1.0 else 0.0 end), 3) as part_classes_ecretees,
    max(case when classe = 'CM1' then taux_promotion end) as promotion_cm1,
    max(ratio_effectif) as ratio_effectif,
    case when count(eleves) = 5 then 'pondere_effectifs' else 'moyenne_simple' end as methode
from f
group by all
