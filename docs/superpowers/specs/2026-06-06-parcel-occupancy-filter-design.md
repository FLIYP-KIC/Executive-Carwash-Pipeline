# Parcel Viability / Occupancy Filter — Design Spec

**Date:** 2026-06-06
**Status:** Approved (brainstorm) — ready for implementation plan
**Sub-project:** A of 4 (real-estate data initiative). Siblings (own specs later): B = CRIM official data integration, C = listing acquisition (Clasificados-first), D = cross-source reconciliation.

---

## Problem

Many parcels in the candidate set already have buildings / active businesses on them, which makes them unlikely to be available and unsuitable for a new-build express car wash. These should be **flagged and filterable** so the team can focus on vacant / redevelopable land — without permanently discarding anything (teardown opportunities exist).

## Goal

Detect, per parcel, whether it is **developed vs. vacant**, store it with a confidence and supporting evidence, surface it in the dashboard as a **badge + filter**, and let the team **manually override** edge cases (reviewing against the satellite layer shipped earlier).

## Decisions (locked during brainstorm)

1. **Output = non-destructive flag + filter.** Compute an occupancy status + confidence, show a badge on map/table, add a "hide developed" filter. Nothing is auto-removed; no change to the scoring model in v1.
2. **Signals = OSM building footprints + Google Places** (no CRIM dependency in v1). CRIM structure-value is designed-for as a future signal but not built now.
3. **Approach = precompute in the pipeline, store on the parcel, surface in the dashboard** (mirrors the existing adapter → callable task → schema → RPC → dashboard pattern). Satellite-assisted manual review is folded in as the override path.
4. **Correctness safeguard:** where OSM has no building data at all for an area, parcels are marked **`unknown`** (low confidence), never falsely `vacant`.

## Non-goals (v1)

- CRIM structure/land value split (future signal; sub-project B unblocks it).
- Satellite ML building detection (manual review instead).
- Changing the 5-dimension scoring weights.
- Listing acquisition / cross-source reconciliation (sibling sub-projects).

---

## Architecture

```
Overpass (OSM buildings) ─┐
                          ├─→ analyze.parcel-occupancy (callable task) ─→ parcel_occupancy (auto.*)
Google Places (business) ─┘                                                      ▲
                                                              manual override (dashboard detail page)
                                                                                 │
                  effective occupancy = override ?? auto ──(parcels_geojson RPC)──→ badge · "hide developed" filter · detail card
```

**No new schedule.** Trigger.dev is near its 10-schedule cap (8 in use), so `analyze.parcel-occupancy` stays a **callable** task invoked from the **existing `cron.weekly-poi`** schedule (which already refreshes OSM + Places — our exact dependencies), fanned out across **all 10 municipios**. v1 targets all 10 (Dorado has parcel data today, ~183; the others compute as their MIPR data fills in — a no-op where no parcels exist yet).

**Prerequisite:** `GOOGLE_PLACES_API_KEY` must be set in the Trigger.dev **Production** environment (currently missing — see `memory/pipeline-scheduling-open-items.md`). Without it, the classifier degrades to OSM-only with lower confidence (does not crash).

---

## Data model (two new tables)

### `osm_buildings`
Raw building footprints from Overpass, stored as PostGIS geometry (reusable; can be drawn on the map later).

| Column | Type | Notes |
|---|---|---|
| `id` | bigserial PK | |
| `municipio_code` | text | which municipio bbox produced it |
| `osm_id` | text | OSM element id (for dedupe) |
| `geom` | geometry(Geometry, 4326) | Polygon/MultiPolygon |
| `tags` | jsonb | raw OSM tags |
| `fetched_at` | timestamptz | default now() |

Unique on `(municipio_code, osm_id)`; GIST index on `geom`.

### `parcel_occupancy`
One row per catastro, upserted each recompute. **Auto** columns are overwritten by recompute; **override** columns are never touched by recompute.

| Column | Type | Notes |
|---|---|---|
| `catastro` | text PK → parcels | |
| `building_coverage_pct` | numeric(5,2) | % of lot covered by buildings |
| `building_count` | int | intersecting buildings |
| `largest_building_m2` | numeric(12,2) | |
| `has_nearby_business` | boolean \| null | null = Places unavailable |
| `osm_building_data_available` | boolean | did the municipio return any buildings |
| `occupancy_status` | text | auto: `vacant`/`likely_developed`/`developed`/`unknown` |
| `confidence` | numeric(3,2) | 0–1 |
| `evidence` | jsonb | which signals fired |
| `computed_at` | timestamptz | |
| `override_status` | text \| null | manual: same enum |
| `override_note` | text \| null | |
| `override_by` | text \| null | team member name |
| `override_at` | timestamptz \| null | |

