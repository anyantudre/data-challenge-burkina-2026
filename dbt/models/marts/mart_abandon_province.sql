-- Primary-cycle dropout by former province, year and sex (target of the model).
-- v0: unweighted mean of grades CP1..CM1 (CM2 has no published dropout).
-- v1 will weight by grade enrolment (yearbook tables III.3 / VIII.3).
select
    province_pcode_old, annee, sexe,
    round(avg(taux_abandon), 2) as abandon_cycle,
    round(avg(taux_redoublement), 2) as redoublement_cycle,
    round(avg(case when est_ecrete then 1.0 else 0.0 end), 3) as part_classes_ecretees,
    max(case when classe = 'CM1' then taux_promotion end) as promotion_cm1,
    'moyenne_simple_cp1_cm1' as methode
from {{ ref('fct_flux_scolaire') }}
where classe in ('CP1', 'CP2', 'CE1', 'CE2', 'CM1')
group by all
