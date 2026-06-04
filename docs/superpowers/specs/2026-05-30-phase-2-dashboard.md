# Executive CarWash PR — Phase 2 Team Dashboard (Design Spec)

> **Status:** Design contract for Phase 2. Supersedes and expands §11 of the base
> spec ([`2026-05-19-parcel-pipeline-and-dashboard-design.md`](2026-05-19-parcel-pipeline-and-dashboard-design.md)).
> Phase 1 (the data pipeline) is complete, deployed (Trigger.dev `v20260530.1`),
> and smoke-verified — see base `STATUS.md`. This document is the source of truth
> for the dashboard the team uses to act on that data.

> **Decisions locked with operator (2026-05-30):**
> 1. **Map = GeoJSON-direct**, not PMTiles. At current scale (~183 parcels in DB,
>    a few thousand max across 10 municipios) MapLibre renders Supabase GeoJSON
>    fine. No `tippecanoe`, no nightly tiling task, no extra Trigger schedule.
> 2. **Phase 2 ships as sub-phases 2A → 2D**, mirroring the proven 1A–1E cadence;
>    each sub-phase is independently demoable.
> 3. **All 10 views are in scope**; §13 deferrals (mobile, email alerts, Google
>    SSO, structured Property Diligence checklist, weight persistence) stay deferred.

---

## 1. Goal

Give the (small, ≤10-person) acquisition team a private, fast, desktop web app at
`dashboard.executivecarwashpr.com` to **explore scored parcels on a map and in
tables, triage them through an 8-stage due-diligence pipeline, and capture notes,
tags, and shortlist decisions** — all reading the live Supabase data the Phase 1
pipeline already populates. No new data sources; this is the human layer on top of
the pipeline.

---

## 2. Success Criteria

A team member can, end to end:

1. Receive a magic link, click it, and land authenticated on the dashboard (and a
   non-allowlisted email is rejected before any data loads).
2. See the 10 municipios ranked by attractiveness with comparison metrics.
3. Filter the parcels table (municipio, lot tier, zoning, composite-score range,
   has-listing, tax-delinquent) and watch a synced map update — with the filter
   state encoded in the URL so a teammate opening the link sees the same view.
4. Open a parcel's detail page: full record, map, score breakdown, listings/auctions,
   notes, tags, and DD-stage history.
5. Add a note, add/remove a tag (incl. `shortlist`), and move the parcel across the
   DD kanban — and have those persist with RLS enforced (only team members write).
6. See listings & auctions feeds, the shortlist, an activity feed of recent
   pipeline + team events, and (admin) pipeline health with a manual re-run button,
   team management, and a scoring-weight preview.

**Non-goals (this phase):** mobile/responsive layout, email/Slack alerts, Google
SSO, the structured Property Diligence checklist sub-feature, runtime persistence of
scoring weights, server-rendered map tiles (PMTiles).

---

## 3. Architecture

### 3.1 Where it lives

A **new Next.js app at `apps/web`** in the existing pnpm monorepo, deployed as a
**separate Vercel project** rooted at `apps/web` (base decision D1/D12). It reuses
the workspace packages — `@cw/types` (enums), `@cw/config` (municipios, zoning,
scoring weights) — for zero type drift with the pipeline. It does **not** import
`@cw/db` / Drizzle (see §3.3).

```
car-wash-platform/
├── apps/
│   ├── pipeline/            (unchanged — Trigger.dev tasks + adapters)
│   └── web/                 NEW — Next.js 15 dashboard (separate Vercel project)
├── packages/
│   ├── config/             reused (municipios, zoning, scoringWeights)
│   ├── types/              reused (LotTier, OwnerType, DD stages, …)
│   └── db/                 pipeline-only; Phase 2 adds RLS + RPC migrations here
```

### 3.2 Tech stack (pin latest stable at scaffold time)

| Layer | Choice | Notes |
|---|---|---|
| Framework | **Next.js 15 (App Router)** + React 19 | Server Components default; route handlers + server actions for writes |
| Language | TypeScript 5.6 | shared `tsconfig` base with the monorepo |
| Auth + data | **`@supabase/ssr`** Supabase client | cookie-based JWT, RLS enforced per request |
| DB types | `supabase gen types typescript` → `apps/web/lib/database.types.ts` | regenerate when schema changes |
| UI | **shadcn/ui** (Radix + Tailwind) | component code generated into `apps/web/components/ui` |
| Styling | Tailwind CSS | design tokens as CSS custom properties (see web rules) |
| Map | **MapLibre GL JS** (v4+) | GeoJSON sources, no tile server |
| Tables | **TanStack Table** | filter/sort the parcels grid |
| URL state | `nuqs` (or native `useSearchParams`) | filters live in query params |
| Tests | **Vitest** (unit) + **Playwright** (E2E, key flows) | matches pipeline test tooling |
| Hosting | Vercel (Hobby, free) | separate project; CNAME `dashboard` → Vercel |