**Effective status** = `COALESCE(override_status, occupancy_status)`, resolved in the RPC.

---

## Components

### 1. OSM building fetch (`apps/pipeline/src/adapters/osm-adapter.ts`, extend)
`fetchBuildings(bbox)` → Overpass `way["building"]` + `relation["building"]` with `out geom`. Returns building polygons. A callable task (`scrape.osm-buildings-municipio`, or fold into `scrape-osm-municipio`) upserts into `osm_buildings`.

### 2. Coverage SQL (PostGIS)
A SQL function / batch query computing per parcel: summed `ST_Area(ST_Intersection(parcel.geom, building.geom)::geography)` ÷ `ST_Area(parcel.geom::geography)` → coverage %, plus building count and largest building m². Geography casts for true m².

### 3. Places check (`places-adapter.ts`, reuse)
Look for an operating establishment within ~40 m of the parcel centroid → `has_nearby_business`. Missing key/quota → `null`.

### 4. Classifier — `classifyOccupancy(input)` (pure function, TDD core)
Inputs: `buildingCoveragePct`, `buildingCount`, `largestBuildingM2`, `parcelAreaM2`, `hasNearbyBusiness`, `osmBuildingDataAvailable`. Thresholds live in `@cw/config` (`occupancyThresholds`) so they're tunable without code changes.

| Result | Rule | Confidence |
|---|---|---|
| `unknown` | `!osmBuildingDataAvailable && !hasNearbyBusiness` | 0.2 |
| `developed` | coverage ≥ 15% **OR** largest building ≥ 150 m² **OR** active business | 0.9 (0.95 if ≥2 signals) |
| `likely_developed` | coverage 3–15%, or a small building, no business | 0.6 |
| `vacant` | coverage < 3% **AND** 0 buildings **AND** no business **AND** OSM data present | 0.8 |

Bias toward flagging (recall) since output is non-destructive; team confirms edge cases on satellite.

### 5. Orchestration — `analyze.parcel-occupancy` (callable task)
Input: `municipioCode`. Steps: ensure buildings fresh → coverage SQL → Places check (batched, rate-limited) → `classifyOccupancy` → upsert `parcel_occupancy.auto.*`. Logged via `scrape-run-logger`. Idempotent. **Not a scheduled task** — invoked from the existing `cron.weekly-poi` schedule (after its OSM + Places fan-out), via `batchTriggerAndWait` across **all 10 municipios** from `@cw/config`. Keeps Trigger.dev at 8/10 schedules.

### 6. Dashboard surfacing (`apps/web`)
- `parcels_geojson` RPC: add effective `occupancy_status` + `confidence` per feature.
- `parcel-map.tsx` + `map-legend.tsx`: distinct treatment for developed parcels + an "Occupancy" legend block (vacant/likely/developed/unknown).
- `filter-panel.tsx`: "Hide developed" toggle → URL param → RPC filter (extend `parcel-filters.ts` + `parcels_geojson` signature).
- `parcels-table.tsx`: Occupancy badge column.
- Parcel detail page: Occupancy card (status, confidence, evidence) with satellite toggle.

### 7. Manual override
Detail-page form (status select + optional note) → server action writes `parcel_occupancy.override_*` and logs to the existing activity feed. Effective status flips immediately.

---

## Error handling / degradation

- **Overpass** timeout/rate-limit → retry w/ backoff; partial run → `scrape_runs` 'partial', keep prior `parcel_occupancy` rows.
- **Places** missing key/quota → `has_nearby_business = null`; classifier lowers confidence, never crashes.
- **OSM coverage gap** → `unknown`, never false `vacant`.

## Testing

- **Unit (TDD):** `classifyOccupancy` across all branches (developed/likely/vacant/unknown + OSM-gap + Places-null); coverage math helper.
- **Integration:** PostGIS coverage SQL against fixture geometries; upsert preserves override columns.
- **E2E (Playwright):** "hide developed" filter narrows map+table; occupancy badge renders; manual override persists and flips effective status.

## Open items / dependencies

- `GOOGLE_PLACES_API_KEY` in Trigger.dev Production (prerequisite; tracked in memory note).
- OSM building coverage quality in target municipios is unknown until first run — the `unknown` safeguard handles sparse areas; revisit thresholds after a real Dorado run.
- FireCrawl is self-hosted on `localhost:3002` and unreachable from Trigger.dev cloud — not used by this sub-project (Overpass + Places are public HTTP), but noted.
