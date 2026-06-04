# Phase 1 Foundation & Spine Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the parcel pipeline foundation: monorepo scaffolding, Supabase + PostGIS schema, Trigger.dev project, MIPR + CRIM scrapers, scheduled tasks. Output: PR parcels populating daily/weekly into a structured database with full observability.

**Architecture:** TypeScript monorepo (pnpm workspaces). Shared `packages/db` (Drizzle ORM schema) consumed by `apps/pipeline` (Trigger.dev tasks). PostGIS-enabled Supabase Postgres as the data store. FireCrawl (local Docker) only for CRIM; plain `httpx`-equivalent (`undici`/`fetch`) for ArcGIS REST.

**Tech Stack:** TypeScript (Node 20 LTS), pnpm 9, Trigger.dev v3, Supabase (Postgres + PostGIS), Drizzle ORM + drizzle-kit, FireCrawl SDK, Vitest, GitHub Actions.

**Spec reference:** `docs/superpowers/specs/2026-05-19-parcel-pipeline-and-dashboard-design.md`

**Scope:** Phase 1A (Foundation) + Phase 1B (Spine Pipeline). Phase 1C (scoring + supporting sources), Phase 1D (market intelligence), Phase 1E (hardening), and Phase 2 (dashboard) get separate plans.

---

## File Structure

This plan creates the following layout:

```
car-wash-platform/
├── apps/
│   └── pipeline/
│       ├── src/
│       │   ├── trigger/
│       │   │   ├── scheduled/
│       │   │   │   ├── weekly-spine.ts
│       │   │   │   └── daily-p1.ts
│       │   │   ├── callable/
│       │   │   │   ├── scrape-mipr-municipio.ts
│       │   │   │   ├── scrape-crim-parcel.ts
│       │   │   │   └── scrape-crim-municipio.ts
│       │   │   ├── queues.ts
│       │   │   └── retry-policies.ts
│       │   ├── adapters/
│       │   │   ├── arcgis-client.ts
│       │   │   ├── firecrawl-client.ts
│       │   │   ├── mipr-adapter.ts
│       │   │   └── crim-adapter.ts
│       │   ├── shared/
│       │   │   ├── scrape-run-logger.ts
│       │   │   └── change-log-differ.ts
│       │   └── index.ts
│       ├── trigger.config.ts
│       ├── tsconfig.json
│       ├── vitest.config.ts
│       └── package.json
├── packages/
│   ├── db/
│   │   ├── src/
│   │   │   ├── schema/
│   │   │   │   ├── municipios.ts
│   │   │   │   ├── team-members.ts
│   │   │   │   ├── parcels.ts
│   │   │   │   ├── scores.ts
│   │   │   │   ├── listings.ts
│   │   │   │   ├── auction-events.ts
│   │   │   │   ├── municipio-rollups.ts
│   │   │   │   ├── competitors.ts
│   │   │   │   ├── traffic-segments.ts
│   │   │   │   ├── census-blockgroups.ts
│   │   │   │   ├── pot-sources.ts
│   │   │   │   ├── pot-rules.ts
│   │   │   │   ├── parcel-notes.ts
│   │   │   │   ├── parcel-tags.ts
│   │   │   │   ├── dd-stages.ts
│   │   │   │   ├── change-log.ts
│   │   │   │   ├── scrape-runs.ts
│   │   │   │   └── index.ts
│   │   │   ├── postgis-types.ts
│   │   │   ├── client.ts
│   │   │   └── seed.ts
│   │   ├── drizzle/                  (auto-generated migrations)
│   │   ├── drizzle.config.ts
│   │   ├── tsconfig.json
│   │   └── package.json
│   ├── config/
│   │   ├── municipios.yaml
│   │   ├── zoning-whitelist.yaml
│   │   ├── scoring-weights.yaml
│   │   ├── src/
│   │   │   └── index.ts
│   │   ├── tsconfig.json
│   │   └── package.json
│   └── types/
│       ├── src/
│       │   └── index.ts
│       ├── tsconfig.json
│       └── package.json
├── .github/
│   └── workflows/
│       └── ci.yml
├── reference/
│   └── trigger/                       (already copied: CLAUDE-Trigger.md, trigger-mcp.json, trigger-ref.md)
├── .env.example
├── .gitignore
├── .nvmrc
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
└── README.md
```

**Naming conventions:**
- TypeScript files: kebab-case (`mipr-adapter.ts`)
- Database table names: snake_case (`scrape_runs`)
- Drizzle table variable names: camelCase (`scrapeRuns`)
- Trigger task IDs: dot-namespaced kebab-case (`cron.weekly-spine`, `scrape.mipr-municipio`)
- Config files: kebab-case YAML (`zoning-whitelist.yaml`)

---

## Working Directory Note

All commands assume the working directory is the **new `car-wash-platform/` project root**, created in Task 1. This is the implementation repo, separate from the existing workspace at `/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash`.

Recommended location: `/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/car-wash-platform/`

---

## Pre-Implementation Checklist

Before starting Task 1, verify the operator has gathered:

- [ ] Census API key (api.census.gov/data/key_signup.html)
- [ ] Google Cloud project + Places API key + Geocoding API enabled
- [ ] FireCrawl Docker running on localhost (verify `docker ps`)
- [ ] Supabase project created with PostGIS extension enabled (Database → Extensions → enable `postgis`)
- [ ] Supabase project URL + service role key + connection string saved
- [ ] Trigger.dev project created (project ref ID saved)

These keys go into `.env` in Task 3. The plan will not proceed past Task 3 without them.

---

## Task 1: Initialize Monorepo Root

**Files:**
- Create: `car-wash-platform/package.json`
- Create: `car-wash-platform/pnpm-workspace.yaml`
- Create: `car-wash-platform/tsconfig.base.json`
- Create: `car-wash-platform/.gitignore`
- Create: `car-wash-platform/.nvmrc`
- Create: `car-wash-platform/.env.example`
- Create: `car-wash-platform/README.md`

- [ ] **Step 1: Create the project directory and initialize git**

```bash
cd "/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash"
mkdir -p car-wash-platform
cd car-wash-platform
git init -b main
```

- [ ] **Step 2: Create `.nvmrc`**

Create `.nvmrc` with this content (single line):

```
20
```

- [ ] **Step 3: Create `pnpm-workspace.yaml`**

Create `pnpm-workspace.yaml`:

```yaml
packages:
  - "apps/*"
  - "packages/*"
```

- [ ] **Step 4: Create root `package.json`**

Create `package.json`:

```json
{
  "name": "car-wash-platform",
  "version": "0.0.1",
  "private": true,
  "packageManager": "pnpm@9.12.0",
  "engines": {
    "node": ">=20.0.0"
  },
  "scripts": {
    "typecheck": "pnpm -r typecheck",
    "lint": "pnpm -r lint",
    "test": "pnpm -r test"
  },
  "devDependencies": {
    "typescript": "5.6.3"
  }
}
```

- [ ] **Step 5: Create `tsconfig.base.json`**

Create `tsconfig.base.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noImplicitAny": true,
    "strictNullChecks": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "declaration": true,
    "sourceMap": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": false
  }
}
```

- [ ] **Step 6: Create `.gitignore`**

Create `.gitignore`:

```
node_modules/
dist/
.env
.env.local
*.log
.DS_Store
.vscode/
.idea/
.turbo/
.next/
.trigger/
coverage/
*.tsbuildinfo
```

- [ ] **Step 7: Create `.env.example`**

Create `.env.example`:

```
# Supabase
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=
DATABASE_URL=postgresql://postgres:PASSWORD@db.YOUR_PROJECT_REF.supabase.co:5432/postgres

# Trigger.dev
TRIGGER_PROJECT_REF=
TRIGGER_SECRET_KEY=

# Source APIs
CENSUS_API_KEY=
GOOGLE_PLACES_API_KEY=

# FireCrawl (local Docker)
FIRECRAWL_BASE_URL=http://localhost:3002
FIRECRAWL_API_KEY=
```

- [ ] **Step 8: Create `README.md`**

Create `README.md`:

```markdown
# Executive CarWash PR — Platform

Parcel pipeline and team dashboard for a Mister CarWash-format express car wash development in Puerto Rico.

## Structure

- `apps/pipeline` — Trigger.dev scraping and scoring tasks
- `packages/db` — Drizzle ORM schema (single source of truth)
- `packages/config` — YAML configs (municipios, zoning, scoring weights)
- `packages/types` — Shared TypeScript types
- `reference/` — External reference docs

## Setup

1. Copy `.env.example` to `.env` and fill in keys
2. `pnpm install`
3. `pnpm --filter @cw/db migrate`
4. `pnpm --filter @cw/db seed`

## Specs & Plans

- Spec: `docs/superpowers/specs/2026-05-19-parcel-pipeline-and-dashboard-design.md`
- Phase 1A+1B plan: `docs/superpowers/plans/2026-05-19-phase-1-foundation-and-spine.md`
```

- [ ] **Step 9: Initial commit**

```bash
git add .
git commit -m "chore: initialize monorepo scaffold"
```

---

## Task 2: Install pnpm and Root Dev Dependencies

**Files:**
- Modify: `car-wash-platform/package.json` (lock file generated)

- [ ] **Step 1: Verify pnpm is installed**

Run: `pnpm --version`
Expected: `9.x.x` or newer. If missing, install via `npm install -g pnpm@9.12.0`.

- [ ] **Step 2: Install root dependencies**

```bash
pnpm install
```

Expected: pnpm-lock.yaml created, `node_modules` populated.

- [ ] **Step 3: Verify TypeScript is callable**

```bash
pnpm exec tsc --version
```

Expected: `Version 5.6.3`.

- [ ] **Step 4: Commit lockfile**

```bash
git add pnpm-lock.yaml
git commit -m "chore: install root dependencies"
```

---

## Task 3: Operator Fills In `.env`

**Files:**
- Create: `car-wash-platform/.env` (not committed)

This task has no code — it is an operator action confirming the prerequisites.

- [ ] **Step 1: Copy `.env.example` to `.env`**

```bash
cp .env.example .env
```

- [ ] **Step 2: Operator fills in every value in `.env`**

The operator opens `.env` and fills:
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` from Supabase project settings (Project Settings → API for keys; Project Settings → Database → Connection string for `DATABASE_URL`)
- `TRIGGER_PROJECT_REF`, `TRIGGER_SECRET_KEY` from Trigger.dev project → API Keys
- `CENSUS_API_KEY` from api.census.gov key signup
- `GOOGLE_PLACES_API_KEY` from Google Cloud Console
- `FIRECRAWL_API_KEY` from local FireCrawl Docker `.env` (often blank for self-hosted)

- [ ] **Step 3: Verify `.env` is gitignored**

```bash
git status
```

Expected: `.env` does NOT appear. If it does, `.gitignore` is broken — fix before proceeding.

---

## Task 4: Create `packages/config` with Municipios YAML

**Files:**
- Create: `car-wash-platform/packages/config/package.json`
- Create: `car-wash-platform/packages/config/tsconfig.json`
- Create: `car-wash-platform/packages/config/municipios.yaml`
- Create: `car-wash-platform/packages/config/zoning-whitelist.yaml`
- Create: `car-wash-platform/packages/config/scoring-weights.yaml`
- Create: `car-wash-platform/packages/config/src/index.ts`

- [ ] **Step 1: Create directory structure**

```bash
mkdir -p packages/config/src
```

- [ ] **Step 2: Create `packages/config/package.json`**

```json
{
  "name": "@cw/config",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "yaml": "2.6.0"
  },
  "devDependencies": {
    "@types/node": "20.16.10",
    "typescript": "5.6.3"
  }
}
```

- [ ] **Step 3: Create `packages/config/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src/**/*"]
}
```

- [ ] **Step 4: Create `packages/config/municipios.yaml`**

```yaml
# 10 target municipios with FIPS codes, priority tier, centroids, and bbox.
# Centroids and bboxes are approximate values for the municipio bounding box.
# Coordinates use WGS84 (SRID 4326). [lon, lat].
municipios:
  - code: CAROLINA
    name: Carolina
    fips_code: "72031"
    priority_tier: P1
    centroid: [-65.9572, 18.3808]
    bbox: [[-66.0500, 18.3200], [-65.8500, 18.4400]]
    search_radius_m: 8000

  - code: CAGUAS
    name: Caguas
    fips_code: "72025"
    priority_tier: P1
    centroid: [-66.0356, 18.2342]
    bbox: [[-66.1200, 18.1700], [-65.9500, 18.3000]]
    search_radius_m: 9000

  - code: DORADO
    name: Dorado
    fips_code: "72051"
    priority_tier: P1
    centroid: [-66.2683, 18.4587]
    bbox: [[-66.3500, 18.4200], [-66.1800, 18.5200]]
    search_radius_m: 7000

  - code: SAN_JUAN
    name: San Juan
    fips_code: "72127"
    priority_tier: P2
    centroid: [-66.1057, 18.4655]
    bbox: [[-66.1800, 18.3500], [-66.0000, 18.5100]]
    search_radius_m: 10000

  - code: BAYAMON
    name: Bayamón
    fips_code: "72021"
    priority_tier: P2
    centroid: [-66.1614, 18.3989]
    bbox: [[-66.2400, 18.3400], [-66.0800, 18.4500]]
    search_radius_m: 9000

  - code: PONCE
    name: Ponce
    fips_code: "72113"
    priority_tier: P2
    centroid: [-66.6140, 18.0111]
    bbox: [[-66.7500, 17.9500], [-66.4900, 18.1000]]
    search_radius_m: 10000

  - code: ARECIBO
    name: Arecibo
    fips_code: "72013"
    priority_tier: P2
    centroid: [-66.7156, 18.4744]
    bbox: [[-66.8200, 18.4000], [-66.6000, 18.5200]]
    search_radius_m: 9000

  - code: AGUADILLA
    name: Aguadilla
    fips_code: "72005"
    priority_tier: P2
    centroid: [-67.1542, 18.4275]
    bbox: [[-67.2200, 18.3700], [-67.0800, 18.4900]]
    search_radius_m: 8000

  - code: ISABELA
    name: Isabela
    fips_code: "72071"
    priority_tier: P2
    centroid: [-67.0247, 18.5000]
    bbox: [[-67.1100, 18.4400], [-66.9300, 18.5400]]
    search_radius_m: 8000

  - code: MAYAGUEZ
    name: Mayagüez
    fips_code: "72097"
    priority_tier: P2
    centroid: [-67.1397, 18.2014]
    bbox: [[-67.2200, 18.1300], [-67.0500, 18.2700]]
    search_radius_m: 9000
```

- [ ] **Step 5: Create `packages/config/zoning-whitelist.yaml`**

```yaml
# JP Reglamento Conjunto zoning codes considered viable for express car wash.
# Sourced from Section 4 of the spec.
viable_zoning_codes:
  - C-2  # Comercial Intermedio
  - C-3  # Comercial General
  - CT   # Comercial Turístico
  - I-1  # Industrial Liviano
  - I-L  # Industrial Liviano (alt code)
```

- [ ] **Step 6: Create `packages/config/scoring-weights.yaml`**

```yaml
# Composite scoring weights — must sum to 1.00
# Bump `scoring_version` whenever weights change so historical scores are preserved.
scoring_version: "0.1.0"

weights:
  lot: 0.10
  traffic: 0.25
  demographics: 0.25
  competition: 0.20
  availability: 0.20
```

- [ ] **Step 7: Create `packages/config/src/index.ts`**

```typescript
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parse } from "yaml";

const __dirname = dirname(fileURLToPath(import.meta.url));
const configDir = join(__dirname, "..");

export type PriorityTier = "P1" | "P2";

export interface Municipio {
  code: string;
  name: string;
  fips_code: string;
  priority_tier: PriorityTier;
  centroid: [number, number];
  bbox: [[number, number], [number, number]];
  search_radius_m: number;
}

