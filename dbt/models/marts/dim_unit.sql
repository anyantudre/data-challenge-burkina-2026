-- Every administrative unit: the 2025 division (17 regions, 47 provinces, 351 communes)
-- and the 13 former regions (level region13, prefixed codes: their HDX codes collide with
-- the 2025 region codes).
select distinct
    'region' as level, region_pcode as pcode, region_name as name,
    null::varchar as region_pcode, null::varchar as region_name,
    null::varchar as province_pcode, null::varchar as province_name,
    region_name_old as former_region_name, null::varchar as former_province_name
from {{ ref('stg_admin_commune') }}
union all
select distinct
    'province', province_pcode, province_name,
    region_pcode, region_name, null, null,
    region_name_old, province_name_old
from {{ ref('stg_admin_commune') }}
union all
select
    'commune', commune_pcode, commune_name,
    region_pcode, region_name, province_pcode, province_name,
    region_name_old, province_name_old
from {{ ref('stg_admin_commune') }}
union all
select distinct
    'region13', 'R13_' || region_pcode_old, region_name_old,
    null, null, null, null,
    region_name_old, null
from {{ ref('stg_admin_commune') }}
