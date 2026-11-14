-- The year to forecast has no label; a lag never equals the label year (checked on the grid).
select f.*
from {{ ref('feat_province_annee') }} f
left join {{ ref('mart_abandon_province') }} a
  on a.province_pcode_old = f.province_pcode_old and a.annee = f.annee - 1 and a.sexe = f.sexe
where (f.split = 'predict' and f.y_abandon is not null)
   or (f.abandon_lag1 is distinct from a.abandon_cycle)