export interface ScoringWeights {
  scoring_version: string;
  weights: {
    lot: number;
    traffic: number;
    demographics: number;
    competition: number;
    availability: number;
  };
}

function loadYaml<T>(file: string): T {
  const raw = readFileSync(join(configDir, file), "utf-8");
  return parse(raw) as T;
}

export const municipios: Municipio[] = loadYaml<{ municipios: Municipio[] }>(
  "municipios.yaml"
).municipios;

export const viableZoningCodes: string[] = loadYaml<{
  viable_zoning_codes: string[];
}>("zoning-whitelist.yaml").viable_zoning_codes;

export const scoringWeights: ScoringWeights = loadYaml<ScoringWeights>(
  "scoring-weights.yaml"
);

export const p1Municipios = municipios.filter((m) => m.priority_tier === "P1");
export const p2Municipios = municipios.filter((m) => m.priority_tier === "P2");
```

- [ ] **Step 8: Install package dependencies**

```bash
pnpm install
```

Expected: `packages/config/node_modules` populated.

- [ ] **Step 9: Typecheck**

```bash
pnpm --filter @cw/config typecheck
```

Expected: no errors.

- [ ] **Step 10: Commit**

```bash
git add packages/config pnpm-lock.yaml package.json
git commit -m "feat(config): add municipios, zoning, scoring weights"
```

---

## Task 5: Create `packages/types`

**Files:**
- Create: `car-wash-platform/packages/types/package.json`
- Create: `car-wash-platform/packages/types/tsconfig.json`
- Create: `car-wash-platform/packages/types/src/index.ts`

- [ ] **Step 1: Create directory**

```bash
mkdir -p packages/types/src
```

- [ ] **Step 2: Create `packages/types/package.json`**

```json
{
  "name": "@cw/types",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "typescript": "5.6.3"
  }
}
```

- [ ] **Step 3: Create `packages/types/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src/**/*"]
}
```

- [ ] **Step 4: Create `packages/types/src/index.ts`**

```typescript
export type LotTier = "tight" | "standard" | "generous" | "oversized";

export type TaxStatus = "current" | "delinquent" | "exempt" | "unknown";

export type OwnerType =
  | "individual"
  | "corporate"
  | "government"
  | "trust"
  | "unknown";

export type ZoningSource = "MIPR" | "POT_OVERRIDE";

export type ScrapeRunStatus = "running" | "success" | "partial" | "failed";

export type ChangeType =
  | "new_parcel"
  | "price_change"
  | "owner_change"
  | "zoning_change"
  | "tax_status_change"
  | "score_change";

export type CompetitorType =
  | "modern_express"
  | "self_serve"
  | "full_service"
  | "unknown";

export type ListingStatus = "active" | "pending" | "sold" | "expired";

export type AuctionType = "tax_sale" | "foreclosure" | "gov_surplus";

export type AuctionStatus = "upcoming" | "completed" | "cancelled";

export type DdStage =
  | "identified"
  | "initial_screening"
  | "site_visit"
  | "property_diligence"
  | "owner_contact"
  | "loi_sent"
  | "under_contract"
  | "closed"
  | "rejected";

export type TeamRole = "analyst" | "admin";
```

- [ ] **Step 5: Typecheck**

```bash
pnpm install
pnpm --filter @cw/types typecheck
```

Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add packages/types pnpm-lock.yaml
git commit -m "feat(types): add shared type definitions"
```

---

## Task 6: Bootstrap `packages/db` with Drizzle

**Files:**
- Create: `car-wash-platform/packages/db/package.json`
- Create: `car-wash-platform/packages/db/tsconfig.json`
- Create: `car-wash-platform/packages/db/drizzle.config.ts`
- Create: `car-wash-platform/packages/db/src/client.ts`
- Create: `car-wash-platform/packages/db/src/postgis-types.ts`
- Create: `car-wash-platform/packages/db/src/schema/index.ts`

- [ ] **Step 1: Create directory**

```bash
mkdir -p packages/db/src/schema
mkdir -p packages/db/drizzle
```

- [ ] **Step 2: Create `packages/db/package.json`**

```json
{
  "name": "@cw/db",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts",
    "./schema": "./src/schema/index.ts",
    "./client": "./src/client.ts"
  },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "generate": "drizzle-kit generate",
    "migrate": "tsx src/migrate.ts",
    "seed": "tsx src/seed.ts",
    "studio": "drizzle-kit studio"
  },
  "dependencies": {
    "drizzle-orm": "0.36.0",
    "postgres": "3.4.5",
    "@cw/config": "workspace:*",
    "@cw/types": "workspace:*"
  },
  "devDependencies": {
    "drizzle-kit": "0.28.0",
    "tsx": "4.19.1",
    "@types/node": "20.16.10",
    "typescript": "5.6.3",
    "dotenv": "16.4.5"
  }
}
```

- [ ] **Step 3: Create `packages/db/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src/**/*"]
}
```

- [ ] **Step 4: Install dependencies**

```bash
pnpm install
```

- [ ] **Step 5: Create `packages/db/src/index.ts`**

```typescript
export * from "./client.js";
export * as schema from "./schema/index.js";
export * from "./postgis-types.js";
```

- [ ] **Step 6: Create `packages/db/src/client.ts`**

```typescript
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL environment variable is required");
}

const queryClient = postgres(databaseUrl, {
  max: 10,
  idle_timeout: 20,
  connect_timeout: 30,
});

export const db = drizzle(queryClient, { schema });
export type Database = typeof db;
```

- [ ] **Step 7: Create `packages/db/src/postgis-types.ts`**

PostGIS geometry support for Drizzle using custom type bridge:

```typescript
import { customType } from "drizzle-orm/pg-core";

// GeoJSON shapes accepted by these types.
export interface PointGeoJSON {
  type: "Point";
  coordinates: [number, number];
}

export interface PolygonGeoJSON {
  type: "Polygon";
  coordinates: [number, number][][];
}

export interface MultiPolygonGeoJSON {
  type: "MultiPolygon";
  coordinates: [number, number][][][];
}

export interface LineStringGeoJSON {
  type: "LineString";
  coordinates: [number, number][];
}

/**
 * PostGIS POINT with SRID 4326.
 * Reads/writes as GeoJSON. PostGIS converts via ST_AsGeoJSON / ST_GeomFromGeoJSON.
 */
export const geometryPoint = customType<{
  data: PointGeoJSON;
  driverData: string;
}>({
  dataType() {
    return "geometry(Point, 4326)";
  },
  toDriver(value) {
    return JSON.stringify(value);
  },
  fromDriver(value) {
    if (typeof value === "string") return JSON.parse(value) as PointGeoJSON;
    return value as PointGeoJSON;
  },
});

export const geometryPolygon = customType<{
  data: PolygonGeoJSON;
  driverData: string;
}>({
  dataType() {
    return "geometry(Polygon, 4326)";
  },
  toDriver(value) {
    return JSON.stringify(value);
  },
  fromDriver(value) {
    if (typeof value === "string") return JSON.parse(value) as PolygonGeoJSON;
    return value as PolygonGeoJSON;
  },
});

export const geometryMultiPolygon = customType<{
  data: MultiPolygonGeoJSON;
  driverData: string;
}>({
  dataType() {
    return "geometry(MultiPolygon, 4326)";
  },
  toDriver(value) {
    return JSON.stringify(value);
  },
  fromDriver(value) {
    if (typeof value === "string")
      return JSON.parse(value) as MultiPolygonGeoJSON;
    return value as MultiPolygonGeoJSON;
  },
});

export const geometryLineString = customType<{
  data: LineStringGeoJSON;
  driverData: string;
}>({
  dataType() {
    return "geometry(LineString, 4326)";
  },
  toDriver(value) {
    return JSON.stringify(value);
  },
  fromDriver(value) {
    if (typeof value === "string")
      return JSON.parse(value) as LineStringGeoJSON;
    return value as LineStringGeoJSON;
  },
});
```

- [ ] **Step 8: Create `packages/db/src/schema/index.ts`** (stub for now — filled by later tasks)

```typescript
// Barrel — each schema file added in subsequent tasks re-exports through here.
// Order chosen so foreign key targets are imported before referrers.
export * from "./municipios.js";
export * from "./team-members.js";
export * from "./parcels.js";
export * from "./scores.js";
export * from "./competitors.js";
export * from "./traffic-segments.js";
export * from "./census-blockgroups.js";
export * from "./pot-sources.js";
export * from "./pot-rules.js";
export * from "./listings.js";
export * from "./auction-events.js";
export * from "./municipio-rollups.js";
export * from "./parcel-notes.js";
export * from "./parcel-tags.js";
export * from "./dd-stages.js";
export * from "./change-log.js";
export * from "./scrape-runs.js";
```

- [ ] **Step 9: Create `packages/db/drizzle.config.ts`**

```typescript
import { defineConfig } from "drizzle-kit";
import "dotenv/config";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
  verbose: true,
  strict: true,
});
```

- [ ] **Step 10: Commit (compilation will fail — schema files added next)**

The schema barrel re-exports files that do not exist yet — that is intentional. The next 11 tasks add them. We commit the scaffolding now so future commits remain focused.

```bash
git add packages/db pnpm-lock.yaml
git commit -m "chore(db): scaffold Drizzle package with PostGIS custom types"
```

---

## Task 7: Schema — `municipios` + `team_members`

**Files:**
- Create: `car-wash-platform/packages/db/src/schema/municipios.ts`
- Create: `car-wash-platform/packages/db/src/schema/team-members.ts`

- [ ] **Step 1: Create `packages/db/src/schema/municipios.ts`**

```typescript
import {
  pgTable,
  text,
  integer,
  index,
} from "drizzle-orm/pg-core";
import { geometryPoint, geometryPolygon } from "../postgis-types.js";

export const municipios = pgTable(
  "municipios",
  {
    code: text("code").primaryKey(),
    name: text("name").notNull(),
    fipsCode: text("fips_code").notNull().unique(),
    priorityTier: text("priority_tier").notNull(),
    centroid: geometryPoint("centroid").notNull(),
    bbox: geometryPolygon("bbox").notNull(),
    searchRadiusM: integer("search_radius_m").notNull().default(8000),
  },
  (t) => ({
    priorityIdx: index("municipios_priority_idx").on(t.priorityTier),
  })
);
```

- [ ] **Step 2: Create `packages/db/src/schema/team-members.ts`**

```typescript
import {
  pgTable,
  text,
  timestamp,
  boolean,
} from "drizzle-orm/pg-core";

export const teamMembers = pgTable("team_members", {
  email: text("email").primaryKey(),
  displayName: text("display_name").notNull(),
  role: text("role").notNull().default("analyst"),
  addedAt: timestamp("added_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  isActive: boolean("is_active").notNull().default(true),
});
```

- [ ] **Step 3: Typecheck**

```bash
pnpm --filter @cw/db typecheck
```

Expected: fails — schema barrel still references missing files. Continue; we typecheck cleanly at the end of Task 17.

- [ ] **Step 4: Commit**

```bash
git add packages/db/src/schema/municipios.ts packages/db/src/schema/team-members.ts
git commit -m "feat(db): schema for municipios and team_members"
```

---

## Task 8: Schema — `parcels`

**Files:**
- Create: `car-wash-platform/packages/db/src/schema/parcels.ts`

- [ ] **Step 1: Create `packages/db/src/schema/parcels.ts`**

```typescript
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  numeric,
  timestamp,
  boolean,
  index,
} from "drizzle-orm/pg-core";
import {
  geometryMultiPolygon,
  geometryPoint,
} from "../postgis-types.js";
import { municipios } from "./municipios.js";

export const parcels = pgTable(
  "parcels",
  {
    catastro: text("catastro").primaryKey(),
    municipioCode: text("municipio_code")
      .notNull()
      .references(() => municipios.code),
    geom: geometryMultiPolygon("geom").notNull(),
    centroid: geometryPoint("centroid").notNull(),
    areaM2: numeric("area_m2", { precision: 12, scale: 2 }).notNull(),
    areaAcres: numeric("area_acres", { precision: 8, scale: 4 }).generatedAlwaysAs(
      sql`(area_m2 / 4046.8564)`,
      { mode: "stored" }
    ),
    lotTier: text("lot_tier").notNull(),
    zoningCode: text("zoning_code").notNull(),
    zoningSource: text("zoning_source").notNull(),
    ownerName: text("owner_name"),
    ownerType: text("owner_type"),
    assessedValue: numeric("assessed_value", { precision: 14, scale: 2 }),
    assessedPerM2: numeric("assessed_per_m2", { precision: 10, scale: 2 }).generatedAlwaysAs(
      sql`(assessed_value / NULLIF(area_m2, 0))`,
      { mode: "stored" }
    ),
    taxStatus: text("tax_status"),
    addressStreet: text("address_street"),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastMiprSyncAt: timestamp("last_mipr_sync_at", { withTimezone: true }).notNull(),
    lastCrimSyncAt: timestamp("last_crim_sync_at", { withTimezone: true }),
    isActive: boolean("is_active").notNull().default(true),
  },
  (t) => ({
    geomGix: index("parcels_geom_gix").using("gist", t.geom),
    centroidGix: index("parcels_centroid_gix").using("gist", t.centroid),
    municipioIdx: index("parcels_municipio_idx").on(t.municipioCode),
    lotTierIdx: index("parcels_lot_tier_idx").on(t.lotTier),
    zoningIdx: index("parcels_zoning_idx").on(t.zoningCode),
  })
);
```

- [ ] **Step 2: Commit**

```bash
git add packages/db/src/schema/parcels.ts
git commit -m "feat(db): schema for parcels"
```

---

## Task 9: Schema — `scores`

**Files:**
- Create: `car-wash-platform/packages/db/src/schema/scores.ts`

- [ ] **Step 1: Create `packages/db/src/schema/scores.ts`**

```typescript
import {
  pgTable,
  text,
  smallint,
  integer,
  bigint,
  numeric,
  timestamp,
  boolean,
  date,
  bigserial,
  index,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels.js";

export const scores = pgTable(
  "scores",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    catastro: text("catastro")
      .notNull()
      .references(() => parcels.catastro),
    scoringVersion: text("scoring_version").notNull(),
    lotScore: smallint("lot_score").notNull(),
    trafficScore: smallint("traffic_score").notNull(),
    trafficAadtMax: integer("traffic_aadt_max"),
    nearestHighway: text("nearest_highway"),
    distanceToRoadM: integer("distance_to_road_m"),
    demographicsScore: smallint("demographics_score").notNull(),
    pop3mi: integer("pop_3mi"),
    medianHhIncome: numeric("median_hh_income", { precision: 10, scale: 2 }),
    vehiclesPerHh: numeric("vehicles_per_hh", { precision: 4, scale: 2 }),
    pctAge25To74: numeric("pct_age_25_74", { precision: 5, scale: 2 }),
    pctAge55To74: numeric("pct_age_55_74", { precision: 5, scale: 2 }),
    competitionScore: smallint("competition_score").notNull(),
    nearestWashId: bigint("nearest_wash_id", { mode: "bigint" }),
    nearestWashType: text("nearest_wash_type"),
    nearestWashM: integer("nearest_wash_m"),
    modernExpress2mi: smallint("modern_express_2mi").notNull(),
    availabilityScore: smallint("availability_score").notNull(),
    hasActiveListing: boolean("has_active_listing").notNull().default(false),
    listingCount: smallint("listing_count").notNull().default(0),
    lowestAskingPrice: numeric("lowest_asking_price", { precision: 14, scale: 2 }),
    nextAuctionDate: date("next_auction_date"),
    isTaxDelinquent: boolean("is_tax_delinquent").notNull().default(false),
    compositeScore: smallint("composite_score").notNull(),
    scoredAt: timestamp("scored_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    catastroVersionIdx: index("scores_catastro_version_idx").on(
      t.catastro,
      t.scoringVersion,
      t.scoredAt
    ),
    compositeIdx: index("scores_composite_idx").on(t.compositeScore),
  })
);
```

- [ ] **Step 2: Commit**

