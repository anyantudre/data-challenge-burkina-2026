-- Former province (45) x 2025 province (47). poids = share of the former province's
-- school-age population (WorldPop 5-14, 2024) living in the 2025 province.
-- 1.0 everywhere except the two split provinces (Soum, Tapoa).
with c as (
    select s.province_pcode_old_from_commune as province_pcode_old, s.province_pcode, s.region_pcode,
           sum(w.population) as pop
    from {{ ref('stg_admin_commune') }} s
    join {{ ref('stg_worldpop_commune') }} w using (commune_pcode)
    where w.year = 2024 and w.age_from >= 5 and w.age_to <= 14
    group by all
)
select province_pcode_old, province_pcode, region_pcode,
       round(pop / sum(pop) over (partition by province_pcode_old), 4) as poids
from c
