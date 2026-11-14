-- One row per commune (2025 division) with its former codes.
select
    commune_pcode,
    commune_name,
    province_pcode,
    province_name,
    region_pcode,
    region_name,
    commune_pcode_old,
    left(commune_pcode_old, 6) as province_pcode_old_from_commune,
    province_pcode_old,
    province_name_old,
    region_pcode_old,
    region_name_old
from read_parquet('{{ var("silver") }}/crosswalk_commune.parquet')