```bash
git add packages/db/src/schema/scores.ts
git commit -m "feat(db): schema for scores"
```

---

## Task 10: Schema — `competitors`, `traffic_segments`, `census_blockgroups`

**Files:**
- Create: `car-wash-platform/packages/db/src/schema/competitors.ts`
- Create: `car-wash-platform/packages/db/src/schema/traffic-segments.ts`
- Create: `car-wash-platform/packages/db/src/schema/census-blockgroups.ts`

- [ ] **Step 1: Create `packages/db/src/schema/competitors.ts`**

```typescript
import {
  pgTable,
  text,
  numeric,
  integer,
  timestamp,
  jsonb,
  bigserial,
  unique,
  index,
} from "drizzle-orm/pg-core";
import { geometryPoint } from "../postgis-types.js";

export const competitors = pgTable(
  "competitors",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    source: text("source").notNull(),
    sourceId: text("source_id").notNull(),
    name: text("name").notNull(),
    type: text("type").notNull(),
    location: geometryPoint("location").notNull(),
    address: text("address"),
    rating: numeric("rating", { precision: 2, scale: 1 }),
    ratingCount: integer("rating_count"),
    raw: jsonb("raw").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    locationGix: index("competitors_location_gix").using("gist", t.location),
    typeIdx: index("competitors_type_idx").on(t.type),
    sourceUnique: unique("competitors_source_unique").on(t.source, t.sourceId),
  })
);
```

- [ ] **Step 2: Create `packages/db/src/schema/traffic-segments.ts`**

```typescript
import {
  pgTable,
  text,
  integer,
  smallint,
  timestamp,
  bigserial,
  index,
} from "drizzle-orm/pg-core";
import { geometryLineString } from "../postgis-types.js";

export const trafficSegments = pgTable(
  "traffic_segments",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    roadName: text("road_name").notNull(),
    segmentName: text("segment_name"),
    geom: geometryLineString("geom").notNull(),
    aadt: integer("aadt").notNull(),
    aadtYear: smallint("aadt_year").notNull(),
    source: text("source").notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    geomGix: index("traffic_geom_gix").using("gist", t.geom),
  })
);
```

- [ ] **Step 3: Create `packages/db/src/schema/census-blockgroups.ts`**

```typescript
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  integer,
  numeric,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { geometryMultiPolygon } from "../postgis-types.js";
import { municipios } from "./municipios.js";

export const censusBlockgroups = pgTable(
  "census_blockgroups",
  {
    geoid: text("geoid").primaryKey(),
    municipioCode: text("municipio_code")
      .notNull()
      .references(() => municipios.code),
    geom: geometryMultiPolygon("geom").notNull(),
    population: integer("population"),
    households: integer("households"),
    vehiclesTotal: integer("vehicles_total"),
    vehiclesPerHh: numeric("vehicles_per_hh", { precision: 4, scale: 2 }).generatedAlwaysAs(
      sql`(vehicles_total::NUMERIC / NULLIF(households, 0))`,
      { mode: "stored" }
    ),
    medianHhIncome: numeric("median_hh_income", { precision: 10, scale: 2 }),
    popAge25To74: integer("pop_age_25_74"),
    popAge55To74: integer("pop_age_55_74"),
    jobsCount: integer("jobs_count"),
    businessCount: integer("business_count"),
    acsVintage: text("acs_vintage"),
    lastUpdatedAt: timestamp("last_updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    geomGix: index("census_geom_gix").using("gist", t.geom),
  })
);
```

- [ ] **Step 4: Commit**

```bash
git add packages/db/src/schema/competitors.ts packages/db/src/schema/traffic-segments.ts packages/db/src/schema/census-blockgroups.ts
git commit -m "feat(db): schema for competitors, traffic, census"
```

---

## Task 11: Schema — `pot_sources` + `pot_rules`

**Files:**
- Create: `car-wash-platform/packages/db/src/schema/pot-sources.ts`
- Create: `car-wash-platform/packages/db/src/schema/pot-rules.ts`

- [ ] **Step 1: Create `packages/db/src/schema/pot-sources.ts`**

```typescript
import {
  pgTable,
  text,
  timestamp,
  boolean,
  bigserial,
  unique,
} from "drizzle-orm/pg-core";
import { municipios } from "./municipios.js";

export const potSources = pgTable(
  "pot_sources",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    municipioCode: text("municipio_code")
      .notNull()
      .references(() => municipios.code),
    url: text("url").notNull(),
    sourceType: text("source_type").notNull(),
    contentHash: text("content_hash"),
    lastFetchedAt: timestamp("last_fetched_at", { withTimezone: true }),
    lastChangedAt: timestamp("last_changed_at", { withTimezone: true }),
    isActive: boolean("is_active").notNull().default(true),
  },
  (t) => ({
    municipioUrlUnique: unique("pot_sources_municipio_url_unique").on(
      t.municipioCode,
      t.url
    ),
  })
);
```

- [ ] **Step 2: Create `packages/db/src/schema/pot-rules.ts`**

```typescript
import {
  pgTable,
  text,
  timestamp,
  bigserial,
  bigint,
} from "drizzle-orm/pg-core";
import { geometryMultiPolygon } from "../postgis-types.js";
import { municipios } from "./municipios.js";
import { potSources } from "./pot-sources.js";

export const potRules = pgTable("pot_rules", {
  id: bigserial("id", { mode: "bigint" }).primaryKey(),
  municipioCode: text("municipio_code")
    .notNull()
    .references(() => municipios.code),
  sourceId: bigint("source_id", { mode: "bigint" }).references(
    () => potSources.id
  ),
  ruleType: text("rule_type").notNull(),
  zoneGeom: geometryMultiPolygon("zone_geom"),
  ruleText: text("rule_text").notNull(),
  extractedAt: timestamp("extracted_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
```

- [ ] **Step 3: Commit**

```bash
git add packages/db/src/schema/pot-sources.ts packages/db/src/schema/pot-rules.ts
git commit -m "feat(db): schema for pot_sources and pot_rules"
```

---

## Task 12: Schema — `listings` + `auction_events` + `municipio_rollups`

**Files:**
- Create: `car-wash-platform/packages/db/src/schema/listings.ts`
- Create: `car-wash-platform/packages/db/src/schema/auction-events.ts`
- Create: `car-wash-platform/packages/db/src/schema/municipio-rollups.ts`

- [ ] **Step 1: Create `packages/db/src/schema/listings.ts`**

```typescript
import {
  pgTable,
  text,
  numeric,
  jsonb,
  timestamp,
  bigserial,
  unique,
  index,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels.js";

export const listings = pgTable(
  "listings",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    source: text("source").notNull(),
    sourceId: text("source_id").notNull(),
    sourceUrl: text("source_url").notNull(),
    matchedCatastro: text("matched_catastro").references(() => parcels.catastro),
    matchConfidence: numeric("match_confidence", { precision: 3, scale: 2 }),
    askingPrice: numeric("asking_price", { precision: 14, scale: 2 }),
    pricePerM2: numeric("price_per_m2", { precision: 10, scale: 2 }),
    listingTitle: text("listing_title"),
    listingAddress: text("listing_address"),
    areaM2Listed: numeric("area_m2_listed", { precision: 12, scale: 2 }),
    brokerName: text("broker_name"),
    brokerPhone: text("broker_phone"),
    listingStatus: text("listing_status").notNull(),
    raw: jsonb("raw").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    statusIdx: index("listings_status_idx").on(t.listingStatus),
    catastroIdx: index("listings_catastro_idx").on(t.matchedCatastro),
    priceIdx: index("listings_price_idx").on(t.askingPrice),
    sourceUnique: unique("listings_source_unique").on(t.source, t.sourceId),
  })
);
```

- [ ] **Step 2: Create `packages/db/src/schema/auction-events.ts`**

```typescript
import {
  pgTable,
  text,
  numeric,
  date,
  jsonb,
  timestamp,
  bigserial,
  index,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels.js";

export const auctionEvents = pgTable(
  "auction_events",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    source: text("source").notNull(),
    sourceUrl: text("source_url").notNull(),
    matchedCatastro: text("matched_catastro").references(() => parcels.catastro),
    matchConfidence: numeric("match_confidence", { precision: 3, scale: 2 }),
    auctionType: text("auction_type").notNull(),
    auctionDate: date("auction_date"),
    minimumBid: numeric("minimum_bid", { precision: 14, scale: 2 }),
    status: text("status").notNull(),
    detailsText: text("details_text"),
    raw: jsonb("raw").notNull(),
    detectedAt: timestamp("detected_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    dateIdx: index("auction_events_date_idx").on(t.auctionDate),
    catastroIdx: index("auction_events_catastro_idx").on(t.matchedCatastro),
  })
);
```

- [ ] **Step 3: Create `packages/db/src/schema/municipio-rollups.ts`**

```typescript
import {
  pgTable,
  text,
  numeric,
  integer,
  smallint,
  timestamp,
  primaryKey,
} from "drizzle-orm/pg-core";
import { municipios } from "./municipios.js";

export const municipioRollups = pgTable(
  "municipio_rollups",
  {
    municipioCode: text("municipio_code")
      .notNull()
      .references(() => municipios.code),
    scoringVersion: text("scoring_version").notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    viableParcelCount: integer("viable_parcel_count").notNull(),
    medianAssessedPerM2: numeric("median_assessed_per_m2", {
      precision: 10,
      scale: 2,
    }),
    pctLotTierTight: numeric("pct_lot_tier_tight", { precision: 5, scale: 2 }),
    pctLotTierStandard: numeric("pct_lot_tier_standard", { precision: 5, scale: 2 }),
    pctLotTierGenerous: numeric("pct_lot_tier_generous", { precision: 5, scale: 2 }),
    pop3miAvg: integer("pop_3mi_avg"),
    medianHhIncomeAvg: numeric("median_hh_income_avg", { precision: 10, scale: 2 }),
    aadtMaxCorridor: integer("aadt_max_corridor"),
    aadtMaxCorridorName: text("aadt_max_corridor_name"),
    competitorCount: integer("competitor_count"),
    competitorsPer10kPop: numeric("competitors_per_10k_pop", { precision: 6, scale: 2 }),
    medianCompositeScore: smallint("median_composite_score"),
    topCompositeScore: smallint("top_composite_score"),
    attractivenessScore: smallint("attractiveness_score"),
  },
  (t) => ({
    pk: primaryKey({
      columns: [t.municipioCode, t.scoringVersion, t.computedAt],
    }),
  })
);
```

- [ ] **Step 4: Commit**

```bash
git add packages/db/src/schema/listings.ts packages/db/src/schema/auction-events.ts packages/db/src/schema/municipio-rollups.ts
git commit -m "feat(db): schema for listings, auctions, rollups"
```

---

## Task 13: Schema — `parcel_notes`, `parcel_tags`, `dd_stages`

**Files:**
- Create: `car-wash-platform/packages/db/src/schema/parcel-notes.ts`
- Create: `car-wash-platform/packages/db/src/schema/parcel-tags.ts`
- Create: `car-wash-platform/packages/db/src/schema/dd-stages.ts`

- [ ] **Step 1: Create `packages/db/src/schema/parcel-notes.ts`**

```typescript
import {
  pgTable,
  text,
  timestamp,
  bigserial,
  index,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels.js";
import { teamMembers } from "./team-members.js";

export const parcelNotes = pgTable(
  "parcel_notes",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    catastro: text("catastro")
      .notNull()
      .references(() => parcels.catastro),
    author: text("author")
      .notNull()
      .references(() => teamMembers.email),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    catastroIdx: index("parcel_notes_catastro_idx").on(t.catastro, t.createdAt),
  })
);
```

- [ ] **Step 2: Create `packages/db/src/schema/parcel-tags.ts`**

```typescript
import {
  pgTable,
  text,
  timestamp,
  primaryKey,
  index,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels.js";
import { teamMembers } from "./team-members.js";

export const parcelTags = pgTable(
  "parcel_tags",
  {
    catastro: text("catastro")
      .notNull()
      .references(() => parcels.catastro),
    tag: text("tag").notNull(),
    addedBy: text("added_by")
      .notNull()
      .references(() => teamMembers.email),
    addedAt: timestamp("added_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.catastro, t.tag] }),
    tagIdx: index("parcel_tags_tag_idx").on(t.tag),
  })
);
```

- [ ] **Step 3: Create `packages/db/src/schema/dd-stages.ts`**

```typescript
import {
  pgTable,
  text,
  timestamp,
  bigserial,
  unique,
  index,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels.js";
import { teamMembers } from "./team-members.js";

export const ddStages = pgTable(
  "dd_stages",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    catastro: text("catastro")
      .notNull()
      .references(() => parcels.catastro),
    stage: text("stage").notNull(),
    enteredAt: timestamp("entered_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    exitedAt: timestamp("exited_at", { withTimezone: true }),
    assignedTo: text("assigned_to").references(() => teamMembers.email),
    notes: text("notes"),
  },
  (t) => ({
    currentIdx: index("dd_stages_current_idx").on(t.stage),
    parcelStageEnteredUnique: unique("dd_stages_unique").on(
      t.catastro,
      t.stage,
      t.enteredAt
    ),
  })
);
```

- [ ] **Step 4: Commit**

```bash
git add packages/db/src/schema/parcel-notes.ts packages/db/src/schema/parcel-tags.ts packages/db/src/schema/dd-stages.ts
git commit -m "feat(db): schema for parcel_notes, tags, dd_stages"
```

---

## Task 14: Schema — `change_log` + `scrape_runs`

**Files:**
- Create: `car-wash-platform/packages/db/src/schema/change-log.ts`
- Create: `car-wash-platform/packages/db/src/schema/scrape-runs.ts`

- [ ] **Step 1: Create `packages/db/src/schema/scrape-runs.ts`**

```typescript
import {
  pgTable,
  text,
  integer,
  timestamp,
  bigserial,
} from "drizzle-orm/pg-core";

export const scrapeRuns = pgTable("scrape_runs", {
  id: bigserial("id", { mode: "bigint" }).primaryKey(),
  pipelineName: text("pipeline_name").notNull(),
  triggerRunId: text("trigger_run_id"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  status: text("status").notNull(),
  recordsIn: integer("records_in"),
  recordsChanged: integer("records_changed"),
  recordsAdded: integer("records_added"),
  recordsFailed: integer("records_failed"),
  errorSummary: text("error_summary"),
});
```

- [ ] **Step 2: Create `packages/db/src/schema/change-log.ts`**

```typescript
import {
  pgTable,
  text,
  jsonb,
  timestamp,
  bigserial,
  bigint,
  index,
} from "drizzle-orm/pg-core";
import { parcels } from "./parcels.js";
import { scrapeRuns } from "./scrape-runs.js";

export const changeLog = pgTable(
  "change_log",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    catastro: text("catastro").references(() => parcels.catastro),
    changeType: text("change_type").notNull(),
    fieldName: text("field_name"),
    oldValue: jsonb("old_value"),
    newValue: jsonb("new_value"),
    deltaSummary: text("delta_summary"),
    detectedAt: timestamp("detected_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    scrapeRunId: bigint("scrape_run_id", { mode: "bigint" }).references(
      () => scrapeRuns.id
    ),
  },
  (t) => ({
    detectedIdx: index("change_log_detected_idx").on(t.detectedAt),
    catastroIdx: index("change_log_catastro_idx").on(t.catastro, t.detectedAt),
  })
);
```

- [ ] **Step 3: Typecheck the full schema**

```bash
pnpm --filter @cw/db typecheck
```

Expected: no errors. All 17 schema files now exist.

- [ ] **Step 4: Commit**

```bash
git add packages/db/src/schema/change-log.ts packages/db/src/schema/scrape-runs.ts
git commit -m "feat(db): schema for change_log and scrape_runs"
```

---

## Task 15: Generate and Apply Initial Migration

**Files:**
- Create: `car-wash-platform/packages/db/drizzle/0000_*.sql` (auto-generated)
- Create: `car-wash-platform/packages/db/src/migrate.ts`

