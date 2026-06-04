# Executive CarWash PR — Parcel Pipeline & Team Dashboard

**Date**: 2026-05-19
**Status**: Design complete, awaiting review before implementation planning
**Stakeholder**: Brad Foley (foleyb429@gmail.com)
**Workspace**: `/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash`

---

## 1. Goal

Build the data and workflow platform that supports a new-build Mister CarWash-format express car wash development in Puerto Rico. The platform finds the right parcels, scores them continuously, surfaces availability signals, and gives a 5-person team a shared workspace to run due diligence.

Two coupled sub-projects sharing one codebase, schema, and infrastructure:

| Phase | Sub-project | Month |
|---|---|---|
| 1 | **Parcel Pipeline** — automated scraping, scoring, change detection | Month 1 |
| 2 | **Team Dashboard** — `dashboard.executivecarwashpr.com`, views, DD tracking | Month 2 |

Phase 2 depends on Phase 1's data being populated. Phase 1 can ship and run before Phase 2 begins.

---

## 2. Success Criteria

### Phase 1 — Parcel Pipeline
- All commercial-zoned parcels (C-2, C-3, CT, I-1, I-L) across the 10 target municipios are present in the database with current geometry, ownership (from CRIM), and zoning.
- 5 dimensional scores + composite computed for every viable parcel, recomputed daily.
- Active listings from at least 4 of {LoopNet, Crexi, Red Atlas, PR Sotheby's, one additional broker} are matched to parcels nightly.
- Upcoming auctions from CRIM subastas + PRIDCO + Hacienda are detected and matched within 7 days of publication.
- All scheduled tasks run within the Trigger.dev free tier (≤10 schedules, ≤20 concurrent runs).
- Change log records every detected parcel change, queryable by date.

### Phase 2 — Dashboard
- 5 team members can sign in via magic link to `dashboard.executivecarwashpr.com`.
- Municipio ranking landing page loads in <2s and shows the 10 target municipios with comparison metrics.
- Parcels list+map view supports filtering by score, lot tier, listing presence, tax status, and tag.
- DD pipeline kanban tracks every shortlisted parcel through 8 stages with full history.
- Activity feed surfaces all team actions and pipeline events in reverse chronological order.

---

## 3. Target Geography

10 municipios, two priority tiers:

| Priority | Municipios | FIPS |
|---|---|---|
| **P1** (daily CRIM refresh) | Carolina, Caguas, Dorado | 72031, 72025, 72051 |
| **P2** (weekly CRIM refresh) | San Juan, Bayamón, Ponce, Arecibo, Aguadilla, Isabela, Mayagüez | 72127, 72021, 72113, 72013, 72005, 72071, 72097 |

Same data shape collected for both tiers; only scrape cadence differs. Rationale: P1 captures the strategic priority targets for first-development consideration; P2 enables cross-municipio comparison on pricing, demographics, and competition.

---

## 4. Siting Criteria (the filter spec)

| Dimension | Treatment | Source field(s) |
|---|---|---|
| **Lot size** | Tag, do not filter | `lot_tier`: tight (0.75–1.0ac) / standard (1.0–1.5ac) / generous (1.5–2.5ac) / oversized (>2.5ac); parcels <0.75ac excluded |
| **Zoning** | Hard filter | Allow only `C-2, C-3, CT, I-1, I-L` (Reglamento Conjunto) |
| **Traffic** | Score 0–100 | AADT × OSM road class × distance to corridor (≤1 mile / 1609m) |
| **Demographics** | Score 0–100 | Pop, HH income, vehicles/HH, age 25–74, age 55–74 (within 3mi catchment) |
| **Competition** | Score 0–100 | Distance to nearest *modern_express* wash; hand-wash and self-serve never penalize |
| **Availability** | Score 0–100 | Active listings, upcoming auctions, tax delinquency, owner type signals |

Composite weights (tunable, version-stamped):

| Dimension | Weight |
|---|---|
| Lot | 0.10 |
| Traffic | 0.25 |
| Demographics | 0.25 |
| Competition | 0.20 |
| Availability | 0.20 |

---

## 5. Data Sources

### Tier 1 — Parcel spine

| # | Source | Access | Tool | Auth | Cadence |
|---|---|---|---|---|---|
| 1 | MIPR / JP GeoPortal (`gis.jp.pr.gov`) | ArcGIS REST POST + pagination | `httpx` | None | Weekly full |
| 2 | CRIM (`emaps.crimpr.net`) | Browser scrape, form-driven | FireCrawl (local Docker) | None (rate-limit 1/1.5s) | P1 daily, P2 weekly |

### Tier 2 — Scoring inputs

| # | Source | Access | Tool | Auth | Cadence |
|---|---|---|---|---|---|
| 3 | DTOP / ACT AADT | ArcGIS REST or annual PDF parse | `httpx` + `pdfplumber` | None | Annual |
| 4 | US Census ACS (PR-covered) | REST | `httpx` | Free API key | Monthly |
| 5 | Census LEHD (commuting) | REST | `httpx` | Same key | Quarterly |
| 6 | Census CBP (business density) | REST | `httpx` | Same key | Annual |
| 7 | Census VIUS (vehicle inventory) | REST | `httpx` | Same key | Annual (if PR covered) |
| 8 | OpenStreetMap Overpass | POST | `httpx` | None (rate-limit 1/60s) | Weekly |
| 9 | Google Places (New) | REST | Google SDK | API key, IP-restricted | Weekly |

### Tier 3 — Listings (Stream A: active for-sale)

| # | Source | Access | Tool | Auth | Cadence |
|---|---|---|---|---|---|
| 10 | LoopNet | Scrape | FireCrawl | None | Weekly |
| 11 | Crexi | Endpoints + scrape | `httpx` + FireCrawl | None | Weekly |
| 12 | Red Atlas | Scrape | FireCrawl | None (anon) | Weekly |
| 13 | PR Sotheby's | HTML scrape | `httpx` | None | Weekly |
| 14 | One major broker site (TBD) | HTML scrape | `httpx` | None | Weekly |

### Tier 4 — Distress signals (Stream B: about to be available)

| # | Source | Access | Tool | Auth | Cadence |
|---|---|---|---|---|---|
| 15 | CRIM tax sale subastas | PDF download | `pdfplumber` | None | Weekly |
| 16 | PRIDCO available sites | HTML scrape | `httpx` | None | Weekly |
| 17 | Hacienda auctions | HTML/PDF scrape | `httpx` + `pdfplumber` | None | Weekly |

### Tier 5 — POT overlays (two-stage)

| Stage | Purpose | Tool | Cadence |
|---|---|---|---|
| Discovery | Find candidate POT URLs per municipio | FireCrawl `/map` + Google CSE fallback | Weekly |
| Extraction | Download + parse known POT docs | FireCrawl `/scrape` + `pdfplumber` + LLM extraction (Claude Haiku or Gemini Flash) | Daily hash check, parse on change |

### Excluded (with rationale)

- `data.pr.gov` — portal dormant
- Facebook Marketplace — anti-bot + low signal-to-noise; defer
- MLS PR — closed system, broker license required; defer to Month 3
- Trulia — Zillow redundant in PR coverage
- Zillow, Realtor.com — defer to Month 2 (Stream A already has 5 sources)
- Clasificados Online — user-flagged unreliable; defer
- Estado.pr.gov, Rama Judicial, permits — indirect signals, defer to Month 2

---

## 6. Pre-Implementation Checklist

To gather before implementation kickoff:

| # | Item | Where | Time | Cost |
|---|---|---|---|---|
| 1 | Census API key | api.census.gov/data/key_signup.html | 2 min | Free |
| 2 | Google Cloud project + enable Places API (New) + Geocoding API | console.cloud.google.com | 15 min | Free + $200/mo credit |
| 3 | Google Places API key, IP/referrer restricted | Inside the GCP project | 5 min | — |
| 4 | Confirm FireCrawl Docker healthy on Mac mini | `docker ps` | 1 min | Free (owned) |
| 5 | Create Supabase project, enable PostGIS extension | supabase.com → Project → Database → Extensions | 10 min | Free tier |
| 6 | Save Supabase service role key + project URL | Supabase Project Settings → API | 2 min | — |
| 7 | Create Trigger.dev project | trigger.dev → New project | 5 min | Free tier |
| 8 | DNS access for `executivecarwashpr.com` (to add `dashboard.` CNAME later) | Existing DNS provider | 5 min | — |

---

## 7. Architecture

### High-level flow

```
                Trigger.dev (7 cron schedules)
                          │
              ┌───────────┼───────────┐
              ▼           ▼           ▼
        Spine Pipeline  Market    Scoring & Match
        (MIPR + CRIM)   Pipeline  (every-day pass)
                        (listings + POI
                         + auctions + POT)
                          │
                          ▼
                ┌────────────────────┐
                │  Source Adapters   │  (one module per source, isolated)
                │  ArcGIS · FireCrawl │
                │  Census · OSM · Google · PDF
                └────────────────────┘
                          │
                          ▼
                ┌────────────────────┐
                │  Supabase Postgres │  (17 tables, PostGIS, RLS-enabled)
                │  + Drizzle ORM     │
                └────────────────────┘
                          │
                          ▼
                ┌────────────────────┐
                │  Dashboard         │  Next.js 15 on Vercel
                │  (dashboard.       │  Supabase Auth (magic link)
                │   executivecarwashpr.com)  MapLibre + PMTiles
                └────────────────────┘
```

### Tech stack

| Layer | Choice |
|---|---|
| Language | TypeScript (Node 20 LTS) |
| Orchestration | Trigger.dev v3 (free tier) |
| Database | Supabase Postgres + PostGIS (free tier) |
| ORM | Drizzle |
| Scraping (JS-heavy) | FireCrawl (self-hosted Docker) |
| Scraping (plain HTTP) | `httpx` / `node-fetch` |
| PDF parsing | `pdfplumber` (Python lambda) or `pdf-parse` (TS) — TBD in implementation |
| Frontend framework | Next.js 15 App Router |
| Frontend hosting | Vercel (Hobby) |
| UI components | shadcn/ui + Tailwind |
| Tables | TanStack Table |
| Maps | MapLibre GL + PMTiles vector tiles |
| Auth | Supabase Auth (magic link) |
| Charts | Recharts |
| Server state | TanStack Query |

### Monorepo structure

```
car-wash-platform/
├── apps/
│   ├── pipeline/                     # Trigger.dev project — scraping, scoring
│   │   ├── src/
│   │   │   ├── trigger/              # Trigger.dev tasks (schedules, callable)
│   │   │   ├── adapters/             # Source-specific HTTP/scraping modules
│   │   │   ├── scoring/              # Pure scoring functions
│   │   │   └── shared/
│   │   ├── trigger.config.ts
│   │   └── package.json
│   └── dashboard/                    # Next.js app
│       ├── app/
│       │   ├── (auth)/
│       │   ├── (dashboard)/
│       │   └── api/
│       ├── components/
│       ├── lib/
│       └── package.json
├── packages/
│   ├── db/                           # Drizzle schema, migrations, shared queries
│   │   ├── schema/
│   │   └── migrations/
│   ├── config/                       # YAML configs (municipios, zoning, weights)
│   └── types/                        # Shared TS types
├── reference/
│   └── trigger/                      # CLAUDE-Trigger.md, trigger-ref.md, trigger-mcp.json
├── docs/
│   └── superpowers/specs/
└── package.json                      # pnpm workspace root
```

Both `apps/pipeline` and `apps/dashboard` import from `packages/db` — single source of truth for schema and types. Two separate Vercel projects deploy from the same repo using the "Root Directory" setting on each project.

---

## 8. Data Model

PostGIS-enabled Postgres. SRID 4326 throughout. Geometry indexes via GIST.

### Core tables

```sql
-- Config
CREATE TABLE municipios (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  fips_code TEXT NOT NULL UNIQUE,
  priority_tier TEXT NOT NULL,                  -- 'P1' | 'P2'
  centroid GEOMETRY(Point, 4326) NOT NULL,
  bbox GEOMETRY(Polygon, 4326) NOT NULL,
  search_radius_m INT NOT NULL DEFAULT 8000
);

CREATE TABLE team_members (
  email TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'analyst',         -- 'analyst' | 'admin'
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- Spine
CREATE TABLE parcels (
  catastro TEXT PRIMARY KEY,
  municipio_code TEXT NOT NULL REFERENCES municipios(code),
  geom GEOMETRY(MultiPolygon, 4326) NOT NULL,
  centroid GEOMETRY(Point, 4326) NOT NULL,
  area_m2 NUMERIC(12,2) NOT NULL,
  area_acres NUMERIC(8,4) GENERATED ALWAYS AS (area_m2 / 4046.8564) STORED,
  lot_tier TEXT NOT NULL,                       -- 'tight' | 'standard' | 'generous' | 'oversized'
  zoning_code TEXT NOT NULL,
  zoning_source TEXT NOT NULL,                  -- 'MIPR' | 'POT_OVERRIDE'
  owner_name TEXT,
  owner_type TEXT,
  assessed_value NUMERIC(14,2),
  assessed_per_m2 NUMERIC(10,2) GENERATED ALWAYS AS (assessed_value / NULLIF(area_m2, 0)) STORED,
  tax_status TEXT,
  address_street TEXT,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_mipr_sync_at TIMESTAMPTZ NOT NULL,
  last_crim_sync_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX parcels_geom_gix      ON parcels USING GIST(geom);
CREATE INDEX parcels_centroid_gix  ON parcels USING GIST(centroid);
CREATE INDEX parcels_municipio_idx ON parcels(municipio_code);
CREATE INDEX parcels_lot_tier_idx  ON parcels(lot_tier);
CREATE INDEX parcels_zoning_idx    ON parcels(zoning_code);
```

### Scoring (append-only, versioned)

```sql
CREATE TABLE scores (
  id BIGSERIAL PRIMARY KEY,
  catastro TEXT NOT NULL REFERENCES parcels(catastro),
  scoring_version TEXT NOT NULL,                -- semver
  lot_score SMALLINT NOT NULL,
  traffic_score SMALLINT NOT NULL,
  traffic_aadt_max INT,
  nearest_highway TEXT,
  distance_to_road_m INT,
  demographics_score SMALLINT NOT NULL,
  pop_3mi INT,
  median_hh_income NUMERIC(10,2),
  vehicles_per_hh NUMERIC(4,2),
  pct_age_25_74 NUMERIC(5,2),
  pct_age_55_74 NUMERIC(5,2),
  competition_score SMALLINT NOT NULL,
  nearest_wash_id BIGINT,
  nearest_wash_type TEXT,
  nearest_wash_m INT,
  modern_express_2mi SMALLINT NOT NULL,
  availability_score SMALLINT NOT NULL,
  has_active_listing BOOLEAN NOT NULL DEFAULT FALSE,
  listing_count SMALLINT NOT NULL DEFAULT 0,
  lowest_asking_price NUMERIC(14,2),
  next_auction_date DATE,
  is_tax_delinquent BOOLEAN NOT NULL DEFAULT FALSE,
  composite_score SMALLINT NOT NULL,
  scored_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX scores_catastro_version_idx ON scores(catastro, scoring_version, scored_at DESC);
CREATE INDEX scores_composite_idx ON scores(composite_score DESC) WHERE scoring_version = '0.1.0';
```

### Listings & auctions

```sql
CREATE TABLE listings (
  id BIGSERIAL PRIMARY KEY,
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_url TEXT NOT NULL,
  matched_catastro TEXT REFERENCES parcels(catastro),
  match_confidence NUMERIC(3,2),
  asking_price NUMERIC(14,2),
  price_per_m2 NUMERIC(10,2),
  listing_title TEXT,
  listing_address TEXT,
  area_m2_listed NUMERIC(12,2),
  broker_name TEXT,
  broker_phone TEXT,
  listing_status TEXT NOT NULL,
  raw JSONB NOT NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(source, source_id)
);

CREATE TABLE auction_events (
  id BIGSERIAL PRIMARY KEY,
  source TEXT NOT NULL,
  source_url TEXT NOT NULL,
  matched_catastro TEXT REFERENCES parcels(catastro),
  match_confidence NUMERIC(3,2),
  auction_type TEXT NOT NULL,
  auction_date DATE,
  minimum_bid NUMERIC(14,2),
  status TEXT NOT NULL,
  details_text TEXT,
  raw JSONB NOT NULL,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### Supporting tables

```sql
CREATE TABLE municipio_rollups (
  municipio_code TEXT NOT NULL REFERENCES municipios(code),
  scoring_version TEXT NOT NULL,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  viable_parcel_count INT NOT NULL,
  median_assessed_per_m2 NUMERIC(10,2),
  pct_lot_tier_tight NUMERIC(5,2),
  pct_lot_tier_standard NUMERIC(5,2),
  pct_lot_tier_generous NUMERIC(5,2),
  pop_3mi_avg INT,
  median_hh_income_avg NUMERIC(10,2),
  aadt_max_corridor INT,
  aadt_max_corridor_name TEXT,
  competitor_count INT,
  competitors_per_10k_pop NUMERIC(6,2),
  median_composite_score SMALLINT,
  top_composite_score SMALLINT,
  attractiveness_score SMALLINT,
  PRIMARY KEY (municipio_code, scoring_version, computed_at)
);

CREATE TABLE competitors (
  id BIGSERIAL PRIMARY KEY,
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,                           -- 'modern_express' | 'self_serve' | 'full_service' | 'unknown'
  location GEOMETRY(Point, 4326) NOT NULL,
  address TEXT,
  rating NUMERIC(2,1),
  rating_count INT,
  raw JSONB NOT NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(source, source_id)
);

CREATE TABLE traffic_segments (
  id BIGSERIAL PRIMARY KEY,
  road_name TEXT NOT NULL,
  segment_name TEXT,
  geom GEOMETRY(LineString, 4326) NOT NULL,
  aadt INT NOT NULL,
  aadt_year SMALLINT NOT NULL,
  source TEXT NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE census_blockgroups (
  geoid TEXT PRIMARY KEY,
  municipio_code TEXT NOT NULL REFERENCES municipios(code),
  geom GEOMETRY(MultiPolygon, 4326) NOT NULL,
  population INT,
  households INT,
  vehicles_total INT,
  vehicles_per_hh NUMERIC(4,2) GENERATED ALWAYS AS (vehicles_total::NUMERIC / NULLIF(households, 0)) STORED,
  median_hh_income NUMERIC(10,2),
  pop_age_25_74 INT,
  pop_age_55_74 INT,
  jobs_count INT,
  business_count INT,
  acs_vintage TEXT,
  last_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE pot_sources (
  id BIGSERIAL PRIMARY KEY,
  municipio_code TEXT NOT NULL REFERENCES municipios(code),
  url TEXT NOT NULL,
  source_type TEXT NOT NULL,
  content_hash TEXT,
  last_fetched_at TIMESTAMPTZ,
  last_changed_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE(municipio_code, url)
);

CREATE TABLE pot_rules (
  id BIGSERIAL PRIMARY KEY,
  municipio_code TEXT NOT NULL REFERENCES municipios(code),
  source_id BIGINT REFERENCES pot_sources(id),
  rule_type TEXT NOT NULL,
  zone_geom GEOMETRY(MultiPolygon, 4326),
  rule_text TEXT NOT NULL,
  extracted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### Workflow tables (used by Dashboard)

```sql
CREATE TABLE parcel_notes (
  id BIGSERIAL PRIMARY KEY,
  catastro TEXT NOT NULL REFERENCES parcels(catastro),
  author TEXT NOT NULL REFERENCES team_members(email),
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE parcel_tags (
  catastro TEXT NOT NULL REFERENCES parcels(catastro),
  tag TEXT NOT NULL,
  added_by TEXT NOT NULL REFERENCES team_members(email),
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (catastro, tag)
);

CREATE TABLE dd_stages (
  id BIGSERIAL PRIMARY KEY,
  catastro TEXT NOT NULL REFERENCES parcels(catastro),
  stage TEXT NOT NULL,                          -- see DD stage list below
  entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  exited_at TIMESTAMPTZ,
  assigned_to TEXT REFERENCES team_members(email),
  notes TEXT,
  UNIQUE(catastro, stage, entered_at)
);
CREATE INDEX dd_stages_current_idx ON dd_stages(stage) WHERE exited_at IS NULL;
```

### Observability tables

```sql
CREATE TABLE change_log (
  id BIGSERIAL PRIMARY KEY,
  catastro TEXT REFERENCES parcels(catastro),
  change_type TEXT NOT NULL,
  field_name TEXT,
  old_value JSONB,
  new_value JSONB,
  delta_summary TEXT,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  scrape_run_id BIGINT
);

CREATE TABLE scrape_runs (
  id BIGSERIAL PRIMARY KEY,
  pipeline_name TEXT NOT NULL,
  trigger_run_id TEXT,
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  status TEXT NOT NULL,                         -- 'running' | 'success' | 'partial' | 'failed'
  records_in INT,
  records_changed INT,
  records_added INT,
  records_failed INT,
  error_summary TEXT
);
```

### DD pipeline stage list

| Order | Stage | Definition |
|---|---|---|
| 1 | Identified | Appeared in pipeline, untouched by team |
| 2 | Initial Screening | Analyst reviewed, deemed worth deeper look |
| 3 | Site Visit | Physically inspected |
| 4 | Property Diligence | Confirmed utilities (PRASA, PREPA/LUMA), permitting feasibility (municipio + JP), env/floodplain checks, DTOP curb-cut feasibility |
| 5 | Owner Contact | Outreach started |
| 6 | LOI Sent | Letter of Intent issued |
| 7 | Under Contract | Purchase agreement signed |
| 8 | Closed (terminal) | Acquired |
| — | Rejected (terminal, from any stage) | Disqualified with reason |

Property Diligence checklist (Month 2 sub-feature) — structured line items per parcel:
- PRASA water/sewer capacity confirmation
- PREPA / LUMA electrical service feasibility
- Municipal permitting pre-check
- ARPE / JP use endorsement
- Floodplain (NFIP) + wetlands + contamination history
- DTOP curb-cut / driveway permit feasibility
- Stormwater / drainage requirements
- POT overlay parcel-specific restrictions

---

## 9. Scoring Algorithms

All scores on 0–100 scale. Append-only with `scoring_version` for safe re-tuning.

### Lot score (lookup)

| `lot_tier` | `lot_score` |
|---|---|
| tight | 55 |
| standard | 90 |
| generous | 100 |
| oversized | 75 |

### Traffic score

**Component A — Nearest road AADT (weight 0.7):**

| AADT | score_a |
|---|---|
| ≥ 50,000 | 100 |
| ≥ 35,000 | 85 |
| ≥ 25,000 | 70 |
| ≥ 15,000 | 50 |
| ≥ 10,000 | 30 |
| < 10,000 | 10 |
| NULL | 35 |

**Component B — OSM road class fallback (weight 0.3):**

| OSM class | score_b |
|---|---|
| motorway / trunk | 100 |
| primary | 80 |
| secondary | 55 |
| tertiary | 30 |
| residential / other | 10 |

**Distance multiplier (1 mile / 1609m cap):**

| Distance to scoring road | Multiplier |
|---|---|
| ≤ 100m | 1.00 |
| ≤ 400m | 0.95 |
| ≤ 800m | 0.85 |
| ≤ 1200m | 0.70 |
| ≤ 1609m | 0.55 |
| > 1609m | 0.00 |

```
base_traffic = 0.7 × score_a + 0.3 × score_b
traffic_score = round(base_traffic × distance_multiplier)
```

### Demographics score (3-mile catchment, population-weighted)

| Component | Weight | Curve |
|---|---|---|
| Population in 3mi | 0.30 | 75k→100, 50k→75, 30k→50, 15k→25, <10k→0 |
| Median HH income | 0.30 | $50k→100, $40k→85, $30k→70, $25k→50, $20k→30, <$15k→0 |
| Vehicles per HH | 0.25 | 1.8→100, 1.5→85, 1.2→70, 1.0→50, 0.8→25, <0.6→0 |
| % pop age 25–74 | 0.10 | 70%→100, 60%→80, 50%→60, 40%→40, <30%→20 |
| % pop age 55–74 (active retirees) | 0.05 | 25%→100, 20%→80, 15%→60, 10%→40, <5%→20 |

### Competition score

**Base (nearest modern_express only):**

| Distance | Base |
|---|---|
| ≥ 5mi | 100 |
| ≥ 3mi | 85 |
| ≥ 2mi | 70 |
| ≥ 1.5mi | 45 |
| ≥ 1mi | 25 |
| < 1mi | 5 |
| No modern_express within 10mi | 100 |

**Density penalty (modern_express only):**
```
penalty = min(modern_express_count_2mi × 15, 45)
```

**Boost (hand-wash/self-serve presence proves demand):**
```
if (self_serve_count_2mi ≥ 2 OR full_service_count_2mi ≥ 2) AND modern_express_count_2mi == 0:
    boost = +10
else:
    boost = 0
```

**Final:**
```
competition_score = clamp(base - penalty + boost, 0, 100)
```

**Competitor classification heuristic** (applied at ingest from Google Places + OSM):
| Signal | Classification |
|---|---|
| Name contains "Express", "Tunnel", "Quick", "Drive-Thru" | `modern_express` |
| Name contains "Manual", "Lavado a Mano", "Detail" | `full_service` |
| Name contains "Self-Serve", "Auto-Servicio", "Coin" | `self_serve` |
| Google ratings >300 + drive-thru tag | `modern_express` |
| Default | `unknown` (treated as `full_service` for scoring) |

Dashboard provides a manual override view; corrected classifications feed back into scoring.

### Availability score

| Signal | Contribution |
|---|---|
| Active listing on any source | +50 |
| Active listing below assessed value | +20 (additional) |
| Upcoming auction (next 90 days) | +60 |
| Auction min bid < 70% of assessed | +20 (additional) |
| Tax delinquent (current CRIM data) | +25 |
| Owner is `government` or `corporate_likely_dissolved` | +15 |

```
availability_score = min(sum, 100)
```

### Composite (default weights v0.1.0)

```
composite_score = round(
  0.10 × lot_score +
  0.25 × traffic_score +
  0.25 × demographics_score +
  0.20 × competition_score +
  0.20 × availability_score
)
```

All weights tunable via `packages/config/scoring_weights.yaml`. Version-stamp on every change.

### Edge cases

- Missing data → documented neutral defaults, never NULL in score row.
- Outliers → all curves clamped.
- Zoning fail or lot <0.75 acres → parcel never enters `scores`.
- Score recomputed when listings change, CRIM tax status changes, new competitor opens, or weights version bumps.

---

## 10. Pipeline Orchestration (Trigger.dev v3)

### Scheduled tasks (7 of 10 free-tier limit)

| # | Task ID | Cron (AST) | Purpose |
|---|---|---|---|
| 1 | `cron.daily-p1` | `0 4 * * *` | P1 CRIM refresh (Carolina, Caguas, Dorado) |
| 2 | `cron.daily-pot` | `0 5 * * *` | Re-fetch known POT URLs, detect changes |
| 3 | `cron.daily-scoring` | `0 6 * * *` | Recompute scores + rollups |
| 4 | `cron.weekly-spine` | `0 4 * * 0` | MIPR for all 10 + P2 CRIM |
| 5 | `cron.weekly-market` | `0 6 * * 0` | Listings + POI + auctions + POT-discovery (phased fan-out) |
| 6 | `cron.monthly-data` | `0 3 1 * *` | Census (ACS, LEHD, CBP, VIUS) + DTOP traffic |
| 7 | `cron.weekly-health` | `0 9 * * 1` | Health summary, stale-data alerts |

Three schedule slots reserved for future expansion.

### Callable tasks (~18)

`scrape.mipr-municipio`, `scrape.crim-municipio`, `scrape.crim-parcel`, `scrape.listings-source`, `scrape.osm-municipio`, `scrape.places-municipio`, `scrape.census-dataset`, `scrape.dtop-aadt`, `scrape.auctions-source`, `discover.pot-municipio`, `extract.pot-source`, `match.listing-to-parcel`, `match.auction-to-parcel`, `score.compute-batch`, `score.rollups`, `notify.changes`, `health.check-staleness`.

### Queues (concurrency + rate limit)

| Queue | Concurrency | Rate limit |
|---|---|---|
| `crim` | 1 | 1 req / 1.5s |
| `firecrawl` | 3 | — (local Docker) |
| `arcgis` | 5 | — |
| `osm-overpass` | 1 | 1 req / 60s |
| `google-places` | 2 | 5 req / 1s |
| `census` | 3 | — |

Peak concurrent runs: ~17–18 ≤ free-tier ceiling of 20.

### Retry profiles

| Profile | Max attempts | Min backoff | Max backoff | Factor | Used by |
|---|---|---|---|---|---|
| standard | 5 | 2s | 60s | 2 | ArcGIS, Census, OSM, scoring |
| slow | 3 | 30s | 300s (5 min) | 3 | CRIM, LoopNet, Crexi |
| heavy | 2 | 60s | 300s | 2 | POT extraction (PDF parsing) |

### Failure isolation rules

1. Source isolation — sibling source tasks independent.
2. Municipio isolation — each municipio its own callable; one failure does not block others.
3. Aggregate status — parent writes `scrape_runs.status` = `success` | `partial` | `failed`.
4. Spine privilege — MIPR failure on ≥2 consecutive runs triggers alert.
5. Idempotency keys — every child task uses `${task_id}-${municipio}-${date}`.
6. Scheduled tasks always phase via `batchTriggerAndWait`, never raw `batchTrigger`.

### Observability

- Trigger.dev dashboard (free) — run history, live logs, manual re-run.
- `scrape_runs` table — domain status, linked to Trigger run via `trigger_run_id`.
- Pipeline Health view (Section 11) reads `scrape_runs` for operator visibility.
- Email alerts on failure of critical pipelines (Month 2 via Trigger.dev native alerts).

---

## 11. Dashboard (Phase 2)

### Hosting

- **Subdomain**: `dashboard.executivecarwashpr.com`
- **Vercel project**: separate from the existing marketing site at `executivecarwashpr.com`
- **Deployment isolation**: independent deploys, zero risk of public-side exposure of internal data
- **DNS**: CNAME `dashboard` → Vercel

### Auth

- Supabase Auth with magic link.
- Email allowlist enforced server-side against `team_members` table.
- JWT in cookie; middleware gates all `(dashboard)` routes.
- Row-Level Security on every table requiring authenticated user (defense in depth).
- Two roles: `analyst` (default), `admin`.

### Views

| # | Route | Purpose |
|---|---|---|
| 1 | `/` | **Municipios** — 10 municipios ranked with comparison metrics |
| 2 | `/parcels` | **Parcels** — filterable table + synced map |
| 3 | `/parcels/[catastro]` | **Parcel Detail** — full record + map + notes + tags + DD timeline |
| 4 | `/listings` | **Listings & Auctions** — market feed (two tabs) |
| 5 | `/shortlist` | **Shortlist** — parcels with `shortlist` tag |
| 6 | `/dd` | **DD Pipeline** — kanban across 8 stages |
| 7 | `/activity` | **Activity Feed** — team + pipeline events |
| 8 | `/admin/health` | **Pipeline Health** — scrape_runs summary, manual re-run |
| 9 | `/admin/team` | **Team Management** — add/remove members (admin only) |
| 10 | `/admin/scoring` | **Scoring Weights** — slider editor with preview (admin only) |

### Map

- MapLibre GL renderer
- PostGIS → PMTiles vector tiles, regenerated nightly by a Trigger task
- Three togglable layers: parcels (colored by composite), competitors (colored by type), traffic (colored by AADT)
- Click → highlight + open detail drawer
- Filter state encoded in URL

### Filter persistence

All filters persist in URL query params so links share state across team members.

### Mobile

Out of scope for Month 1 and Month 2. Desktop-only experience. Tablet may work incidentally but is not a target.

---

## 12. Cost

| Service | Tier | Monthly cost |
|---|---|---|
| Vercel (Hobby, 2 projects) | Free | $0 |
| Supabase (Free) | up to 500MB DB, 50k MAU | $0 |
| Trigger.dev (Free) | 7 schedules, peak 18 concurrent | $0 |
| Google Places API | $200/mo free credit | $0 |
| Domain (`executivecarwashpr.com` already owned) | — | $0 |
| FireCrawl (self-hosted Docker) | — | $0 |
| **Total Month 1 + 2** | | **$0** |

Headroom: at sustained scale or 10+ team members, upgrade Supabase Pro ($25) + Trigger Pro ($20). Worst-case operating cost remains **< $50/mo**.

---

## 13. Out of Scope (Month 1)

- Zillow, Realtor.com, additional broker firm sites (Month 2)
- Estado.pr.gov, Rama Judicial, permit databases (Month 2)
- POT overlays beyond URL discovery and basic extraction (overlay rule application against parcels deferred)
- Mobile experience
- Email alerts (Month 2)
- Google SSO login (Month 2 toggle if requested)
- Property Diligence structured checklist sub-feature (Month 2)
- MLS PR access (requires broker relationship, deferred to Month 3)
- Operator feedback loop on scoring weights (Month 2+)
- LEHD daytime population bonus refinement (Month 2)

---

## 14. Risks & Open Questions

| # | Risk / Open question | Mitigation / Plan |
|---|---|---|
| R1 | CRIM anti-bot defenses tighten | Profile B retry with FireCrawl; rate-limit at 1 req/1.5s; manual re-trigger UI in admin Health view |
| R2 | DTOP ArcGIS endpoint may not exist publicly | Confirm during implementation kickoff; fall back to annual PDF parse |
| R3 | LoopNet ToS enforcement | Respect robots.txt; rate-limit aggressively; if blocked, deprioritize and rely on Crexi + Red Atlas |
| R4 | Red Atlas may require auth for full data | Implementation will test anon access first; if insufficient, defer to Month 2 with broker referral |
| R5 | Free tier exhaustion (Trigger or Supabase) | Headroom monitored via `scrape_runs` cardinality; upgrade path planned at <$50/mo |
| R6 | Listing→parcel fuzzy match accuracy | Confidence score stored; <0.7 confidence parcels surface in "Review match" admin view |
| R7 | Competitor classification accuracy | Manual override view; corrections feed back into scoring |
| R8 | POT discovery may surface false positives | Hash-check before re-extracting; admin can deactivate stale `pot_sources` rows |
| OQ1 | Final choice of broker site for source #14 | TBD in implementation kickoff |
| OQ2 | PDF parsing in TS (`pdf-parse`) vs Python lambda (`pdfplumber`) | Decide at implementation kickoff based on PDF complexity sample |

---

## 15. Implementation Phasing (handoff to writing-plans)

### Phase 1A — Foundation (Week 1)
- Monorepo scaffold, pnpm workspaces
- Supabase project, PostGIS enabled, Drizzle schema applied
- Trigger.dev project + dev environment
- `packages/config` with municipios, zoning whitelist, scoring weights
- CI for typecheck + lint

### Phase 1B — Spine pipeline (Week 2)
- MIPR adapter + `scrape.mipr-municipio` task
- CRIM adapter (FireCrawl) + `scrape.crim-municipio` task
- `cron.weekly-spine` schedule wired
- `scrape_runs` logging + change_log diff logic

### Phase 1C — Scoring + supporting sources (Week 3)
- Census adapter (ACS + LEHD + CBP), DTOP adapter
- OSM + Google Places adapters with competitor classifier
- Scoring functions (5 dimensional + composite)
- `cron.monthly-data`, `cron.daily-scoring`, `cron.weekly-poi` (folded into weekly-market)
- Rollups computation

### Phase 1D — Market intelligence (Week 4)
- LoopNet + Crexi + Red Atlas + Sothebys + broker adapters
- CRIM subastas + PRIDCO + Hacienda auctions adapters
- POT discovery + extraction adapters
- Listing→parcel matcher (geocode + fuzzy)
- `cron.weekly-market`, `cron.daily-pot`

### Phase 1E — Hardening + handoff (Week 5)
- Retry profiles + queue tuning under real load
- Error budget review, manual run smoke tests
- README, runbook in `docs/`
- Phase 1 demo

### Phase 2 — Dashboard (Month 2, separate plan)
- Next.js scaffold with Supabase Auth
- Views 1-7 + admin
- MapLibre + PMTiles tiling task
- DD kanban
- Property Diligence checklist sub-feature

---

## 16. Decisions Log

| # | Decision | Rationale |
|---|---|---|
| D1 | Subdomain over new domain or auth-gated routes on apex | Cleanest separation between marketing and internal data |
| D2 | Trigger.dev over GitHub Actions | User already runs Trigger.dev in other projects, MCP available, native retry/queue/observability |
| D3 | Drizzle ORM over raw SQL | Type safety, auto-migrations, beginner-friendly; raw SQL escape hatch retained |
| D4 | Supabase Postgres + PostGIS over SQLite + sync | One data store, native spatial, RLS for auth, free tier sufficient |
| D5 | FireCrawl only for CRIM and listings; plain HTTP elsewhere | Simplest tool that works per source; avoid unnecessary scraping platform overhead |
| D6 | Score, don't filter, on traffic/demographics/competition | Preserves optionality; analysts can sort/filter in dashboard |
| D7 | Hard filter on zoning + lot tier (<0.75ac) | These are physical/legal must-haves; below threshold is unbuildable |
| D8 | Append-only versioned scoring | Re-tune weights without losing history |
| D9 | Hand-wash and self-serve never penalize competition score | PR market is dominated by old-style washes; they prove demand, don't compete with express format |
| D10 | Age range 25–74 (not 25–55) for demographics | PR's median age ~44 with large 55+ cohort that drives daily |
| D11 | 1-mile (1609m) road frontage cap, not 200m | PR commercial parcels often set back from corridors |
| D12 | Monorepo (pnpm workspaces) over two repos | Shared Drizzle schema, no type drift |
| D13 | DD pipeline = 8 stages including Property Diligence | Forces utility/permitting/env diligence before owner contact |
| D14 | Email alerts (not Slack) for Month 2 | User preference |
| D15 | No mobile experience | User explicitly out of scope |

---

## 17. Glossary

- **AADT** — Annual Average Daily Traffic
- **ACS** — American Community Survey (US Census)
- **ACT** — Autoridad de Carreteras y Transportación (PR)
- **ARPE** — Administración de Reglamentos y Permisos (PR)
- **CBP** — County Business Patterns (US Census)
- **catastro** — 16-digit PR parcel ID
- **CRIM** — Centro de Recaudación de Ingresos Municipales (PR property tax authority)
- **DD** — Due Diligence
- **DTOP** — Departamento de Transportación y Obras Públicas (PR)
- **FIPS** — Federal Information Processing Standards code (Census municipio ID)
- **JP** — Junta de Planificación (PR planning board)
- **LEHD** — Longitudinal Employer-Household Dynamics (US Census)
- **LOI** — Letter of Intent
- **LUMA** — LUMA Energy (PR electrical distribution operator)
- **MIPR** — Map of Puerto Rico (JP GeoPortal)
- **PMTiles** — Protomaps tile format (static, no server)
- **POT** — Plan de Ordenación Territorial (municipal zoning overlay)
- **PRASA** — Puerto Rico Aqueduct and Sewer Authority
- **PREPA** — Puerto Rico Electric Power Authority
- **PRIDCO** — Compañía de Fomento Industrial de Puerto Rico
- **PRCS** — Puerto Rico Community Survey
- **RLS** — Row-Level Security (Postgres / Supabase)
- **VIUS** — Vehicle Inventory and Use Survey (US Census)
