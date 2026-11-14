PY ?= .venv/Scripts/python
DBT ?= ../.venv/Scripts/dbt

.PHONY: setup ingest transform build test api web clean

setup:
	python -m venv .venv
	$(PY) -m pip install -r requirements.txt
	cd web && npm install

ingest:            ## bronze -> silver
	$(PY) -m pipeline.ingest.hdx_codab
	$(PY) -m pipeline.ingest.hdx_codps

transform:         ## silver -> gold (dbt models + tests)
	cd dbt && $(DBT) build --profiles-dir .

build: ingest transform

test:
	$(PY) -m pytest -q tests

api:
	$(PY) -m uvicorn api.main:app --reload --port 8000

web:
	cd web && npm run dev -- -p 3017

clean:
	rm -rf data/silver data/gold data/warehouse.duckdb dbt/target