- [ ] **Step 1: Generate the migration SQL**

```bash
pnpm --filter @cw/db generate
```

Expected: a new file appears in `packages/db/drizzle/` named like `0000_*.sql` plus a `meta/` folder. Open the SQL and skim — the 17 `CREATE TABLE` statements should be present.

- [ ] **Step 2: Create `packages/db/src/migrate.ts`**

```typescript
import "dotenv/config";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

const migrationClient = postgres(databaseUrl, { max: 1 });
const db = drizzle(migrationClient);

console.log("Running migrations...");
await migrate(db, { migrationsFolder: "./drizzle" });
console.log("Migrations complete.");

await migrationClient.end();
```

- [ ] **Step 3: Confirm PostGIS extension is enabled in Supabase**

Run from your local machine (requires `psql` installed) or paste into Supabase SQL Editor:

```sql
CREATE EXTENSION IF NOT EXISTS postgis;
SELECT postgis_version();
```

Expected: a version string like `3.x.x`.

- [ ] **Step 4: Apply the migration**

From repo root, providing the env file:

```bash
pnpm --filter @cw/db migrate
```

Expected: `Migrations complete.` printed. No errors.

- [ ] **Step 5: Verify tables exist in Supabase**

In Supabase SQL Editor:

```sql
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
ORDER BY table_name;
```

Expected: 17 rows including `parcels`, `municipios`, `scrape_runs`, etc.

- [ ] **Step 6: Verify a generated column works**

```sql
INSERT INTO municipios (code, name, fips_code, priority_tier, centroid, bbox)
VALUES ('TEST', 'Test', '00000', 'P2',
  ST_GeomFromGeoJSON('{"type":"Point","coordinates":[-66,18]}'),
  ST_GeomFromGeoJSON('{"type":"Polygon","coordinates":[[[-66,18],[-66.1,18],[-66.1,18.1],[-66,18]]]}'));

DELETE FROM municipios WHERE code = 'TEST';
```

Expected: insert succeeds, delete succeeds.

- [ ] **Step 7: Commit the migration**

```bash
git add packages/db/drizzle packages/db/src/migrate.ts
git commit -m "feat(db): generate and apply initial migration"
```

---

## Task 16: Seed `municipios` from YAML

**Files:**
- Create: `car-wash-platform/packages/db/src/seed.ts`

- [ ] **Step 1: Create `packages/db/src/seed.ts`**

```typescript
import "dotenv/config";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { municipios as municipioConfig } from "@cw/config";
import { municipios } from "./schema/index.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

const client = postgres(databaseUrl, { max: 1 });
const db = drizzle(client);

console.log(`Seeding ${municipioConfig.length} municipios...`);

const rows = municipioConfig.map((m) => ({
  code: m.code,
  name: m.name,
  fipsCode: m.fips_code,
  priorityTier: m.priority_tier,
  centroid: {
    type: "Point" as const,
    coordinates: m.centroid,
  },
  bbox: {
    type: "Polygon" as const,
    coordinates: [
      [
        [m.bbox[0][0], m.bbox[0][1]],
        [m.bbox[1][0], m.bbox[0][1]],
        [m.bbox[1][0], m.bbox[1][1]],
        [m.bbox[0][0], m.bbox[1][1]],
        [m.bbox[0][0], m.bbox[0][1]],
      ],
    ],
  },
  searchRadiusM: m.search_radius_m,
}));

await db.insert(municipios).values(rows).onConflictDoUpdate({
  target: municipios.code,
  set: {
    name: municipios.name,
    fipsCode: municipios.fipsCode,
    priorityTier: municipios.priorityTier,
    centroid: municipios.centroid,
    bbox: municipios.bbox,
    searchRadiusM: municipios.searchRadiusM,
  },
});

console.log("Seeding complete.");
await client.end();
```

- [ ] **Step 2: Run the seed**

```bash
pnpm --filter @cw/db seed
```

Expected: `Seeding complete.` printed.

- [ ] **Step 3: Verify in Supabase**

```sql
SELECT code, name, priority_tier FROM municipios ORDER BY priority_tier, name;
```

Expected: 10 rows — 3 with `P1` (Carolina, Caguas, Dorado) and 7 with `P2`.

- [ ] **Step 4: Commit**

```bash
git add packages/db/src/seed.ts
git commit -m "feat(db): seed municipios from YAML"
```

---

## Task 17: Bootstrap `apps/pipeline` with Trigger.dev

**Files:**
- Create: `car-wash-platform/apps/pipeline/package.json`
- Create: `car-wash-platform/apps/pipeline/tsconfig.json`
- Create: `car-wash-platform/apps/pipeline/vitest.config.ts`
- Create: `car-wash-platform/apps/pipeline/trigger.config.ts`
- Create: `car-wash-platform/apps/pipeline/src/index.ts`
- Create: `car-wash-platform/apps/pipeline/src/trigger/scheduled/.gitkeep`
- Create: `car-wash-platform/apps/pipeline/src/trigger/callable/hello.ts`

- [ ] **Step 1: Create directories**

```bash
mkdir -p apps/pipeline/src/trigger/scheduled
mkdir -p apps/pipeline/src/trigger/callable
mkdir -p apps/pipeline/src/adapters
mkdir -p apps/pipeline/src/shared
```

- [ ] **Step 2: Create `apps/pipeline/package.json`**

```json
{
  "name": "@cw/pipeline",
  "version": "0.0.1",
  "private": true,
  "type": "module",
  "scripts": {
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "trigger:dev": "trigger.dev@latest dev",
    "trigger:deploy": "trigger.dev@latest deploy"
  },
  "dependencies": {
    "@trigger.dev/sdk": "3.0.13",
    "@cw/db": "workspace:*",
    "@cw/config": "workspace:*",
    "@cw/types": "workspace:*",
    "@mendable/firecrawl-js": "1.4.3",
    "drizzle-orm": "0.36.0",
    "postgres": "3.4.5",
    "zod": "3.23.8"
  },
  "devDependencies": {
    "@types/node": "20.16.10",
    "trigger.dev": "3.0.13",
    "typescript": "5.6.3",
    "vitest": "2.1.2",
    "msw": "2.4.9",
    "dotenv": "16.4.5"
  }
}
```

- [ ] **Step 3: Create `apps/pipeline/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src"
  },
  "include": ["src/**/*", "trigger.config.ts"]
}
```

- [ ] **Step 4: Create `apps/pipeline/vitest.config.ts`**

```typescript
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
```

- [ ] **Step 5: Create `apps/pipeline/trigger.config.ts`**

```typescript
import { defineConfig } from "@trigger.dev/sdk/v3";

export default defineConfig({
  project: process.env.TRIGGER_PROJECT_REF ?? "",
  runtime: "node",
  logLevel: "log",
  maxDuration: 600, // 10 minutes
  retries: {
    enabledInDev: false,
    default: {
      maxAttempts: 5,
      minTimeoutInMs: 2000,
      maxTimeoutInMs: 60000,
      factor: 2,
      randomize: true,
    },
  },
  dirs: ["./src/trigger"],
});
```

- [ ] **Step 6: Create `apps/pipeline/src/index.ts`**

```typescript
export {};
```

- [ ] **Step 7: Create a hello-world callable task at `apps/pipeline/src/trigger/callable/hello.ts`**

```typescript
import { task } from "@trigger.dev/sdk/v3";

export const helloTask = task({
  id: "hello",
  run: async (payload: { name?: string }) => {
    const name = payload.name ?? "world";
    return { greeting: `hello, ${name}` };
  },
});
```

- [ ] **Step 8: Install dependencies**

```bash
pnpm install
```

- [ ] **Step 9: Typecheck**

```bash
pnpm --filter @cw/pipeline typecheck
```

Expected: no errors.

- [ ] **Step 10: Test trigger dev mode locally**

```bash
cd apps/pipeline
pnpm trigger:dev
```

Expected: Trigger CLI starts, connects to the project, and reports the `hello` task as registered. Press Ctrl-C to stop.

- [ ] **Step 11: Trigger the hello task manually from Trigger.dev dashboard**

Open trigger.dev → project → Test → select `hello` → run with `{ "name": "carwash" }`.
Expected: returns `{ "greeting": "hello, carwash" }`.

- [ ] **Step 12: Commit**

```bash
cd ../..
git add apps/pipeline pnpm-lock.yaml
git commit -m "feat(pipeline): bootstrap Trigger.dev project with hello task"
```

---

## Task 18: Create CI Workflow

**Files:**
- Create: `car-wash-platform/.github/workflows/ci.yml`

- [ ] **Step 1: Create directory**

```bash
mkdir -p .github/workflows
```

- [ ] **Step 2: Create `.github/workflows/ci.yml`**

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: pnpm/action-setup@v4
        with:
          version: 9.12.0

      - uses: actions/setup-node@v4
        with:
          node-version-file: .nvmrc
          cache: pnpm

      - name: Install dependencies
        run: pnpm install --frozen-lockfile

      - name: Typecheck
        run: pnpm typecheck

      - name: Test
        run: pnpm test
```

- [ ] **Step 3: Commit**

```bash
git add .github
git commit -m "ci: typecheck and test on push/PR"
```

---

## Task 19: Build ArcGIS REST Client (TDD)

**Files:**
- Create: `car-wash-platform/apps/pipeline/src/adapters/arcgis-client.ts`
- Create: `car-wash-platform/apps/pipeline/src/adapters/arcgis-client.test.ts`

The ArcGIS REST client wraps the public ArcGIS Server endpoints used by MIPR (and later DTOP). It must:
1. POST instead of GET to avoid 414 URI errors on long `where` clauses.
2. Paginate through `resultOffset` + `resultRecordCount`.
3. Parse GeoJSON output (`f=geojson`).

- [ ] **Step 1: Create the failing test at `apps/pipeline/src/adapters/arcgis-client.test.ts`**

```typescript
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { ArcGISClient } from "./arcgis-client.js";

describe("ArcGISClient", () => {
  const baseUrl = "https://example.com/arcgis/rest/services/Test/MapServer/0";

  beforeEach(() => {
    vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("issues POST with form-encoded body to avoid 414", async () => {
    const fakeResponse = {
      type: "FeatureCollection",
      features: [{ type: "Feature", geometry: null, properties: { OBJECTID: 1 } }],
      exceededTransferLimit: false,
    };

    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response(JSON.stringify(fakeResponse), { status: 200 })
    );

    const client = new ArcGISClient(baseUrl);
    const features = await client.queryAll({
      where: "MUNICIPIO = 'CAROLINA'",
      outFields: "*",
    });

    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const [, init] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe(
      "application/x-www-form-urlencoded"
    );
    expect(features).toHaveLength(1);
  });

  it("paginates while exceededTransferLimit is true", async () => {
    const page1 = {
      type: "FeatureCollection",
      features: Array.from({ length: 1000 }, (_, i) => ({
        type: "Feature",
        geometry: null,
        properties: { OBJECTID: i + 1 },
      })),
      exceededTransferLimit: true,
    };
    const page2 = {
      type: "FeatureCollection",
      features: [
        { type: "Feature", geometry: null, properties: { OBJECTID: 1001 } },
      ],
      exceededTransferLimit: false,
    };

    (globalThis.fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(new Response(JSON.stringify(page1), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(page2), { status: 200 }));

    const client = new ArcGISClient(baseUrl);
    const features = await client.queryAll({
      where: "1=1",
      outFields: "*",
    });

    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    expect(features).toHaveLength(1001);
  });

  it("throws on HTTP error", async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      new Response("Server error", { status: 500 })
    );

    const client = new ArcGISClient(baseUrl);
    await expect(
      client.queryAll({ where: "1=1", outFields: "*" })
    ).rejects.toThrow(/500/);
  });
});
```

- [ ] **Step 2: Run the test to confirm failure**

```bash
cd apps/pipeline
pnpm test -- arcgis-client
```

Expected: tests fail with `Cannot find module './arcgis-client.js'`.

- [ ] **Step 3: Implement `apps/pipeline/src/adapters/arcgis-client.ts`**

```typescript
export interface ArcGISQueryParams {
  where: string;
  outFields: string;
  resultRecordCount?: number;
  geometryFilter?: {
    geometry: string; // GeoJSON string
    geometryType: "esriGeometryEnvelope" | "esriGeometryPolygon";
    spatialRel: string;
  };
}

export interface ArcGISFeature {
  type: "Feature";
  geometry: unknown;
  properties: Record<string, unknown>;
}

interface ArcGISQueryResponse {
  type: "FeatureCollection";
  features: ArcGISFeature[];
  exceededTransferLimit?: boolean;
}

export class ArcGISClient {
  constructor(
    private readonly baseUrl: string,
    private readonly pageSize: number = 1000
  ) {}

  async queryAll(params: ArcGISQueryParams): Promise<ArcGISFeature[]> {
    const features: ArcGISFeature[] = [];
    let offset = 0;
    let exceeded = true;

    while (exceeded) {
      const response = await this.queryPage(params, offset);
      features.push(...response.features);
      exceeded = response.exceededTransferLimit === true;
      offset += this.pageSize;
    }

    return features;
  }

  private async queryPage(
    params: ArcGISQueryParams,
    offset: number
  ): Promise<ArcGISQueryResponse> {
    const url = `${this.baseUrl}/query`;
    const body = new URLSearchParams({
      where: params.where,
      outFields: params.outFields,
      f: "geojson",
      outSR: "4326",
      resultOffset: String(offset),
      resultRecordCount: String(this.pageSize),
      returnGeometry: "true",
    });

    if (params.geometryFilter) {
      body.set("geometry", params.geometryFilter.geometry);
      body.set("geometryType", params.geometryFilter.geometryType);
      body.set("spatialRel", params.geometryFilter.spatialRel);
      body.set("inSR", "4326");
    }

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: body.toString(),
    });

    if (!res.ok) {
      throw new Error(
        `ArcGIS query failed: ${res.status} ${res.statusText}`
      );
    }

    return (await res.json()) as ArcGISQueryResponse;
  }
}
```

- [ ] **Step 4: Run the test to confirm it passes**

```bash
pnpm test -- arcgis-client
```

Expected: all 3 tests pass.

- [ ] **Step 5: Commit**

```bash
cd ../..
git add apps/pipeline/src/adapters/arcgis-client.ts apps/pipeline/src/adapters/arcgis-client.test.ts
git commit -m "feat(pipeline): ArcGIS REST client with POST + pagination"
```

---

## Task 20: Build MIPR Adapter (TDD)

The MIPR adapter wraps `ArcGISClient` to fetch parcels for one municipio, filtered by viable zoning, and transforms ArcGIS features into parcel rows.

**Files:**
- Create: `car-wash-platform/apps/pipeline/src/adapters/mipr-adapter.ts`
- Create: `car-wash-platform/apps/pipeline/src/adapters/mipr-adapter.test.ts`

> **Note on the ArcGIS layer URL:** The MIPR/JP GeoPortal exposes parcels under `https://gis.jp.pr.gov/arcgis/rest/services/`. The exact layer ID is verified during Task 25 smoke test; for now the adapter accepts the URL as a constructor parameter. The implementation assumes property names `CATASTRO`, `MUNICIPIO`, `CALIFICACION`, `AREA_M2` based on common JP layers; if smoke testing reveals different names, this task is the only one needing a tweak.

- [ ] **Step 1: Create test file at `apps/pipeline/src/adapters/mipr-adapter.test.ts`**

