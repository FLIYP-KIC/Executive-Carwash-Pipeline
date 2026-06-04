# Phase 1C / 1D / 1E — Scoring, Market Intelligence & Hardening (Spec Addendum)

**Date:** 2026-05-29
**Status:** Design resolved, ready for planning
**Stakeholder:** Brent Foley (foleyb429@gmail.com)
**Base spec:** [`2026-05-19-parcel-pipeline-and-dashboard-design.md`](2026-05-19-parcel-pipeline-and-dashboard-design.md)
**Predecessor plan:** [`2026-05-19-phase-1-foundation-and-spine.md`](../plans/2026-05-19-phase-1-foundation-and-spine.md) (Phase 1A+1B — complete ✅)

---

## 0. Why this addendum exists

The base spec (2026-05-19) is comprehensive: it defines the data model (§8), the
exact scoring algorithms (§9), the orchestration plan (§10), and the 1C/1D/1E
phasing (§15). It does **not** resolve a handful of `TBD` / open questions that
must be settled before these sub-phases can be planned task-by-task.

This addendum is the **single source of truth** shared by the three plan docs
(1C, 1D, 1E). It resolves the open questions, pins exact endpoints/variables,
and defines the new shared interfaces and config that did not exist in 1A/1B.
It does **not** restate the base spec — read both together.

Everything here inherits the base spec's conventions (kebab-case files,
snake_case tables, camelCase Drizzle vars, dot-namespaced Trigger IDs,
constructor-injected adapter classes, TDD with `.test.ts` siblings, append-only
versioned scoring).

---

## 1. Resolved decisions (continues base-spec Decisions Log)

| # | Decision | Rationale |
|---|---|---|
| D16 | **Three separate plan docs** (1C, 1D, 1E) + this shared addendum | Matches the base plan's stated intent ("Phase 1C/1D/1E get separate plans"); each plan stays executable in one session and respects the "many small files" principle |
| D17 | **CRIM-dependent work builds now with graceful-null** | `tax_status` is currently `NULL` (CRIM blocked, base STATUS §11). Availability scoring treats missing tax status as the neutral default per base-spec §9 edge cases; the CRIM `subastas` auction adapter is built but returns `[]` until credentials land. Nothing is blocked on CRIM. |
| D18 | **TS-native PDF parsing first** (`unpdf`) | Whole stack is TypeScript; avoids a second runtime/deploy surface. Escape hatch to a Python `pdfplumber` lambda is documented if a sampled government PDF proves untractable (base-spec OQ2). |
| D19 | **DTOP traffic: probe ArcGIS REST first, OSM fallback always present** | Base-spec R2 — the DTOP/ACT AADT ArcGIS endpoint may not be public. Traffic scoring's OSM road-class component (base-spec §9 component B) means traffic scores are produced **even with zero AADT segments**, so DTOP is enhancement, not a blocker. |
| D20 | **`traffic_segments` stores both DTOP AADT and OSM road geometry** | Avoids adding an `osm_roads` table. A small migration makes `aadt` nullable and adds `road_class`. Rows are discriminated by `source` (`'DTOP'` → aadt set; `'OSM'` → road_class set). |
| D21 | **Census = ACS5 only on the 1C critical path; LEHD/CBP/VIUS deferred** | The 5-dimension score (base-spec §9) consumes only population, median HH income, vehicles/HH, and age bands — all from ACS5. **LEHD/LODES does not cover Puerto Rico**, and CBP/VIUS feed no score dimension. They are deferred (graceful-null columns) to keep 1C lean. |
| D22 | **Block-group geometry from TIGERweb ArcGIS; attributes from Census ACS API; joined on 12-digit GEOID** | The ACS data API returns no geometry. TIGERweb's REST layer returns block-group polygons we can pull with the existing `ArcGISClient`. |
| D23 | **Broker source #14 deferred to implementation-time choice** | Base-spec OQ1. Stream A already has 4 concrete sources (LoopNet, Crexi, Red Atlas, Sotheby's); the 5th is a stub slot in 1D, decided when a candidate broker site is confirmed scrapable. |
| D24 | **`cron.weekly-poi` is its own schedule** (not folded into weekly-market) | POI (Google Places + OSM) feeds **scoring** (1C), while weekly-market feeds **availability** (1D). Keeping them separate keeps 1C self-contained. Free-tier budget still holds (8 of 10 schedules — §5). |
| D25 | **Trigger.dev v4 migration is NOT part of 1E** | Already completed in Phase 1B (shipped on `@trigger.dev/sdk` v4.4.6, base STATUS §8 Task 33). 1E's hardening focuses on payload validation, observability, and queue/retry tuning instead. |
| D26 | **POT LLM extraction uses Claude Haiku** (`claude-haiku-4-5`) | Cheapest capable model for structured zoning-rule extraction; base-spec §5 Tier 5 allowed Haiku or Gemini Flash. Anthropic key already in the workspace ecosystem; one provider keeps it simple. |

