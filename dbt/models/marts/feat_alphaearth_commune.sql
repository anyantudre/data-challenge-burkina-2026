-- AlphaEarth embeddings (64 bands) averaged per commune and year: model features,
-- not map indicators. PCA is fitted later, on training years only.
select *
from read_parquet('{{ var("silver") }}/alphaearth_commune.parquet')