### 3.3 Data access: Supabase client + Postgres RPC (RLS-enforced)

All user-facing reads and writes go through the **Supabase SSR client** using the
**anon key + the user's JWT** so **Row-Level Security is the enforcement boundary**
(defense in depth, base §11 / D4). The pipeline keeps writing with the service-role
key, which bypasses RLS — so RLS only ever gates the dashboard.

- **Simple reads** (tables, single records) use PostgREST via the Supabase client.
- **Spatial / aggregate reads** (parcels-as-GeoJSON for a viewport+filters, score
  joins, rollup math) use **Postgres RPC functions** (`SECURITY INVOKER`, so RLS on
  the underlying tables still applies). Geometry is returned as GeoJSON via
  `ST_AsGeoJSON`.
- **Writes** (notes, tags, DD-stage transitions) use server actions calling the
  Supabase client; RLS confines them to authenticated team members.

> **Why not Drizzle in the web app?** Drizzle connects as the privileged DB role and
> bypasses RLS, which would defeat the defense-in-depth requirement. Drizzle stays
> the pipeline's tool; the dashboard uses the RLS-aware Supabase client. Type safety
> comes from generated Supabase types + shared `@cw/types` enums.

### 3.4 Map approach (GeoJSON-direct)

- A `parcels_geojson(filters…)` RPC returns a `FeatureCollection` of parcel
  centroids (or polygons when zoomed in) with `composite_score`, `lot_tier`,
  `zoning_code`, `has_active_listing` properties.
- MapLibre renders it as a GeoJSON source with a data-driven color ramp on
  `composite_score`. Two more sources: `competitors_geojson` (colored by type) and
  `traffic_geojson` (colored by AADT / road class). Layer toggles in the UI.
- Click a feature → highlight + open the parcel detail drawer/page.
- Viewport bbox + active filters serialize to the URL; reload restores the view.
- **Scale guard:** if a single municipio ever exceeds ~5k rendered features, switch
  the polygon layer to centroids-only beyond a zoom threshold. PMTiles remains the
  documented upgrade path if total parcels grow past tens of thousands.

---

## 4. Auth & Security

- **Magic link** via Supabase Auth (email OTP link). No passwords.
- **Allowlist:** `team_members` is the source of truth. A Supabase Auth user that is
  not an `is_active` row in `team_members` is signed out and shown an "access
  pending" page — enforced in middleware **and** in RLS (two layers).
- **Roles:** `analyst` (default) and `admin`. Admin gates `/admin/team` and the
  team-management writes; everything else is open to any active member.
- **RLS on every table** the dashboard touches. Helper SQL function
  `is_team_member()` and `is_admin()` (both `SECURITY DEFINER`, reading
  `auth.jwt() ->> 'email'`) keep policies non-recursive and DRY.
- **Middleware** (`apps/web/middleware.ts`) refreshes the session and gates all
  routes except `/login` and the auth callback.
- Standard hardening headers (CSP with per-request nonce, HSTS, `X-Content-Type-
  Options`, `Referrer-Policy`, `Permissions-Policy`) per the web security rules.

### RLS policy matrix

| Table | SELECT | INSERT / UPDATE / DELETE |
|---|---|---|
| `team_members` | team members | `is_admin()` only |
| `municipios`, `parcels`, `scores`, `municipio_rollups`, `listings`, `auction_events`, `competitors`, `traffic_segments`, `census_blockgroups`, `pot_*`, `change_log`, `scrape_runs` | team members | none from dashboard (pipeline writes via service role, bypassing RLS) |
| `parcel_notes` | team members | author = `auth.email()` (insert/update/delete own) |
| `parcel_tags` | team members | team members may add/remove; `added_by = auth.email()` |
| `dd_stages` | team members | team members may insert transitions + set `exited_at` |

---

## 5. Views

All routes live under an authenticated `(dashboard)` route group with a shared
sidebar shell. Routes mirror base spec §11.