```typescript
import { describe, it, expect, vi } from "vitest";
import { MiprAdapter } from "./mipr-adapter.js";
import type { ArcGISFeature } from "./arcgis-client.js";

function makeFeature(props: Record<string, unknown>): ArcGISFeature {
  return {
    type: "Feature",
    geometry: {
      type: "MultiPolygon",
      coordinates: [
        [
          [
            [-66, 18],
            [-66.001, 18],
            [-66.001, 18.001],
            [-66, 18.001],
            [-66, 18],
          ],
        ],
      ],
    },
    properties: props,
  };
}

describe("MiprAdapter", () => {
  it("filters out non-viable zoning codes", async () => {
    const fakeClient = {
      queryAll: vi.fn().mockResolvedValueOnce([
        makeFeature({
          CATASTRO: "0123456789012345",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "C-3",
          AREA_M2: 5000,
        }),
        makeFeature({
          CATASTRO: "0123456789012346",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "R-G", // residential, should be filtered out
          AREA_M2: 5000,
        }),
      ]),
    };

    const adapter = new MiprAdapter(fakeClient as never, [
      "C-2",
      "C-3",
      "CT",
      "I-1",
      "I-L",
    ]);
    const parcels = await adapter.fetchMunicipioParcels("CAROLINA");

    expect(parcels).toHaveLength(1);
    expect(parcels[0].catastro).toBe("0123456789012345");
    expect(parcels[0].zoningCode).toBe("C-3");
  });

  it("computes lot_tier from area_m2", async () => {
    const fakeClient = {
      queryAll: vi.fn().mockResolvedValueOnce([
        makeFeature({
          CATASTRO: "tight",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "C-3",
          AREA_M2: 3500, // ~0.86 acres → tight
        }),
        makeFeature({
          CATASTRO: "standard",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "C-3",
          AREA_M2: 5000, // ~1.24 acres → standard
        }),
        makeFeature({
          CATASTRO: "generous",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "C-3",
          AREA_M2: 8000, // ~1.98 acres → generous
        }),
        makeFeature({
          CATASTRO: "oversized",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "C-3",
          AREA_M2: 15000, // ~3.71 acres → oversized
        }),
        makeFeature({
          CATASTRO: "too_small",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "C-3",
          AREA_M2: 2000, // below 0.75 acres → excluded entirely
        }),
      ]),
    };

    const adapter = new MiprAdapter(fakeClient as never, ["C-3"]);
    const parcels = await adapter.fetchMunicipioParcels("CAROLINA");

    expect(parcels.map((p) => [p.catastro, p.lotTier])).toEqual([
      ["tight", "tight"],
      ["standard", "standard"],
      ["generous", "generous"],
      ["oversized", "oversized"],
    ]);
  });

  it("computes centroid from geometry", async () => {
    const fakeClient = {
      queryAll: vi.fn().mockResolvedValueOnce([
        makeFeature({
          CATASTRO: "centroid_test",
          MUNICIPIO: "CAROLINA",
          CALIFICACION: "C-3",
          AREA_M2: 5000,
        }),
      ]),
    };

    const adapter = new MiprAdapter(fakeClient as never, ["C-3"]);
    const parcels = await adapter.fetchMunicipioParcels("CAROLINA");

    expect(parcels[0].centroid.coordinates[0]).toBeCloseTo(-66.0005, 4);
    expect(parcels[0].centroid.coordinates[1]).toBeCloseTo(18.0005, 4);
  });
});
```

- [ ] **Step 2: Run the test to confirm failure**

```bash
cd apps/pipeline
pnpm test -- mipr-adapter
```

Expected: fails with module-not-found.

- [ ] **Step 3: Implement `apps/pipeline/src/adapters/mipr-adapter.ts`**

```typescript
import type { ArcGISClient, ArcGISFeature } from "./arcgis-client.js";
import type {
  MultiPolygonGeoJSON,
  PointGeoJSON,
} from "@cw/db";
import type { LotTier } from "@cw/types";

export interface MiprParcelRow {
  catastro: string;
  municipioCode: string;
  geom: MultiPolygonGeoJSON;
  centroid: PointGeoJSON;
  areaM2: number;
  lotTier: LotTier;
  zoningCode: string;
  zoningSource: "MIPR";
}

const SQ_M_PER_ACRE = 4046.8564;

function classifyLotTier(areaM2: number): LotTier | null {
  const acres = areaM2 / SQ_M_PER_ACRE;
  if (acres < 0.75) return null; // excluded
  if (acres < 1.0) return "tight";
  if (acres < 1.5) return "standard";
  if (acres < 2.5) return "generous";
  return "oversized";
}

function computeCentroid(geom: MultiPolygonGeoJSON): PointGeoJSON {
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  for (const polygon of geom.coordinates) {
    for (const ring of polygon) {
      for (const [x, y] of ring) {
        sumX += x;
        sumY += y;
        count++;
      }
    }
  }
  return {
    type: "Point",
    coordinates: [sumX / count, sumY / count],
  };
}

function normalizeGeometry(g: unknown): MultiPolygonGeoJSON | null {
  if (!g || typeof g !== "object") return null;
  const geom = g as { type?: string; coordinates?: unknown };
  if (geom.type === "MultiPolygon") {
    return geom as MultiPolygonGeoJSON;
  }
  if (geom.type === "Polygon" && Array.isArray(geom.coordinates)) {
    return {
      type: "MultiPolygon",
      coordinates: [geom.coordinates as [number, number][][]],
    };
  }
  return null;
}

export class MiprAdapter {
  constructor(
    private readonly client: ArcGISClient,
    private readonly viableZoningCodes: string[]
  ) {}

  async fetchMunicipioParcels(municipioCode: string): Promise<MiprParcelRow[]> {
    const zoningClause = this.viableZoningCodes
      .map((z) => `'${z.replace(/'/g, "''")}'`)
      .join(",");

    const features = await this.client.queryAll({
      where: `MUNICIPIO = '${municipioCode.replace(/'/g, "''")}' AND CALIFICACION IN (${zoningClause})`,
      outFields: "CATASTRO,MUNICIPIO,CALIFICACION,AREA_M2",
    });

    const rows: MiprParcelRow[] = [];
    for (const f of features) {
      const row = this.featureToRow(f, municipioCode);
      if (row) rows.push(row);
    }
    return rows;
  }

  private featureToRow(
    feature: ArcGISFeature,
    municipioCode: string
  ): MiprParcelRow | null {
    const props = feature.properties;
    const catastro = props.CATASTRO;
    const zoning = props.CALIFICACION;
    const areaRaw = props.AREA_M2;

    if (typeof catastro !== "string" || typeof zoning !== "string") return null;
    if (typeof areaRaw !== "number" || areaRaw <= 0) return null;
    if (!this.viableZoningCodes.includes(zoning)) return null;

    const geom = normalizeGeometry(feature.geometry);
    if (!geom) return null;

    const lotTier = classifyLotTier(areaRaw);
    if (!lotTier) return null;

    return {
      catastro,
      municipioCode,
      geom,
      centroid: computeCentroid(geom),
      areaM2: areaRaw,
      lotTier,
      zoningCode: zoning,
      zoningSource: "MIPR",
    };
  }
}
```

- [ ] **Step 4: Run the test to confirm it passes**

```bash
pnpm test -- mipr-adapter
```

Expected: all 3 tests pass.

- [ ] **Step 5: Commit**

```bash
cd ../..
git add apps/pipeline/src/adapters/mipr-adapter.ts apps/pipeline/src/adapters/mipr-adapter.test.ts
git commit -m "feat(pipeline): MIPR adapter with zoning filter and lot tier classification"
```

---

## Task 21: Build `scrape_runs` Logger Utility (TDD)

This utility wraps each pipeline task with a start/finish/error contract so every run produces a `scrape_runs` row.

**Files:**
- Create: `car-wash-platform/apps/pipeline/src/shared/scrape-run-logger.ts`
- Create: `car-wash-platform/apps/pipeline/src/shared/scrape-run-logger.test.ts`

- [ ] **Step 1: Create test file**

```typescript
import { describe, it, expect, vi } from "vitest";
import { ScrapeRunLogger } from "./scrape-run-logger.js";

function makeFakeDb() {
  const insertedRows: unknown[] = [];
  const updatedRows: { id: bigint; values: unknown }[] = [];
  const fakeDb = {
    insert: vi.fn(() => ({
      values: vi.fn((v: unknown) => ({
        returning: vi.fn(async () => {
          insertedRows.push(v);
          return [{ id: BigInt(42) }];
        }),
      })),
    })),
    update: vi.fn(() => ({
      set: vi.fn((v: unknown) => ({
        where: vi.fn(async () => {
          updatedRows.push({ id: BigInt(42), values: v });
        }),
      })),
    })),
  };
  return { fakeDb, insertedRows, updatedRows };
}

describe("ScrapeRunLogger", () => {
  it("inserts a 'running' row on start and updates with 'success' on finish", async () => {
    const { fakeDb, insertedRows, updatedRows } = makeFakeDb();
    const logger = new ScrapeRunLogger(fakeDb as never);

    const handle = await logger.start({
      pipelineName: "test-pipeline",
      triggerRunId: "run_abc",
    });
    await handle.finishSuccess({
      recordsIn: 100,
      recordsAdded: 80,
      recordsChanged: 5,
    });

    expect(insertedRows).toHaveLength(1);
    expect(insertedRows[0]).toMatchObject({
      pipelineName: "test-pipeline",
      triggerRunId: "run_abc",
      status: "running",
    });
    expect(updatedRows).toHaveLength(1);
    expect(updatedRows[0].values).toMatchObject({
      status: "success",
      recordsIn: 100,
      recordsAdded: 80,
      recordsChanged: 5,
    });
  });

  it("marks a run as 'failed' with error summary", async () => {
    const { fakeDb, updatedRows } = makeFakeDb();
    const logger = new ScrapeRunLogger(fakeDb as never);

    const handle = await logger.start({ pipelineName: "test", triggerRunId: null });
    await handle.finishFailed("Network timeout");

    expect(updatedRows[0].values).toMatchObject({
      status: "failed",
      errorSummary: "Network timeout",
    });
  });

  it("marks a run as 'partial' when some records failed", async () => {
    const { fakeDb, updatedRows } = makeFakeDb();
    const logger = new ScrapeRunLogger(fakeDb as never);

    const handle = await logger.start({ pipelineName: "test", triggerRunId: null });
    await handle.finishPartial({
      recordsIn: 100,
      recordsAdded: 80,
      recordsChanged: 5,
      recordsFailed: 15,
      errorSummary: "3 of 10 municipios failed",
    });

    expect(updatedRows[0].values).toMatchObject({
      status: "partial",
      recordsFailed: 15,
      errorSummary: "3 of 10 municipios failed",
    });
  });
});
```

- [ ] **Step 2: Run the test to confirm failure**

```bash
cd apps/pipeline
pnpm test -- scrape-run-logger
```

Expected: module-not-found error.

- [ ] **Step 3: Implement `apps/pipeline/src/shared/scrape-run-logger.ts`**

```typescript
import { eq } from "drizzle-orm";
import type { Database } from "@cw/db";
import { scrapeRuns } from "@cw/db/schema";

export interface ScrapeRunStartInput {
  pipelineName: string;
  triggerRunId: string | null;
}

export interface SuccessSummary {
  recordsIn?: number;
  recordsAdded?: number;
  recordsChanged?: number;
  recordsFailed?: number;
}

export interface PartialSummary extends SuccessSummary {
  errorSummary: string;
}

export interface ScrapeRunHandle {
  id: bigint;
  finishSuccess(summary?: SuccessSummary): Promise<void>;
  finishPartial(summary: PartialSummary): Promise<void>;
  finishFailed(errorSummary: string): Promise<void>;
}

export class ScrapeRunLogger {
  constructor(private readonly db: Database) {}

  async start(input: ScrapeRunStartInput): Promise<ScrapeRunHandle> {
    const [inserted] = await this.db
      .insert(scrapeRuns)
      .values({
        pipelineName: input.pipelineName,
        triggerRunId: input.triggerRunId,
        startedAt: new Date(),
        status: "running",
      })
      .returning({ id: scrapeRuns.id });

    const id = inserted.id;
    const db = this.db;

    return {
      id,
      async finishSuccess(summary = {}) {
        await db
          .update(scrapeRuns)
          .set({
            status: "success",
            finishedAt: new Date(),
            recordsIn: summary.recordsIn,
            recordsAdded: summary.recordsAdded,
            recordsChanged: summary.recordsChanged,
            recordsFailed: summary.recordsFailed,
          })
          .where(eq(scrapeRuns.id, id));
      },
      async finishPartial(summary) {
        await db
          .update(scrapeRuns)
          .set({
            status: "partial",
            finishedAt: new Date(),
            recordsIn: summary.recordsIn,
            recordsAdded: summary.recordsAdded,
            recordsChanged: summary.recordsChanged,
            recordsFailed: summary.recordsFailed,
            errorSummary: summary.errorSummary,
          })
          .where(eq(scrapeRuns.id, id));
      },
      async finishFailed(errorSummary) {
        await db
          .update(scrapeRuns)
          .set({
            status: "failed",
            finishedAt: new Date(),
            errorSummary,
          })
          .where(eq(scrapeRuns.id, id));
      },
    };
  }
}
```

- [ ] **Step 4: Run the test to confirm passing**

```bash
pnpm test -- scrape-run-logger
```

Expected: all 3 tests pass.

- [ ] **Step 5: Commit**

```bash
cd ../..
git add apps/pipeline/src/shared/scrape-run-logger.ts apps/pipeline/src/shared/scrape-run-logger.test.ts
git commit -m "feat(pipeline): scrape_runs logger with start/success/partial/failed contract"
```

---

## Task 22: Build Change-Log Differ Utility (TDD)

Detects per-field changes between an existing parcel and a fresh scrape, and produces `change_log` rows.

**Files:**
- Create: `car-wash-platform/apps/pipeline/src/shared/change-log-differ.ts`
- Create: `car-wash-platform/apps/pipeline/src/shared/change-log-differ.test.ts`

- [ ] **Step 1: Create test file**

```typescript
import { describe, it, expect } from "vitest";
import { diffParcel } from "./change-log-differ.js";

const existing = {
  catastro: "12345",
  ownerName: "Smith LLC",
  assessedValue: "450000",
  taxStatus: "current",
  zoningCode: "C-3",
};

describe("diffParcel", () => {
  it("returns an empty array when nothing changed", () => {
    const changes = diffParcel(existing, { ...existing }, BigInt(1));
    expect(changes).toEqual([]);
  });

  it("detects assessed value change", () => {
    const changes = diffParcel(
      existing,
      { ...existing, assessedValue: "520000" },
      BigInt(1)
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      catastro: "12345",
      changeType: "price_change",
      fieldName: "assessedValue",
      oldValue: "450000",
      newValue: "520000",
    });
    expect(changes[0].deltaSummary).toContain("Assessed value");
  });

  it("detects tax status change", () => {
    const changes = diffParcel(
      existing,
      { ...existing, taxStatus: "delinquent" },
      BigInt(1)
    );
    expect(changes).toHaveLength(1);
    expect(changes[0].changeType).toBe("tax_status_change");
  });

  it("detects owner change", () => {
    const changes = diffParcel(
      existing,
      { ...existing, ownerName: "Jones Corp" },
      BigInt(1)
    );
    expect(changes).toHaveLength(1);
    expect(changes[0].changeType).toBe("owner_change");
  });

  it("detects zoning change", () => {
    const changes = diffParcel(
      existing,
      { ...existing, zoningCode: "C-2" },
      BigInt(1)
    );
    expect(changes).toHaveLength(1);
    expect(changes[0].changeType).toBe("zoning_change");
  });

  it("returns multiple changes when multiple fields differ", () => {
    const changes = diffParcel(
      existing,
      { ...existing, assessedValue: "600000", ownerName: "Jones Corp" },
      BigInt(1)
    );
    expect(changes).toHaveLength(2);
    expect(changes.map((c) => c.changeType).sort()).toEqual([
      "owner_change",
      "price_change",
    ]);
  });
});
```

- [ ] **Step 2: Run the test to confirm failure**

```bash
cd apps/pipeline
pnpm test -- change-log-differ
```

Expected: module-not-found.

- [ ] **Step 3: Implement `apps/pipeline/src/shared/change-log-differ.ts`**

```typescript
import type { ChangeType } from "@cw/types";

