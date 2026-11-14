"""Yearly refresh: ingest public sources, rebuild the warehouse, run quality checks.

Each task calls the same entry points as the Makefile, so the DAG and a local run
produce the same data.
"""

from __future__ import annotations

from datetime import datetime

from airflow.decorators import dag
from airflow.operators.bash import BashOperator

REPO = "/opt/decrochage-bf"


@dag(
    dag_id="decrochage_pipeline",
    schedule="@monthly",
    start_date=datetime(2026, 11, 1),
    catchup=False,
    tags=["decrochage"],
)
def decrochage_pipeline():
    boundaries = BashOperator(task_id="ingest_boundaries", bash_command=f"cd {REPO} && python -m pipeline.ingest.hdx_codab")
    population = BashOperator(task_id="ingest_population", bash_command=f"cd {REPO} && python -m pipeline.ingest.hdx_codps")
    transform = BashOperator(task_id="dbt_build", bash_command=f"cd {REPO}/dbt && dbt build --profiles-dir .")
    api_tests = BashOperator(task_id="api_tests", bash_command=f"cd {REPO} && python -m pytest -q tests")

    [boundaries, population] >> transform >> api_tests


decrochage_pipeline()
