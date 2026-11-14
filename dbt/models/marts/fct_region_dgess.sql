-- Grain: former region (or national 'BF') x school year x indicator x sex x breakdown.
select * from {{ ref('stg_dgess_region') }}
