-- Feature table for the data scientist (contract: docs/strategie_etl.md, section 5).
-- One row per former province x year x sex, including the year to forecast (2025).
-- Every feature is known at the start of school year `annee`; y_abandon is that year's rate.
with years as (
    select annee from range(2017, 2026) t(annee)
),
grid as (
    select p.province_pcode_old, p.province_nom, p.region13_pcode, p.region17_pcodes, p.est_scindee,
           y.annee, s.sexe
    from {{ ref('dim_province') }} p
    cross join years y
    cross join (values ('G'), ('F'), ('T')) s(sexe)
),
a as (select * from {{ ref('mart_abandon_province') }}),
pop as (
    select province_pcode_old, annee, sum(pop_5_14) filter (where sexe = 'F') as f,
           sum(pop_5_14) filter (where sexe = 'M') as m, sum(pop_5_14) as t
    from {{ ref('int_pop_province_old') }} group by all
)
select
    g.province_pcode_old, g.province_nom, g.region13_pcode, g.region17_pcodes, g.est_scindee,
    g.annee, g.sexe,
    a0.abandon_cycle as y_abandon,
    cast(null as double) as y_abandon_recalcule,
    a0.part_classes_ecretees,
    a1.abandon_cycle as abandon_lag1,
    a2.abandon_cycle as abandon_lag2,
    a1.redoublement_cycle as redoublement_lag1,
    a1.part_classes_ecretees as part_ecretees_lag1,
    a1.promotion_cm1 as promotion_cm1_lag1,
    round(case g.sexe when 'F' then pop.f when 'G' then pop.m else pop.t end) as pop_5_14,
    cast(null as double) as eleves_par_maitre,
    cast(null as double) as eleves_par_salle,
    cast(null as double) as ecoles_fermees,
    cast(null as double) as pdi,
    cast(null as double) as pauvrete,
    case when g.annee <= 2023 then 'train' when g.annee = 2024 then 'test' else 'predict' end as split,
    a0.abandon_cycle is not null as label_disponible,
    'v0' as version_table
from grid g
left join a a0 on a0.province_pcode_old = g.province_pcode_old and a0.annee = g.annee and a0.sexe = g.sexe
left join a a1 on a1.province_pcode_old = g.province_pcode_old and a1.annee = g.annee - 1 and a1.sexe = g.sexe
left join a a2 on a2.province_pcode_old = g.province_pcode_old and a2.annee = g.annee - 2 and a2.sexe = g.sexe
left join pop on pop.province_pcode_old = g.province_pcode_old and pop.annee = g.annee
