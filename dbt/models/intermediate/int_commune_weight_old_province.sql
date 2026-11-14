-- Share of each former province carried by each commune, by surface.
-- Used to move province-level statistics from the former to the 2025 division.
-- A surface weight is a rough proxy for population; units that depend on it are flagged.
with c as (
    select
        s.commune_pcode,
        s.province_pcode,
        s.region_pcode,
        s.province_pcode_old_from_commune as province_pcode_old,
        a.area_sqkm
    from {{ ref('stg_admin_commune') }} s
    join {{ ref('stg_admin_area') }} a
        on a.level = 'commune' and a.pcode = s.commune_pcode
),

split as (
    -- a former province is "split" when its communes now sit in more than one province
    select province_pcode_old, count(distinct province_pcode) > 1 as is_split
    from c
    group by 1
)

select
    c.*,
    c.area_sqkm / sum(c.area_sqkm) over (partition by c.province_pcode_old) as weight,
    split.is_split
from c
join split using (province_pcode_old)
