-- Promotion + repetition + dropout = 100 for CP1..CM1 (as published by the DGESS).
select * from {{ ref('fct_flux_scolaire') }}
where classe <> 'CM2' and abs(taux_promotion + taux_redoublement + taux_abandon - 100) > 0.3