export interface DiffableParcel {
  catastro: string;
  ownerName?: string | null;
  assessedValue?: string | null;
  taxStatus?: string | null;
  zoningCode?: string;
}

export interface ChangeLogRow {
  catastro: string;
  changeType: ChangeType;
  fieldName: string;
  oldValue: unknown;
  newValue: unknown;
  deltaSummary: string;
  scrapeRunId: bigint | null;
}

interface FieldMap {
  field: keyof DiffableParcel;
  changeType: ChangeType;
  describe: (oldV: unknown, newV: unknown) => string;
}

const TRACKED_FIELDS: FieldMap[] = [
  {
    field: "assessedValue",
    changeType: "price_change",
    describe: (o, n) => `Assessed value: ${formatValue(o)} → ${formatValue(n)}`,
  },
  {
    field: "ownerName",
    changeType: "owner_change",
    describe: (o, n) => `Owner: ${formatValue(o)} → ${formatValue(n)}`,
  },
  {
    field: "taxStatus",
    changeType: "tax_status_change",
    describe: (o, n) => `Tax status: ${formatValue(o)} → ${formatValue(n)}`,
  },
  {
    field: "zoningCode",
    changeType: "zoning_change",
    describe: (o, n) => `Zoning: ${formatValue(o)} → ${formatValue(n)}`,
  },
];

function formatValue(v: unknown): string {
  if (v === null || v === undefined) return "—";
  return String(v);
}

export function diffParcel(
  before: DiffableParcel,
  after: DiffableParcel,
  scrapeRunId: bigint | null
): ChangeLogRow[] {
  const changes: ChangeLogRow[] = [];
  for (const map of TRACKED_FIELDS) {
    const oldV = before[map.field] ?? null;
    const newV = after[map.field] ?? null;
    if (oldV === newV) continue;
    changes.push({
      catastro: after.catastro,
      changeType: map.changeType,
      fieldName: String(map.field),
      oldValue: oldV,
      newValue: newV,
      deltaSummary: map.describe(oldV, newV),
      scrapeRunId,
    });
  }
  return changes;
}
```

- [ ] **Step 4: Run the test to confirm passing**

```bash
pnpm test -- change-log-differ
```

Expected: all 6 tests pass.

- [ ] **Step 5: Commit**

```bash
cd ../..
git add apps/pipeline/src/shared/change-log-differ.ts apps/pipeline/src/shared/change-log-differ.test.ts
git commit -m "feat(pipeline): per-field change-log differ for parcels"
```

---

## Task 23: Build Trigger Queues + Retry Policies

**Files:**
- Create: `car-wash-platform/apps/pipeline/src/trigger/queues.ts`
- Create: `car-wash-platform/apps/pipeline/src/trigger/retry-policies.ts`

- [ ] **Step 1: Create `apps/pipeline/src/trigger/queues.ts`**

```typescript
import { queue } from "@trigger.dev/sdk/v3";

export const crimQueue = queue({
  name: "crim",
  concurrencyLimit: 1,
});

export const firecrawlQueue = queue({
  name: "firecrawl",
  concurrencyLimit: 3,
});

export const arcgisQueue = queue({
  name: "arcgis",
  concurrencyLimit: 5,
});

export const overpassQueue = queue({
  name: "osm-overpass",
  concurrencyLimit: 1,
});

export const placesQueue = queue({
  name: "google-places",
  concurrencyLimit: 2,
});

export const censusQueue = queue({
  name: "census",
  concurrencyLimit: 3,
});
```

- [ ] **Step 2: Create `apps/pipeline/src/trigger/retry-policies.ts`**

```typescript
export const standardRetry = {
  maxAttempts: 5,
  minTimeoutInMs: 2000,
  maxTimeoutInMs: 60000,
  factor: 2,
  randomize: true,
} as const;

export const slowRetry = {
  maxAttempts: 3,
  minTimeoutInMs: 30000,
  maxTimeoutInMs: 300000,
  factor: 3,
  randomize: true,
} as const;

export const heavyRetry = {
  maxAttempts: 2,
  minTimeoutInMs: 60000,
  maxTimeoutInMs: 300000,
  factor: 2,
  randomize: true,
} as const;
```

- [ ] **Step 3: Typecheck**

```bash
pnpm --filter @cw/pipeline typecheck
```

Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add apps/pipeline/src/trigger/queues.ts apps/pipeline/src/trigger/retry-policies.ts
git commit -m "feat(pipeline): queues and retry profiles"
```

---

## Task 24: Build `scrape.mipr-municipio` Task

This is the first real callable Trigger task. It:
1. Fetches all viable parcels for one municipio via `MiprAdapter`
2. Reads existing parcels from DB for diffing
3. Upserts new/changed parcels
4. Writes `change_log` rows
5. Reports counts to its caller (which records the `scrape_runs` row)

**Files:**
- Create: `car-wash-platform/apps/pipeline/src/trigger/callable/scrape-mipr-municipio.ts`

> **Note on the MIPR base URL:** The exact ArcGIS service URL is verified during Task 25 smoke test. For now the task reads it from an env var `MIPR_LAYER_URL` so the operator can change it without code edits. Add this var to `.env.example`.

- [ ] **Step 1: Add `MIPR_LAYER_URL` to `.env.example`**

Open `.env.example` and append:

```
# MIPR / JP GeoPortal ArcGIS layer URL (verified during smoke test)
MIPR_LAYER_URL=https://gis.jp.pr.gov/arcgis/rest/services/Calificacion/MapServer/0
```

Then copy the same line to your local `.env`.

- [ ] **Step 2: Create `apps/pipeline/src/trigger/callable/scrape-mipr-municipio.ts`**

```typescript
import { task, logger } from "@trigger.dev/sdk/v3";
import { eq, inArray } from "drizzle-orm";
import { db } from "@cw/db";
import { parcels, changeLog } from "@cw/db/schema";
import { viableZoningCodes } from "@cw/config";
import { ArcGISClient } from "../../adapters/arcgis-client.js";
import { MiprAdapter, type MiprParcelRow } from "../../adapters/mipr-adapter.js";
import { diffParcel } from "../../shared/change-log-differ.js";
import { arcgisQueue } from "../queues.js";
import { standardRetry } from "../retry-policies.js";

interface Payload {
  municipioCode: string;
  scrapeRunId?: string; // bigint serialized
}

interface Result {
  recordsIn: number;
  recordsAdded: number;
  recordsChanged: number;
  recordsFailed: number;
}

export const scrapeMiprMunicipio = task({
  id: "scrape.mipr-municipio",
  queue: arcgisQueue,
  retry: standardRetry,
  run: async (payload: Payload): Promise<Result> => {
    const baseUrl = process.env.MIPR_LAYER_URL;
    if (!baseUrl) {
      throw new Error("MIPR_LAYER_URL is not configured");
    }

    const adapter = new MiprAdapter(new ArcGISClient(baseUrl), viableZoningCodes);
    const fresh = await adapter.fetchMunicipioParcels(payload.municipioCode);
    logger.log(`MIPR returned ${fresh.length} viable parcels`, {
      municipioCode: payload.municipioCode,
    });

    let added = 0;
    let changed = 0;
    let failed = 0;

    const scrapeRunId = payload.scrapeRunId
      ? BigInt(payload.scrapeRunId)
      : null;

    const existingRows = await db
      .select({
        catastro: parcels.catastro,
        zoningCode: parcels.zoningCode,
      })
      .from(parcels)
      .where(
        inArray(
          parcels.catastro,
          fresh.map((p) => p.catastro)
        )
      );

    const existingMap = new Map(existingRows.map((r) => [r.catastro, r]));

    const now = new Date();
    for (const row of fresh) {
      try {
        const wasExisting = existingMap.has(row.catastro);
        await upsertParcel(row, now);

        if (!wasExisting) {
          added++;
          await db.insert(changeLog).values({
            catastro: row.catastro,
            changeType: "new_parcel",
            fieldName: null,
            oldValue: null,
            newValue: { catastro: row.catastro },
            deltaSummary: `New parcel ${row.catastro}`,
            scrapeRunId,
          });
        } else {
          const before = existingMap.get(row.catastro);
          if (before) {
            const diffs = diffParcel(
              { catastro: row.catastro, zoningCode: before.zoningCode },
              { catastro: row.catastro, zoningCode: row.zoningCode },
              scrapeRunId
            );
            if (diffs.length > 0) {
              changed++;
              await db.insert(changeLog).values(diffs);
            }
          }
        }
      } catch (err) {
        failed++;
        logger.error("Parcel upsert failed", {
          catastro: row.catastro,
          err: String(err),
        });
      }
    }

    return {
      recordsIn: fresh.length,
      recordsAdded: added,
      recordsChanged: changed,
      recordsFailed: failed,
    };
  },
});

async function upsertParcel(row: MiprParcelRow, now: Date): Promise<void> {
  await db
    .insert(parcels)
    .values({
      catastro: row.catastro,
      municipioCode: row.municipioCode,
      geom: row.geom,
      centroid: row.centroid,
      areaM2: row.areaM2.toString(),
      lotTier: row.lotTier,
      zoningCode: row.zoningCode,
      zoningSource: row.zoningSource,
      lastMiprSyncAt: now,
    })
    .onConflictDoUpdate({
      target: parcels.catastro,
      set: {
        geom: row.geom,
        centroid: row.centroid,
        areaM2: row.areaM2.toString(),
        lotTier: row.lotTier,
        zoningCode: row.zoningCode,
        zoningSource: row.zoningSource,
        lastMiprSyncAt: now,
      },
    });
}
```

- [ ] **Step 3: Typecheck**

```bash
pnpm --filter @cw/pipeline typecheck
```

Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add apps/pipeline/src/trigger/callable/scrape-mipr-municipio.ts .env.example
git commit -m "feat(pipeline): scrape.mipr-municipio task with upsert + change_log"
```

---

## Task 25: Smoke Test MIPR Against Live Endpoint

This task verifies the MIPR layer URL and property names are correct. If something fails, the operator updates `MIPR_LAYER_URL` or the property-name constants in `mipr-adapter.ts` and re-runs.

- [ ] **Step 1: Start Trigger dev locally**

```bash
cd apps/pipeline
pnpm trigger:dev
```

- [ ] **Step 2: Manually trigger `scrape.mipr-municipio` for Dorado (smallest municipio)**

In Trigger.dev dashboard → Tasks → `scrape.mipr-municipio` → Test → enter payload:

```json
{ "municipioCode": "DORADO" }
```

- [ ] **Step 3: Inspect the result**

Expected behaviors:
- **Success path**: returns `{ recordsIn: N, recordsAdded: M, recordsChanged: K, recordsFailed: 0 }` with N typically 50–500 parcels.
- **Property-name mismatch**: ArcGIS returns features but the adapter filters them all out — recordsIn = 0. Open `mipr-adapter.ts` and update the property name constants (`CATASTRO`, `MUNICIPIO`, `CALIFICACION`, `AREA_M2`) to match what the layer actually returns. Inspect via `https://gis.jp.pr.gov/arcgis/rest/services/Calificacion/MapServer/0?f=pjson` in a browser to see exact field names.
- **Layer URL wrong**: ArcGIS returns 404 or HTML — operator updates `MIPR_LAYER_URL` in `.env`. Use `https://gis.jp.pr.gov/arcgis/rest/services/?f=pjson` to browse available services.

- [ ] **Step 4: If schema mismatch, update adapter and re-test**

Update the constants in `mipr-adapter.ts`. Re-run test from Trigger dashboard. Repeat until success.

- [ ] **Step 5: Verify rows landed in Supabase**

```sql
SELECT municipio_code, lot_tier, COUNT(*)
FROM parcels
GROUP BY municipio_code, lot_tier
ORDER BY municipio_code, lot_tier;
```

Expected: rows for `DORADO` distributed across lot tiers.

- [ ] **Step 6: Stop Trigger dev**

Ctrl-C in the terminal running `pnpm trigger:dev`.

- [ ] **Step 7: Commit any adapter adjustments**

If you had to update property names or URL:

```bash
cd ../..
git add apps/pipeline/src/adapters/mipr-adapter.ts .env.example
git commit -m "fix(pipeline): align MIPR adapter to live layer fields"
```

If nothing changed, skip the commit.

---

## Task 26: Build FireCrawl Client Adapter (TDD)

**Files:**
- Create: `car-wash-platform/apps/pipeline/src/adapters/firecrawl-client.ts`
- Create: `car-wash-platform/apps/pipeline/src/adapters/firecrawl-client.test.ts`

- [ ] **Step 1: Create test at `apps/pipeline/src/adapters/firecrawl-client.test.ts`**

```typescript
import { describe, it, expect, vi } from "vitest";
import { FireCrawlClient } from "./firecrawl-client.js";

describe("FireCrawlClient", () => {
  it("POSTs to the configured FireCrawl /scrape endpoint", async () => {
    const fakeResponse = {
      success: true,
      data: {
        markdown: "# Hello",
        html: "<h1>Hello</h1>",
        metadata: { title: "Hello", sourceURL: "https://example.com" },
      },
    };

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify(fakeResponse), { status: 200 })
      );

    const client = new FireCrawlClient("http://localhost:3002", null);
    const result = await client.scrape("https://example.com", {
      formats: ["markdown", "html"],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.markdown).toBe("# Hello");
    expect(result.html).toBe("<h1>Hello</h1>");
  });

  it("throws when FireCrawl returns success=false", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: false, error: "Site blocked" }),
        { status: 200 }
      )
    );

    const client = new FireCrawlClient("http://localhost:3002", null);
    await expect(client.scrape("https://example.com")).rejects.toThrow(
      /Site blocked/
    );
  });

  it("includes auth header when API key provided", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: true, data: { markdown: "x", metadata: {} } }),
        { status: 200 }
      )
    );

    const client = new FireCrawlClient("http://localhost:3002", "secret");
    await client.scrape("https://example.com");

    const [, init] = fetchMock.mock.calls[0];
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer secret"
    );
  });
});
```

- [ ] **Step 2: Run test to confirm failure**

```bash
cd apps/pipeline
pnpm test -- firecrawl-client
```

Expected: module-not-found.

- [ ] **Step 3: Implement `apps/pipeline/src/adapters/firecrawl-client.ts`**

```typescript
export interface ScrapeOptions {
  formats?: ("markdown" | "html" | "links" | "screenshot")[];
  onlyMainContent?: boolean;
  waitFor?: number;
  timeout?: number;
}

export interface ScrapeResult {
  markdown?: string;
  html?: string;
  links?: string[];
  metadata: Record<string, unknown>;
}

interface FireCrawlScrapeResponse {
  success: boolean;
  data?: {
    markdown?: string;
    html?: string;
    links?: string[];
    metadata: Record<string, unknown>;
  };
  error?: string;
}

export class FireCrawlClient {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string | null
  ) {}

  async scrape(url: string, options: ScrapeOptions = {}): Promise<ScrapeResult> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const res = await fetch(`${this.baseUrl}/v1/scrape`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        url,
        formats: options.formats ?? ["markdown"],
        onlyMainContent: options.onlyMainContent ?? true,
        waitFor: options.waitFor,
        timeout: options.timeout ?? 30000,
      }),
    });

    if (!res.ok) {
      throw new Error(`FireCrawl HTTP ${res.status}`);
    }

    const data = (await res.json()) as FireCrawlScrapeResponse;
    if (!data.success || !data.data) {
      throw new Error(`FireCrawl error: ${data.error ?? "unknown"}`);
    }

    return {
      markdown: data.data.markdown,
      html: data.data.html,
      links: data.data.links,
      metadata: data.data.metadata,
    };
  }
}
```

- [ ] **Step 4: Run test to confirm passing**

```bash
pnpm test -- firecrawl-client
```

Expected: all 3 tests pass.

- [ ] **Step 5: Commit**

```bash
cd ../..
git add apps/pipeline/src/adapters/firecrawl-client.ts apps/pipeline/src/adapters/firecrawl-client.test.ts
git commit -m "feat(pipeline): FireCrawl client adapter"
```

