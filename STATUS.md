# Executive CarWash PR — Project Status

> **Living reference.** First thing any new AI agent or developer should read.
> Update this doc:
> - after every meaningful task or bug fix,
> - after every smoke test (record the result in §10),
> - **always before closing a session**.
>
> Keep it skimmable. Anything written for one specific AI tool goes elsewhere.

---

## 1. TL;DR

- **What we're building:** A parcel-discovery pipeline + team dashboard for a new Mister CarWash-format express car wash in Puerto Rico.
- **Where we are:** Pipeline (Phase 1) + dashboard (Phase 2) **live in production** at `dashboard.executivecarwashpr.com`. Post-Phase-2 enhancements shipped: map legend, scoring/zoning reference, parcel filters (PR #1), Map/Satellite toggle (PR #2), and parcel occupancy badges/filter — OSM buildings + Google Places (PR #3). Occupancy OSM-insert perf fix + DORADO data populated 2026-06-08.
- **Working systems:** Supabase (17 tables, PostGIS 3.3), 10 PR municipios seeded, MIPR scraper producing parcels for **all 10/10 municipios** (Carolina + Ponce added 2026-06-09 via per-municipio zoning codes), Trigger.dev pipeline, FireCrawl Docker stack on `localhost:3002`, Next.js dashboard on Vercel (auto-deploy from `main`).
- **Open blockers:** CRIM URL pattern needs live discovery (current default returns 403). Listings/auctions sources still blocked by anti-bot. (`GOOGLE_PLACES_API_KEY` now set in Trigger.dev prod ✅.)
- **Health:** 🟢 — pipeline + dashboard live; known data-source issues tracked in §11.

---

## 2. What this project is

Brad Foley is building a new-build express car wash in Puerto Rico (Mister CarWash format). To pick the right parcel, we need an automated pipeline that:
1. Pulls every commercial / light-industrial parcel in our 10 target municipios from PR open data
2. Enriches each with assessment value, tax status, traffic, demographics, competition, listings, and zoning overlays
3. Scores parcels across 5 dimensions and surfaces them in a team dashboard at `dashboard.executivecarwashpr.com`

This codebase covers the data pipeline. The dashboard is Phase 2.

**Workspace context:** Beyond this code, the parent workspace at `/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/` also holds the financial model (`PR_Car_Wash_Financial_Model.xlsx`), due diligence tracker, market intelligence report, and Mister CarWash construction packets. Those are not touched by this repo.

---

## 3. Where we are right now

| | |
|---|---|
| **Active phase** | **Phase 2 shipped & live in production** ✅ (2A–2D, all 10 views) + post-Phase-2 map enhancements (PR #1 + #2) merged to `main` and deployed. |
| **Last completed task** | **Carolina + Ponce zoning-code fix** (2026-06-09). Diagnosed the 8/10 dashboard gap as a zoning-taxonomy mismatch (autonomous municipios use non-JP calificación codes; verified via MIPR `descrip`). Added per-municipio `getViableZoningCodes()` resolver (commit `30a5065`); backfilled via dev worker → Carolina 412 + Ponce 241 parcels scored, board now **10/10**. ⚠️ Pipeline still needs a Trigger.dev **prod redeploy**. (Prev: OSM insert perf fix + DORADO occupancy, 2026-06-08.) |
| **Next task** | **Redeploy pipeline to Trigger.dev prod** so scheduled runs keep Carolina/Ponce populated (zoning-code fix `30a5065` is committed+pushed but backfill ran on dev worker — see §11). Then: backfill buildings + occupancy for the 9 parcel-bearing municipios lacking occupancy (only DORADO computed). Audit whether other municipios use autonomous zoning codes too. Still open: Mapbox token in Vercel Production; CRIM source discovery; listings/auction anti-bot. |
| **Phase 2 tracker** | 📋 `docs/superpowers/PHASE-2-TRACKER.md`. Occupancy spec/plan: `docs/superpowers/specs/2026-06-06-parcel-occupancy-filter-design.md` + `docs/superpowers/plans/2026-06-06-parcel-occupancy-filter.md`. |
| **Last update** | 2026-06-09 |

### What just happened
- 🔴→✅ Smoke test surfaced a blocking bug: `scrape.osm-buildings-municipio` exceeded the 600s `maxDuration` for DORADO (per-row Supabase inserts; full set is 32,412 buildings). Fixed via batched inserts — run now completes in ~20s.
- ✅ `analyze.parcel-occupancy` then badged all 183 DORADO parcels; data is live in Supabase (dashboard badges populate now)
- ✅ Fix committed to `main` and shipped to Trigger.dev production via `pnpm --filter @cw/pipeline trigger:deploy`
- 🟡 Confirm `GOOGLE_PLACES_API_KEY` exists in the Trigger.dev **prod** env — the dev smoke run used the local `.env` key; if prod lacks it, scheduled occupancy runs are OSM-only and `has_nearby_business` is always false
- 🟡 Still pending: `NEXT_PUBLIC_MAPBOX_TOKEN` in Vercel Production; buildings/occupancy backfill for the other 9 municipios

### What's blocking us
The CRIM consultation URL pattern. Plan defaulted to `https://emaps.crimpr.net/crimpr/?catastro=...` but that endpoint 403s. Likely candidates to explore: `catastro.crimpr.net/cdprpc/`, `consultas.crimpr.net`, the CRIM "Catastro Digital de Puerto Rico" portal at `satasgis.crimpr.net`.

---

## 4. Architecture at a glance

```
┌──────────────────────────────────────────────────────────────────┐
│ Trigger.dev v3 (scheduled + callable tasks, queues, retries)     │
│   • cron.weekly-spine   (orchestrator — Task 31)                 │
│   • cron.daily-p1                                                │
│   • scrape.mipr-municipio        ← shipped ✅                    │
│   • scrape.crim-municipio        ← shipped ✅                    │
│   • scrape.crim-parcel           ← shipped ✅                    │
└────────────────────┬─────────────────────────────────────────────┘
                     │ uses
┌────────────────────┴─────────────────────────────────────────────┐
│ Adapters & shared utilities                                      │
│   • ArcGISClient        (POST + pagination, used by MIPR)        │
│   • MiprAdapter         (Calificación zoning + lot tier classify)│
│   • FireCrawlClient     (Docker on :3002)                        │
│   • CrimAdapter         (HTML parse via node-html-parser)        │
│   • ScrapeRunLogger     (start/success/partial/failed)           │
│   • diffParcel          (per-field change_log emitter)           │
└────────────────────┬─────────────────────────────────────────────┘
                     │ reads/writes
┌────────────────────┴─────────────────────────────────────────────┐
│ Supabase Postgres + PostGIS 3.3                                  │
│   17 tables — parcels, scores, listings, auctions, municipios,   │
│   competitors, traffic, census, pot_sources/rules, change_log,   │
│   scrape_runs, parcel_notes/tags, dd_stages, team_members, etc.  │
└──────────────────────────────────────────────────────────────────┘
```

---

## 5. Repository map

```
car-wash-platform/
├── apps/
│   └── pipeline/                  Trigger.dev tasks + adapters
│       ├── src/
│       │   ├── adapters/          (arcgis, mipr, firecrawl, crim)
│       │   ├── shared/            (scrape-run-logger, change-log-differ)
│       │   └── trigger/
│       │       ├── callable/      (hello, scrape.mipr-municipio,
│       │       │                   scrape.crim-parcel, scrape.crim-municipio)
│       │       ├── queues.ts
│       │       └── retry-policies.ts
│       └── trigger.config.ts
├── packages/
│   ├── config/                    Municipios, zoning whitelist, weights
│   │                              (TS constants — bundler-friendly)
│   ├── types/                     Shared enums (LotTier, OwnerType, ...)
│   └── db/                        Drizzle schema + PostGIS custom types
│       ├── src/schema/            17 Drizzle table files
│       ├── src/migrate.ts         Migration runner
│       ├── src/seed.ts            Seeds 10 municipios from config
│       └── drizzle/               Generated SQL migrations
├── reference/
│   └── trigger/                   Trigger.dev reference docs (CLAUDE-Trigger.md,
│                                   trigger-mcp.json, trigger-ref.md)
├── docs/                          (Not committed yet — specs/plans live
│                                   at workspace root under docs/superpowers/)
├── .env                           ← Real secrets. Gitignored.
├── .env.example                   ← Template
└── STATUS.md                      ← THIS FILE
```

**Specs & plans (workspace root, not in this repo):**
- `docs/superpowers/specs/2026-05-19-parcel-pipeline-and-dashboard-design.md`
- `docs/superpowers/plans/2026-05-19-phase-1-foundation-and-spine.md`

---

## 6. Tech stack (actually installed)

| Layer | Choice | Version |
|---|---|---|
| Language | TypeScript | 5.6.3 |
| Runtime | Node | 20 LTS |
| Package manager | pnpm workspaces | 9.12.0 |
| Background jobs | Trigger.dev v3 | 3.0.13 (pinned — v4 has breaking changes, defer to Phase 1E) |
| Database | Supabase Postgres + PostGIS | PostGIS 3.3 |
| ORM | Drizzle ORM + drizzle-kit | 0.36.0 / 0.28.0 |
| Web scraping | FireCrawl (self-hosted Docker) | (latest container) |
| HTML parsing | node-html-parser | 6.1.13 |
| Tests | Vitest | 2.1.2 |
| Validation | Zod | 3.25.76 |
| Postgres driver | postgres-js | 3.4.5 |

---

## 7. Environment & credentials

`.env` lives at `car-wash-platform/.env` (workspace root for this app, gitignored). Variables consumed:

| Variable | Set? | Purpose |
|---|---|---|
| `SUPABASE_URL` | ✅ | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | Privileged Supabase key (used by pipeline writes) |
| `DATABASE_URL` | ✅ | Direct Postgres connection (URL-encoded password) |
| `TRIGGER_PROJECT_REF` | ✅ | `proj_dbybfjkyejesknbvdiuw` (also hardcoded as fallback in `trigger.config.ts`) |
| `TRIGGER_SECRET_KEY` | ✅ | For deploy (`trigger deploy`) |
| `CENSUS_API_KEY` | ✅ | US Census ACS — used in Phase 1C |
| `GOOGLE_PLACES_API_KEY` | ✅ | Google Places (New) — used in Phase 1C |
| `GOOGLE_API_KEY_BACKUP` | ✅ | Backup Google API key |
| `FIRECRAWL_BASE_URL` | ✅ | `http://localhost:3002` |
| `FIRECRAWL_API_KEY` | — | Empty (self-hosted FireCrawl doesn't require) |
| `MIPR_LAYER_URL` | ✅ | `https://sige.pr.gov/server/rest/services/MIPR/Calificacion/MapServer/0` |
| `CRIM_CONSULTATION_URL` | 🟡 | `https://emaps.crimpr.net/crimpr/` — **wrong, needs discovery** |

**Dashboard (`apps/web/.env.local`, gitignored; mirror in `apps/web/.env.local.example`):**

| Variable | Set? | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅ | Client Supabase access (RLS) |
| `DASHBOARD_PASSCODE` | ✅ | Shared passcode gate |
| `TRIGGER_SECRET_KEY` | ✅ | Server-only — admin Health re-run button |
| `NEXT_PUBLIC_MAPBOX_TOKEN` | 🟡 | Public `pk.*` token for Mapbox Satellite imagery. **Optional** — map falls back to free Esri imagery when unset. Build-time inlined, so it must exist in each Vercel environment (Production/Preview) to take effect. Restrict the token to project domains in the Mapbox dashboard. |

`.env.example` / `.env.local.example` mirror structure without secrets. Always update both together.

---

## 8. Phase 1 task progress

Plan: `docs/superpowers/plans/2026-05-19-phase-1-foundation-and-spine.md` (workspace root).

### Phase 1A — Foundation (Tasks 1-17) ✅ Complete
| # | Task | Status |
|---|---|---|
| 1 | Initialize monorepo root | ✅ |
| 2 | Install pnpm + root deps | ✅ |
| 3 | Operator fills `.env` | ✅ |
| 4 | `packages/config` (municipios, zoning, weights) | ✅ |
| 5 | `packages/types` (shared enums) | ✅ |
| 6 | Bootstrap `packages/db` with Drizzle | ✅ |
| 7-14 | All 17 schema files | ✅ |
| 15 | Generate + apply initial migration | ✅ (17 tables in Supabase, PostGIS 3.3 enabled) |
| 16 | Seed municipios from config | ✅ (10 rows: 3 P1 + 7 P2) |
| 17 | Bootstrap `apps/pipeline` with Trigger.dev | ✅ |

### Phase 1B — Spine Pipeline (Tasks 18-35)
| # | Task | Status | Notes |
|---|---|---|---|
| 18 | CI workflow (`.github/workflows/ci.yml`) | ✅ | |
| 19 | ArcGIS REST client (TDD, 3 tests) | ✅ | |
| 20 | MIPR adapter (TDD, 4 tests) | ✅ | |
| 21 | `scrape_runs` logger (TDD, 3 tests) | ✅ | |
| 22 | Change-log differ (TDD, 6 tests) | ✅ | |
| 23 | Queues + retry profiles | ✅ | |
| 24 | `scrape.mipr-municipio` task | ✅ | |
| 25 | MIPR smoke test | ✅ | Dorado: 195 parcels |
| 26 | FireCrawl client adapter (TDD, 3 tests) | ✅ | |
| 27 | CRIM HTML parser adapter (TDD, 4 tests) | ✅ | |
| 28 | `scrape.crim-parcel` task | ✅ | |
| 29 | `scrape.crim-municipio` orchestrator | ✅ | |
| 30 | CRIM smoke test | 🚫 **blocked** | Public CRIM portal decommissioned — needs CRIM credentials (see §11) |
| 31 | `cron.weekly-spine` scheduled task | ✅ | Sundays 04:00 AST — MIPR all 10 + CRIM delta P2 |
| 32 | `cron.daily-p1` scheduled task | ✅ | Daily 04:00 AST — CRIM delta P1 |
| 33 | Deploy to Trigger.dev | ✅ | v20260529.3 — 6 tasks live, Trigger.dev v4.4.6 |
| 34 | Operator runbook | ✅ | `docs/runbook.md` |
| 35 | Final E2E smoke test | ✅ | Production: 195 parcels, 2 changed, 0 failed, 7.3s |

**Test totals (Phase 1B):** 24 vitest tests, all green.

### Phase 1C — Scoring & Supporting Sources (Tasks 36-54) ✅ Complete
Plan: `docs/superpowers/plans/2026-05-29-phase-1c-scoring-and-supporting-sources.md`
Spec addendum: `docs/superpowers/specs/2026-05-29-phase-1cde-scoring-market-hardening.md`

| # | Task | Status | Notes |
|---|---|---|---|
| 36 | Migrate `traffic_segments` (dual DTOP/OSM) | ✅ | migration `0001`; `aadt` nullable, add `road_class` |
| 37 | Census ACS variable map config | ✅ | `packages/config/census-variables.ts` |
| 38 | Census adapter (TDD, 3 tests) | ✅ | ACS5 + TIGERweb join on GEOID |
| 39 | `scrape.census-dataset` task | ✅ | |
| 40 | DTOP AADT adapter (TDD, 2 tests) | ✅ | |
| 41 | `scrape.dtop-aadt` task | ✅ | graceful skip — no public PR endpoint yet |
| 42 | Competitor classifier (TDD, 5 tests) | ✅ | |
| 43 | OSM Overpass adapter (TDD, 2 tests) | ✅ | roads + car-wash POIs |
| 44 | Google Places adapter (TDD, 2 tests) | ✅ | |
| 45 | `scrape.osm-municipio` + `scrape.places-municipio` | ✅ | |
| 46 | Scoring `curves` helper (TDD, 3 tests) | ✅ | |
| 47 | lot/traffic/demographics scores (TDD, 8 tests) | ✅ | |
| 48 | competition/availability/composite (TDD, 8 tests) | ✅ | |
| 49 | score-input aggregation (TDD, 4 tests) | ✅ | |
| 50 | `score.compute-batch` task | ✅ | PostGIS spatial gather + append-only scoring |
| 51 | `score.rollups` task | ✅ | |
| 52 | `cron.daily-scoring` + `cron.monthly-data` + `cron.weekly-poi` | ✅ | 5 schedules total ≤ 10 free-tier |
| 53 | Live smoke test (Dorado) | ✅ | see §10 |
| 54 | Deploy + docs + merge | ✅ | |

**Test totals (Phase 1C):** 61 vitest tests, all green. Typecheck clean.
Post-1B fix: Overpass needs a `User-Agent`/`Accept` header (was 406).

### Phase 1D — Market Intelligence (Tasks 55-67) ✅ Code complete (live sources blocked)
Plan: `docs/superpowers/plans/2026-05-29-phase-1d-market-intelligence.md`

| # | Task | Status | Notes |
|---|---|---|---|
| 55 | ListingRow contract + price/area parsers (TDD) | ✅ | |
| 56 | LoopNet/Crexi/RedAtlas/Sothebys adapters + shared extractor (TDD) | ✅ | selectors are placeholders (live DOM blocked) |
| 57 | `scrape.listings-source` task | ✅ | |
| 58 | Geocoding client (TDD) | ✅ | |
| 59 | listing→parcel match scorer (TDD) | ✅ | |
| 60 | `match.listing-to-parcel` task | ✅ | |
| 61 | (live listings smoke) | ⚠️ | sources blocked — see §11 |
| 62 | TS-native PDF parser (`unpdf`) + auction extractor (TDD) | ✅ | |
| 63 | CRIM-subastas / PRIDCO / Hacienda auction adapters (TDD) | ✅ | CRIM graceful-[] |
| 64 | `scrape.auctions-source` + `match.auction-to-parcel` | ✅ | |
| 65 | POT discovery + Haiku extractor (TDD) | ✅ | |
| 66 | `discover.pot-municipio` + `extract.pot-source` + FireCrawl `map()` | ✅ | |
| 67 | `cron.weekly-market` + `cron.daily-pot` | ✅ | 7 schedules total |

**Test totals (through 1D):** 87 vitest tests, all green. Typecheck clean.
**Live data:** blocked by anti-bot/SPA on all commercial sources (§11). Adapters
return `[]`/0 gracefully — pipeline unaffected, availability scores 0 until unblocked.

### Phase 1E — Hardening (Tasks 69-78) ✅ Complete
Plan: `docs/superpowers/plans/2026-05-29-phase-1e-hardening-and-handoff.md`

| # | Task | Status | Notes |
|---|---|---|---|
| 69 | Shared Zod payload schemas + clear-error parser (TDD) | ✅ | fixes opaque `UNDEFINED_VALUE` |
| 70 | Validate all 11 callable payloads | ✅ | `parsePayload(schema, raw, taskId)` |
| 71 | Staleness + spine-privilege evaluator (TDD) | ✅ | |
| 72 | `health.check-staleness` + `cron.weekly-health` | ✅ | 8th schedule |
| 73 | Change-digest builder + `notify.changes` (TDD) | ✅ | email deferred to M2 |
| 74 | Emit change digest at end of daily scoring | ✅ | |
| 75 | Queue/retry/idempotency audit | ✅ | all aligned; added keys to daily-scoring + weekly-health |
| 76 | Free-tier budget guard test | ✅ | asserts ≤10 schedules (currently 8) |
| 77 | Runbook + README extension | ✅ | |
| 78 | Local verify + STATUS close + merge | ✅ | health/notify SQL verified vs live DB; dashboard smoke + deploy = operator |

**Test totals (through 1E):** 96 vitest tests, all green. Typecheck clean.
**Trigger.dev v4 migration:** already done in 1B (not a 1E task).

### Phase 2 (planned, separate plan)
- Dashboard at `dashboard.executivecarwashpr.com` — Next.js 15 on Vercel, Supabase Auth (magic link, email allowlist), MapLibre GL + PMTiles, shadcn/ui, DD pipeline Kanban, parcel shortlist, change-log feed, admin tools

---

## 9. The 10 target municipios

| Code | Name | MIPR label | Tier | FIPS | Parcels in DB (latest) |
|---|---|---|---|---|---|
| CAROLINA | Carolina | Carolina | P1 | 72031 | 0 |
| CAGUAS | Caguas | Caguas | P1 | 72025 | 0 |
| DORADO | Dorado | Dorado | P1 | 72051 | **195** ✅ |
| SAN_JUAN | San Juan | San Juan | P2 | 72127 | 0 |
| BAYAMON | Bayamón | Bayamón | P2 | 72021 | 0 |
| PONCE | Ponce | Ponce | P2 | 72113 | 0 |
| ARECIBO | Arecibo | Arecibo | P2 | 72013 | 0 |
| AGUADILLA | Aguadilla | Aguadilla | P2 | 72005 | 0 |
| ISABELA | Isabela | Isabela | P2 | 72071 | 0 |
| MAYAGUEZ | Mayagüez | Mayagüez | P2 | 72097 | 0 |

Viable zoning codes (PR JP Calificación system, NOT legacy Reglamento Conjunto):
- `C-I` Comercial Intermedio
- `C-T` Comercial Turístico
- `C-L` Comercial Liviano
- `I-L` Industrial Liviano

Lot tier thresholds (acres): `tight` 0.75-1.0 / `standard` 1.0-1.5 / `generous` 1.5-2.5 / `oversized` 2.5+ / (excluded < 0.75)

---

## 10. Smoke test history

| Date | Task | Input | Result | Notes |
|---|---|---|---|---|
| 2026-05-27 | `scrape.mipr-municipio` | `{municipioCode:"DORADO"}` | ✅ `{recordsIn: 195, recordsAdded: 195, recordsChanged: 0, recordsFailed: 0}` | First end-to-end. 1m 5.7s. |
| 2026-05-28 | `scrape.crim-parcel` | `{catastro:"083-040-016-92"}` | 🟡 `{catastro, changed: false}` — log: "CRIM returned no data" | URL pattern wrong; FireCrawl reported HTTP 403 from `emaps.crimpr.net/crimpr/` |
| 2026-05-29 | `scrape.mipr-municipio` | `{municipioCode:"DORADO"}` | ✅ `{recordsIn:195, recordsAdded:0, recordsChanged:2, recordsFailed:0}` | Production deploy (Trigger.dev v4, Supabase pooler). 7.3s. Phase 1B complete. |
| 2026-05-29 | `scrape.census-dataset` | `{municipioCode:"DORADO"}` | ✅ `{recordsIn:22, recordsUpserted:22}` | Phase 1C smoke. ACS5 + TIGERweb layer 8. |
| 2026-05-29 | `scrape.places-municipio` | `{municipioCode:"DORADO"}` | ✅ `{competitors:16}` | Google Places (New). |
| 2026-05-29 | `scrape.osm-municipio` | `{municipioCode:"DORADO"}` | ✅ `{roads:342, competitors:1}` | First attempt 406 (missing UA); fixed by adding `User-Agent`/`Accept` headers. |
| 2026-05-29 | `score.compute-batch` | `{municipioCode:"DORADO"}` | ✅ `{scored:183}` | composite min20/avg32/max52; traffic min0/avg15/max55 (OSM road class, no AADT). |
| 2026-05-29 | `score.rollups` | `{}` | ✅ `{written:1}` | DORADO: 183 viable, median composite 26, top 44. |
| 2026-05-30 | **deploy** (1C–1E) | `pnpm trigger:deploy` | ✅ Version `20260530.1`, **26 tasks** (8 schedules) | Trigger.dev v4.4.6. Deployment `yv5hd6t6`. |
| 2026-05-30 | `health.check-staleness` (prod) | `{}` | ✅ `{staleCount:0, stale:[], spineAlert:false}` | Phase 1E observability live. |
| 2026-05-30 | `notify.changes` (prod) | `{}` | ✅ `{total:0, byType:{}}` | 24h window (prior 197 changes now older). |
| 2026-05-30 | `score.compute-batch` (prod) | `{municipioCode:"DORADO"}` | ✅ `{scored:183, version:"0.1.0"}` | Scoring verified in prod. |
| 2026-05-30 | `scrape.census-dataset` (prod) | `{}` | ✅ **rejected**: `[scrape.census-dataset] invalid payload — municipioCode: Required` | Phase 1E Zod validation confirmed. |
| 2026-05-30 | `scrape.census-dataset` (prod) | `{municipioCode:"DORADO"}` | ✅ `{recordsIn:22, recordsUpserted:22}` | Prod env vars (TIGERweb) working. |
| 2026-05-30 | **dashboard Phase 2A** (local) | passcode=ExecutiveDashboard | ✅ 3/3 Playwright smokes: redirect→login, wrong passcode error, correct passcode→Municipios (DORADO: 183 viable, median 34, top 52). Parcels table renders 183 rows. | Phase 2A smoke. |
| 2026-05-30 | **dashboard Phase 2B** (local) | passcode + RPCs | ✅ 5/5 Playwright: 2A three + map canvas mounts + row→detail score breakdown. RPCs verified: parcels_geojson(DORADO)=183, competitors=17, traffic=342, parcel_detail composite=33. `pnpm build` clean. | Phase 2B smoke. |
| 2026-05-31 | **dashboard Phase 2C** (local) | passcode + writes | ✅ 6/6 Playwright incl. note→shortlist→activity round-trip. Caught + fixed missing anon SELECT RLS on workflow tables (2A omitted them). `activity_feed()`=197 pipeline rows. 116 tests green; `pnpm build` clean. | Phase 2C smoke. |
| 2026-05-31 | **dashboard Phase 2D** (local) | passcode + admin | ✅ 10/10 Playwright (listings tabs, admin health/scoring/team). `scrape_runs_summary()`=3 pipelines. 121 tests green; `pnpm build` clean (all 10 routes). All 10 views built. | Phase 2D smoke. Vercel deploy = operator step. |
| 2026-06-08 | `scrape.osm-buildings-municipio` | `{municipioCode:"DORADO"}` | 🔴 **TIMED_OUT** (`MAX_DURATION_EXCEEDED`, 600s) — only 3,825 of 32,412 rows inserted | **Bug caught by smoke test.** Per-row `INSERT` loop = one Supabase round-trip per building (~200/min); 32k buildings can't finish in 10 min. |
| 2026-06-08 | `scrape.osm-buildings-municipio` (fixed) | `{municipioCode:"DORADO"}` | ✅ `{buildings: 32412}` in ~20s | Fix: batched insert (500 rows/statement) in `scrape-osm-buildings-municipio.ts`. Run via dev worker (writes same Supabase). **Shipped to prod via `trigger:deploy` 2026-06-08.** |
| 2026-06-08 | `analyze.parcel-occupancy` | `{municipioCode:"DORADO"}` | ✅ `{analyzed: 183}` | All 183 DORADO parcels badged: 97 developed (avg conf 0.93) / 83 vacant / 3 likely_developed. Places nearby-business signal active (68 hits) — local `.env` key present. |
| 2026-06-09 | `scrape.mipr-municipio` | `{municipioCode:"CAROLINA"}` | ✅ `{recordsIn:438, recordsAdded:438}` → 412 unique in table | After per-municipio zoning fix (`30a5065`). Codes: I-1 232, C-2 52, IL-1 35, C-4 26, C-6 19, C-1 15, IL-2 9, CT-3 8, CT-2 6, C-5 5, C-3 3, CC-1 2. Ran on dev worker. |
| 2026-06-09 | `scrape.mipr-municipio` | `{municipioCode:"PONCE"}` | ✅ `{recordsIn:279, recordsAdded:279}` → 241 unique | Codes: DI.1 216, DI.2 24, C 1. (CT/CM excluded — residential "Comunidad".) |
| 2026-06-09 | `score.compute-batch` + `score.rollups` | CAROLINA, PONCE, `{}` | ✅ scored 412 + 241; rollups `{written:10}` | Board now shows **10/10 municipios**. |

---

## 11. Open issues / next decisions

### 🔴 Phase 1D market sources blocked by anti-bot / SPA (live-sourcing blocked)

**Discovery findings (2026-05-29, probed via local FireCrawl :3002):** All Phase 1D
commercial market sources are inaccessible to HTML scraping. The Phase 1D *code*
(adapters, parsers, matchers, scoring integration) is complete and unit-tested
(87 tests green) — only the **live data acquisition** is blocked.

| Source | Probe result |
|---|---|
| LoopNet | Akamai HTTP "Access Denied" |
| Crexi | Angular SPA shell only; `api.crexi.com` returns Cloudflare 403 ("Just a moment") |
| Red Atlas | Empty `<body>` — pure client-rendered SPA, no server HTML |
| PR Sotheby's | Cloudflare `challenge-container` (bot challenge) |
| PRIDCO | Webflow page; no static available-properties list at the probed URL |
| Dorado municipal `/map` | returns only the homepage link (no crawlable sitemap) |
| CRIM subastas | credential-blocked (see below) |

**Why:** self-hosted FireCrawl (headless Chromium, datacenter IP) is detected by
Akamai/Cloudflare and by SPA XHR-auth flows. Listing/auction data never reaches
the DOM the scraper sees.

**Graceful degradation:** the pipeline is NOT broken — with zero listings/auctions,
the availability dimension scores 0 (already the case in the 1C smoke), and composite
scores remain valid. Market data simply stays empty until a source is unblocked.

**To unblock (future focused effort, pick per source):**
1. Official APIs with keys/partner access (Crexi, Red Atlas both have JSON APIs behind auth).
2. A stealth/residential-proxy scraping provider (hosted FireCrawl, ScrapingBee, Bright Data).
3. Government sources (PRIDCO/Hacienda/municipal POT): re-probe exact live URLs + structures;
   these are the most likely to yield without anti-bot defeat.

### 🔴 CRIM data source decommissioned — credentials needed (blocked)

**Discovery findings (2026-05-28):** The old `emaps.crimpr.net` HTML consultation system is fully offline (HTTP 000). All candidate replacements were probed exhaustively:

| Domain | Result |
|---|---|
| `emaps.crimpr.net` | HTTP 000 — host gone |
| `satasgis.crimpr.net` | HTTP 000 — host gone |
| `consultas.crimpr.net` | HTTP 000 — host gone |
| `catastro.crimpr.net` (ArcGIS Enterprise) | All Parcelario layers return 499 Token Required |
| `portal.crim360.com` (MI CRIM portal) | All property services require registered account |
| `skala.crimpr.net` (Appraiser Portal) | Internal CRIM staff only |

CRIM's replacement system is an ArcGIS Enterprise portal (`catastro.crimpr.net`) with no anonymous REST access. Property data (Dueño, Valor Tasado, Estado Tributario, Dirección) is only accessible after authentication.

**Current state:** `CrimAdapter.fetchParcel()` detects the dead base URL and returns `null` immediately with a console warning. All CRIM fields will be `null` in the DB until credentials are configured.

**To unblock:** Brent registers a "MI CRIM" account at [portal.crim360.com](https://portal.crim360.com/crimpr/index.htm), then:
1. Add `CRIM_PORTAL_USERNAME` and `CRIM_PORTAL_PASSWORD` to `.env`/`.env.example`
2. Update `CRIM_CONSULTATION_URL` to the live ArcGIS feature service URL
3. Rewrite `CrimAdapter` to use ArcGIS token-auth (same pattern as `ArcGISClient`)
4. Re-run smoke test for catastro `083-040-016-92`

### 🟢 `GOOGLE_PLACES_API_KEY` in Trigger.dev prod (resolved 2026-06-08)
`analyze.parcel-occupancy` reads `process.env.GOOGLE_PLACES_API_KEY` for the nearby-business signal; without it the task runs OSM-only (`has_nearby_business` always false). Brad added the key to the Trigger.dev **Production** environment on 2026-06-08, so scheduled occupancy runs get the full Places signal. (Env vars are runtime — no redeploy needed; will be exercised on the next prod/scheduled run.)

### 🟢 Carolina + Ponce zero parcels — RESOLVED 2026-06-09 (zoning-taxonomy mismatch)
**Root cause:** Carolina and Ponce are autonomous municipios; their Plan de Ordenación Territorial uses calificación vocabularies different from the JP standard (`C-I/C-T/C-L/I-L`) that `viableZoningCodes` assumed, so the MIPR query matched almost nothing → 0 viable parcels. NOT a pipeline/MIPR bug and NOT truly "none." Diagnosed via the MIPR service `descrip` field (e.g. Ponce `CT` = "Comunidad Tradicional"/residential, not Comercial Turístico).
**Fix (commit `30a5065`):** split config into `defaultViableZoningCodes` + per-municipio `municipioViableZoningCodes` + `getViableZoningCodes()` resolver; `scrape.mipr-municipio` now resolves codes per municipio; `viableZoningCodes` is the union for dashboard filter/labels. Carolina codes: CC-1, C-1..C-6, CT-1/2/3, I-1, IL-1, IL-2. Ponce: C, DI.1, DI.2.
**Backfill (dev worker → same Supabase):** Carolina 412 parcels (412 scored), Ponce 241 (241 scored); `score.rollups` wrote all 10 → board now shows **10/10**.
**⚠️ Still needed:** redeploy pipeline to **Trigger.dev prod** (`pnpm --filter @cw/pipeline trigger:deploy`) so scheduled runs keep Carolina/Ponce populated — the backfill ran on the dev worker; prod still has the old codes.
**Follow-up:** the other 8 municipios may be under-counted if they also use autonomous codes — audit `descrip` coverage per municipio. Full brief: project memory `carolina-ponce-missing-parcels`.

### 🟢 OSM buildings insert performance (resolved 2026-06-08)
`scrape.osm-buildings-municipio` originally inserted one row per building (one Supabase round-trip each), which exceeded the 600s `maxDuration` for DORADO (32,412 buildings). Fixed with chunked inserts (`INSERT_CHUNK_SIZE = 500`) → ~20s. Shipped to prod. Pattern worth replicating if other tasks show the same per-row loop.

### 🟢 Trigger.dev v3 → v4 migration (deferred)
CLI nags about v4.4.6 every dev run. Defer to Phase 1E. v4 has SDK breaking changes that would interrupt pipeline build momentum.

### 🟢 `.env` duplication for Drizzle CLI (resolved)
Originally needed `cp .env packages/db/.env` for migrate/seed. Now resolved — `migrate.ts`, `seed.ts`, and `drizzle.config.ts` all explicitly load from workspace root via `dotenv`. Safe to delete `packages/db/.env` if it lingers (gitignored).

### 🟢 Payload validation on Trigger tasks (deferred)
Wrong payload to `scrape.crim-municipio` produced an opaque `UNDEFINED_VALUE` postgres error rather than a clear "missing municipioCode". Could add Zod schemas to task payloads in Phase 1E.

### 🟢 Workspace cleanup (deferred)
Stray `src/trigger/example.ts`, `trigger.config.ts`, and empty `reference/` from initial `trigger.dev init` attempts at the workspace root (outside `car-wash-platform/`). Cosmetic — delete when convenient.

---

## 12. Decision log

Why each non-obvious choice was made. Append as we go.

| Decision | Rationale |
|---|---|
| Trigger.dev v3 (pinned `3.0.13`) | v4 has SDK breaking changes; defer migration until pipeline is stable |
| Drizzle ORM over Prisma | Lighter weight, better SQL transparency, easier PostGIS custom types |
| FireCrawl self-hosted Docker | User already had it; sidesteps cloud quotas; no SaaS dependency for CRIM/listings |
| Config as TS constants, not YAML | esbuild bundles imports natively; YAML read via `readFileSync` broke Trigger.dev bundling |
| PR Calificación codes (C-I, C-T, C-L, I-L) | These are what the live MIPR layer actually uses; the legacy Reglamento Conjunto (C-2, C-3) codes are obsolete |
| Title-case `mipr_name` + UPPERCASE `code` | MIPR stores "Bayamón"/"San Juan" with accents; our internal code stays ASCII for safe URL/SQL handling |
| 17 tables, not 12 | Spec evolved during design to add `parcel_notes`, `parcel_tags`, `dd_stages`, `pot_sources`, `pot_rules` |
| `sige.pr.gov`, NOT `gis.jp.pr.gov` | Original plan URL is dead (entire ArcGIS Server returns 500); SIGE is the live equivalent |
| Hardcode project ref in `trigger.config.ts` | Trigger CLI runs the config file before dotenv loads; project ref isn't a secret |
| 7 schedules (3 daily + 2 weekly + 1 monthly + 1 health) | Trigger free tier allows exactly 10; leaves 3 slots of headroom |
| Strip `.js` extensions from relative imports in `packages/db` | drizzle-kit 0.28 CJS resolution chokes on them |
| Centroid algorithm skips ring's closing vertex | GeoJSON rings are closed (first === last); including the duplicate biases the arithmetic mean |
| (1C) `traffic_segments` holds both DTOP AADT and OSM road geometry | Avoids a separate `osm_roads` table; rows discriminated by `source` (`DTOP` aadt-set / `OSM` road_class-set) |
| (1C) Census = ACS5 only on critical path; LEHD/CBP/VIUS deferred | The 5-dim score consumes only ACS5 fields; LEHD/LODES doesn't cover PR; CBP/VIUS feed no dimension |
| (1C) DTOP probe-first, OSM road class always present | DTOP public ArcGIS endpoint unconfirmed; OSM fallback means traffic scores exist with zero AADT |
| (1C) Overpass needs `User-Agent` + `Accept` headers | Public Overpass proxy returns 406 for requests with no recognizable UA |

## 13. Quick commands

All paths assume you're at `/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/car-wash-platform/`.

```bash
# Install / refresh dependencies
pnpm install

# Typecheck everything
pnpm -r typecheck

# Run all tests
pnpm -r test

# Apply DB migrations
pnpm --filter @cw/db migrate

# Re-seed 10 municipios (idempotent upsert)
pnpm --filter @cw/db seed

# Drizzle Studio (visual DB browser)
pnpm --filter @cw/db studio

# Start Trigger.dev dev mode (registers all tasks, opens dashboard)
cd apps/pipeline && pnpm trigger:dev
# Then test in browser at https://cloud.trigger.dev

# Deploy pipeline to Trigger.dev cloud (Phase 1B Task 33)
cd apps/pipeline && pnpm trigger:deploy
```

### FireCrawl Docker (Mac mini)
```bash
# Check status
docker ps --filter "name=firecrawl"

# Restart if exited (order matters — rabbitmq must be healthy first)
docker start firecrawl-redis-1 firecrawl-rabbitmq-1 firecrawl-nuq-postgres-1 firecrawl-playwright-service-1
# Wait for rabbitmq to report "healthy" (~30-60s), then:
docker start firecrawl-api-1

# Smoke test
curl -s -X POST -H "Content-Type: application/json" \
  -d '{"url":"https://example.com","formats":["markdown"]}' \
  http://localhost:3002/v1/scrape
```

### Supabase verification queries
```sql
-- All tables present?
SELECT table_name FROM information_schema.tables
WHERE table_schema='public' AND table_type='BASE TABLE'
ORDER BY table_name;

-- PostGIS version
SELECT postgis_version();

-- Parcels per municipio + lot tier
SELECT municipio_code, lot_tier, zoning_code, COUNT(*) AS n
FROM parcels
GROUP BY municipio_code, lot_tier, zoning_code
ORDER BY municipio_code, lot_tier;

-- Recent change_log entries
SELECT change_type, COUNT(*), MAX(detected_at) AS last_seen
FROM change_log
GROUP BY change_type;

-- Most recent scrape runs
SELECT pipeline_name, status, records_in, records_added, records_changed, finished_at
FROM scrape_runs ORDER BY started_at DESC LIMIT 10;
```

---

## 14. How to keep this doc fresh

**After completing any task:**
1. Tick the box in §8.
2. Add any new smoke test result to §10.
3. Append the parcel count or other metric to §9 if applicable.
4. If a non-obvious decision was made, add a row to §12.

**At session end:**
1. Update "Last update" date in §3.
2. Update "Last completed task" and "Next task" in §3.
3. If a blocker emerged, add to §11.
4. Commit this doc with the rest of the change.

**For a new AI agent starting cold:**
1. Read this doc top-to-bottom.
2. Skim `docs/superpowers/specs/2026-05-19-parcel-pipeline-and-dashboard-design.md` for design rationale.
3. Skim `docs/superpowers/plans/2026-05-19-phase-1-foundation-and-spine.md` for the 35-task playbook.
4. Run `git log --oneline | head -30` for chronological context.
5. Check `docker ps`, then run smoke commands in §13 to verify environment is sane.

---

*Last updated: 2026-05-31 by Claude (PHASE 2 COMPLETE — all 10 dashboard views shipped (2A foundation/auth, 2B map+detail, 2C workflow, 2D listings+admin); 6 read RPCs + write RLS; 121 tests green (98 pipeline + 23 web); 10/10 Playwright; build clean; merged to main. Remaining: live Vercel deploy to dashboard.executivecarwashpr.com (operator: project link + env + CNAME)).*
