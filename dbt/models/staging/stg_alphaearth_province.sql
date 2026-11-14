-- AlphaEarth satellite embeddings per former province, PCA fitted on training years only
-- (pipeline/features/alphaearth_pca.py). annee = calendar year of the satellite composite.
select * from read_parquet('{{ var("silver") }}/alphaearth_province_pca.parquet')
