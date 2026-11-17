"""Annual refresh: ingest every source, rebuild the warehouse, train the model, publish the forecast.

Each task calls the same entry point as the Makefile (`make ingest`, `make transform`,
`make model`, `make forecast`, `make transform-forecast`, `make residus`, `make test`), in the
same order as `make all`, so the DAG and a local run produce the same data.
"""

from __future__ import annotations

from datetime import datetime

from airflow.decorators import dag
from airflow.models.baseoperator import chain
from airflow.operators.bash import BashOperator

REPO = "/opt/decrochage-bf"
PY = "python -m"
DBT = "cd dbt && dbt build --profiles-dir ."

# source -> module; the boundaries (COD-AB) come first: the crosswalk and the communes of the
# other sources come from them. WorldPop is summed over the COD-AB communes and compared with
# COD-PS, so it runs after both.
DOWNLOADS = {
    "hdx_codab": "pipeline.ingest.hdx_codab",
    "hdx_codps": "pipeline.ingest.hdx_codps",
}
AFTER_BOUNDARIES_AND_CODPS = {
    "worldpop": "pipeline.ingest.worldpop",
}
NEEDS_CROSSWALK = {
    "insd_annuaires": "pipeline.ingest.insd_annuaires",
    "dgess_excel": "pipeline.ingest.dgess_excel",
    "dgess_flux": "pipeline.ingest.dgess_flux",
}
# parsers run one after the other, in the Makefile order (some read the tables of the previous ones)
SEQUENTIAL = {
    "dgess_flux_pdf": "pipeline.ingest.dgess_flux_pdf",
    "dgess_effectifs": "pipeline.ingest.dgess_effectifs",
    "dgess_flux_recalcule": "pipeline.ingest.dgess_flux_recalcule",
    "esu": "pipeline.ingest.esu",
    "pdi": "pipeline.ingest.pdi",
    "contexte_regional": "pipeline.ingest.contexte_regional",
}


@dag(
    dag_id="decrochage_pipeline",
    schedule="@yearly",
    start_date=datetime(2026, 11, 1),
    catchup=False,
    tags=["decrochage"],
)
def decrochage_pipeline():
    def task(name: str, cmd: str) -> BashOperator:
        return BashOperator(task_id=name, bash_command=f"cd {REPO} && {cmd}")

    boundaries = task("ingest_hdx_codab", f"{PY} {DOWNLOADS['hdx_codab']}")
    codps = task("ingest_hdx_codps", f"{PY} {DOWNLOADS['hdx_codps']}")
    population = [task(f"ingest_{k}", f"{PY} {m}") for k, m in AFTER_BOUNDARIES_AND_CODPS.items()]
    dependent = [task(f"ingest_{k}", f"{PY} {m}") for k, m in NEEDS_CROSSWALK.items()]
    parsers = [task(f"ingest_{k}", f"{PY} {m}") for k, m in SEQUENTIAL.items()]
    features = task("features_alphaearth_pca",
                    f"{PY} pipeline.common.alphaearth_cache && {PY} pipeline.features.alphaearth_pca")
    # the warehouse is built once with the forecast on hand (empty on a fresh copy), then the
    # model runs on the new feature table and only the forecast-dependent models are rebuilt
    forecast_before = task("forecast_previous", f"{PY} pipeline.ingest.forecast")
    transform = task("dbt_build", DBT)
    feat = task("export_feature_table", f"{PY} pipeline.model.exporter_table")
    model = task("model_train_and_forecast", f"{PY} pipeline.model.entrainement")
    forecast = task("forecast_ingest", f"{PY} pipeline.ingest.forecast")
    transform_forecast = task("dbt_build_forecast", f"{DBT} --select stg_forecast_province+")
    residus = task("model_residuals", f"{PY} pipeline.model.exporter_residus")
    tests = task("python_tests", f"{PY} pytest -q tests")

    boundaries >> dependent
    for t in population:
        [boundaries, codps] >> t
    [codps, *population, *dependent] >> parsers[0]
    chain(*parsers, features, forecast_before, transform, feat, model, forecast, transform_forecast,
          residus, tests)


decrochage_pipeline()
