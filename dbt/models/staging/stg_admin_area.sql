-- Official surface of every unit, all levels.
select 'region' as level, pcode, name, cast(area_sqkm as double) as area_sqkm
from read_parquet('{{ var("silver") }}/admin_region.parquet')
union all
select 'province', pcode, name, cast(area_sqkm as double)
from read_parquet('{{ var("silver") }}/admin_province.parquet')
union all
select 'commune', pcode, name, cast(area_sqkm as double)
from read_parquet('{{ var("silver") }}/admin_commune.parquet')
