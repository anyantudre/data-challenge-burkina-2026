-- 45 former provinces x 6 grades x 3 sexes for every yearbook (2017/18 to 2024/25).
select annee, count(*) as n
from {{ ref('fct_flux_scolaire') }}
group by annee
having count(*) <> 45 * 6 * 3
