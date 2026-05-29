# Active Task — Car Wash Platform

Project: car-wash-platform parcel pipeline
Section: **Phase 1C — Scoring & Supporting Sources**
Task: **Task 53 — Live smoke test (Census + Places + OSM + scoring, Dorado)**

> Phase 1C code is COMPLETE ✅ (Tasks 36–52, all on branch `phase-1c-scoring`).
> 61 unit tests green, typecheck clean. Census ACS5 + TIGERweb layer 8 endpoints
> verified live for Dorado (22 block groups). What's left is the live smoke test,
> which needs `pnpm trigger:dev` running on your machine.

---

## Plan being executed

`docs/superpowers/plans/2026-05-29-phase-1c-scoring-and-supporting-sources.md`
(spec addendum: `docs/superpowers/specs/2026-05-29-phase-1cde-scoring-market-hardening.md`)

## What's built (Tasks 36–52)

- `traffic_segments` migrated for dual DTOP/OSM use (migration `0001`)
- Adapters (all TDD): Census (ACS+TIGERweb), DTOP AADT, OSM Overpass, Google Places, competitor classifier
- Scoring engine (all TDD, pure): lot, traffic, demographics, competition, availability, composite + input aggregation
- Tasks: `scrape.census-dataset`, `scrape.dtop-aadt`, `scrape.osm-municipio`, `scrape.places-municipio`, `score.compute-batch`, `score.rollups`
- Schedules: `cron.daily-scoring` (06:00), `cron.monthly-data` (03:00 day 1), `cron.weekly-poi` (Sun 05:00)

## Next actions — Task 53 smoke test (NEEDS OPERATOR)

Run from `car-wash-platform/`:

```bash
cd apps/pipeline && pnpm trigger:dev
```

Then in the Trigger.dev dashboard, run these in order with the given payloads:

1. `scrape.census-dataset` → `{ "municipioCode": "DORADO" }` — expect ~22 block groups upserted
2. `scrape.places-municipio` → `{ "municipioCode": "DORADO" }` — expect a few competitors
3. `scrape.osm-municipio` → `{ "municipioCode": "DORADO" }` — expect roads > 0
4. `score.compute-batch` → `{ "municipioCode": "DORADO" }` — expect ~195 scored
5. `score.rollups` → (no payload) — expect ≥1 rollup

Verification SQL is in the plan (Task 53 steps 2–6). Watch for:
- Census 0 rows → TIGERweb layer id wrong (it's verified = 8, should be fine)
- composite scores in [0,100]; demographics non-zero; traffic non-zero (OSM fallback)

## After smoke passes — Task 54 (docs + merge)

- Deploy: `cd apps/pipeline && pnpm trigger:deploy`
- Update STATUS.md (§8 Phase 1C table, §10 smoke result, §12 decisions D20/D21)
- Merge `phase-1c-scoring` → main

## Notes / known-good

- DTOP_AADT_LAYER_URL is empty by design (no confirmed public endpoint) → `scrape.dtop-aadt`
  skips gracefully; traffic still scores via OSM road class. Fine for now.
- CRIM still blocked (tax_status NULL) → availability scoring uses neutral default. By design.
