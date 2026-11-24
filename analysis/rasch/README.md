# Rasch analysis of the pre-test and post-test

IRT does one job here. It scores the 60-item pre-test and the two-stage,
30-item post-test. It stays off gameplay, BKT and the Q-learning.

## The study's analysis: TypeScript, no R needed

Anchored scoring is the analysis. It runs in two
steps, both from the `arangkada/` folder.

**1. Calibration day:** after the last pre-test, before any post-test opens.

```bash
npx tsx scripts/raschCalibrate.ts analysis/rasch/data/responses.csv
```

- It takes the CML difficulties of the items from the complete pre-tests.
- It freezes them in `analysis/rasch/frozen-calibration.json` (with a `.csv`
  copy) and names the scale by its `calibrationId`. Commit that file: it
  holds item difficulties only, no participant data.
- An item everyone got right, or everyone got wrong, has no CML difficulty.
  It is reported and left out of the scale at both sittings.
- The script refuses to overwrite a frozen scale.

Then the post-test's design:

```bash
npx tsx scripts/raschAssemble.ts
npx tsx scripts/publishPostTestDesign.ts
```

- `raschAssemble.ts` builds the four blocks and the cut points from the
  frozen scale and writes `analysis/rasch/post-test-design.json`, named by its
  `designId`, with the routing table beside it. Commit it. It refuses to
  overwrite a design, and writes nothing when a rule cannot be met.
- `publishPostTestDesign.ts` is the developers' step, with the service
  account: it writes the design once to `test_designs/post`. No post-test
  opens until it is there.

Then the admin area's IRT section:

```bash
npx tsx scripts/publishRaschReport.ts analysis/rasch/data/responses.csv
```

- It runs the same `scoreAnchored` as `raschScore.ts`, with the design's
  routing table and each block's information curve, and writes the result
  to `irt_reports/current`, which only an admin reads. `/admin/irt` shows it
  and computes no Rasch estimate of its own.
- The developers' step, with the service account, like the design's. It
  replaces the report whole each time: run it on calibration day, on the
  pre-tests, and again after the last post-test.
- It names participants by code, refuses a design other than the published
  one, and refuses the emulator kit's `PH-` placeholders anywhere but the
  emulators.

**2. After the last post-test.**

```bash
npx tsx scripts/raschScore.ts analysis/rasch/data/responses.csv --design analysis/rasch/post-test-design.json
```

It scores every sitting by WLE at the frozen difficulties, then reports
(and `publishRaschReport.ts` on the same responses puts the same numbers on
`/admin/irt`):

- **persons:** θ_pre and θ_post ± SE, and each gain ± SE;
- **group:** the mean gain with its CI, the paired t-test, and d_z with its
  CI;
- **items:** % correct before and after, the post-test residual
  (descriptive drift), infit and outfit, and KR-20 on the pre-test;
- **routing:** each person's routed block against the block most
  informative at their final θ, and whether the recorded score, cut points
  and block agree with the answers and the design;
- **revisions:** any post-test answer to an item at another revision than
  that player's pre-test;
- **Metric 9:** √(mean SE²).

Without `--design`, block membership is read from the responses and the cut
points are checked only against each routing's own record.

## Optional: the R cross-check

Nothing in the thesis depends on R. If R is installed, three scripts check
the TypeScript results independently:

| Script | What it checks |
|---|---|
| `00_lsat_check.R` | mirt and eRm against the published LSAT estimates and the TypeScript core |
| `01_calibration_day.R` | eRm's CML against the frozen scale, within 0.001. It also writes eRm's fit statistics and item-restscore |
| `02_final_analysis.R` | Part 1: mirt's WLE at the frozen difficulties against `output/persons.csv`, within 0.001. Part 2: an MML sensitivity analysis, a two-dimensional model that re-estimates the items. It is reported beside the anchored result, never in its place |

**Status:** none of the R scripts has been run yet. Report any error rather
than working around it.

**Install (Windows):**

1. Install R 4.4 or later from <https://cran.r-project.org/bin/windows/base/>.
2. In R, run:

   ```r
   install.packages(c("mirt", "eRm", "iarm"))
   ```

3. Run the scripts with `Rscript`, usually at
   `C:\Program Files\R\R-4.x.y\bin\Rscript.exe`:

   ```bash
   Rscript analysis/rasch/00_lsat_check.R
   ```

## Data

- `data/` and `output/` hold participant codes and answers. Both are
  git-ignored.
- **The input** is the long CSV of `src/domain/assessment/testResponse.ts`,
  one row per answer. `responses.template.csv` is its header.
- **Player codes:** a row names a player by code, never by name or email.
  Both pipelines stop on anything that looks like an email.
- **Unanswered items** are scored wrong. `raschScore.ts` also reports every θ
  with them treated as not given, as a sensitivity analysis beside the result
  (amendment 5), and both scripts report how many were left.
- **A sitting nobody closed** is closed by the export from its draft, at the time
  it stopped, and named on the console (amendment 5).
- **No simulated data** enters any result.
