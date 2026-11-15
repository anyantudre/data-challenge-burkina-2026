PY ?= .venv/Scripts/python
DBT ?= ../.venv/Scripts/dbt

.PHONY: setup ingest features transform build test api web clean livraison model

setup:
	python -m venv .venv
	$(PY) -m pip install -r requirements.txt
	cd web && npm install

ingest:            ## bronze -> silver
	$(PY) -m pipeline.ingest.hdx_codab
	$(PY) -m pipeline.ingest.hdx_codps
	$(PY) -m pipeline.ingest.insd_annuaires
	$(PY) -m pipeline.ingest.worldpop
	$(PY) -m pipeline.ingest.dgess_excel
	$(PY) -m pipeline.ingest.dgess_flux
	$(PY) -m pipeline.ingest.dgess_flux_pdf
	$(PY) -m pipeline.ingest.dgess_effectifs
	$(PY) -m pipeline.ingest.dgess_flux_recalcule
	$(PY) -m pipeline.ingest.esu
	$(PY) -m pipeline.ingest.pdi
	$(PY) -m pipeline.ingest.contexte_regional
	$(PY) -m pipeline.ingest.forecast

features:          ## derived features (AlphaEarth PCA fitted on training years)
	$(PY) -m pipeline.features.alphaearth_pca

transform:         ## silver -> gold (dbt models + tests)
	cd dbt && $(DBT) build --profiles-dir .

build: ingest features transform

model:            ## dropout model: backtest selection, test score, forecast (MODEL_INPUT=path optional)
	$(PY) -m pipeline.model.entrainement $(MODEL_INPUT)

test:
	$(PY) -m pytest -q tests

api:
	$(PY) -m uvicorn api.main:app --reload --port 8000

web:
	cd web && npm run dev -- -p 3017

clean:
	rm -rf data/silver data/gold data/warehouse.duckdb dbt/target

livraison:        ## tables de travail pour le data scientist (VERSION=v0)
	$(PY) -m pipeline.export_livraison $(or $(VERSION),v0)
