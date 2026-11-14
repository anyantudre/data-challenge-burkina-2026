-- Provinces add up to the national pupils of the main DGESS Excel (2018 to 2024).
with p as (
    select annee, sum(eleves) as eleves
    from {{ ref('fct_effectifs') }}
    where classe = 'ENSEMBLE' and sexe = 'T'
    group by annee
),
x as (
    select annee, value
    from {{ ref('fct_region_dgess') }}
    where region_pcode_old = 'BF' and indicator_id = 'effectif_primaire' and sexe = 'T'
      and statut = 'ENSEMBLE' and milieu = 'ENSEMBLE' and classe = 'ENSEMBLE'
)
select p.annee, p.eleves, x.value
from p join x using (annee)
where p.annee >= 2018 and abs(p.eleves - x.value) > 0.001 * x.value
