-- Former provinces (45): stable key of every DGESS series. Region before and after the
-- 2025 reform are attributes; a split province maps to several 2025 provinces.
select
    province_pcode_old_from_commune as province_pcode_old,
    -- HDX ships some former names with a broken encoding: use the 2025 name when the
    -- province was not split (same territory), else the former name (ASCII: Soum, Tapoa).
    case when count(distinct province_pcode) = 1 then min(province_name)
         else min(province_name_old) end as province_nom,
    min(region_pcode_old) as region13_pcode,
    min(region_name_old) as region13_nom,
    string_agg(distinct region_pcode, ',' order by region_pcode) as region17_pcodes,
    string_agg(distinct province_pcode, ',' order by province_pcode) as provinces_2025,
    count(distinct province_pcode) > 1 as est_scindee
from {{ ref('stg_admin_commune') }}
group by 1