---

## Task 27: Build CRIM Adapter (TDD)

The CRIM adapter takes a catastro number, scrapes the CRIM consultation page via FireCrawl, and extracts owner, assessed value, tax status, and address.

**Files:**
- Create: `car-wash-platform/apps/pipeline/src/adapters/crim-adapter.ts`
- Create: `car-wash-platform/apps/pipeline/src/adapters/crim-adapter.test.ts`

> **Note on the CRIM URL pattern:** CRIM's consultation tool uses a search form. The adapter accepts the base URL via env var `CRIM_CONSULTATION_URL` (default `https://emaps.crimpr.net/crimpr/`) and constructs the search URL with the catastro as a query string. The exact URL pattern is verified during Task 30 smoke test; this task locks in the parsing layer regardless of URL.

- [ ] **Step 1: Create test at `apps/pipeline/src/adapters/crim-adapter.test.ts`**

```typescript
import { describe, it, expect, vi } from "vitest";
import { CrimAdapter } from "./crim-adapter.js";

const FAKE_HTML = `
<html><body>
  <table id="propiedadInfo">
    <tr><td>Catastro:</td><td>0123456789012345</td></tr>
    <tr><td>Dueño:</td><td>SMITH HOLDINGS LLC</td></tr>
    <tr><td>Valor Tasado:</td><td>$450,000.00</td></tr>
    <tr><td>Dirección:</td><td>Carr. 22 KM 5.0, Carolina, PR</td></tr>
    <tr><td>Estado Tributario:</td><td>Al Día</td></tr>
  </table>
</body></html>
`;

describe("CrimAdapter", () => {
  it("extracts owner, value, tax status, and address from CRIM HTML", async () => {
    const fakeClient = {
      scrape: vi.fn().mockResolvedValue({
        html: FAKE_HTML,
        metadata: {},
      }),
    };

    const adapter = new CrimAdapter(fakeClient as never, "https://crim.test/");
    const result = await adapter.fetchParcel("0123456789012345");

    expect(result).toEqual({
      catastro: "0123456789012345",
      ownerName: "SMITH HOLDINGS LLC",
      ownerType: "corporate",
      assessedValue: 450000,
      taxStatus: "current",
      addressStreet: "Carr. 22 KM 5.0, Carolina, PR",
    });
  });

  it("classifies owner type as individual when name looks personal", async () => {
    const html = FAKE_HTML.replace(
      "SMITH HOLDINGS LLC",
      "JUAN GARCIA RIVERA"
    );
    const fakeClient = { scrape: vi.fn().mockResolvedValue({ html, metadata: {} }) };

    const adapter = new CrimAdapter(fakeClient as never, "https://crim.test/");
    const result = await adapter.fetchParcel("0123456789012345");

    expect(result?.ownerType).toBe("individual");
  });

  it("maps 'Moroso' to delinquent tax status", async () => {
    const html = FAKE_HTML.replace("Al Día", "Moroso");
    const fakeClient = { scrape: vi.fn().mockResolvedValue({ html, metadata: {} }) };

    const adapter = new CrimAdapter(fakeClient as never, "https://crim.test/");
    const result = await adapter.fetchParcel("0123456789012345");

    expect(result?.taxStatus).toBe("delinquent");
  });

  it("returns null when CRIM returns no propiedadInfo table", async () => {
    const fakeClient = {
      scrape: vi.fn().mockResolvedValue({ html: "<html></html>", metadata: {} }),
    };

    const adapter = new CrimAdapter(fakeClient as never, "https://crim.test/");
    const result = await adapter.fetchParcel("0123456789012345");

    expect(result).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to confirm failure**

```bash
cd apps/pipeline
pnpm test -- crim-adapter
```

Expected: module-not-found.

- [ ] **Step 3: Add lightweight HTML parsing dependency**

```bash
pnpm --filter @cw/pipeline add node-html-parser@6.1.13
```

- [ ] **Step 4: Implement `apps/pipeline/src/adapters/crim-adapter.ts`**

```typescript
import { parse, type HTMLElement } from "node-html-parser";
import type { FireCrawlClient } from "./firecrawl-client.js";
import type { OwnerType, TaxStatus } from "@cw/types";

export interface CrimParcelData {
  catastro: string;
  ownerName: string | null;
  ownerType: OwnerType;
  assessedValue: number | null;
  taxStatus: TaxStatus;
  addressStreet: string | null;
}

const CORPORATE_KEYWORDS = [
  "LLC",
  "INC",
  "CORP",
  "S.A.",
  "S.E.",
  "HOLDINGS",
  "GROUP",
  "TRUST",
  "PARTNERS",
  "ENTERPRISES",
];

const GOVERNMENT_KEYWORDS = [
  "ESTADO LIBRE ASOCIADO",
  "MUNICIPIO DE",
  "GOBIERNO",
  "AUTORIDAD",
  "FIDEICOMISO",
];

function classifyOwnerType(name: string | null): OwnerType {
  if (!name) return "unknown";
  const upper = name.toUpperCase();
  if (GOVERNMENT_KEYWORDS.some((k) => upper.includes(k))) return "government";
  if (CORPORATE_KEYWORDS.some((k) => upper.includes(k))) return "corporate";
  if (upper.includes("FIDEICOMISO") || upper.includes("TRUST")) return "trust";
  return "individual";
}

function parseAssessedValue(raw: string | null): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9.]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseTaxStatus(raw: string | null): TaxStatus {
  if (!raw) return "unknown";
  const upper = raw.toUpperCase();
  if (upper.includes("AL DÍA") || upper.includes("AL DIA")) return "current";
  if (upper.includes("MOROSO") || upper.includes("DELINCUENTE"))
    return "delinquent";
  if (upper.includes("EXENTO")) return "exempt";
  return "unknown";
}

function readRow(table: HTMLElement, label: string): string | null {
  const rows = table.querySelectorAll("tr");
  for (const row of rows) {
    const cells = row.querySelectorAll("td");
    if (cells.length < 2) continue;
    const head = cells[0].text.trim().toLowerCase();
    if (head.startsWith(label.toLowerCase())) {
      return cells[1].text.trim();
    }
  }
  return null;
}

export class CrimAdapter {
  constructor(
    private readonly firecrawl: FireCrawlClient,
    private readonly baseUrl: string
  ) {}

  async fetchParcel(catastro: string): Promise<CrimParcelData | null> {
    const url = `${this.baseUrl}?catastro=${encodeURIComponent(catastro)}`;
    const result = await this.firecrawl.scrape(url, {
      formats: ["html"],
      waitFor: 2000,
    });

    if (!result.html) return null;
    const root = parse(result.html);
    const table = root.querySelector("#propiedadInfo");
    if (!table) return null;

    const ownerName = readRow(table, "Dueño");
    const assessedRaw = readRow(table, "Valor Tasado");
    const taxRaw = readRow(table, "Estado Tributario");
    const address = readRow(table, "Dirección");

    return {
      catastro,
      ownerName,
      ownerType: classifyOwnerType(ownerName),
      assessedValue: parseAssessedValue(assessedRaw),
      taxStatus: parseTaxStatus(taxRaw),
      addressStreet: address,
    };
  }
}
```

- [ ] **Step 5: Run test to confirm passing**

```bash
pnpm test -- crim-adapter
```

Expected: all 4 tests pass.

- [ ] **Step 6: Commit**

```bash
cd ../..
git add apps/pipeline/src/adapters/crim-adapter.ts apps/pipeline/src/adapters/crim-adapter.test.ts pnpm-lock.yaml
git commit -m "feat(pipeline): CRIM HTML parser adapter via FireCrawl"
```

---

## Task 28: Build `scrape.crim-parcel` Task

**Files:**
- Create: `car-wash-platform/apps/pipeline/src/trigger/callable/scrape-crim-parcel.ts`

- [ ] **Step 1: Add `CRIM_CONSULTATION_URL` to `.env.example` and `.env`**

Append to `.env.example`:

```
# CRIM consultation portal (verified during smoke test)
CRIM_CONSULTATION_URL=https://emaps.crimpr.net/crimpr/
```

- [ ] **Step 2: Create `apps/pipeline/src/trigger/callable/scrape-crim-parcel.ts`**

```typescript
import { task, logger } from "@trigger.dev/sdk/v3";
import { eq } from "drizzle-orm";
import { db } from "@cw/db";
import { parcels, changeLog } from "@cw/db/schema";
import { FireCrawlClient } from "../../adapters/firecrawl-client.js";
import { CrimAdapter } from "../../adapters/crim-adapter.js";
import { diffParcel } from "../../shared/change-log-differ.js";
import { crimQueue } from "../queues.js";
import { slowRetry } from "../retry-policies.js";

interface Payload {
  catastro: string;
  scrapeRunId?: string;
}

interface Result {
  catastro: string;
  changed: boolean;
}

export const scrapeCrimParcel = task({
  id: "scrape.crim-parcel",
  queue: crimQueue,
  retry: slowRetry,
  run: async (payload: Payload): Promise<Result> => {
    const firecrawlBase = process.env.FIRECRAWL_BASE_URL;
    const firecrawlKey = process.env.FIRECRAWL_API_KEY ?? null;
    const crimBase = process.env.CRIM_CONSULTATION_URL;

    if (!firecrawlBase || !crimBase) {
      throw new Error("FIRECRAWL_BASE_URL and CRIM_CONSULTATION_URL required");
    }

    const adapter = new CrimAdapter(
      new FireCrawlClient(firecrawlBase, firecrawlKey),
      crimBase
    );

    const fresh = await adapter.fetchParcel(payload.catastro);
    if (!fresh) {
      logger.warn("CRIM returned no data", { catastro: payload.catastro });
      return { catastro: payload.catastro, changed: false };
    }

    const existing = await db
      .select({
        catastro: parcels.catastro,
        ownerName: parcels.ownerName,
        assessedValue: parcels.assessedValue,
        taxStatus: parcels.taxStatus,
        zoningCode: parcels.zoningCode,
      })
      .from(parcels)
      .where(eq(parcels.catastro, payload.catastro))
      .then((rows) => rows[0]);

    if (!existing) {
      // CRIM scrape requested for a catastro we don't track from MIPR — skip.
      logger.warn("Catastro not in parcels table", {
        catastro: payload.catastro,
      });
      return { catastro: payload.catastro, changed: false };
    }

    const scrapeRunId = payload.scrapeRunId
      ? BigInt(payload.scrapeRunId)
      : null;

    const diffs = diffParcel(
      {
        catastro: payload.catastro,
        ownerName: existing.ownerName ?? null,
        assessedValue: existing.assessedValue ?? null,
        taxStatus: existing.taxStatus ?? null,
        zoningCode: existing.zoningCode,
      },
      {
        catastro: payload.catastro,
        ownerName: fresh.ownerName,
        assessedValue:
          fresh.assessedValue !== null
            ? fresh.assessedValue.toString()
            : null,
        taxStatus: fresh.taxStatus === "unknown" ? null : fresh.taxStatus,
        zoningCode: existing.zoningCode,
      },
      scrapeRunId
    );

    await db
      .update(parcels)
      .set({
        ownerName: fresh.ownerName,
        ownerType: fresh.ownerType,
        assessedValue:
          fresh.assessedValue !== null ? fresh.assessedValue.toString() : null,
        taxStatus: fresh.taxStatus === "unknown" ? null : fresh.taxStatus,
        addressStreet: fresh.addressStreet,
        lastCrimSyncAt: new Date(),
      })
      .where(eq(parcels.catastro, payload.catastro));

    if (diffs.length > 0) {
      await db.insert(changeLog).values(diffs);
    }

    return { catastro: payload.catastro, changed: diffs.length > 0 };
  },
});
```

- [ ] **Step 3: Typecheck**

```bash
pnpm --filter @cw/pipeline typecheck
```

Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add apps/pipeline/src/trigger/callable/scrape-crim-parcel.ts .env.example
git commit -m "feat(pipeline): scrape.crim-parcel task with diff-aware update"
```

---

## Task 29: Build `scrape.crim-municipio` Orchestrator Task

This fans out to `scrape.crim-parcel` for every parcel currently in the database for a given municipio, throttled by the `crim` queue.

**Files:**
- Create: `car-wash-platform/apps/pipeline/src/trigger/callable/scrape-crim-municipio.ts`

- [ ] **Step 1: Create `apps/pipeline/src/trigger/callable/scrape-crim-municipio.ts`**

```typescript
import { task, logger } from "@trigger.dev/sdk/v3";
import { eq, and, lt, or, isNull } from "drizzle-orm";
import { db } from "@cw/db";
import { parcels } from "@cw/db/schema";
import { scrapeCrimParcel } from "./scrape-crim-parcel.js";

interface Payload {
  municipioCode: string;
  mode: "full" | "delta";
  scrapeRunId?: string;
}

interface Result {
  recordsIn: number;
  recordsChanged: number;
  recordsFailed: number;
}

// Delta = only re-scrape parcels CRIM-synced more than 7 days ago (or never).
const DELTA_THRESHOLD_DAYS = 7;

export const scrapeCrimMunicipio = task({
  id: "scrape.crim-municipio",
  run: async (payload: Payload): Promise<Result> => {
    const cutoff = new Date(
      Date.now() - DELTA_THRESHOLD_DAYS * 24 * 60 * 60 * 1000
    );

    const conditions =
      payload.mode === "full"
        ? [eq(parcels.municipioCode, payload.municipioCode)]
        : [
            eq(parcels.municipioCode, payload.municipioCode),
            or(
              isNull(parcels.lastCrimSyncAt),
              lt(parcels.lastCrimSyncAt, cutoff)
            ),
          ];

    const targets = await db
      .select({ catastro: parcels.catastro })
      .from(parcels)
      .where(and(...conditions));

    logger.log(`CRIM municipio fanout`, {
      municipioCode: payload.municipioCode,
      mode: payload.mode,
      target_count: targets.length,
    });

    if (targets.length === 0) {
      return { recordsIn: 0, recordsChanged: 0, recordsFailed: 0 };
    }

    const results = await scrapeCrimParcel.batchTriggerAndWait(
      targets.map((t) => ({
        payload: {
          catastro: t.catastro,
          scrapeRunId: payload.scrapeRunId,
        },
        options: {
          idempotencyKey: `crim-${t.catastro}-${new Date().toISOString().slice(0, 10)}`,
        },
      }))
    );

    let changed = 0;
    let failed = 0;
    for (const r of results.runs) {
      if (r.ok && r.output.changed) changed++;
      if (!r.ok) failed++;
    }

    return {
      recordsIn: targets.length,
      recordsChanged: changed,
      recordsFailed: failed,
    };
  },
});
```

- [ ] **Step 2: Typecheck**

```bash
pnpm --filter @cw/pipeline typecheck
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add apps/pipeline/src/trigger/callable/scrape-crim-municipio.ts
git commit -m "feat(pipeline): scrape.crim-municipio orchestrator with mode=full|delta"
```

---

## Task 30: Smoke Test CRIM Against Live Endpoint

- [ ] **Step 1: Confirm FireCrawl Docker is running**

```bash
docker ps | grep firecrawl
```

Expected: at least one container with FireCrawl in the name, status "Up".

- [ ] **Step 2: Start trigger dev**

```bash
cd apps/pipeline
pnpm trigger:dev
```

- [ ] **Step 3: Pick one Dorado catastro from the database**

In Supabase SQL Editor:

```sql
SELECT catastro FROM parcels WHERE municipio_code = 'DORADO' LIMIT 1;
```

Copy the catastro value.

- [ ] **Step 4: Trigger `scrape.crim-parcel` with that catastro**

In Trigger dashboard → `scrape.crim-parcel` → Test → payload:

```json
{ "catastro": "PASTE_HERE" }
```

- [ ] **Step 5: Inspect result**