---

## 2. Phase 1C — Scoring & Supporting Sources (detail)

**Goal:** Every viable parcel gets all five dimensional scores + composite,
recomputed daily, backed by real Census/traffic/competitor data.

### 2.1 Census ACS5 (the only Census dataset in 1C)

- **Attributes API:** `https://api.census.gov/data/2022/acs/acs5`
  - `get=<comma-var-list>&for=block group:*&in=state:72%20county:<CCC>&key=<CENSUS_API_KEY>`
  - PR is state FIPS `72`. `<CCC>` = last 3 digits of the municipio FIPS
    (e.g. Carolina `72031` → county `031`, Dorado `72051` → `051`).
  - Vintage `2022` (ACS 5-year 2018–2022). Stored in `census_blockgroups.acs_vintage`.
- **Geometry API (TIGERweb, via `ArcGISClient`):**
  `https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_ACS2022/MapServer/<bg-layer-id>/query`
  - WHERE `STATE='72' AND COUNTY='<CCC>'`, `outFields=GEOID`, `f=geojson`, `outSR=4326`.
  - The block-group layer id is verified in the 1C smoke task; the adapter
    accepts it as an env/constructor param (`CENSUS_TIGERWEB_BG_URL`).
- **GEOID:** 12 digits = state(2)+county(3)+tract(6)+blockgroup(1). The ACS API
  returns these as separate columns; concatenate to match the TIGERweb `GEOID`.

**ACS variable map** (lives in `packages/config`):

| Field (DB column) | ACS variable(s) |
|---|---|
| `population` | `B01003_001E` |
| `households` | `B11001_001E` |
| `vehicles_total` (aggregate) | `B25046_001E` |
| `median_hh_income` | `B19013_001E` |
| `pop_age_25_74` | sum of `B01001` male+female bands 25–74 (see table below) |
| `pop_age_55_74` | sum of `B01001` male+female bands 55–74 |

`B01001` band → variable suffix (sum male `0XX` + female `0YY`):

```
25-29: 011/035   30-34: 012/036   35-39: 013/037   40-44: 014/038
45-49: 015/039   50-54: 016/040   55-59: 017/041   60-61: 018/042
62-64: 019/043   65-66: 020/044   67-69: 021/045   70-74: 022/046
```
- `pop_age_25_74` = sum of all 12 bands (male+female) = 24 variables.
- `pop_age_55_74` = sum of bands 55-59 … 70-74 (male+female) = 12 variables.
- `vehicles_per_hh`, `assessed_per_m2`, `area_acres` are GENERATED columns —
  never written by the adapter.
- `jobs_count`, `business_count` stay `NULL` (D21).

### 2.2 DTOP / ACT AADT traffic

- Adapter reuses `ArcGISClient.queryAll` with `LineString` geometry.
- Env: `DTOP_AADT_LAYER_URL` (verified/discovered in 1C smoke; may be empty).
- If the layer is unreachable, the `scrape.dtop-aadt` task logs a warning and
  writes zero segments — traffic scoring still works via OSM (D19).
- Output rows → `traffic_segments` with `source='DTOP'`, `aadt` set,
  `road_class=NULL`, `aadt_year` from the layer's year field.

### 2.3 OSM Overpass

- Endpoint: `https://overpass-api.de/api/interpreter` (POST, `data=` Overpass QL).
- Rate limit 1 req / 60 s (existing `overpassQueue`, concurrency 1).
- Two extractions per municipio (one Overpass call, bbox from `municipio.bbox`):
  1. **Roads** `way["highway"~"motorway|trunk|primary|secondary|tertiary"]`
     → `traffic_segments` with `source='OSM'`, `road_class` set, `aadt=NULL`.
  2. **Car-wash POIs** `nwr["amenity"="car_wash"]`
     → `competitors` with `source='osm'`.

### 2.4 Google Places (New)

- Endpoint: `POST https://places.googleapis.com/v1/places:searchNearby`
  - Header `X-Goog-Api-Key: <GOOGLE_PLACES_API_KEY>` (present ✅).
  - Header `X-Goog-FieldMask: places.id,places.displayName,places.location,places.rating,places.userRatingCount,places.types,places.formattedAddress`
  - Body: `{ "includedTypes":["car_wash"], "maxResultCount":20,
    "locationRestriction":{ "circle":{ "center":{...}, "radius":<search_radius_m> }}}`
