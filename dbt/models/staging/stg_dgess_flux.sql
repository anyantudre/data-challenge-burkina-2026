-- DGESS yearbooks: promotion / repetition / dropout rates by former province, grade and sex.
-- annee = start year of the yearbook's school year (2024 = 2024/25).
select
    level,
    pcode_old,
    cast(annee as integer) as annee,
    classe,
    sexe,
    cast(taux_promotion as double) as taux_promotion,
    cast(taux_redoublement as double) as taux_redoublement,
    cast(taux_abandon as double) as taux_abandon,
    est_ecrete,
    source
from read_parquet('{{ var("silver") }}/dgess_flux.parquet')
