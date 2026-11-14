-- Grain: former province x school year x grade x sex (pupils, repeaters).
-- Schools, classrooms and teachers sit on the classe = ENSEMBLE, sexe = T rows.
select pcode_old as province_pcode_old, annee, classe, sexe, eleves, redoublants,
       ecoles, salles, groupes_pedagogiques, enseignants, source
from {{ ref('stg_dgess_effectifs') }}
where level = 'province'
