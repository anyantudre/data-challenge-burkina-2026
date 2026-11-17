# INSD regional statistical yearbooks 2024 (education tables)

**Publisher:** INSD Burkina Faso, regional directorates. Published May 2026.
**Listing page:** https://www.insd.bf/fr/statistiques/autres-statitiques/annuaires-statistiques-regionaux
**Licence:** licence non précisée par le producteur (public statistical publication of INSD, cited by producer, title and year).
**Coverage:** the former 13 regions. Most series run from 2014/15 to 2023/24.
**Module:** `pipeline/ingest/insd_annuaires.py` (`python -m pipeline.ingest.insd_annuaires`)

## Files

There is one PDF per former region. The exact URLs are in `FILES` / `URLS` in the module. They all live under
`https://www.insd.bf/sites/default/files/2026-05/`. `fetch()` stores them in
`data/bronze/insd_annuaires/annuaire_2024_<region>.pdf` and records each one in `manifest.json`.

The education tables are in chapter 02.04. The tables come from the DREPPNF reports
(primary) and the DRESFP reports (post-primary and secondary).

## Outputs (data/silver)

| file | grain |
|---|---|
| `insd_education_commune.parquet` | region_old, province_old, province_pcode_old, commune_name_raw, commune_pcode, year, year_label, indicator, sex, value, source_file, page, table_title |
| `insd_education_province.parquet` | region_old, province_old, province_pcode_old, year, year_label, indicator, sex, value, source_file, page, table_title |
| `insd_education_parse_log.json` | run report, every skipped line or value, failed commune-sum checks |
| `insd_education_raw.parquet` | cache of the PDF parse (about 6 min with 4 workers); `--reparse` rebuilds it |

- `year` is the first year of the school year: 2023 means 2023/24.
  - Exam tables (CEP) give the session year Y, which closes school year Y-1/Y, so `year = Y-1`.
  - The closed-school tables of some regions give calendar years (2020 to 2024). There `year` is the calendar year as printed. Check `year_label`.
- `sex` is F, M or T. Tables broken down by public/private status produce `<indicator>` (T,
  from the "Ensemble" row), `<indicator>_public` and `<indicator>_prive`.
- The province file holds two kinds of rows: province-level tables (rates, CEP) and the province
  total rows printed inside the commune tables.

### Indicators

| id | level | note |
|---|---|---|
| effectif_primaire (+ _public/_prive) | commune | pupils, primary |
| enseignants_primaire (+ _public/_prive) | commune | teachers, primary |
| ecoles_primaire (+ _public/_prive) | commune | number of primary schools |
| effectif_post_primaire (+ _public/_prive) | commune | general education |
| effectif_secondaire (+ _public/_prive) | commune | general education |
| enseignants_post_primaire_secondaire | commune | general education |
| ecoles_fermees_primaire (+ _public/_prive) | commune | closed for insecurity |
| ecoles_fermees_post_primaire (+ _public/_prive) | commune | general, technical and vocational establishments closed for insecurity |
| tba_primaire, tbs_primaire, taux_achevement_primaire | province | % |
| tbs_post_primaire, tbs_secondaire, taux_achevement_post_primaire, taux_achevement_secondaire | province | % |
| presentes_cep, admis_cep | province (commune in some regions) | counts |
| taux_admis_cep | province (commune in some regions) | % of candidates admitted |

The yearbooks contain no dropout rate.

## How parsing works

The page layout differs from one regional office to the next. The parser does not split text on spaces,
because "3 186 3 307" is ambiguous. It reads word positions instead:

1. A `Tableau ...` line opens a table. The title, with up to 3 continuation lines, is mapped to an
   indicator by `classify_title`. Unknown titles are ignored. A `Source :` line closes the table.
   A table that runs onto the next page without a new title keeps its context.
2. A line made only of year labels (`2014/2015`, `14/15`, `14-15`, `2015`) sets the columns.
3. On a data line, thousands groups separated by a thin space (gap < 4 pt) are joined.
   Each number is then placed under the nearest year column, by right edge or centre.
4. Some lines are dropped and logged, never repaired:
   - two numbers fall under one column;
   - a number sits far from every column;
   - a token is not a number.
   Empty cells and `nd` stay missing.
5. Rows labelled Filles/Garçons/Ensemble or Public/Privé/Ensemble attach to the last name line above them.
   A table whose rows are something else (général / technique) is skipped.

## Name matching

Commune names are normalised: accents and case are removed, and hyphens and apostrophes become spaces.
They are then matched inside their former region against `crosswalk_commune.parquet`, in this order:

1. a manual variant table (`VARIANTS`);
2. an exact match;
3. a close match (difflib, cutoff 0.88).

The crosswalk uses the post-2025 official spellings (Dokui, Ouri, Koala, Goursi...), so most
variants are listed by hand. Province names are matched exactly, never fuzzily, because fuzzy
matching confuses Bana (a commune) with Banwa (a province).

The pages of one table are grouped by table number (`02.04.12`), not by title, because
continuation pages reword the title. A province name, or "Total province", closes the block of
communes above it.
- In tables "par province", a province name is always a province.
- In commune tables, a province name is a province total only when communes come before it.
  This handles Kompienga, which is both a commune and a province.

Region and national rows are dropped, including totals printed under the new region name
(Sud-Ouest: "Dôrô" for Djôrô). Labels that pdfplumber reads garbled are dropped and logged.
Two cases count as garbled:
- overprinted text, such as "MeFnilgleaso" (Mengao printed over Filles);
- names that fit no commune and carry their own numbers in a table that has Filles/Garçons rows.

Unmatched names would keep `commune_pcode = null` and be listed in the parse log. In the
2024 run every one of the 384 raw spellings matched, and all 351 communes are covered.

## Quality rules

- Negative values and rates above 200 are dropped and logged.
- Some figures appear in two tables, such as primary enrolment in the "by sex" and "by status" tables.
  The copy from the "by sex" table wins. About 1,000 totals differ between the two tables; the count is logged.
- If two copies of equal rank disagree, both are dropped (about 3,100 values).
  - Typical cause: a header typo that repeats a year, e.g. Cascades p70 prints `2015/2016` twice.
  - Another cause: a province total row whose label is missing, so its numbers attach to the last commune.
- For counts, the sum of the communes is compared with the province total printed in the
  same table (2 % tolerance). The failures are listed in the parse log. 2024 run: 552 of 8,901
  checks fail. Most of them are errors in the printed tables, not parsing errors. For example,
  in some years the Houet total excludes Bobo-Dioulasso.
- `tests/test_insd_annuaires.py` runs these checks on the silver files when they exist.

## Known issues in the source

- Some cells are copied from a neighbouring row. In Boucle du Mouhoun, post-primary Tansila 2018/19 repeats Solenzo.
- Some values are not kept by the consistency checks (Est, CEP admission rate for Tapoa boys in 2015: 725.5, outside the range of a rate). The range check leaves them out.
- Years after 2021/22 show many zeros in communes hit by insecurity. These are real closures or missing reports, and we keep them as printed.
