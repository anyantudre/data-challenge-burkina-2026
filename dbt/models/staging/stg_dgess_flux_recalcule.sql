-- Signed flows rebuilt from enrolment and repeaters (UNESCO reconstructed cohort).
-- annee = end of the transition (same convention as the published rates).
select pcode_old, cast(annee as integer) as annee, cast(annee_depart as integer) as annee_debut,
       classe, sexe, taux_promotion_recalc, taux_redoublement_recalc, taux_abandon_recalc, ratio_effectif
from read_parquet('{{ var("silver") }}/dgess_flux_recalcule.parquet')
