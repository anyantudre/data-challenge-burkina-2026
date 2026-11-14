"""Annual refresh: ingest every source, rebuild the warehouse, run the quality checks.

Each task calls the same entry point as the Makefile (`make ingest`, `make transform`,
`make test`), so the DAG and a local run produce the same data.
"""

from __future__ import annotations

from datetime import datetime

from airflow.decorators import dag
from airflow.operators.bash import BashOperator

REPO = "/opt/decrochage-bf"
PY = "python -m"

# source -> module; downloads are independent, the DGESS parsers need the crosswalk first
DOWNLOADS = {
    "hdx_codab": "pipeline.ingest.hdx_codab",
    "hdx_codps": "pipeline.ingest.hdx_codps",
    "worldpop": "pipeline.ingest.worldpop",
}
NEEDS_CROSSWALK = {
    "insd_annuaires": "pipeline.ingest.insd_annuaires",
    "dgess_excel": "pipeline.ingest.dgess_excel",
    "dgess_flux": "pipeline.ingest.dgess_flux",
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
    others = [task(f"ingest_{k}", f"{PY} {m}") for k, m in DOWNLOADS.items() if k != "hdx_codab"]
    dependent = [task(f"ingest_{k}", f"{PY} {m}") for k, m in NEEDS_CROSSWALK.items()]
    transform = task("dbt_build", "cd dbt && dbt build --profiles-dir .")
    tests = task("python_tests", f"{PY} pytest -q tests")

    boundaries >> dependent
    [*others, *dependent] >> transform >> tests


decrochage_pipeline()
