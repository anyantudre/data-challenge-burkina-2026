-- Grain: former province x transition (annee_debut -> annee) x grade x sex.
-- Published DGESS rates; taux_abandon is clipped at 0 by the producer (est_ecrete).
-- The signed rate rebuilt from enrolment sits next to it (taux_abandon_recalc).
select f.pcode_old as province_pcode_old, f.annee, f.annee_debut, f.classe, f.sexe,
       f.taux_promotion, f.taux_redoublement, f.taux_abandon, f.est_ecrete,
       r.taux_abandon_recalc, r.ratio_effectif, f.source
from {{ ref('stg_dgess_flux') }} f
left join {{ ref('stg_dgess_flux_recalcule') }} r
  on r.pcode_old = f.pcode_old and r.annee = f.annee and r.classe = f.classe and r.sexe = f.sexe
where f.level = 'province'
