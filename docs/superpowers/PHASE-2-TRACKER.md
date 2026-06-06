# Phase 2 — Team Dashboard · Progress Tracker

> **Single source of truth for Phase 2 progress across sessions.** Update this after
> every sub-phase (and ideally every task). New agent starting cold: read this top to
> bottom, then `car-wash-platform/STATUS.md`, then the relevant sub-phase plan.

**Last updated:** 2026-06-06 — **Phase 2 shipped & live in production** (2A–2D). Post-Phase-2 map enhancements merged: PR #1 (legend, scoring/zoning reference, parcel filters) and PR #2 (Map/Satellite toggle — Mapbox imagery with key-free Esri fallback).

---

## 1. What we're building

A private, desktop-only web dashboard at `dashboard.executivecarwashpr.com` for the
(≤10-person) acquisition team to explore scored parcels on a map + in tables, triage
them through an 8-stage due-diligence pipeline, and capture notes/tags/shortlist
decisions. It reads the live Supabase data the **Phase 1 pipeline already populates** —
no new data sources. This is the human layer on top of the pipeline.

**Full design:** [`specs/2026-05-30-phase-2-dashboard.md`](specs/2026-05-30-phase-2-dashboard.md)

---

## 2. Locked architecture decisions

| Decision | Choice | Why |
|---|---|---|
| App location | `car-wash-platform/apps/web` (Next.js 15, App Router, React 19) | Monorepo; reuses `@cw/config` + `@cw/types`; separate Vercel project |
| Auth | **Shared passcode** (`DASHBOARD_PASSCODE` env, signed `dashboard_session` cookie) | Small private team; simpler than per-user magic links. **NOT** Supabase Auth. |
| Passcode value | `ExecutiveDashboard` | Set in `apps/web/.env.local` (gitignored) + Vercel env at deploy |
| Data access | Supabase **anon key** client + Postgres **RPCs** | RLS `USING (true)` on all tables; passcode is the real gate. NOT Drizzle (bypasses RLS). |
| Map | **GeoJSON-direct** via MapLibre + PostGIS `ST_AsGeoJSON` RPC | ~hundreds–few-thousand parcels; no PMTiles/tippecanoe/tiling task |
| Styling | Tailwind **v4** + shadcn/ui (Radix) | shadcn CLI generates v4; `@theme inline` in globals.css registers tokens |
| Tables | TanStack Table | filter/sort the parcels grid |
| URL state | filters serialize to query params | shareable links across the team |
| Tests | Vitest (unit) + Playwright (E2E) | matches pipeline tooling |
| Scope | All 10 views; §13 items deferred | mobile, email alerts, Google SSO, structured Property Diligence checklist, weight persistence = OUT |

---

## 3. Sub-phase status

| Sub-phase | Scope | Plan doc | Status |
|---|---|---|---|
| **2A** | Scaffold + passcode auth + RLS + read-only Municipios & Parcels-table | [`plans/…phase-2a-foundation-auth-readonly.md`](plans/2026-05-30-phase-2a-foundation-auth-readonly.md) | ✅ **DONE** (2026-05-30, merged) |
| **2B** | MapLibre map on `/parcels` + dimension-score columns + Parcel Detail page + score breakdown | [`plans/…phase-2b-map-and-parcel-detail.md`](plans/2026-05-30-phase-2b-map-and-parcel-detail.md) | ✅ **DONE** (2026-05-30) |
| **2C** | Workflow: notes, tags, shortlist, DD kanban, activity feed (RLS writes) | [`plans/…phase-2c-workflow-and-dd.md`](plans/2026-05-30-phase-2c-workflow-and-dd.md) | ✅ **DONE** (2026-05-31) |
| **2D** | Listings/auctions + admin (health re-run, team roster, scoring preview) + Vercel deploy | [`plans/…phase-2d-listings-admin-deploy.md`](plans/2026-05-30-phase-2d-listings-admin-deploy.md) | ✅ **DONE** (2026-05-31) — code complete; live Vercel deploy = operator step |

---

## 4. The 10 views

