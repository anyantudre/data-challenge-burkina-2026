-- Every administrative unit of the 2025 division, with its parents and former names.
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