- Output → `competitors` with `source='google_places'`, `source_id=place.id`.

### 2.5 Competitor classifier

Implements base-spec §9 "Competitor classification heuristic" as a pure
function `classifyCompetitor(name, ratingCount, types) → CompetitorType`. Shared
by the OSM and Google Places adapters.

### 2.6 Scoring (pure functions)

New `apps/pipeline/src/scoring/` directory, one pure module per dimension, each
fully unit-tested (these are the highest-value TDD targets). All curves are
piecewise-linear lookups implemented via a shared `interpolate()` helper. Exact
breakpoints come verbatim from base-spec §9.

- `lot-score.ts`, `traffic-score.ts`, `demographics-score.ts`,
  `competition-score.ts`, `availability-score.ts`, `composite-score.ts`,
  `curves.ts` (shared helper), `index.ts`.

### 2.7 Scoring input gathering (PostGIS)

`score.compute-batch` gathers inputs per parcel via PostGIS:
- **Demographics:** ACS block groups whose geometry intersects a 3-mile
  (4828 m) buffer around the parcel centroid; population-weighted aggregate.
- **Traffic:** nearest `traffic_segments` within 1609 m (`ST_DWithin` on
  geography), take max AADT (component A) and best road_class (component B) and
  the nearest distance.
- **Competition:** `competitors` within 2 mi / 5 mi / 10 mi rings (`ST_DWithin`),
  counts by type + nearest `modern_express` distance.
- **Availability:** active `listings` + upcoming `auction_events` matched to the
  parcel, plus `parcels.tax_status` (NULL → neutral, D17).

Pure row→`ScoreInput` mapping is unit-tested; the SQL itself is verified by the
1C smoke task against Dorado's 195 real parcels.

### 2.8 New scheduled tasks (1C)

| Task ID | Cron (AST) | Purpose |
|---|---|---|
| `cron.daily-scoring` | `0 6 * * *` | `score.compute-batch` (all municipios) → `score.rollups` |
| `cron.monthly-data` | `0 3 1 * *` | Census ACS refresh + DTOP AADT refresh |
| `cron.weekly-poi` | `0 5 * * 0` | Google Places + OSM (roads + car-wash) fan-out |

---

## 3. Phase 1D — Market Intelligence (detail)

**Goal:** Active listings and upcoming auctions are detected, matched to
parcels, and feed the availability score; POT overlays are discovered/extracted.

### 3.1 Listings (Stream A)

- Common `ListingRow` interface + `upsertListing` helper (unique on
  `(source, source_id)`, base-spec §8).
- Per-source adapters via `FireCrawlClient` (already shipped): `loopnet`,
  `crexi`, `red_atlas`, `pr_sothebys`. Broker #14 is a documented stub (D23).
- `scrape.listings-source` callable (param `{ source }`).

### 3.2 Matching

- `GeocodingClient` over Google Geocoding API
  (`https://maps.googleapis.com/maps/api/geocode/json`, `GOOGLE_PLACES_API_KEY`
  or `GOOGLE_API_KEY_BACKUP`).
- `matchListingToParcel`: geocode listing address → nearest parcel centroid
  (PostGIS) within tolerance, adjust confidence by area agreement → write
  `listings.matched_catastro` + `match_confidence`. Rows < 0.7 confidence are
  flagged for the Month-2 "Review match" admin view (base-spec R6).

### 3.3 Auctions (Stream B)

- TS-native PDF utility `parsePdf(buffer) → text` via `unpdf` (D18).
- Adapters: `crim_subastas` (PDF, graceful-`[]` until CRIM creds — D17),
  `pridco` (HTML), `hacienda` (HTML/PDF) → `auction_events`.
- `scrape.auctions-source` callable + `match.auction-to-parcel`.

### 3.4 POT overlays (two-stage)

- **Discovery:** `discover.pot-municipio` — FireCrawl `/map` of municipio sites +
  Google Custom Search fallback → candidate URLs into `pot_sources`
  (unique on `(municipio_code, url)`).
- **Extraction:** `extract.pot-source` — FireCrawl `/scrape` + `parsePdf` +
  Claude Haiku structured extraction (D26) → `pot_rules`. Content-hash gate on
  `pot_sources.content_hash`; only re-extract on change.

### 3.5 New scheduled tasks (1D)