| # | Route | Purpose | Sub-phase | Status |
|---|---|---|---|---|
| 1 | `/` | Municipios ranked by rollups | 2A | ✅ |
| 2 | `/parcels` | Filterable table + map + dimension columns | 2A table / 2B map | ✅ |
| 3 | `/parcels/[catastro]` | Parcel detail + mini-map + 5-dim score | 2B | ✅ |
| 4 | `/listings` | Listings & auctions feeds (2 tabs) | 2D | ✅ |
| 5 | `/shortlist` | Parcels tagged `shortlist` | 2C | ✅ |
| 6 | `/dd` | 8-stage DD kanban (dropdown to move) | 2C | ✅ |
| 7 | `/activity` | Merged pipeline + team event feed | 2C | ✅ |
| 8 | `/admin/health` | scrape_runs summary + manual re-run | 2D | ✅ |
| 9 | `/admin/team` | Team roster (feeds name picker) | 2D | ✅ |
| 10 | `/admin/scoring` | Weight sliders + client-side re-rank preview | 2D | ✅ |

---

## 5. Phase 2A — completed work (reference)

**13 commits on branch `phase-2a-dashboard`** (not yet merged to main as of 2026-05-30).

Built:
- `apps/web` Next.js 15 scaffold + Tailwind v4 + shadcn/ui primitives
- `lib/supabase.ts` — anon client; `lib/database.types.ts` — generated Supabase types (incl. `latest_rollups` RPC)
- `lib/auth.ts` — `isValidPasscode()` (TDD, 4 tests)
- `lib/parcel-filters.ts` — URL filter (de)serialization (TDD, 3 tests)
- `app/login` — passcode form + server action (sets `dashboard_session` cookie)
- `middleware.ts` — cookie gate (redirects to `/login`)
- `app/(dashboard)/layout.tsx` + `components/app-sidebar.tsx` — shell
- `app/(dashboard)/page.tsx` — **Municipios** view (reads `latest_rollups()`)
- `app/(dashboard)/parcels/page.tsx` + `components/parcels/parcels-table.tsx` — **Parcels** filterable table
- `e2e/dashboard.spec.ts` — 3 Playwright smokes (all pass)

DB (applied to Supabase prod, project `wymsyrwcixndfcvtzerp`):
- RLS `USING (true)` SELECT for `anon, authenticated` on all 15 data tables
- `latest_rollups()` RPC (one latest rollup row per municipio)
- Migration recorded at `packages/db/drizzle/0002_phase2_rls_and_rpcs.sql`

**Tests:** 105 green (98 pipeline + 7 web). **Verified:** DORADO shows 183 viable parcels, median composite 34, top 52.

### Phase 2B — completed work (reference)

**~11 commits on branch `phase-2b-dashboard`** (merged to main after verification).

Built:
- `lib/score-color.ts` — composite→color ramp (TDD, 4 tests); shared by map paint + (future) badges
- `lib/map-style.ts` — key-free OSM raster basemap (MapTiler upgrade documented)
- `components/parcels/parcel-map.tsx` — MapLibre map: composite-colored parcel polygons, competitor points + traffic lines (togglable), click→detail, fit-to-data
- `components/parcel-detail/score-breakdown.tsx` + `parcel-mini-map.tsx`
- `app/(dashboard)/parcels/page.tsx` — refactored to fetch via `parcels_geojson`; renders map + table from one source
- `components/parcels/parcels-table.tsx` — added 5 sortable dimension-score columns (organize by lot/traffic/demo/comp/avail)
- `app/(dashboard)/parcels/[catastro]/page.tsx` — parcel detail (view 3)
- `e2e/dashboard.spec.ts` — +2 smokes (map canvas + row→detail)

DB (applied via Supabase MCP, recorded at `packages/db/drizzle/0003_phase2b_map_rpcs.sql`):
- `parcels_geojson(filters…)`, `competitors_geojson()`, `traffic_geojson()`, `parcel_detail(catastro)`

**Tests:** 109 green (98 pipeline + 11 web). 5/5 Playwright. **Verified:** DORADO 183 parcels on map (median 34/top 52), 17 competitors, 342 traffic segments.

### Phase 2C — completed work (reference)

**~12 commits on branch `phase-2c-dashboard`** (merged to main after verification).

