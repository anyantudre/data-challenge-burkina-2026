-- DGESS yearbooks: pupils and repeaters by grade; schools, classrooms and teachers on the
-- classe = ENSEMBLE, sexe = T rows. annee = school year of the yearbook (start year).
select
    level, pcode_old, cast(annee as integer) as annee, classe, sexe,
    cast(eleves as bigint) as eleves, cast(redoublants as bigint) as redoublants,
    cast(ecoles as bigint) as ecoles, cast(salles as bigint) as salles,
    cast(groupes_pedagogiques as bigint) as groupes_pedagogiques,
    cast(enseignants as bigint) as enseignants, source
from read_parquet('{{ var("silver") }}/dgess_effectifs.parquet')