| # | Route | Purpose | Sub-phase |
|---|---|---|---|
| 1 | `/` | **Municipios** — 10 municipios ranked by `attractiveness_score`; comparison metrics from `municipio_rollups` | 2A |
| 2 | `/parcels` | **Parcels** — filterable TanStack table synced to a MapLibre map; filters in URL | 2A (table) → 2B (map) |
| 3 | `/parcels/[catastro]` | **Parcel Detail** — full record, mini-map, 5-dimension score breakdown, listings/auctions, notes, tags, DD timeline | 2B (record+map+scores) → 2C (notes/tags/DD) |
| 4 | `/listings` | **Listings & Auctions** — two tabs (`listings`, `auction_events`), each a table with match-confidence + link to matched parcel | 2D |
| 5 | `/shortlist` | **Shortlist** — parcels carrying the `shortlist` tag | 2C |
| 6 | `/dd` | **DD Pipeline** — kanban across the 8 DD stages; drag a card to transition | 2C |
| 7 | `/activity` | **Activity Feed** — merged `change_log` (pipeline) + notes/tags/DD events (team) | 2C |
| 8 | `/admin/health` | **Pipeline Health** — `scrape_runs` summary + staleness; manual task re-run via Trigger | 2D |
| 9 | `/admin/team` | **Team Management** — add/remove/deactivate members (admin only) | 2D |
| 10 | `/admin/scoring` | **Scoring Weights** — sliders over the 6 weights; client-side composite re-rank preview (no persistence) | 2D |

### View detail notes

- **Municipios (1):** one card/row per municipio from the latest `municipio_rollups`
  row per `scoring_version`. Show viable count, median composite, top composite,
  median assessed $/m², competitor density, top corridor AADT. Sort by
  `attractiveness_score`.
- **Parcels (2):** columns = catastro, municipio, lot tier, acres, zoning,
  composite + per-dimension chips, assessed $/m², has-listing, tax status. Filters:
  municipio (multi), lot tier (multi), zoning (multi), composite range, has-listing,
  tax-delinquent. Default sort: composite desc. Row click → detail. Map (2B) shows
  the same filtered set.
- **Parcel Detail (3):** header (catastro, municipio, address, owner, assessed value,
  tax status); mini-map centered on the parcel polygon; score panel showing each of
  the 5 dimensions with the stored sub-fields (e.g. traffic shows `traffic_aadt_max`,
  `nearest_highway`; competition shows `nearest_wash_type`, `modern_express_2mi`);
  listings/auctions matched to this catastro; notes thread; tag chips; DD-stage
  timeline with a stage-change control.
- **Admin / Scoring (10):** read `scoringWeights` from `@cw/config` as the baseline.
  Six sliders (lot, traffic, demographics, competition, availability — must sum to
  1.00, plus a normalize button). Preview recomputes `composite = Σ wᵢ·dimᵢ` **on
  the client** from the already-stored per-dimension scores of the top-N parcels and
  shows the re-ranked list side by side with the current ranking. **No write-back** —
  persistence is deferred (§13). A copy-to-clipboard emits the new weights block for a
  developer to paste into `@cw/config` + bump `scoring_version` if adopted.
- **Admin / Health (8):** latest `scrape_runs` per pipeline with status, counts,
  duration, and last-run age vs. the staleness thresholds (reuse the pipeline's
  staleness logic via an RPC or recompute in SQL). A "re-run" button triggers the
  corresponding Trigger.dev task via its REST API using a server-side token.

---

## 6. Database changes (in `packages/db`)

Phase 2 adds **no new tables** — the workflow tables (`parcel_notes`, `parcel_tags`,
`dd_stages`) and observability tables already exist from Phase 1A. Phase 2 adds:

1. **RLS migration** — `ENABLE ROW LEVEL SECURITY` + policies for every table per the
   §4 matrix, plus `is_team_member()` / `is_admin()` SQL functions.
2. **RPC migration** — read functions:
   - `parcels_geojson(p_municipios text[], p_lot_tiers text[], p_zoning text[], p_min_composite int, p_max_composite int, p_has_listing bool, p_tax_delinquent bool)` → parcels FeatureCollection with latest score.
   - `competitors_geojson(p_municipios text[])` and `traffic_geojson(p_municipios text[])`.
   - `parcel_detail(p_catastro text)` → parcel + latest score row + counts.
   - `latest_rollups()` → one `municipio_rollups` row per municipio (latest version).
   - `activity_feed(p_limit int)` → unioned pipeline + team events, newest first.
   - `scrape_runs_summary()` → latest run per pipeline + age.
   All `SECURITY INVOKER` so RLS applies; geometry via `ST_AsGeoJSON`.

These are plain SQL migrations in `packages/db/drizzle/` (RLS/RPC aren't expressible
in the Drizzle schema DSL; add them as raw SQL migration files and document them).

---

## 7. Sub-phase breakdown (each independently demoable)

> Full bite-sized TDD plans live in `docs/superpowers/plans/2026-05-30-phase-2{a,b,c,d}-*.md`.
> 2A is written in full now; 2B–2D are written at task granularity and expand to
> micro-steps when each sub-phase starts.

