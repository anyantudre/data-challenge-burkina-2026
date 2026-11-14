select province_pcode_old, annee, sexe, count(*) as n
from {{ ref('feat_province_annee') }}
group by all
having count(*) > 1
