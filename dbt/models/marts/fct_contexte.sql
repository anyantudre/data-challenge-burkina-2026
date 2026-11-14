-- Context by former province x school year x indicator, as known at the start of year `annee`.
--   ecoles_fermees_primaire : primary schools closed for insecurity (INSD regional yearbooks,
--       ESU reports), calendar year `annee` taken as the situation at the start of school year annee.
--   pdi_total, pdi_enfants : internally displaced persons (CONASUR), last situation dated on or
--       before 31 October of `annee`.
--   incidence_pauvrete : poverty incidence 2019 (regional poverty profiles), same value every
--       year; the regional value is used where the province is not published.
with geo as (
    select commune_pcode, province_pcode_old_from_commune as province_pcode_old, region_pcode_old
    from {{ ref('stg_admin_commune') }}
),
years as (select annee from range(2016, 2025) t(annee)),

fermees as (
    select g.province_pcode_old, c.year as annee, 'ecoles_fermees_primaire' as indicator_id,
           sum(c.value) as value, count(*) as n_communes
    from {{ ref('stg_insd_commune') }} c
    join geo g on g.commune_pcode = c.commune_pcode
    where c.indicator = 'ecoles_fermees_primaire' and c.sex = 'T'
    group by all
),

pdi_dates as (
    select y.annee, max(p.date_situation) as date_situation
    from years y
    join read_parquet('{{ var("silver") }}/pdi_commune.parquet') p
      on p.date_situation <= make_date(y.annee, 10, 31)
    group by y.annee
),
pdi as (
    select g.province_pcode_old, d.annee,
           sum(p.pdi_total) as pdi_total, sum(p.pdi_enfants) as pdi_enfants, count(*) as n_communes,
           min(d.date_situation) as date_situation
    from pdi_dates d
    join read_parquet('{{ var("silver") }}/pdi_commune.parquet') p on p.date_situation = d.date_situation
    join geo g on g.commune_pcode = p.commune_pcode
    group by all
),

pauvrete_src as (
    select level, pcode_old, value
    from read_parquet('{{ var("silver") }}/contexte_province.parquet')
    where indicator = 'incidence_pauvrete' and level in ('province', 'region')
),
provinces as (
    select distinct province_pcode_old, region_pcode_old from geo
),
pauvrete as (
    select p.province_pcode_old,
           coalesce(pp.value, pr.value) as value,
           pp.value is null and pr.value is not null as depuis_region
    from provinces p
    left join pauvrete_src pp on pp.level = 'province' and pp.pcode_old = p.province_pcode_old
    left join pauvrete_src pr on pr.level = 'region' and pr.pcode_old = p.region_pcode_old
)

select province_pcode_old, annee, indicator_id, value, n_communes, false as depuis_region, null::date as date_situation
from fermees
union all
select province_pcode_old, annee, 'pdi_total', pdi_total, n_communes, false, date_situation from pdi
union all
select province_pcode_old, annee, 'pdi_enfants', pdi_enfants, n_communes, false, date_situation from pdi
union all
select p.province_pcode_old, y.annee, 'incidence_pauvrete', p.value, null, p.depuis_region, null
from pauvrete p cross join years y
where p.value is not null
