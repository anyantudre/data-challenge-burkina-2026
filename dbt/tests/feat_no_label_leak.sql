-- The forecast year has no label, and lags never come from the same or a later year.
select * from {{ ref('feat_province_annee') }}
where (split = 'predict' and y_abandon is not null)
   or (split <> 'predict' and annee < 2025 and abandon_lag1 is not null and annee = 2017)
