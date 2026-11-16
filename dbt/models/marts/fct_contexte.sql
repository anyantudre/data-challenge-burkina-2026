-- Context by former province x year x indicator. Each row is a real observation: nothing is
-- carried forward here (feat_province_annee does the "last known at the start of year t" join).
--   ecoles_fermees_primaire : primary schools closed for insecurity, from the INSD regional
--       yearbooks (communes summed by former province). The yearbooks cite the ESU reports as
--       their source; the ESU reports themselves (silver/esu_fermetures) are not used in dbt.
--       `annee` = calendar year of the yearbook figure. For school year t, the situation known
--       at the start of the year is the one of t-1 (join done in feat_province_annee).
--   pdi_total, pdi_enfants : internally displaced persons (CONASUR), last situation dated on or
--       before 31 October of `annee`. A year without a newer situation than the year before is
--       not repeated: the series stops at its last real year (2023, situation of March 2023).
--   incidence_pauvrete : poverty incidence 2019 (regional poverty profiles), ONE value per
--       province, annee = annee_reference = 2019; the regional value is used where the province
--       is not published.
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

pdi_dates_all as (
    select y.annee, max(p.date_situation) as date_situation
    from years y
    join read_parquet('{{ var("silver") }}/pdi_commune.parquet') p
      on p.date_situation <= make_date(y.annee, 10, 31)
    group by y.annee
),
pdi_dates as (  -- keep a year only when it brings a newer situation than the year before
    select annee, date_situation
    from (select annee, date_situation,
                 lag(date_situation) over (order by annee) as date_precedente
          from pdi_dates_all)
    where date_precedente is null or date_situation > date_precedente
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

select province_pcode_old, annee, indicator_id, value, n_communes, false as depuis_region,
       null::date as date_situation, annee as annee_reference
from fermees
union all
select province_pcode_old, annee, 'pdi_total', pdi_total, n_communes, false, date_situation, annee from pdi
union all
select province_pcode_old, annee, 'pdi_enfants', pdi_enfants, n_communes, false, date_situation, annee from pdi
union all
select province_pcode_old, 2019, 'incidence_pauvrete', value, null, depuis_region, null, 2019
from pauvrete
where value is not null
