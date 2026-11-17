# Virtual environments keep their programs in Scripts/ on Windows and bin/ elsewhere.
ifeq ($(OS),Windows_NT)
BIN := Scripts
else
BIN := bin
endif
PY ?= .venv/$(BIN)/python
DBT ?= ../.venv/$(BIN)/dbt
# Mooré machine translation and speech run in their own environments (GPU, local only)
MOORE_PY ?= .venv-moore/$(BIN)/python
TTS_PY ?= .venv-tts/$(BIN)/python

.PHONY: setup ingest features alphaearth forecast transform transform-forecast build feat model residus \
        demo all fiches corpus audio-mt audio-tts ui-mos serve-bundle test test-web api web clean livraison

setup:
	python -m venv .venv
	$(PY) -m pip install -r requirements.txt
	cd web && npm install

# --------------------------------------------------------------------------- one command

all:               ## whole chain: sources -> silver -> warehouse -> model -> served forecast
	$(MAKE) ingest
	$(MAKE) features
	$(MAKE) demo

demo:              ## same chain from the cleaned data already in data/silver (no download, no parsing)
	$(MAKE) forecast
	$(MAKE) transform
	$(MAKE) model
	$(MAKE) forecast
	$(MAKE) transform-forecast
	$(MAKE) residus

# --------------------------------------------------------------------------- steps

ingest:            ## bronze -> silver (sources only; the model forecast comes later, see `forecast`)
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

features:          ## derived features (AlphaEarth PCA fitted on training years)
	$(PY) -m pipeline.common.alphaearth_cache
	$(PY) -m pipeline.features.alphaearth_pca

alphaearth:        ## refresh the AlphaEarth cache from Earth Engine (account and EE_PROJECT needed)
	$(PY) -m pipeline.ingest.alphaearth

forecast:          ## data/gold/forecast_province.parquet -> silver (an empty table when the model has not run)
	$(PY) -m pipeline.ingest.forecast

transform:         ## silver -> gold (dbt models + tests)
	cd dbt && $(DBT) build --profiles-dir .

transform-forecast: ## rebuild only what reads the forecast (fct_indicator and the regions)
	cd dbt && $(DBT) build --profiles-dir . --select stg_forecast_province+

build: ingest features forecast transform

feat:              ## feature table of the warehouse -> data/gold/feat_province_annee.parquet
	$(PY) -m pipeline.model.exporter_table

model: feat        ## dropout model: backtest selection, test score, forecast (MODEL_INPUT=path optional)
	$(PY) -m pipeline.model.entrainement $(MODEL_INPUT)

residus:           ## backtest residual quantiles of the forecast interval (checked against the model)
	$(PY) -m pipeline.model.exporter_residus $(MODEL_INPUT)

# --------------------------------------------------------------------------- products

fiches:            ## French texts of the audio fiches (data/gold/audio/*.json)
	$(PY) -m pipeline.fiches.generer_fiches

corpus:            ## documentation corpus of the assistant (data/gold/assistant/corpus.jsonl)
	$(PY) -m pipeline.assistant.construire_corpus

audio-mt:          ## Mooré translation of the fiches (local GPU, MOORE_PY)
	$(MOORE_PY) -m pipeline.fiches.audio_moore mt

audio-tts:         ## Mooré synthetic voice of the fiches (local GPU, TTS_PY)
	$(TTS_PY) -m pipeline.fiches.audio_moore tts

ui-mos:            ## Mooré interface strings (machine translation, not reviewed)
	$(MOORE_PY) -m pipeline.moore.traduire_ui

serve-bundle:      ## serving package for the hosted API (never committed)
	$(PY) scripts/export_serving.py

livraison:         ## tables de travail pour le data scientist (VERSION=v0)
	$(PY) -m pipeline.export_livraison $(or $(VERSION),v0)

# --------------------------------------------------------------------------- checks and local run

test:
	$(PY) -m pytest -q tests

test-web:
	cd web && npm run test

api:
	$(PY) -m uvicorn api.main:app --reload --port 8000

web:
	cd web && npm run dev -- -p 3017

clean:
	rm -rf data/silver data/gold data/warehouse.duckdb dbt/target