Built (first sub-phase with **writes**):
- `lib/identity.ts` — `resolveUserName()` (TDD, 3 tests); sidebar "Your name" field → `dashboard_user` cookie (default "Team")
- `lib/dd-stages.ts` — 8-stage DD config + `nextStage`/`isTerminal` (TDD, 4 tests)
- `app/(dashboard)/parcels/[catastro]/actions.ts` — `addNote`/`addTag`/`removeTag`/`moveDdStage` server actions (anon client, attribution via cookie)
- `parcel-detail/notes-thread.tsx`, `tag-chips.tsx` (+ shortlist toggle), `dd-control.tsx` — wired into detail page; client calls `router.refresh()` after writes
- `app/(dashboard)/shortlist/page.tsx` (view 5), `dd/page.tsx` + `dd-card.tsx` (view 6, dropdown-to-move), `activity/page.tsx` (view 7)

DB (recorded at `packages/db/drizzle/0004_phase2c_workflow.sql`):
- Dropped team_members FKs on `parcel_notes.author` / `parcel_tags.added_by` / `dd_stages.assigned_to` (free-text attribution)
- Write RLS (anon+authenticated) **and** the missing SELECT RLS on the 3 workflow tables (2A's pass had omitted them — caught by the workflow smoke)
- `activity_feed(p_limit)` RPC (unions change_log + notes + tags + DD)

**Decisions:** attribution = name-picker cookie; DD moves = dropdown (no drag-drop).
**Tests:** 116 green (98 pipeline + 18 web). 6/6 Playwright (incl. note→shortlist→activity round-trip). **Gotcha fixed:** workflow tables needed an explicit anon SELECT policy + `router.refresh()` for the UI to reflect writes.

### Phase 2D — completed work (reference)

**~10 commits on branch `phase-2d-dashboard`** (merged to main after verification).

Built (the final views + deploy prep):
- `app/(dashboard)/listings/page.tsx` — Listings & Auctions (view 4), two shadcn Tabs (empty states; market sources blocked)
- `app/(dashboard)/admin/health/` — Pipeline Health (view 8): `scrape_runs_summary()` table + manual Trigger re-run server action (`lib/trigger-rerun.ts`, REST, server-only `TRIGGER_SECRET_KEY`, graceful if unset)
- `app/(dashboard)/admin/team/` — Team roster (view 9): CRUD on `team_members`; feeds the sidebar name `<datalist>`
- `app/(dashboard)/admin/scoring/` — Scoring preview (view 10): weight sliders re-rank top-25 client-side (`lib/scoring-preview.ts`, TDD 5 tests); no persistence
- `components/app-sidebar.tsx` — admin nav section + name picker datalist
- `vercel.json` — monorepo build/install config

DB (recorded at `packages/db/drizzle/0005_phase2d_admin.sql`):
- `scrape_runs_summary()` RPC (latest run per pipeline + age)
- `team_members` write RLS (anon, passcode-gated)

**Decisions:** deploy is the final operator step; admin views ungated (single passcode); team roster feeds the name picker.
**Tests:** 121 green (98 pipeline + 23 web). 10/10 Playwright. `pnpm build` clean (all 10 routes).

**⏳ Remaining operator step — Vercel deploy** (see plan D9 step 4): create the Vercel project (Root Directory `apps/web`), set env vars (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `DASHBOARD_PASSCODE`, optional `TRIGGER_SECRET_KEY`), deploy, add `CNAME dashboard → cname.vercel-dns.com`, smoke the live URL, record in STATUS §10.

---

## 6. Cold-start facts for the next agent

```
Working dir:   /Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/car-wash-platform
Dashboard app: apps/web   (pnpm --filter @cw/web <script>)
Supabase proj: wymsyrwcixndfcvtzerp  (URL https://wymsyrwcixndfcvtzerp.supabase.co)
Passcode:      ExecutiveDashboard   (apps/web/.env.local → DASHBOARD_PASSCODE)
Branch:        main                 (2A–2D merged); Phase 2 complete — only the Vercel deploy remains
```

Common commands (from `apps/web`):
```bash
pnpm dev                      # dev server (try a high port, e.g. --port 3010)
pnpm typecheck                # tsc --noEmit
pnpm test                     # vitest unit tests
pnpm test:e2e                 # playwright (auto-starts dev server on :3010)
# Smoke a gated page without logging in:
curl -s -H "Cookie: dashboard_session=1" http://localhost:3010/
```

Supabase access for an agent: use the Supabase **MCP** tools (`apply_migration`,
`execute_sql`, `generate_typescript_types`) with `project_id=wymsyrwcixndfcvtzerp`.
The `supabase` CLI needs a login token that isn't configured here.

RPCs live: `latest_rollups` (2A); `parcels_geojson`, `competitors_geojson`,
`traffic_geojson`, `parcel_detail` (2B); `activity_feed` (2C); `scrape_runs_summary` (2D). All built.
After adding any RPC, regenerate `apps/web/lib/database.types.ts` via the MCP.

---

## 7. Known follow-ups / watch-items

- **2A–2D all merged to main. Phase 2 is code-complete.** Only the live Vercel deploy + DNS remain (operator).
- **Trigger re-run endpoint** (`lib/trigger-rerun.ts`) uses the v1 REST endpoint; verify against the live Trigger.dev project on first real re-run — it surfaces HTTP errors rather than failing silently.
- **Attribution is cookie-based** (`dashboard_user`, default "Team") since the app is passcode-only — no per-user auth. Author columns are free text. Upgrade to real per-user identity only if the team outgrows this.
- **Workflow tables use permissive write RLS** (anon USING/CHECK true) — the passcode gates the app. If per-user auth is ever added, tighten these.
- **Map basemap = OSM raster (key-free).** Fine for internal low volume; for production
  swap to a MapTiler vector style via `NEXT_PUBLIC_MAPTILER_KEY` (see `lib/map-style.ts`).
- **Only DORADO has data** today (183 parcels + rollup). Other 9 municipios show empty
  states until their pipelines run — not a dashboard bug.
- **Market data empty** (listings/auctions blocked, base STATUS §11) — Views 4 & the
  availability column render empty states by design.
- **Basemap provider** for the 2B map: decide at 2B kickoff (free MapTiler key vs OSM raster).
- **`apps/web/app/layout.tsx`** uses `Geist` font via `next/font` (added by shadcn init) — intentional.
- **RLS is permissive (`USING (true)`)** — fine because the passcode gates the app. If
  per-user auth is ever added, tighten these and re-enable the `is_team_member()` helpers
  (already written in the spec, not currently applied).

---

## 8. Doc index

| Doc | Purpose |
|---|---|
| [`specs/2026-05-30-phase-2-dashboard.md`](specs/2026-05-30-phase-2-dashboard.md) | Full Phase 2 design contract (architecture, RLS, all 10 views, sub-phase breakdown, decisions) |
| [`plans/2026-05-30-phase-2a-foundation-auth-readonly.md`](plans/2026-05-30-phase-2a-foundation-auth-readonly.md) | Executed 2A plan (passcode-auth version) |
| [`plans/2026-05-30-phase-2b-map-and-parcel-detail.md`](plans/2026-05-30-phase-2b-map-and-parcel-detail.md) | Executed 2B plan (map + parcel detail) |
| [`plans/2026-05-30-phase-2c-workflow-and-dd.md`](plans/2026-05-30-phase-2c-workflow-and-dd.md) | Executed 2C plan (notes, tags, shortlist, DD, activity) |
| [`plans/2026-05-30-phase-2d-listings-admin-deploy.md`](plans/2026-05-30-phase-2d-listings-admin-deploy.md) | Executed 2D plan (listings, admin, deploy prep) |
| [`specs/2026-06-04-map-legend-and-filters-design.md`](specs/2026-06-04-map-legend-and-filters-design.md) | Post-Phase-2 spec: map legend, scoring/zoning reference, parcel filters |
| [`plans/2026-06-04-map-legend-and-filters.md`](plans/2026-06-04-map-legend-and-filters.md) | Executed plan for the map-enhancements (PR #1) |
| `car-wash-platform/STATUS.md` | Living project status (§3 current phase, §10 smoke history) |
| **THIS FILE** | Phase 2 cross-session progress tracker |

> **Basemap decision (resolved 2026-06-06):** map now offers a Map/Satellite toggle —
> **Mapbox Satellite** imagery (`NEXT_PUBLIC_MAPBOX_TOKEN`, build-time inlined) with a
> key-free **Esri World Imagery** fallback + Esri reference labels. OSM raster remains the
> default street basemap. See `apps/web/lib/map-style.ts` (`satelliteImagery()`).
