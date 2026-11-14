-- WorldPop 5-14 by former province (communes are unchanged by the 2025 reform).
select s.province_pcode_old_from_commune as province_pcode_old, w.year as annee, w.sex as sexe,
       sum(w.population) as pop_5_14
from {{ ref('stg_worldpop_commune') }} w
join {{ ref('stg_admin_commune') }} s using (commune_pcode)
where w.age_from >= 5 and w.age_to <= 14
group by all
