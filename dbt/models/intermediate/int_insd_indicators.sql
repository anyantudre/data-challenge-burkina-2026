-- Education indicators from the INSD yearbooks, in the 2025 division.
--   counts by commune, summed to province / region only when every commune has a value;
--   rates by former province, copied to the 2025 province(s) it became.
with c as (
    select * from {{ ref('stg_insd_commune') }}
),

geo as (
    select commune_pcode, province_pcode, region_pcode from {{ ref('stg_admin_commune') }}
),

n_communes as (
    select 'province' as level, province_pcode as pcode, count(*) as n from geo group by 1, 2
    union all
    select 'region', region_pcode, count(*) from geo group by 1, 2
),

commune_counts as (
    select commune_pcode as pcode, year,
           max(value) filter (where indicator = 'effectif_primaire' and sex = 'T') as eff,
           max(value) filter (where indicator = 'effectif_primaire' and sex = 'F') as eff_f,
           max(value) filter (where indicator = 'enseignants_primaire' and sex = 'T') as ens,
           max(value) filter (where indicator = 'ecoles_fermees_primaire' and sex = 'T') as fermees
    from c
    group by all
),

commune_parent as (
    select commune_pcode, 'province' as level, province_pcode as parent from geo
    union all
    select commune_pcode, 'region', region_pcode from geo
),

rolled as (
    select p.level, p.parent as pcode, cc.year,
           sum(cc.eff) as eff, count(cc.eff) as n_eff,
           sum(cc.eff_f) as eff_f, count(cc.eff_f) as n_eff_f,
           sum(cc.ens) as ens, count(cc.ens) as n_ens
    from commune_counts cc
    join commune_parent p on p.commune_pcode = cc.pcode
    group by all
),

counts as (
    select 'commune' as level, pcode, year, eff, eff_f, ens, fermees from commune_counts
    union all
    select r.level, r.pcode, r.year,
           case when r.n_eff = n.n then r.eff end,
           case when r.n_eff_f = n.n then r.eff_f end,
           case when r.n_ens = n.n then r.ens end,
           null
    from rolled r join n_communes n using (level, pcode)
),

count_rows as (
    select level, pcode, year, 'effectif_primaire' as indicator_id, eff as value from counts
    union all
    -- rows where girls exceed the total come from misaligned table lines: dropped
    select level, pcode, year, 'part_filles_primaire', round(100 * eff_f / eff, 2)
    from counts where eff > 0 and eff_f <= eff
    union all
    -- outside 10-150 pupils per teacher the two tables do not describe the same schools
    select level, pcode, year, 'eleves_par_maitre_primaire', round(eff / ens, 1)
    from counts where ens > 0 and eff / ens between 10 and 150
    union all
    select level, pcode, year, 'ecoles_fermees_primaire', fermees from counts
),

old_to_new as (
    select distinct province_pcode_old, province_pcode, is_split
    from {{ ref('int_commune_weight_old_province') }}
),

rate_rows as (
    select 'province' as level, m.province_pcode as pcode, p.year,
           p.indicator || case p.sex when 'F' then '_filles' when 'M' then '_garcons' else '' end as indicator_id,
           p.value, m.is_split as is_estimated
    from {{ ref('stg_insd_province_old') }} p
    join old_to_new m using (province_pcode_old)
    where p.indicator in ('taux_achevement_primaire', 'tbs_primaire', 'tba_primaire', 'taux_achevement_post_primaire')
)

select level, pcode, year, indicator_id, value, false as is_estimated
from count_rows where value is not null
union all
select level, pcode, year, indicator_id, value, is_estimated from rate_rows
