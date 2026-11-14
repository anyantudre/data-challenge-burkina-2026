# DGESS primary-school statistical yearbooks (PDF)

**Publisher:** MENAPLN / MEBAPLN, DGESS. Distributed by the CNS (https://www.cns.bf).
**Files:** Data Pack, `01_Education_MENAPLN_DGESS/CNS_DGESS/Annuaires/CNS{521..526,529,530}_*.pdf`.
**Licence:** usage reserved to the challenge.
**Modules:** `pipeline/ingest/dgess_flux_pdf.py`, `pipeline/ingest/dgess_effectifs.py`,
`pipeline/ingest/dgess_flux_recalcule.py` (run in this order).

| CNS | school year | `annee` |
|---|---|---|
| 521 | 2017/18 | 2017 |
| 522 | 2018/19 | 2018 |
| 523 | 2019/20 | 2019 |
| 524 | 2020/21 | 2020 |
| 525 | 2021/22 | 2021 |
| 526 | 2022/23 | 2022 |
| 529 | 2023/24 | 2023 |
| 530 | 2024/25 | 2024 |

`annee` is always the first year of the school year of the yearbook.

`register_pdfs()` copies the 8 PDFs into `data/bronze/dgess_annuaires/` and records each one in
`manifest.json`, with origin `https://www.cns.bf/publications/telecharger/<num>/`.

The PDFs contain no hidden note. The Data Pack CSV twins do: `dgess_flux.py` (v0) strips them.
The PDF parsers still pass every word through `strip_note`.

## Tables used

Page numbers are PDF page numbers (1-based), not the numbers printed on the page. The parsers
find the pages by their title, not by these numbers.

| table | 2017/18, 2018/19 | 2019/20, 2020/21 | 2021/22 to 2023/24 | 2024/25 |
|---|---|---|---|---|
| Taux de promotion, redoublement et abandon | II.7, p. 43-47 | II.7, p. 40-44 | I.7, p. 27-31 | I.8, p. 29-33 |
| Répartition des élèves et des redoublants par niveau d'étude et sexe, Public + Privé | IV.3.3, p. 78-83 | IV.3.3, p. 75-80 | III.3.3, p. 62-67 | III.3.3, p. 64-69 |
| Nombre d'écoles, de salles de classe, d'élèves, de groupes pédagogiques et de maîtres par statut | II.1, p. 28-32 | II.1, p. 25-29 | I.1, p. 12-16 | I.1, p. 12-16 |
| Historique des effectifs et des redoublants par niveau et par province | IX.3 of CNS 521, p. 404-432: only 2016/17 is kept | | | |

All three tables are at **province level** (45 former provinces), with region totals
("Total Région") and a national total ("TOTAL NATIONAL"). The rate table of 2017/18 prints no
region totals.

The other yearbooks also contain a VIII.3 / IX.3 history. It repeats the province figures of the
III.3 tables. For CNS 525 and 526, the 2020/21 and 2021/22 rows of the history are identical to
the III.3 tables of the previous yearbooks (945 of 945 rows each). For that reason only the
2016/17 rows of CNS 521 are read: they add one year before the first yearbook.

The teacher table "IV.1 Répartition des enseignants par catégorie" is not used. The number of
teachers comes from the II.1 / I.1 table ("maîtres chargés de cours").

## Outputs (data/silver)

| file | rows | grain and columns |
|---|---|---|
| `dgess_flux_pdf.parquet` | 8 262 | same schema as `dgess_flux.parquet`: level, pcode_old, annee, classe, sexe, taux_redoublement, taux_promotion, taux_abandon, source (`<pdf>:p<page>`), est_ecrete |
| `dgess_effectifs.parquet` | 10 836 | level (province, region, national), pcode_old, annee, classe (CP1..CM2, ENSEMBLE), sexe (G, F, T), eleves, redoublants, source; plus ecoles, salles, groupes_pedagogiques, enseignants on the `classe = ENSEMBLE, sexe = T` rows (all statuses) |
| `dgess_flux_recalcule.parquet` | 6 435 | province × annee × classe × sexe: taux_promotion_recalc, taux_redoublement_recalc, taux_abandon_recalc, annee_depart, ratio_effectif |

Coverage:

| | 2016 | 2017 | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 |
|---|---|---|---|---|---|---|---|---|---|
| rates (provinces) | | 45 | 45 | 45 | 45 | 45 | 45 | 45 | 45 |
| pupils and repeaters (provinces) | 45 | 45 | 45 | 45 | 45 | 45 | 44 | 45 | 45 |
| schools, classrooms, teachers (provinces) | | 45 | 45 | 45 | 45 | 45 | 44 | 45 | 45 |
| recomputed rates (provinces) | | 45 | 45 | 45 | 45 | 45 | 44 | 44 | 45 |

The 2022/23 yearbook prints no row for Komandjari (BF5203) in III.3 and I.1. It still prints
rates for it. The recomputed rates for 2022 and 2023 are therefore missing for Komandjari.

## How parsing works

Both parsers read word positions with PyMuPDF (`page.get_text("words")`).

**Rates.** A row is the pair of words "TX Prom", "TX Red" or "TX Aban". The column of each number
is the nearest of the 18 G/F/T header positions. Order is not used, so a blank cell cannot shift
the others. Three consecutive rows make a block. The province name is the margin text between the
Prom and Aban rows of the block. Margin text outside any block is a region header and sets the
region used to resolve ambiguous province names. Province names go through the same matcher as v0
(`_match_province`, crosswalk, `fuzzy_pattern`).

**Pupils and repeaters.** Numbers use a space as thousands separator ("6 076"). Two words are
merged when the gap between them is under 4.5 pt and the second word has exactly 3 digits. A full
line has 14 numbers (CP1..CM2 and TOTAL, each "Total" and "dont R."). It is read in order.
A shorter line is placed by position. The year banner of each page is checked against the
yearbook. "LES BALE" is read as Balé.

**Schools, classrooms, teachers.** One line per province and status (Public, Privé, Total) with
5 counts and a ratio. Only the "Total" lines are kept. When "Total" is printed alone, the numbers
are read from the next line.

## Checks and results

### Rates: PDF vs CSV twin (v0)

- All 21 696 values present in both sources are identical (agreement 100 %). The PDF version is
  the reference (threshold 99 %).
- The PDF has 7 blocks that v0 misses: national totals of 2022, 2023 and 2024, and the Plateau
  Central region total of 2018 to 2021. Each one is logged in `journal_nettoyage.csv` (source
  `dgess_flux_pdf`).
- promotion + redoublement + abandon = 100 (± 0.3) for every CP1..CM1 value.

### Pupils, repeaters, schools, teachers

| check | result |
|---|---|
| G + F = T, pupils and repeaters | 0 mismatch |
| CP1..CM2 add up to the printed TOTAL column | 0 mismatch |
| provinces add up to the printed region totals | 0 mismatch (all years) |
| regions add up to the printed national total | 0 mismatch |
| national total = `effectif_primaire` of `dgess_region.parquet` (Excel) | equal for 2018 to 2024; **2017: 3 206 060 in the yearbook, 3 206 019 in the Excel (+41)** |
| 2016/17 provinces (history table) add up to the Excel national total | equal (0) |
| pupils of the I.1 table = pupils of the III.3 table | equal on all 471 entity-years |
| I.1 schools, classrooms, groups, teachers: provinces and regions add up to the national total | 0 mismatch |

## Meaning of the published rates (transition)

The rates were recomputed from pupils E and repeaters R by grade with the UNESCO reconstructed
cohort method, for the transition t → t+1:

- promotion_g = (E[g+1, t+1] − R[g+1, t+1]) / E[g, t]
- redoublement_g = R[g, t+1] / E[g, t]
- abandon_g = 100 − promotion_g − redoublement_g

Then they were compared with the rates printed in yearbook N under both conventions
(province level, |difference| ≤ 0.1 point):

| convention | repetition | promotion | dropout | dropout, cells not clipped to 0 |
|---|---|---|---|---|
| **N−1 → N** | **97.5 %** (n = 6 435, median gap 0.03) | 86.1 % | 84.4 % | **97.8 %** (n = 4 597) |
| N → N+1 | 6.9 % (median gap 0.98) | 1.3 % | 1.0 % | 0.9 % |

**Conclusion: the rates printed in the yearbook of school year N describe the transition from
N−1 to N.** They are computed from the enrolment of yearbook N−1 and the enrolment and repeaters
of yearbook N. Example: the 2024/25 yearbook gives the 2023/24 → 2024/25 flows.

Examples (sexe T, published / recomputed N−1 → N / recomputed N → N+1):

| province, grade, yearbook | promotion | repetition | dropout |
|---|---|---|---|
| Kadiogo, CP1, 2024/25 | 97.8 / 97.75 / n.a. | 0.0 / 0.01 / n.a. | 2.2 / 2.24 / n.a. |
| Oudalan, CE1, 2024/25 | 85.2 / 85.19 / n.a. | 1.8 / 1.78 / n.a. | 13.0 / 13.02 / n.a. |
| Kossi, CM1, 2023/24 | 65.3 / 65.27 / 98.31 | 4.4 / 4.38 / 4.26 | 30.4 / 30.36 / −2.58 |

Kadiogo detail: E(CP1, 2023/24) = 112 510; E(CP2, 2024/25) = 112 704 of which R = 2 725;
promotion = (112 704 − 2 725) / 112 510 = 97.75 %.

Consequences:

- In `dgess_flux_pdf` and in `dgess_flux_recalcule`, `annee = N` holds the flows N−1 → N.
  `dgess_flux_recalcule.annee_depart` = N − 1.
- To predict dropout during school year t → t+1 from data known at the start of year t, the
  target is the rate printed in yearbook t+1.
- The rates of yearbook 2017/18 (`annee` 2017) are the 2016/17 → 2017/18 flows. They are
  recomputed thanks to the 2016/17 rows of the IX.3 history table.

### Clipping

When the recomputed dropout is negative, the yearbook prints 0 and promotion = 100 − repetition.
This holds for all 764 clipped cells that can be recomputed (published dropout 0 ↔ recomputed
dropout < 0.05 in 100 % of them). `dgess_flux_recalcule.taux_abandon_recalc` keeps the signed
value: 11.8 % of the recomputed dropout rates are negative.

## Known issues

- **Yearbook 2021/22 (`annee` 2021):** 149 repetition rates (22 provinces) differ from the
  recomputed ones by 0.1 to 2.3 points (median 0.2). Repetition matches 100 % in every other year
  except 2023. The 2020/21 figures printed again in the 2021/22 history table are identical to the
  2020/21 yearbook, so a revision of the base does not explain it. Cause unknown.
- **Banwa (BF4602), 2023:** the 2022/23 yearbook counts 295 pupils in Banwa, against 12 855 in
  2023/24 (`ratio_effectif` 43.6). The recomputed CE2..CM2 rates are meaningless (repetition up
  to 522 %). The published ones are ordinary (11.5 %), so DGESS did not use these aggregates for
  that province. In general, where many schools close or reopen (`ratio_effectif` far from 1), a
  rate built from province totals is not a cohort flow. Filter on `ratio_effectif` before using
  `taux_*_recalc` as a variable. The recomputed values were still left unchanged, so that nothing
  is invented.
- **Komandjari 2022/23:** not printed in the enrolment tables (see Coverage).
- **2017 national total:** the yearbook is 41 pupils above the Excel (logged).
- The rate table of 2017/18 has no region totals. Region rates for 2017 must be recomputed from
  provinces, weighted by enrolment.
