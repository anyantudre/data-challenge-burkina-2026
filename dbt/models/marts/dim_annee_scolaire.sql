select
    annee,
    annee || '/' || right(cast(annee + 1 as varchar), 2) as libelle,
    annee + 1 as session_cep
from range(2013, 2031) t(annee)
