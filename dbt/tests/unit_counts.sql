-- The 2025 division has 17 regions, 47 provinces and 351 communes.
select level, count(*) as n
from {{ ref('dim_unit') }}
group by level
having (level = 'region' and n <> 17)
    or (level = 'province' and n <> 47)
    or (level = 'commune' and n <> 351)
    or (level = 'region13' and n <> 13)
