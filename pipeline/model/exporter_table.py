"""Export the feature table built by dbt to data/gold/feat_province_annee.parquet.

This is the table `make model` reads by default (pipeline/model/contrat.py looks at the gold file
first, then at the delivery folders). Rows are sorted by key so that two runs on the same data
give the same file.

Usage: python -m pipeline.model.exporter_table
"""

from __future__ import annotations

from pathlib import Path

import duckdb

from pipeline.common.bronze import DATA, GOLD

TABLE = "feat_province_annee"


def run(warehouse: Path = DATA / "warehouse.duckdb", out: Path = GOLD / f"{TABLE}.parquet") -> int:
    if not warehouse.exists():
        raise FileNotFoundError(f"{warehouse} absent : lancer d'abord make transform")
    out.parent.mkdir(parents=True, exist_ok=True)
    target = out.as_posix().replace("'", "''")
    with duckdb.connect(str(warehouse), read_only=True) as con:
        con.execute(f"copy (select * from {TABLE} order by province_pcode_old, annee, sexe) "
                    f"to '{target}' (format parquet)")
        n = con.execute(f"select count(*) from {TABLE}").fetchone()[0]
    return int(n)


if __name__ == "__main__":
    print(f"{GOLD / (TABLE + '.parquet')} : {run()} lignes")
