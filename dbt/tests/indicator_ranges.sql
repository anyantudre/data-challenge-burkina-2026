-- Values that cannot be true for their indicator.
select indicator_id, level, pcode, year, value
from {{ ref('fct_indicator') }}
where value < 0
   or (indicator_id like 'part_%' and value > 100)
   or (indicator_id like '%share%' and value > 100)
   or (indicator_id = 'eleves_par_maitre_primaire' and value not between 10 and 150)
   or ((indicator_id like 'taux_%' or indicator_id like 'tb%') and value > 200)
