-- Main challenge file (DGESS Excel), 13 former regions + national, 2015/16-2024/25.
select
    region_pcode_old,
    cast(annee as integer) as annee,
    indicator_id,
    sexe,
    statut,
    milieu,
    classe,
    cast(value as double) as value,
    source
from read_parquet('{{ var("silver") }}/dgess_region.parquet')