| Task ID | Cron (AST) | Purpose |
|---|---|---|
| `cron.weekly-market` | `0 6 * * 0` | listings + auctions + POT-discovery fan-out → matchers |
| `cron.daily-pot` | `0 5 * * *` | re-fetch known POT URLs, hash check, extract on change |

---

## 4. Phase 1E — Hardening & Handoff (detail)

**Goal:** Production-grade validation, observability, and a clean Phase-1 demo.

- **Payload validation:** Zod schemas on every callable task (base STATUS §11
  deferred item — the `UNDEFINED_VALUE` opaque error). Shared `validation.ts`.
- **Staleness/health:** `health.check-staleness` callable + `cron.weekly-health`
  schedule reading `scrape_runs`; spine-privilege rule (MIPR failed ≥2
  consecutive runs → alert) per base-spec §10.
- **Native alerts:** Trigger.dev failure alerts configured in `trigger.config.ts`
  (email — base-spec D14; full alerting is Month 2).
- **`notify.changes`:** assembles a change digest from `change_log` (logged now;
  email delivery deferred to Month 2).
- **Queue/retry audit:** confirm each task uses the correct profile
  (`slow` for CRIM/listings, `heavy` for PDF/POT extraction, `standard` else)
  and that every child task sets an idempotency key.
- **Free-tier budget check:** ≤10 schedules, peak ≤20 concurrent (§5).
- **Smoke matrix, workspace cleanup, runbook/README extension, demo.**

---

## 5. Free-tier schedule budget (final)

| # | Schedule | Phase |
|---|---|---|
| 1 | `cron.daily-p1` | 1B ✅ |
| 2 | `cron.weekly-spine` | 1B ✅ |
| 3 | `cron.daily-scoring` | 1C |
| 4 | `cron.monthly-data` | 1C |
| 5 | `cron.weekly-poi` | 1C |
| 6 | `cron.weekly-market` | 1D |
| 7 | `cron.daily-pot` | 1D |
| 8 | `cron.weekly-health` | 1E |

**8 of 10** schedules used — 2 slots of headroom. Peak concurrency stays under
the existing queue limits (crim 1, firecrawl 3, arcgis 5, overpass 1, places 2,
census 3) ≈ ≤15 concurrent ≤ 20 free-tier ceiling.

---

## 6. New environment variables (added across 1C–1E)

| Variable | Phase | Purpose | Set? |
|---|---|---|---|
| `CENSUS_API_KEY` | 1C | ACS5 data API | ✅ (base STATUS §7) |
| `CENSUS_TIGERWEB_BG_URL` | 1C | TIGERweb block-group layer (verified in smoke) | add |
| `DTOP_AADT_LAYER_URL` | 1C | DTOP/ACT AADT ArcGIS layer (may be empty) | add |
| `GOOGLE_PLACES_API_KEY` | 1C/1D | Places (New) + Geocoding | ✅ |
| `GOOGLE_API_KEY_BACKUP` | 1D | Geocoding fallback | ✅ |
| `GOOGLE_CSE_ID` / `GOOGLE_CSE_KEY` | 1D | POT discovery Custom Search fallback (optional) | add if used |
| `ANTHROPIC_API_KEY` | 1D | Claude Haiku POT extraction | add |
| `FIRECRAWL_BASE_URL` | 1D | listings + POT scrape (Docker :3002) | ✅ |
| `CRIM_PORTAL_USERNAME` / `CRIM_PORTAL_PASSWORD` | 1D | CRIM subastas (when creds land) | pending |

`.env` and `.env.example` are updated **together** in the task that first needs
each variable.

---

## 7. Out of scope (unchanged from base-spec §13)

Zillow/Realtor, additional broker firms beyond #14, Estado.pr.gov / Rama
Judicial / permits, mobile, email alert delivery, Google SSO, the Property
Diligence structured checklist, MLS PR, operator scoring-weight feedback loop,
LEHD daytime-population bonus. All remain Month-2+.

---

## 8. Self-review against base spec

- Base-spec §9 (all five scoring algorithms) → Phase 1C scoring modules. ✅
- Base-spec §5 Tier 2 sources (Census, DTOP, OSM, Google) → Phase 1C adapters. ✅
- Base-spec §5 Tiers 3–5 (listings, auctions, POT) → Phase 1D. ✅
- Base-spec §10 (orchestration, queues, retries, failure isolation) → schedules
  across 1C/1D + the 1E hardening audit. ✅
- Base-spec §15 phasing → honored, with the two corrections logged as D24
  (weekly-poi separate) and D25 (v4 migration already done). ✅
