-- DGESS yearbooks, rates read from the PDFs (100 % identical to the Data Pack CSV twins).
-- The yearbook of school year N publishes the flows of the transition N-1 -> N:
-- annee = N (yearbook), annee_debut = N-1 (school year during which pupils dropped out).
select
    level,
    pcode_old,
    cast(annee as integer) as annee,
    cast(annee as integer) - 1 as annee_debut,
    classe,
    sexe,
    cast(taux_promotion as double) as taux_promotion,
    cast(taux_redoublement as double) as taux_redoublement,
    cast(taux_abandon as double) as taux_abandon,
    est_ecrete,
    source
from read_parquet('{{ var("silver") }}/dgess_flux_pdf.parquet')
