-- Feature table for the data scientist (contract: docs/strategie_etl.md, section 5).
-- One row per former province x school year t x sex.
-- y_abandon = dropout DURING year t (transition t -> t+1, published in yearbook t+1).
-- Features are known at the start of year t: past dropout (t-1, t-2), enrolment and
-- supply at the start of t, population.
with years as (select annee from range(2016, 2025) t(annee)),
grid as (
    select p.province_pcode_old, p.province_nom, p.region13_pcode, p.region17_pcodes, p.est_scindee,
           y.annee, s.sexe
    from {{ ref('dim_province') }} p
    cross join years y
    cross join (values ('G'), ('F'), ('T')) s(sexe)
),
a as (select * from {{ ref('mart_abandon_province') }}),
eff as (
    select province_pcode_old, annee, sexe,
           sum(eleves) filter (where classe <> 'ENSEMBLE') as eleves
    from {{ ref('fct_effectifs') }}
    group by all
),
supply as (  -- schools, classrooms and teachers are published on the T rows only
    select province_pcode_old, annee, eleves as eleves_total, enseignants, salles, ecoles
    from {{ ref('fct_effectifs') }}
    where classe = 'ENSEMBLE' and sexe = 'T'
),
ctx as (
    select province_pcode_old, annee,
           max(value) filter (where indicator_id = 'ecoles_fermees_primaire') as ecoles_fermees,
           max(value) filter (where indicator_id = 'pdi_total') as pdi,
           max(value) filter (where indicator_id = 'pdi_enfants') as pdi_enfants,
           max(value) filter (where indicator_id = 'incidence_pauvrete') as pauvrete
    from {{ ref('fct_contexte') }}
    group by all
),
pop as (
    select province_pcode_old, annee,
           sum(pop_5_14) filter (where sexe = 'F') as f,
           sum(pop_5_14) filter (where sexe = 'M') as m,
           sum(pop_5_14) as t
    from {{ ref('int_pop_province_old') }}
    group by all
)
select
    g.province_pcode_old, g.province_nom, g.region13_pcode, g.region17_pcodes, g.est_scindee,
    g.annee, g.sexe,
    a0.abandon_cycle as y_abandon,
    a0.abandon_cycle_recalcule as y_abandon_recalcule,
    a1.abandon_cycle as abandon_lag1,
    a2.abandon_cycle as abandon_lag2,
    a1.abandon_cycle_recalcule as abandon_recalcule_lag1,
    a1.redoublement_cycle as redoublement_lag1,
    a1.part_classes_ecretees as part_ecretees_lag1,
    a1.promotion_cm1 as promotion_cm1_lag1,
    a1.ratio_effectif as ratio_effectif_lag1,
    e.eleves,
    round(s.eleves_total / nullif(s.enseignants, 0), 1) as eleves_par_maitre,
    round(s.eleves_total / nullif(s.salles, 0), 1) as eleves_par_salle,
    s.ecoles,
    round(case g.sexe when 'F' then pop.f when 'G' then pop.m else pop.t end) as pop_5_14,
    ctx.ecoles_fermees,
    round(ctx.ecoles_fermees / nullif(s.ecoles, 0) * 100, 2) as part_ecoles_fermees,
    ctx.pdi,
    ctx.pdi_enfants,
    round(ctx.pdi / nullif(pop.t, 0) * 1000, 1) as pdi_pour_1000_enfants_5_14,
    ctx.pauvrete,
    -- satellite: composite of year t-1, complete before the start of school year t
    ae.ae_pc1, ae.ae_pc2, ae.ae_pc3, ae.ae_pc4, ae.ae_pc5, ae.ae_pc6, ae.ae_pc7, ae.ae_pc8,
    case when g.annee <= 2022 then 'train' when g.annee = 2023 then 'test' else 'predict' end as split,
    a0.abandon_cycle is not null as label_disponible,
    '{{ var("version_table", "v3") }}' as version_table
from grid g
left join a a0 on a0.province_pcode_old = g.province_pcode_old and a0.annee = g.annee and a0.sexe = g.sexe
left join a a1 on a1.province_pcode_old = g.province_pcode_old and a1.annee = g.annee - 1 and a1.sexe = g.sexe
left join a a2 on a2.province_pcode_old = g.province_pcode_old and a2.annee = g.annee - 2 and a2.sexe = g.sexe
left join eff e on e.province_pcode_old = g.province_pcode_old and e.annee = g.annee and e.sexe = g.sexe
left join supply s on s.province_pcode_old = g.province_pcode_old and s.annee = g.annee
left join ctx on ctx.province_pcode_old = g.province_pcode_old and ctx.annee = g.annee
left join {{ ref('stg_alphaearth_province') }} ae
  on ae.province_pcode_old = g.province_pcode_old and ae.annee = g.annee - 1
left join pop on pop.province_pcode_old = g.province_pcode_old and pop.annee = g.annee