### Phase 2A — Foundation, Auth, read-only shell *(plan written in full)*
Scaffold `apps/web`; Supabase SSR auth (magic link + allowlist); middleware gating;
RLS migration + `is_team_member`/`is_admin`; shared sidebar shell; **Municipios (1)**
view from `latest_rollups()`; **Parcels (2)** table (no map yet) with URL-encoded
filters. **Demo:** log in, see ranked municipios, filter the parcels table.

### Phase 2B — Map & parcel detail
`parcels_geojson` / `competitors_geojson` / `traffic_geojson` RPCs; MapLibre map on
`/parcels` synced to the table + URL viewport; layer toggles; **Parcel Detail (3)**
record + mini-map + 5-dimension score breakdown (read-only). **Demo:** filter parcels
on the map, click through to a parcel's full scored record.

### Phase 2C — Workflow & DD
Notes thread (write), tag chips incl. `shortlist` (write), DD-stage timeline + control
on the detail page; **DD kanban (6)** with drag-to-transition; **Shortlist (5)**;
**Activity feed (7)** via `activity_feed()`. RLS write policies exercised end to end.
**Demo:** note a parcel, shortlist it, drag it through DD, see it in the activity feed.

### Phase 2D — Listings, auctions & admin
**Listings & Auctions (4)**; **Admin Health (8)** with manual Trigger re-run;
**Admin Team (9)** (admin-gated CRUD on `team_members`); **Admin Scoring (10)**
client-side re-rank preview. Production deploy to Vercel + DNS + Phase 2 smoke.
**Demo:** browse market feeds, re-run a pipeline task from the UI, manage the team,
preview a re-weighting.

---

## 8. Cost

Unchanged from base §12: Vercel Hobby (2nd project) free, Supabase free, no new
Trigger schedules (the re-run button calls existing tasks ad hoc). **$0/mo.** MapLibre
+ GeoJSON adds no service cost. Map basemap tiles: use a free raster/vector basemap
(e.g. a free MapTiler key or OSM raster) — confirm at 2B kickoff.

---

## 9. Risks & open questions

| # | Risk / question | Plan |
|---|---|---|
| R1 | Empty market data (listings/auctions blocked, base §11) | Views render with empty states; availability scores already 0. Not a blocker. |
| R2 | `attractiveness_score` / some `municipio_rollups` fields may be null until rollups run for all 10 municipios (only DORADO has parcels today) | Municipios view handles nulls; sort puts populated municipios first. Seed/scrape more municipios independently of the dashboard. |
| R3 | Basemap tile provider choice + key | Decide at 2B kickoff; default to a free MapTiler key in `.env`, fall back to OSM raster. |
| R4 | Trigger.dev REST re-run auth from a Vercel server action | Use `TRIGGER_SECRET_KEY` server-side only; never expose to the client. |
| R5 | Supabase Auth magic-link email deliverability | Use Supabase's built-in email for the small team; custom SMTP deferred. |
| OQ1 | Polygon vs centroid default on the map | Start polygons; switch to centroids beyond a zoom/feature-count threshold (§3.4). |

---

## 10. Decisions log (Phase 2)

| # | Decision | Rationale |
|---|---|---|
| P2-D1 | GeoJSON-direct map, not PMTiles | ~hundreds–few-thousand parcels render fine; avoids `tippecanoe` native binary + a nightly tiling task. PMTiles is the documented scale-up path. |
| P2-D2 | Supabase SSR client + RPC for the web app, not Drizzle | RLS must be the enforcement boundary (defense in depth); Drizzle bypasses RLS as the privileged role. |
| P2-D3 | `apps/web` in the monorepo, separate Vercel project | Reuse `@cw/types`/`@cw/config` with zero drift (D12); isolated deploy keeps internal data off the marketing site (D1). |
| P2-D4 | No new tables in Phase 2 | Workflow + observability tables already shipped in 1A; Phase 2 adds only RLS + read RPCs. |
| P2-D5 | `/admin/scoring` previews client-side, no persistence | §13 defers the weight-feedback loop; composite is a linear sum of stored dimension scores, so re-ranking needs no recompute or new table. |
| P2-D6 | Split into 2A–2D | Mirrors the proven 1A–1E cadence; each sub-phase ships a demoable slice. |
| P2-D7 | Manual re-run button calls existing Trigger tasks ad hoc | No new schedule; stays within the 10-schedule free tier. |

---

*Authored 2026-05-30. Consumes base spec ([2026-05-19](2026-05-19-parcel-pipeline-and-dashboard-design.md)) §8 data model, §9 scoring, §11 dashboard. Next: execute `2026-05-30-phase-2a-foundation-auth-readonly.md`.*
