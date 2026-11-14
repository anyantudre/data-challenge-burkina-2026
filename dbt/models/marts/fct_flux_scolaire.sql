-- Grain: former province x school year x grade x sex. Published DGESS rates.
-- taux_abandon is clipped at 0 by the producer (promotion absorbs the rest): est_ecrete flags it.
select pcode_old as province_pcode_old, annee, classe, sexe,
       taux_promotion, taux_redoublement, taux_abandon, est_ecrete, source
from {{ ref('stg_dgess_flux') }}
where level = 'province'