Expected one of:
- **Success**: returns `{ catastro, changed: true/false }`. Inspect logs to confirm CRIM data was parsed.
- **CRIM URL pattern wrong**: returns `{ changed: false }` and logs `"CRIM returned no data"`. Open CRIM consultation portal in a browser, find the actual URL pattern (may use POST with form data, or path segments instead of query string). Update `CRIM_CONSULTATION_URL` in `.env` and the URL construction in `crim-adapter.ts`.
- **CRIM HTML structure changed**: parser returns null for fields. Inspect the actual HTML via Trigger logs (the FireCrawl scrape output is logged) and update the row selectors in `crim-adapter.ts`.
- **hCaptcha block**: FireCrawl returns a page that says "verify you are human." Document as known issue; the slow retry profile gives back-off room. Production may require FireCrawl session persistence — track in follow-up.

- [ ] **Step 6: Verify in Supabase**

```sql
SELECT catastro, owner_name, assessed_value, tax_status, last_crim_sync_at
FROM parcels
WHERE catastro = 'PASTE_HERE';
```

Expected: `owner_name` and `assessed_value` populated, `last_crim_sync_at` recent.

- [ ] **Step 7: Stop trigger dev and commit any adjustments**

If you changed `crim-adapter.ts`:

```bash
cd ../..
git add apps/pipeline/src/adapters/crim-adapter.ts .env.example
git commit -m "fix(pipeline): align CRIM adapter to live HTML"
```

---

## Task 31: Build `cron.weekly-spine` Scheduled Task

The weekly spine fans out MIPR for all 10 municipios, then triggers CRIM delta refresh for P2 municipios (P1 is handled by daily-p1). All wrapped in a single `scrape_runs` row.

**Files:**
- Create: `car-wash-platform/apps/pipeline/src/trigger/scheduled/weekly-spine.ts`

- [ ] **Step 1: Create `apps/pipeline/src/trigger/scheduled/weekly-spine.ts`**

```typescript
import { schedules, logger } from "@trigger.dev/sdk/v3";
import { db } from "@cw/db";
import { municipios, p2Municipios } from "@cw/config";
import { scrapeMiprMunicipio } from "../callable/scrape-mipr-municipio.js";
import { scrapeCrimMunicipio } from "../callable/scrape-crim-municipio.js";
import { ScrapeRunLogger } from "../../shared/scrape-run-logger.js";

export const weeklySpine = schedules.task({
  id: "cron.weekly-spine",
  cron: {
    pattern: "0 4 * * 0",
    timezone: "America/Puerto_Rico",
  },
  run: async (payload, { ctx }) => {
    const runLogger = new ScrapeRunLogger(db);
    const handle = await runLogger.start({
      pipelineName: "cron.weekly-spine",
      triggerRunId: ctx.run.id,
    });

    try {
      logger.log("Starting MIPR fan-out for all 10 municipios");
      const miprResults = await scrapeMiprMunicipio.batchTriggerAndWait(
        municipios.map((m) => ({
          payload: {
            municipioCode: m.code,
            scrapeRunId: handle.id.toString(),
          },
          options: {
            idempotencyKey: `mipr-${m.code}-${todayIso()}`,
          },
        }))
      );

      const miprAdded = sumOutput(miprResults, "recordsAdded");
      const miprChanged = sumOutput(miprResults, "recordsChanged");
      const miprFailed = sumOutput(miprResults, "recordsFailed");
      const miprFailedRuns = miprResults.runs.filter((r) => !r.ok).length;

      logger.log("MIPR fan-out complete", {
        added: miprAdded,
        changed: miprChanged,
        failed: miprFailed,
        failed_runs: miprFailedRuns,
      });

      logger.log("Starting CRIM delta fan-out for P2 municipios");
      const crimResults = await scrapeCrimMunicipio.batchTriggerAndWait(
        p2Municipios.map((m) => ({
          payload: {
            municipioCode: m.code,
            mode: "delta" as const,
            scrapeRunId: handle.id.toString(),
          },
          options: {
            idempotencyKey: `crim-municipio-${m.code}-${todayIso()}`,
          },
        }))
      );

      const crimChanged = sumOutput(crimResults, "recordsChanged");
      const crimFailed = sumOutput(crimResults, "recordsFailed");
      const crimFailedRuns = crimResults.runs.filter((r) => !r.ok).length;

      const totalFailedRuns = miprFailedRuns + crimFailedRuns;
      const totalRuns = miprResults.runs.length + crimResults.runs.length;

      if (totalFailedRuns === totalRuns) {
        await handle.finishFailed("All MIPR and CRIM runs failed");
        return { status: "failed" as const };
      }

      if (totalFailedRuns > 0) {
        await handle.finishPartial({
          recordsAdded: miprAdded,
          recordsChanged: miprChanged + crimChanged,
          recordsFailed: miprFailed + crimFailed,
          errorSummary: `${totalFailedRuns} of ${totalRuns} sub-runs failed`,
        });
        return { status: "partial" as const };
      }

      await handle.finishSuccess({
        recordsAdded: miprAdded,
        recordsChanged: miprChanged + crimChanged,
        recordsFailed: miprFailed + crimFailed,
      });
      return { status: "success" as const };
    } catch (err) {
      await handle.finishFailed(String(err));
      throw err;
    }
  },
});

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function sumOutput<K extends string>(
  results: { runs: Array<{ ok: boolean; output?: Record<K, number> }> },
  key: K
): number {
  let total = 0;
  for (const r of results.runs) {
    if (r.ok && r.output) total += r.output[key] ?? 0;
  }
  return total;
}
```

- [ ] **Step 2: Typecheck**

```bash
pnpm --filter @cw/pipeline typecheck
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add apps/pipeline/src/trigger/scheduled/weekly-spine.ts
git commit -m "feat(pipeline): cron.weekly-spine schedule with phased fan-out"
```

---

## Task 32: Build `cron.daily-p1` Scheduled Task

Daily CRIM refresh for the 3 P1 municipios.

**Files:**
- Create: `car-wash-platform/apps/pipeline/src/trigger/scheduled/daily-p1.ts`

- [ ] **Step 1: Create `apps/pipeline/src/trigger/scheduled/daily-p1.ts`**

```typescript
import { schedules, logger } from "@trigger.dev/sdk/v3";
import { db } from "@cw/db";
import { p1Municipios } from "@cw/config";
import { scrapeCrimMunicipio } from "../callable/scrape-crim-municipio.js";
import { ScrapeRunLogger } from "../../shared/scrape-run-logger.js";

export const dailyP1 = schedules.task({
  id: "cron.daily-p1",
  cron: {
    pattern: "0 4 * * *",
    timezone: "America/Puerto_Rico",
  },
  run: async (payload, { ctx }) => {
    const runLogger = new ScrapeRunLogger(db);
    const handle = await runLogger.start({
      pipelineName: "cron.daily-p1",
      triggerRunId: ctx.run.id,
    });

    try {
      logger.log("Starting daily P1 CRIM refresh", {
        p1: p1Municipios.map((m) => m.code),
      });

      const results = await scrapeCrimMunicipio.batchTriggerAndWait(
        p1Municipios.map((m) => ({
          payload: {
            municipioCode: m.code,
            mode: "delta" as const,
            scrapeRunId: handle.id.toString(),
          },
          options: {
            idempotencyKey: `crim-p1-${m.code}-${new Date()
              .toISOString()
              .slice(0, 10)}`,
          },
        }))
      );

      let changed = 0;
      let failed = 0;
      let failedRuns = 0;
      for (const r of results.runs) {
        if (r.ok && r.output) {
          changed += r.output.recordsChanged ?? 0;
          failed += r.output.recordsFailed ?? 0;
        } else {
          failedRuns++;
        }
      }

      if (failedRuns === results.runs.length) {
        await handle.finishFailed("All P1 CRIM runs failed");
        return { status: "failed" as const };
      }
      if (failedRuns > 0) {
        await handle.finishPartial({
          recordsChanged: changed,
          recordsFailed: failed,
          errorSummary: `${failedRuns} of ${results.runs.length} P1 runs failed`,
        });
        return { status: "partial" as const };
      }
      await handle.finishSuccess({
        recordsChanged: changed,
        recordsFailed: failed,
      });
      return { status: "success" as const };
    } catch (err) {
      await handle.finishFailed(String(err));
      throw err;
    }
  },
});
```

- [ ] **Step 2: Typecheck**

```bash
pnpm --filter @cw/pipeline typecheck
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add apps/pipeline/src/trigger/scheduled/daily-p1.ts
git commit -m "feat(pipeline): cron.daily-p1 schedule for P1 CRIM refresh"
```

---

## Task 33: Deploy Pipeline to Trigger.dev

- [ ] **Step 1: Verify Trigger.dev environment variables are set in production**

Trigger.dev dashboard → Environment Variables → Production. Add (mirror your local `.env`):
- `DATABASE_URL`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `MIPR_LAYER_URL`
- `CRIM_CONSULTATION_URL`
- `FIRECRAWL_BASE_URL` (must be reachable from Trigger workers — if your FireCrawl runs only on localhost, expose via Tailscale or Cloudflare Tunnel and update the URL accordingly)
- `FIRECRAWL_API_KEY`

> **FireCrawl-from-cloud note:** Trigger.dev workers run in the cloud and cannot reach `localhost:3002`. The operator must expose the local FireCrawl via Tailscale Serve or `cloudflared tunnel`. Document the chosen approach in `README.md` after deployment.

- [ ] **Step 2: Deploy**

```bash
cd apps/pipeline
pnpm trigger:deploy
```

Expected: deploy completes, tasks listed under Production.

- [ ] **Step 3: Verify schedules are registered**

Trigger.dev dashboard → Schedules → confirm `cron.daily-p1` and `cron.weekly-spine` appear with their next-fire times.

- [ ] **Step 4: Manually fire `cron.weekly-spine` once to validate end-to-end**

Trigger dashboard → Schedules → `cron.weekly-spine` → Run now.

Expected: a `scrape_runs` row appears with status `running`, transitioning to `success` or `partial`.

- [ ] **Step 5: Verify a Supabase summary query**

```sql
SELECT pipeline_name, status, records_added, records_changed, records_failed, started_at, finished_at
FROM scrape_runs
ORDER BY started_at DESC LIMIT 5;
```

Expected: latest run with non-zero `records_added` (assuming first run) or `records_changed` (subsequent runs).

- [ ] **Step 6: Verify parcels exist for all 10 municipios**

```sql
SELECT municipio_code, COUNT(*) FROM parcels GROUP BY municipio_code ORDER BY municipio_code;
```

Expected: 10 rows, each with parcel counts >0.

- [ ] **Step 7: Commit any deployment-related notes**

If the operator added the FireCrawl-tunnel section to `README.md`:

```bash
cd ../..
git add README.md
git commit -m "docs: FireCrawl-from-cloud tunneling note"
```

---

## Task 34: Write Operator Runbook

**Files:**
- Create: `car-wash-platform/docs/runbook.md`

- [ ] **Step 1: Create `docs/runbook.md`**

```markdown
# Runbook — Phase 1 Pipeline

## How to run a one-off MIPR scrape for one municipio

1. Open Trigger.dev dashboard → Tasks → `scrape.mipr-municipio` → Test.
2. Payload: `{ "municipioCode": "DORADO" }`.
3. Inspect output for `recordsIn / recordsAdded / recordsChanged / recordsFailed`.

## How to run a CRIM full refresh for one municipio

1. Trigger.dev dashboard → `scrape.crim-municipio` → Test.
2. Payload: `{ "municipioCode": "CAROLINA", "mode": "full" }`.
3. Watch `crim` queue concurrency in dashboard — expect ~1 req every 1.5s.

## How to inspect the latest scrape runs

```sql
SELECT pipeline_name, status, records_added, records_changed, records_failed,
       started_at, finished_at,
       (extract(epoch from finished_at - started_at) / 60)::int AS minutes,
       error_summary
FROM scrape_runs
ORDER BY started_at DESC
LIMIT 20;
```

## How to find recent parcel changes

```sql
SELECT detected_at, change_type, catastro, delta_summary
FROM change_log
WHERE detected_at >= NOW() - INTERVAL '7 days'
ORDER BY detected_at DESC;
```

## How to disable a schedule

Trigger.dev dashboard → Schedules → toggle.

## How to roll back the last migration

1. Identify the most recent migration file: `ls packages/db/drizzle/` (latest by name).
2. Inspect what it did (`drizzle/<file>.sql`).
3. Manually craft reverse SQL and run in Supabase SQL Editor.
4. Delete the migration file and re-run `pnpm --filter @cw/db generate`.

## Known issues

- FireCrawl from Trigger.dev cloud workers requires Tailscale Serve or `cloudflared tunnel` exposing the local Docker.
- CRIM occasionally returns hCaptcha pages. Slow-retry profile absorbs this; if persistent, investigate FireCrawl session persistence.
- MIPR layer URL or property names may change. Adjust via `MIPR_LAYER_URL` env var and the constants in `apps/pipeline/src/adapters/mipr-adapter.ts`.
```

- [ ] **Step 2: Commit**

```bash
mkdir -p docs
git add docs/runbook.md
git commit -m "docs: operator runbook"
```

---

## Task 35: Final Smoke Test

- [ ] **Step 1: Trigger.dev — verify both schedules are listed and not paused**

Dashboard → Schedules → confirm `cron.daily-p1` and `cron.weekly-spine`.

- [ ] **Step 2: Run `cron.weekly-spine` once more from the dashboard**

Verify the run completes with `success` or `partial` status. Inspect:
- `scrape_runs` last row → status, recordsAdded, recordsChanged
- `parcels` row counts per municipio
- `change_log` recent entries

- [ ] **Step 3: Document final state in README**

Append to `README.md`:

```markdown
## Pipeline status (Phase 1A+1B complete)

- 17 tables created in Supabase with PostGIS enabled
- 10 municipios seeded (3 P1, 7 P2)
- `cron.weekly-spine` running — populates `parcels` for all 10 municipios
- `cron.daily-p1` running — refreshes P1 CRIM data daily
- `scrape_runs` table tracks every pipeline execution
- `change_log` table tracks every detected parcel change

Next phases (separate plans):
- Phase 1C: scoring + supporting sources (Census, DTOP, OSM, Google Places)
- Phase 1D: market intelligence (listings, auctions, POT)
- Phase 1E: hardening + observability
- Phase 2: dashboard at dashboard.executivecarwashpr.com
```

- [ ] **Step 4: Commit final state**

```bash
git add README.md
git commit -m "docs: phase 1A+1B complete"
```

---

## Self-Review Notes

This section captures the result of the post-write self-review:

**Spec coverage:**
- Section 5 sources 1 (MIPR) and 2 (CRIM): covered by Tasks 19–32
- Section 7 architecture: covered by Tasks 1–6, 17
- Section 8 data model — 17 tables: covered by Tasks 6–16
- Section 10 orchestration — 2 of 7 schedules: covered by Tasks 31–32 (remaining 5 schedules in subsequent Phase 1C/1D plans)
- Section 14 risks R1 (CRIM anti-bot), R2 (DTOP unknown URL): R1 covered by slow retry + queue; R2 deferred to Phase 1C plan
- Sections 9 (scoring), 5 tiers 2–5 (scoring inputs, listings, auctions, POT), 11 (dashboard): out of scope for this plan, addressed in subsequent plans

**Placeholders:** None found. Open questions about MIPR layer URL exact path and CRIM URL structure are scoped to Tasks 25 and 30 smoke tests with explicit fallback steps.

**Type consistency:**
- `MiprParcelRow` (Task 20) → consumed by `scrape.mipr-municipio` (Task 24) ✅
- `CrimParcelData` (Task 27) → consumed by `scrape.crim-parcel` (Task 28) ✅
- `ScrapeRunHandle` (Task 21) → consumed by schedules (Tasks 31–32) ✅
- `DiffableParcel` / `ChangeLogRow` (Task 22) → consumed by Tasks 24 + 28 ✅
- Schema imports (`@cw/db/schema`) match table variable names (camelCase) across all consumers ✅
