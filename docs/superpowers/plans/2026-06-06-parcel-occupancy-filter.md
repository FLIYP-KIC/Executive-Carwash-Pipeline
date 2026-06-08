# Parcel Occupancy Filter — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Detect whether each parcel is already developed (OSM building footprints + Google Places), store it with confidence + evidence + manual override, and surface it in the dashboard as a badge + "hide developed" filter.

**Architecture:** Pipeline precomputes occupancy weekly (folded into the existing `cron.weekly-poi`, no new schedule) across all 10 municipios → stores in a new `parcel_occupancy` table (auto fields + never-clobbered override fields) → `parcels_geojson` RPC exposes effective status → dashboard renders badge/filter/detail-card + override.

**Tech Stack:** Trigger.dev v3 callable tasks, Drizzle ORM + Supabase Postgres/PostGIS, Overpass (OSM), Google Places v1, Next.js dashboard, Vitest + Playwright, pnpm workspace (`@cw/db`, `@cw/config`, `@cw/types`, `@cw/web`).

**Spec:** `docs/superpowers/specs/2026-06-06-parcel-occupancy-filter-design.md`

---

## File Structure

- `packages/db/src/schema/osm-buildings.ts` (new) — `osm_buildings` table
- `packages/db/src/schema/parcel-occupancy.ts` (new) — `parcel_occupancy` table
- `packages/db/src/schema/index.ts` (modify) — export the two new tables
- `packages/db/drizzle/0006_parcel_occupancy.sql` (new) — tables + indexes + coverage function + RPC update (applied via Supabase MCP)
- `packages/config/src/occupancy.ts` (new) — tunable thresholds
- `packages/config/src/index.ts` (modify) — re-export thresholds
- `apps/pipeline/src/scoring/classify-occupancy.ts` (new) + `.test.ts` — pure classifier (TDD core)
- `apps/pipeline/src/adapters/osm-adapter.ts` (modify) + test — building fetch
- `apps/pipeline/src/adapters/places-adapter.ts` (modify) + test — any-business check
- `apps/pipeline/src/trigger/callable/scrape-osm-buildings-municipio.ts` (new) — fetch → upsert buildings
- `apps/pipeline/src/trigger/callable/analyze-parcel-occupancy.ts` (new) — coverage + places + classify → upsert
- `apps/pipeline/src/trigger/scheduled/weekly-poi.ts` (modify) — add buildings + occupancy fan-out
- `apps/web/lib/legend-data.ts` (modify) + test — occupancy legend entries
- `apps/web/lib/parcel-filters.ts` (modify) + test — `hideDeveloped` filter
- `apps/web/components/parcels/filter-panel.tsx` (modify) — "Hide developed" toggle
- `apps/web/components/parcels/map-legend.tsx` (modify) — occupancy block
- `apps/web/components/parcels/parcels-table.tsx` (modify) — occupancy column
- `apps/web/app/(dashboard)/parcels/[catastro]/occupancy-card.tsx` (new) — detail card + override form
- `apps/web/app/(dashboard)/parcels/[catastro]/occupancy-actions.ts` (new) — override server action
- `apps/web/e2e/parcels-occupancy.spec.ts` (new) — E2E

**Commands (from `car-wash-platform/`):**
- Pipeline unit: `pnpm --filter @cw/pipeline test`
- Web unit: `pnpm --filter @cw/web test`
- Web typecheck/build: `pnpm --filter @cw/web typecheck` / `build`
- Web E2E: `pnpm --filter @cw/web test:e2e`
- Migrations: apply the `.sql` via Supabase MCP `apply_migration`, then regenerate types via Supabase MCP `generate_typescript_types` into `apps/web/lib/database.types.ts`.

---

### Task 1: Database schema — `osm_buildings` + `parcel_occupancy`

**Files:**
- Create: `packages/db/src/schema/osm-buildings.ts`, `packages/db/src/schema/parcel-occupancy.ts`
- Modify: `packages/db/src/schema/index.ts`
- Create: `packages/db/drizzle/0006_parcel_occupancy.sql`

- [ ] **Step 1: Define `osm_buildings` schema**

Create `packages/db/src/schema/osm-buildings.ts`:

```ts
import { pgTable, bigserial, text, jsonb, timestamp, unique, index } from "drizzle-orm/pg-core";
import { geometryMultiPolygon } from "../postgis-types";

export const osmBuildings = pgTable(
  "osm_buildings",
  {
    id: bigserial("id", { mode: "bigint" }).primaryKey(),
    municipioCode: text("municipio_code").notNull(),
    osmId: text("osm_id").notNull(),
    geom: geometryMultiPolygon("geom").notNull(),
    tags: jsonb("tags").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    osmUnique: unique("osm_buildings_municipio_osm_unique").on(t.municipioCode, t.osmId),
    geomGix: index("osm_buildings_geom_gix").using("gist", t.geom),
    municipioIdx: index("osm_buildings_municipio_idx").on(t.municipioCode),
  })
);
```

- [ ] **Step 2: Define `parcel_occupancy` schema**

Create `packages/db/src/schema/parcel-occupancy.ts`:

```ts
import { pgTable, text, integer, numeric, boolean, jsonb, timestamp } from "drizzle-orm/pg-core";
import { parcels } from "./parcels";

export const parcelOccupancy = pgTable("parcel_occupancy", {
  catastro: text("catastro")
    .primaryKey()
    .references(() => parcels.catastro),
  buildingCoveragePct: numeric("building_coverage_pct", { precision: 5, scale: 2 }),
  buildingCount: integer("building_count"),
  largestBuildingM2: numeric("largest_building_m2", { precision: 12, scale: 2 }),
  hasNearbyBusiness: boolean("has_nearby_business"),
  osmBuildingDataAvailable: boolean("osm_building_data_available").notNull().default(false),
  occupancyStatus: text("occupancy_status"),
  confidence: numeric("confidence", { precision: 3, scale: 2 }),
  evidence: jsonb("evidence"),
  computedAt: timestamp("computed_at", { withTimezone: true }),
  overrideStatus: text("override_status"),
  overrideNote: text("override_note"),
  overrideBy: text("override_by"),
  overrideAt: timestamp("override_at", { withTimezone: true }),
});
```

- [ ] **Step 3: Export from the schema barrel**

In `packages/db/src/schema/index.ts`, add (alphabetically near the other exports):

```ts
export * from "./osm-buildings";
export * from "./parcel-occupancy";
```

- [ ] **Step 4: Write the migration SQL**

Create `packages/db/drizzle/0006_parcel_occupancy.sql`:

```sql
-- Parcel occupancy filter — tables, indexes, coverage function. Apply via Supabase MCP.

CREATE TABLE IF NOT EXISTS "osm_buildings" (
  "id" bigserial PRIMARY KEY,
  "municipio_code" text NOT NULL,
  "osm_id" text NOT NULL,
  "geom" geometry(MultiPolygon, 4326) NOT NULL,
  "tags" jsonb NOT NULL,
  "fetched_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "osm_buildings_municipio_osm_unique" UNIQUE ("municipio_code", "osm_id")
);
CREATE INDEX IF NOT EXISTS "osm_buildings_geom_gix" ON "osm_buildings" USING gist ("geom");
CREATE INDEX IF NOT EXISTS "osm_buildings_municipio_idx" ON "osm_buildings" ("municipio_code");

CREATE TABLE IF NOT EXISTS "parcel_occupancy" (
  "catastro" text PRIMARY KEY REFERENCES "parcels"("catastro"),
  "building_coverage_pct" numeric(5,2),
  "building_count" integer,
  "largest_building_m2" numeric(12,2),
  "has_nearby_business" boolean,
  "osm_building_data_available" boolean NOT NULL DEFAULT false,
  "occupancy_status" text,
  "confidence" numeric(3,2),
  "evidence" jsonb,
  "computed_at" timestamptz,
  "override_status" text,
  "override_note" text,
  "override_by" text,
  "override_at" timestamptz
);

-- Permissive RLS to match the rest of the dashboard (passcode-gated app).
ALTER TABLE "parcel_occupancy" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "parcel_occupancy_read" ON "parcel_occupancy";
CREATE POLICY "parcel_occupancy_read" ON "parcel_occupancy" FOR SELECT USING (true);
DROP POLICY IF EXISTS "parcel_occupancy_write" ON "parcel_occupancy";
CREATE POLICY "parcel_occupancy_write" ON "parcel_occupancy" FOR ALL USING (true) WITH CHECK (true);

-- Building coverage per parcel for a municipio. Geography casts → real m².
CREATE OR REPLACE FUNCTION public.parcel_building_stats(p_municipio text)
RETURNS TABLE (
  catastro text,
  coverage_pct numeric,
  building_count int,
  largest_building_m2 numeric
) LANGUAGE sql STABLE AS $$
  SELECT
    p.catastro,
    LEAST(100, ROUND(
      100.0 * COALESCE(SUM(ST_Area(ST_Intersection(p.geom, b.geom)::geography)), 0)
      / NULLIF(ST_Area(p.geom::geography), 0), 2))::numeric AS coverage_pct,
    COUNT(b.id)::int AS building_count,
    COALESCE(ROUND(MAX(ST_Area(ST_Intersection(p.geom, b.geom)::geography))::numeric, 2), 0) AS largest_building_m2
  FROM public.parcels p
  LEFT JOIN public.osm_buildings b
    ON b.municipio_code = p.municipio_code AND ST_Intersects(p.geom, b.geom)
  WHERE p.municipio_code = p_municipio AND p.is_active
  GROUP BY p.catastro, p.geom;
$$;
GRANT EXECUTE ON FUNCTION public.parcel_building_stats(text) TO anon, authenticated, service_role;
```

- [ ] **Step 5: Apply the migration + regenerate types**

Apply `0006_parcel_occupancy.sql` via the Supabase MCP `apply_migration` tool (name: `parcel_occupancy`). Then regenerate `apps/web/lib/database.types.ts` via the Supabase MCP `generate_typescript_types` tool.

- [ ] **Step 6: Verify schema compiles**

Run: `pnpm --filter @cw/db build`
Expected: PASS (no TS errors; new tables exported).

- [ ] **Step 7: Commit**

```bash
git add packages/db/src/schema/osm-buildings.ts packages/db/src/schema/parcel-occupancy.ts packages/db/src/schema/index.ts packages/db/drizzle/0006_parcel_occupancy.sql apps/web/lib/database.types.ts
git commit -m "feat(db): osm_buildings + parcel_occupancy tables and coverage function"
```

---

### Task 2: Occupancy thresholds in `@cw/config`

**Files:**
- Create: `packages/config/src/occupancy.ts`
- Modify: `packages/config/src/index.ts`

- [ ] **Step 1: Add thresholds config**

Create `packages/config/src/occupancy.ts`:

```ts
/** Tunable thresholds for parcel-occupancy classification. */
export interface OccupancyThresholds {
  /** ≥ this lot-coverage % ⇒ developed */
  developedCoveragePct: number;
  /** ≥ this single-building m² ⇒ developed */
  developedBuildingM2: number;
  /** ≥ this coverage % (below developed) ⇒ likely_developed */
  likelyCoveragePct: number;
}

export const occupancyThresholds: OccupancyThresholds = {
  developedCoveragePct: 15,
  developedBuildingM2: 150,
  likelyCoveragePct: 3,
};
```

- [ ] **Step 2: Re-export**

In `packages/config/src/index.ts`, add near the other `export *` lines:

```ts
export * from "./occupancy";
```

- [ ] **Step 3: Verify**

Run: `pnpm --filter @cw/config build`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add packages/config/src/occupancy.ts packages/config/src/index.ts
git commit -m "feat(config): occupancy classification thresholds"
```

---

### Task 3: `classifyOccupancy` pure function (TDD core)

**Files:**
- Create: `apps/pipeline/src/scoring/classify-occupancy.ts`
- Test: `apps/pipeline/src/scoring/classify-occupancy.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/pipeline/src/scoring/classify-occupancy.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { classifyOccupancy } from "./classify-occupancy";

const base = {
  buildingCoveragePct: 0,
  buildingCount: 0,
  largestBuildingM2: 0,
  hasNearbyBusiness: false,
  osmBuildingDataAvailable: true,
};

describe("classifyOccupancy", () => {
  it("marks unknown when no OSM data and no business", () => {
    const r = classifyOccupancy({ ...base, osmBuildingDataAvailable: false });
    expect(r.status).toBe("unknown");
    expect(r.confidence).toBeCloseTo(0.2, 5);
  });

  it("marks developed on high coverage", () => {
    const r = classifyOccupancy({ ...base, buildingCoveragePct: 20, buildingCount: 1, largestBuildingM2: 400 });
    expect(r.status).toBe("developed");
    expect(r.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it("marks developed on a large building even if coverage is low", () => {
    const r = classifyOccupancy({ ...base, buildingCoveragePct: 5, buildingCount: 1, largestBuildingM2: 200 });
    expect(r.status).toBe("developed");
  });

  it("marks developed on active business alone", () => {
    const r = classifyOccupancy({ ...base, hasNearbyBusiness: true });
    expect(r.status).toBe("developed");
  });

  it("raises confidence to 0.95 with two or more signals", () => {
    const r = classifyOccupancy({ ...base, buildingCoveragePct: 20, largestBuildingM2: 300, hasNearbyBusiness: true });
    expect(r.confidence).toBeCloseTo(0.95, 5);
  });

  it("marks likely_developed for a small structure", () => {
    const r = classifyOccupancy({ ...base, buildingCoveragePct: 5, buildingCount: 1, largestBuildingM2: 60 });
    expect(r.status).toBe("likely_developed");
    expect(r.confidence).toBeCloseTo(0.6, 5);
  });

  it("marks vacant when clear and OSM data present", () => {
    const r = classifyOccupancy(base);
    expect(r.status).toBe("vacant");
    expect(r.confidence).toBeCloseTo(0.8, 5);
  });

  it("includes evidence of the signals that fired", () => {
    const r = classifyOccupancy({ ...base, buildingCoveragePct: 20, largestBuildingM2: 300 });
    expect(r.evidence.coverage).toBe(true);
    expect(r.evidence.largeBuilding).toBe(true);
    expect(r.evidence.business).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @cw/pipeline test classify-occupancy`
Expected: FAIL — cannot resolve `./classify-occupancy`.

- [ ] **Step 3: Implement**

Create `apps/pipeline/src/scoring/classify-occupancy.ts`:

```ts
import { occupancyThresholds } from "@cw/config";

export type OccupancyStatus = "vacant" | "likely_developed" | "developed" | "unknown";

export interface OccupancyInput {
  buildingCoveragePct: number;
  buildingCount: number;
  largestBuildingM2: number;
  hasNearbyBusiness: boolean;
  osmBuildingDataAvailable: boolean;
}

export interface OccupancyResult {
  status: OccupancyStatus;
  confidence: number;
  evidence: { coverage: boolean; largeBuilding: boolean; business: boolean; osmGap: boolean };
}

export function classifyOccupancy(input: OccupancyInput): OccupancyResult {
  const t = occupancyThresholds;
  const coverage = input.buildingCoveragePct >= t.developedCoveragePct;
  const largeBuilding = input.largestBuildingM2 >= t.developedBuildingM2;
  const business = input.hasNearbyBusiness === true;
  const evidence = { coverage, largeBuilding, business, osmGap: !input.osmBuildingDataAvailable };

  if (!input.osmBuildingDataAvailable && !business) {
    return { status: "unknown", confidence: 0.2, evidence };
  }

  const developedSignals = [coverage, largeBuilding, business].filter(Boolean).length;
  if (developedSignals >= 1) {
    return { status: "developed", confidence: developedSignals >= 2 ? 0.95 : 0.9, evidence };
  }

  const hasSmallStructure =
    input.buildingCount > 0 || input.buildingCoveragePct >= t.likelyCoveragePct;
  if (hasSmallStructure) {
    return { status: "likely_developed", confidence: 0.6, evidence };
  }

  return { status: "vacant", confidence: 0.8, evidence };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @cw/pipeline test classify-occupancy`
Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/scoring/classify-occupancy.ts apps/pipeline/src/scoring/classify-occupancy.test.ts
git commit -m "feat(pipeline): classifyOccupancy pure function (TDD)"
```

---

### Task 4: OSM building fetch (extend `osm-adapter`)

**Files:**
- Modify: `apps/pipeline/src/adapters/osm-adapter.ts`
- Test: `apps/pipeline/src/adapters/osm-adapter.test.ts` (add cases)

- [ ] **Step 1: Write the failing test**

Add to `apps/pipeline/src/adapters/osm-adapter.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { OsmAdapter } from "./osm-adapter";

describe("OsmAdapter.fetchBuildings", () => {
  const bbox: [[number, number], [number, number]] = [[-66.3, 18.4], [-66.2, 18.5]];

  it("builds a buildings query with the correct bbox order", () => {
    const a = new OsmAdapter(async () => ({ elements: [] }));
    const q = a.buildBuildingsQuery(bbox);
    // Overpass bbox order is (south,west,north,east)
    expect(q).toContain("(18.4,-66.3,18.5,-66.2)");
    expect(q).toContain('["building"]');
    expect(q).toContain("out geom");
  });

  it("maps closed ways into MultiPolygon rows with osmId + tags", async () => {
    const a = new OsmAdapter(async () => ({
      elements: [
        {
          type: "way",
          id: 42,
          tags: { building: "yes" },
          geometry: [
            { lat: 18.40, lon: -66.30 },
            { lat: 18.40, lon: -66.29 },
            { lat: 18.41, lon: -66.29 },
            { lat: 18.40, lon: -66.30 },
          ],
        },
      ],
    }));
    const rows = await a.fetchBuildings({ bbox });
    expect(rows).toHaveLength(1);
    expect(rows[0].osmId).toBe("way/42");
    expect(rows[0].geom.type).toBe("MultiPolygon");
    expect(rows[0].geom.coordinates[0][0][0]).toEqual([-66.3, 18.4]);
  });

  it("skips ways without enough geometry to form a ring", async () => {
    const a = new OsmAdapter(async () => ({
      elements: [{ type: "way", id: 1, tags: { building: "yes" }, geometry: [{ lat: 1, lon: 1 }] }],
    }));
    expect(await a.fetchBuildings({ bbox })).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @cw/pipeline test osm-adapter`
Expected: FAIL — `buildBuildingsQuery`/`fetchBuildings` not defined.

- [ ] **Step 3: Implement**

In `apps/pipeline/src/adapters/osm-adapter.ts`, add a `MultiPolygonGeoJSON` import and a building row type at the top (after the existing imports/interfaces):

```ts
import type { LineStringGeoJSON, PointGeoJSON, MultiPolygonGeoJSON } from "@cw/db";
```

(Replace the existing `import type { LineStringGeoJSON, PointGeoJSON } from "@cw/db";` line with the one above.)

Add this interface near `OsmCompetitorRow`:

```ts
export interface OsmBuildingRow {
  osmId: string;
  geom: MultiPolygonGeoJSON;
  tags: Record<string, string>;
}
```

Add these two methods inside the `OsmAdapter` class:

```ts
  buildBuildingsQuery(bbox: OsmMunicipioInput["bbox"]): string {
    const [[minLon, minLat], [maxLon, maxLat]] = bbox;
    const b = `(${minLat},${minLon},${maxLat},${maxLon})`;
    return `[out:json][timeout:90];(way["building"]${b};relation["building"]${b};);out geom;`;
  }

  async fetchBuildings(input: OsmMunicipioInput): Promise<OsmBuildingRow[]> {
    const data = await this.fetchOverpass(this.buildBuildingsQuery(input.bbox));
    const rows: OsmBuildingRow[] = [];
    for (const el of data.elements ?? []) {
      if (el.type !== "way" || !Array.isArray(el.geometry) || el.geometry.length < 4) continue;
      const ring = el.geometry.map((p) => [p.lon, p.lat] as [number, number]);
      // Close the ring if Overpass didn't.
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) ring.push(first);
      rows.push({
        osmId: `${el.type}/${el.id}`,
        geom: { type: "MultiPolygon", coordinates: [[ring]] },
        tags: el.tags ?? {},
      });
    }
    return rows;
  }
```

> Note: relations are intentionally skipped in v1 (multipolygon assembly from Overpass members is complex); ways cover the vast majority of PR building footprints. The `osmBuildingDataAvailable` safeguard handles any gaps.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @cw/pipeline test osm-adapter`
Expected: PASS (existing + 3 new).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/osm-adapter.ts apps/pipeline/src/adapters/osm-adapter.test.ts
git commit -m "feat(pipeline): OSM building footprint fetch"
```

---

### Task 5: Places "any nearby business" check (extend `places-adapter`)

**Files:**
- Modify: `apps/pipeline/src/adapters/places-adapter.ts`
- Test: `apps/pipeline/src/adapters/places-adapter.test.ts` (add cases)

- [ ] **Step 1: Write the failing test**

Add to `apps/pipeline/src/adapters/places-adapter.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { PlacesAdapter } from "./places-adapter";

describe("PlacesAdapter.hasBusinessNear", () => {
  it("queries without a type filter and returns true when a place is found", async () => {
    let sentBody: any;
    const a = new PlacesAdapter(async (body) => {
      sentBody = body;
      return { places: [{ id: "x", location: { latitude: 18.4, longitude: -66.3 } }] };
    });
    const found = await a.hasBusinessNear({ center: [-66.3, 18.4], radiusM: 40 });
    expect(found).toBe(true);
    expect(sentBody.includedTypes).toBeUndefined();
    expect(sentBody.locationRestriction.circle.radius).toBe(40);
  });

  it("returns false when no place is found", async () => {
    const a = new PlacesAdapter(async () => ({ places: [] }));
    expect(await a.hasBusinessNear({ center: [-66.3, 18.4], radiusM: 40 })).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @cw/pipeline test places-adapter`
Expected: FAIL — `hasBusinessNear` not defined.

- [ ] **Step 3: Implement**

In `apps/pipeline/src/adapters/places-adapter.ts`, add this method inside the `PlacesAdapter` class (after `searchNearby`):

```ts
  /** True if any operating establishment sits within radiusM of center. No type filter. */
  async hasBusinessNear(input: NearbyInput): Promise<boolean> {
    const [lon, lat] = input.center;
    const data = await this.fetchPlaces({
      maxResultCount: 1,
      locationRestriction: {
        circle: { center: { latitude: lat, longitude: lon }, radius: input.radiusM },
      },
    });
    return (data.places ?? []).length > 0;
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter @cw/pipeline test places-adapter`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/places-adapter.ts apps/pipeline/src/adapters/places-adapter.test.ts
git commit -m "feat(pipeline): Places any-business-near check"
```

---

### Task 6: `scrape.osm-buildings-municipio` callable task

**Files:**
- Create: `apps/pipeline/src/trigger/callable/scrape-osm-buildings-municipio.ts`

- [ ] **Step 1: Implement the task**

Create `apps/pipeline/src/trigger/callable/scrape-osm-buildings-municipio.ts`:

```ts
import { task, logger } from "@trigger.dev/sdk";
import { sql } from "drizzle-orm";
import { MunicipioPayload, parsePayload } from "../../shared/payload-schemas";
import { db } from "@cw/db";
import { osmBuildings } from "@cw/db/schema";
import { getMunicipioByCode } from "@cw/config";
import { OsmAdapter } from "../../adapters/osm-adapter";
import { overpassQueue } from "../queues";
import { standardRetry } from "../retry-policies";

export const scrapeOsmBuildingsMunicipio = task({
  id: "scrape.osm-buildings-municipio",
  queue: overpassQueue,
  retry: standardRetry,
  run: async (rawPayload: unknown) => {
    const payload = parsePayload(MunicipioPayload, rawPayload, "scrape.osm-buildings-municipio");
    const municipio = getMunicipioByCode(payload.municipioCode);
    if (!municipio) throw new Error(`Unknown municipio '${payload.municipioCode}'`);

    const adapter = new OsmAdapter(async (query) => {
      const res = await fetch("https://overpass-api.de/api/interpreter", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
          "User-Agent": "ExecutiveCarWashPR-Pipeline/1.0 (foleyb429@gmail.com)",
        },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) throw new Error(`Overpass failed: ${res.status} ${res.statusText}`);
      return (await res.json()) as { elements: never[] };
    });

    const buildings = await adapter.fetchBuildings({ bbox: municipio.bbox });
    logger.log(`OSM buildings: ${buildings.length}`, { municipioCode: payload.municipioCode });

    // Replace this municipio's buildings (idempotent per run).
    await db.delete(osmBuildings).where(sql`municipio_code = ${payload.municipioCode}`);
    const now = new Date();
    for (const b of buildings) {
      await db
        .insert(osmBuildings)
        .values({
          municipioCode: payload.municipioCode,
          osmId: b.osmId,
          geom: b.geom,
          tags: b.tags,
          fetchedAt: now,
        })
        .onConflictDoNothing({ target: [osmBuildings.municipioCode, osmBuildings.osmId] });
    }
    return { buildings: buildings.length };
  },
});
```

- [ ] **Step 2: Verify it typechecks/builds**

Run: `pnpm --filter @cw/pipeline build`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/pipeline/src/trigger/callable/scrape-osm-buildings-municipio.ts
git commit -m "feat(pipeline): scrape.osm-buildings-municipio task"
```

---

### Task 7: `analyze.parcel-occupancy` callable task

**Files:**
- Create: `apps/pipeline/src/trigger/callable/analyze-parcel-occupancy.ts`

- [ ] **Step 1: Implement the task**

Create `apps/pipeline/src/trigger/callable/analyze-parcel-occupancy.ts`:

```ts
import { task, logger } from "@trigger.dev/sdk";
import { sql } from "drizzle-orm";
import { MunicipioPayload, parsePayload } from "../../shared/payload-schemas";
import { db } from "@cw/db";
import { getMunicipioByCode } from "@cw/config";
import { PlacesAdapter } from "../../adapters/places-adapter";
import { classifyOccupancy } from "../../scoring/classify-occupancy";
import { placesQueue } from "../queues";
import { standardRetry } from "../retry-policies";

const NEARBY_BUSINESS_RADIUS_M = 40;

interface StatsRow {
  catastro: string;
  coverage_pct: number;
  building_count: number;
  largest_building_m2: number;
  lon: number;
  lat: number;
}

export const analyzeParcelOccupancy = task({
  id: "analyze.parcel-occupancy",
  queue: placesQueue,
  retry: standardRetry,
  run: async (rawPayload: unknown) => {
    const payload = parsePayload(MunicipioPayload, rawPayload, "analyze.parcel-occupancy");
    const municipio = getMunicipioByCode(payload.municipioCode);
    if (!municipio) throw new Error(`Unknown municipio '${payload.municipioCode}'`);

    // Building coverage per parcel (+ centroid lon/lat for the Places check).
    const statsRes = await db.execute<StatsRow>(sql`
      SELECT s.catastro, s.coverage_pct, s.building_count, s.largest_building_m2,
             ST_X(p.centroid) AS lon, ST_Y(p.centroid) AS lat
      FROM public.parcel_building_stats(${payload.municipioCode}) s
      JOIN public.parcels p ON p.catastro = s.catastro
    `);
    const rows = statsRes.rows ?? (statsRes as unknown as StatsRow[]);
    if (rows.length === 0) {
      logger.log("No parcels for municipio; nothing to analyze", { municipioCode: payload.municipioCode });
      return { analyzed: 0 };
    }

    // Whether OSM returned ANY buildings for this municipio.
    const cntRes = await db.execute<{ n: number }>(
      sql`SELECT COUNT(*)::int AS n FROM public.osm_buildings WHERE municipio_code = ${payload.municipioCode}`
    );
    const osmBuildingDataAvailable = Number((cntRes.rows ?? cntRes)[0]?.n ?? 0) > 0;

    // Places check is optional; degrade to null if the key is missing.
    const apiKey = process.env.GOOGLE_PLACES_API_KEY;
    const places = apiKey
      ? new PlacesAdapter(async (body) => {
          const res = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Goog-Api-Key": apiKey,
              "X-Goog-FieldMask": "places.id,places.location",
            },
            body: JSON.stringify(body),
          });
          if (!res.ok) throw new Error(`Places failed: ${res.status} ${res.statusText}`);
          return (await res.json()) as { places?: never[] };
        })
      : null;
    if (!places) logger.warn("GOOGLE_PLACES_API_KEY missing — occupancy uses OSM only");

    const now = new Date();
    let analyzed = 0;
    for (const r of rows) {
      let hasNearbyBusiness: boolean | null = null;
      if (places) {
        try {
          hasNearbyBusiness = await places.hasBusinessNear({
            center: [Number(r.lon), Number(r.lat)],
            radiusM: NEARBY_BUSINESS_RADIUS_M,
          });
        } catch (err) {
          logger.warn("Places check failed for parcel; continuing", { catastro: r.catastro });
          hasNearbyBusiness = null;
        }
      }

      const result = classifyOccupancy({
        buildingCoveragePct: Number(r.coverage_pct),
        buildingCount: Number(r.building_count),
        largestBuildingM2: Number(r.largest_building_m2),
        hasNearbyBusiness: hasNearbyBusiness === true,
        osmBuildingDataAvailable,
      });

      await db.execute(sql`
        INSERT INTO public.parcel_occupancy
          (catastro, building_coverage_pct, building_count, largest_building_m2,
           has_nearby_business, osm_building_data_available, occupancy_status, confidence, evidence, computed_at)
        VALUES
          (${r.catastro}, ${Number(r.coverage_pct)}, ${Number(r.building_count)}, ${Number(r.largest_building_m2)},
           ${hasNearbyBusiness}, ${osmBuildingDataAvailable}, ${result.status}, ${result.confidence},
           ${JSON.stringify(result.evidence)}::jsonb, ${now.toISOString()})
        ON CONFLICT (catastro) DO UPDATE SET
          building_coverage_pct = EXCLUDED.building_coverage_pct,
          building_count = EXCLUDED.building_count,
          largest_building_m2 = EXCLUDED.largest_building_m2,
          has_nearby_business = EXCLUDED.has_nearby_business,
          osm_building_data_available = EXCLUDED.osm_building_data_available,
          occupancy_status = EXCLUDED.occupancy_status,
          confidence = EXCLUDED.confidence,
          evidence = EXCLUDED.evidence,
          computed_at = EXCLUDED.computed_at
      `);
      analyzed++;
    }

    logger.log(`Occupancy analyzed ${analyzed} parcels`, { municipioCode: payload.municipioCode });
    return { analyzed };
  },
});
```

> The `INSERT ... ON CONFLICT` updates only the auto columns — the `override_*` columns are never named, so manual overrides survive recompute (spec requirement).

- [ ] **Step 2: Verify build**

Run: `pnpm --filter @cw/pipeline build`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add apps/pipeline/src/trigger/callable/analyze-parcel-occupancy.ts
git commit -m "feat(pipeline): analyze.parcel-occupancy task"
```

---

### Task 8: Wire into `cron.weekly-poi` (no new schedule)

**Files:**
- Modify: `apps/pipeline/src/trigger/scheduled/weekly-poi.ts`

- [ ] **Step 1: Add the two fan-outs**

In `apps/pipeline/src/trigger/scheduled/weekly-poi.ts`, add imports:

```ts
import { scrapeOsmBuildingsMunicipio } from "../callable/scrape-osm-buildings-municipio.js";
import { analyzeParcelOccupancy } from "../callable/analyze-parcel-occupancy.js";
```

Then, immediately before `return { status: "ok" as const };`, add:

```ts
    logger.log("Weekly POI: OSM buildings fan-out");
    await scrapeOsmBuildingsMunicipio.batchTriggerAndWait(
      municipios.map((m) => ({
        payload: { municipioCode: m.code },
        options: { idempotencyKey: `osm-buildings-${m.code}-${day}` },
      }))
    );

    logger.log("Weekly POI: parcel occupancy fan-out");
    await analyzeParcelOccupancy.batchTriggerAndWait(
      municipios.map((m) => ({
        payload: { municipioCode: m.code },
        options: { idempotencyKey: `occupancy-${m.code}-${day}` },
      }))
    );
```

- [ ] **Step 2: Verify build + confirm schedule count unchanged**

Run: `pnpm --filter @cw/pipeline build && grep -rc "schedules.task" apps/pipeline/src/trigger/scheduled/`
Expected: build PASS; total `schedules.task` count is still 8 (we added callables, not schedules).

- [ ] **Step 3: Commit**

```bash
git add apps/pipeline/src/trigger/scheduled/weekly-poi.ts
git commit -m "feat(pipeline): run buildings + occupancy inside weekly-poi"
```

---

### Task 9: Expose occupancy in `parcels_geojson` RPC + filter

**Files:**
- Create: `packages/db/drizzle/0007_parcels_geojson_occupancy.sql`
- Modify: `apps/web/lib/database.types.ts` (regenerated)

- [ ] **Step 1: Write the RPC migration**

Create `packages/db/drizzle/0007_parcels_geojson_occupancy.sql` (re-creates `parcels_geojson` with an added `p_hide_developed` param and occupancy properties; mirror the existing definition in `0003_phase2b_map_rpcs.sql` exactly, adding only the marked lines):

```sql
-- Adds effective occupancy + a hide-developed filter to parcels_geojson. Apply via Supabase MCP.
CREATE OR REPLACE FUNCTION public.parcels_geojson(
  p_municipios text[] DEFAULT '{}',
  p_lot_tiers text[] DEFAULT '{}',
  p_zoning text[] DEFAULT '{}',
  p_min_composite int DEFAULT 0,
  p_max_composite int DEFAULT 100,
  p_has_listing boolean DEFAULT false,
  p_tax_delinquent boolean DEFAULT false,
  p_hide_developed boolean DEFAULT false   -- NEW
)
RETURNS json LANGUAGE sql SECURITY INVOKER STABLE AS $$
  WITH latest AS (
    SELECT DISTINCT ON (catastro)
      catastro, composite_score, lot_score, traffic_score, demographics_score,
      competition_score, availability_score, has_active_listing, scored_at
    FROM public.scores
    ORDER BY catastro, scored_at DESC
  )
  SELECT json_build_object(
    'type', 'FeatureCollection',
    'features', COALESCE(json_agg(json_build_object(
      'type', 'Feature',
      'geometry', ST_AsGeoJSON(p.geom)::json,
      'properties', json_build_object(
        'catastro', p.catastro,
        'municipio_code', p.municipio_code,
        'lot_tier', p.lot_tier,
        'area_acres', p.area_acres,
        'zoning_code', p.zoning_code,
        'assessed_per_m2', p.assessed_per_m2,
        'tax_status', p.tax_status,
        'composite_score', l.composite_score,
        'lot_score', l.lot_score,
        'traffic_score', l.traffic_score,
        'demographics_score', l.demographics_score,
        'competition_score', l.competition_score,
        'availability_score', l.availability_score,
        'has_active_listing', COALESCE(l.has_active_listing, false),
        'occupancy_status', COALESCE(o.override_status, o.occupancy_status),  -- NEW
        'occupancy_confidence', o.confidence                                  -- NEW
      )
    )), '[]'::json)
  )
  FROM public.parcels p
  LEFT JOIN latest l ON l.catastro = p.catastro
  LEFT JOIN public.parcel_occupancy o ON o.catastro = p.catastro            -- NEW
  WHERE p.is_active
    AND (cardinality(p_municipios) = 0 OR p.municipio_code = ANY(p_municipios))
    AND (cardinality(p_lot_tiers) = 0 OR p.lot_tier = ANY(p_lot_tiers))
    AND (cardinality(p_zoning) = 0 OR p.zoning_code = ANY(p_zoning))
    AND (NOT p_tax_delinquent OR p.tax_status = 'delinquent')
    AND (NOT p_has_listing OR COALESCE(l.has_active_listing, false))
    AND COALESCE(l.composite_score, 0) BETWEEN p_min_composite AND p_max_composite
    AND (NOT p_hide_developed OR COALESCE(o.override_status, o.occupancy_status) IS DISTINCT FROM 'developed');  -- NEW
$$;
GRANT EXECUTE ON FUNCTION public.parcels_geojson(text[], text[], text[], int, int, boolean, boolean, boolean) TO anon, authenticated;
```

- [ ] **Step 2: Apply + regenerate types**

Apply `0007_parcels_geojson_occupancy.sql` via Supabase MCP `apply_migration` (name `parcels_geojson_occupancy`), then regenerate `apps/web/lib/database.types.ts` via Supabase MCP `generate_typescript_types`.

- [ ] **Step 3: Commit**

```bash
git add packages/db/drizzle/0007_parcels_geojson_occupancy.sql apps/web/lib/database.types.ts
git commit -m "feat(db): parcels_geojson exposes effective occupancy + hide-developed filter"
```

---

### Task 10: Web filter + legend data

**Files:**
- Modify: `apps/web/lib/parcel-filters.ts`, `apps/web/lib/parcel-filters.test.ts`
- Modify: `apps/web/lib/legend-data.ts`, `apps/web/lib/legend-data.test.ts`

- [ ] **Step 1: Write failing filter test**

Add to `apps/web/lib/parcel-filters.test.ts` (inside the `describe`, before its closing `});`):

```ts
  it("parses and serializes hideDeveloped", () => {
    expect(parseFilters(new URLSearchParams("hideDeveloped=1")).hideDeveloped).toBe(true);
    expect(parseFilters(new URLSearchParams("")).hideDeveloped).toBe(false);
    const sp = toSearchParams({ ...EMPTY_FILTERS, hideDeveloped: true });
    expect(sp.get("hideDeveloped")).toBe("1");
  });

  it("counts hideDeveloped as an active filter", () => {
    expect(activeFilterCount({ ...EMPTY_FILTERS, hideDeveloped: true })).toBe(1);
  });
```

Ensure the import at the top includes `activeFilterCount` and `EMPTY_FILTERS` (added in the map-legend PR).

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/web test parcel-filters`
Expected: FAIL — `hideDeveloped` missing.

- [ ] **Step 3: Implement in `parcel-filters.ts`**

Add `hideDeveloped: boolean;` to the `ParcelFilters` interface; add `hideDeveloped: false` to `DEFAULTS`; in `parseFilters` add `hideDeveloped: sp.get("hideDeveloped") === "1",`; in `toSearchParams` add `if (f.hideDeveloped) sp.set("hideDeveloped", "1");`; in `activeFilterCount` add `if (f.hideDeveloped) n++;`.

- [ ] **Step 4: Write failing legend-data test**

Add to `apps/web/lib/legend-data.test.ts`:

```ts
import { OCCUPANCY_LEGEND } from "@/lib/legend-data";

it("labels every occupancy status", () => {
  const keys = OCCUPANCY_LEGEND.map((o) => o.status).sort();
  expect(keys).toEqual(["developed", "likely_developed", "unknown", "vacant"]);
  for (const o of OCCUPANCY_LEGEND) expect(o.label.length).toBeGreaterThan(0);
});
```

- [ ] **Step 5: Implement in `legend-data.ts`**

Append:

```ts
export interface OccupancyLegendItem {
  status: "vacant" | "likely_developed" | "developed" | "unknown";
  label: string;
  color: string;
}

export const OCCUPANCY_LEGEND: OccupancyLegendItem[] = [
  { status: "vacant", label: "Vacant / developable", color: "#22c55e" },
  { status: "likely_developed", label: "Likely developed", color: "#f59e0b" },
  { status: "developed", label: "Developed (has buildings)", color: "#ef4444" },
  { status: "unknown", label: "Unknown (no building data)", color: "#9ca3af" },
];
```

- [ ] **Step 6: Run both test files to verify pass**

Run: `pnpm --filter @cw/web test parcel-filters && pnpm --filter @cw/web test legend-data`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add apps/web/lib/parcel-filters.ts apps/web/lib/parcel-filters.test.ts apps/web/lib/legend-data.ts apps/web/lib/legend-data.test.ts
git commit -m "feat(web): hideDeveloped filter + occupancy legend data"
```

---

### Task 11: Surface occupancy on map, filter panel, and table

**Files:**
- Modify: `apps/web/components/parcels/filter-panel.tsx`
- Modify: `apps/web/components/parcels/map-legend.tsx`
- Modify: `apps/web/components/parcels/parcels-table.tsx`
- Modify: `apps/web/app/(dashboard)/parcels/page.tsx`

- [ ] **Step 1: Pass `p_hide_developed` to the RPC**

In `apps/web/app/(dashboard)/parcels/page.tsx`, in the `supabase.rpc("parcels_geojson", {...})` call, add:

```ts
      p_hide_developed: f.hideDeveloped,
```

And in the `ParcelProps` interface (same file) add:

```ts
  occupancy_status: string | null;
  occupancy_confidence: number | null;
```

And in the `rows` mapping add:

```ts
      occupancy_status: p.occupancy_status ?? null,
```

- [ ] **Step 2: Add "Hide developed" toggle to FilterPanel**

In `apps/web/components/parcels/filter-panel.tsx`, inside the `Status` fieldset (after the Tax delinquent label), add:

```tsx
          <Label className="font-normal">
            <input
              type="checkbox"
              checked={draft.hideDeveloped}
              onChange={(e) => setDraft((d) => ({ ...d, hideDeveloped: e.target.checked }))}
            />
            Hide developed parcels
          </Label>
```

- [ ] **Step 3: Add occupancy block to MapLegend**

In `apps/web/components/parcels/map-legend.tsx`, import `OCCUPANCY_LEGEND` from `@/lib/legend-data` and add a block after the parcel-score block:

```tsx
          <div>
            <p className="mb-1 font-medium text-muted-foreground">Occupancy</p>
            <ul className="space-y-1">
              {OCCUPANCY_LEGEND.map((o) => (
                <li key={o.status} className="flex items-center gap-2">
                  <span className="inline-block h-3 w-3 shrink-0 rounded-sm border" style={{ borderColor: o.color }} />
                  <span>{o.label}</span>
                </li>
              ))}
            </ul>
          </div>
```

- [ ] **Step 4: Add Occupancy column to the table**

In `apps/web/components/parcels/parcels-table.tsx`: add `occupancy_status: string | null;` to the `ParcelRow` interface, and add a column to the `columns` array:

```tsx
  {
    accessorKey: "occupancy_status",
    header: "Occupancy",
    cell: (c) => {
      const v = c.getValue<string | null>();
      if (!v) return "—";
      const variant = v === "developed" ? "destructive" : v === "vacant" ? "default" : "secondary";
      return <Badge variant={variant}>{v.replace("_", " ")}</Badge>;
    },
  },
```

(If `destructive` is not a `Badge` variant, use `secondary`.)

- [ ] **Step 5: Typecheck + build**

Run: `pnpm --filter @cw/web typecheck && pnpm --filter @cw/web build`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add "apps/web/app/(dashboard)/parcels/page.tsx" apps/web/components/parcels/filter-panel.tsx apps/web/components/parcels/map-legend.tsx apps/web/components/parcels/parcels-table.tsx
git commit -m "feat(web): occupancy badge, legend block, and hide-developed filter"
```

---

### Task 12: Parcel detail occupancy card + manual override

**Files:**
- Create: `apps/web/app/(dashboard)/parcels/[catastro]/occupancy-actions.ts`
- Create: `apps/web/app/(dashboard)/parcels/[catastro]/occupancy-card.tsx`
- Modify: `apps/web/app/(dashboard)/parcels/[catastro]/page.tsx`

- [ ] **Step 1: Server action for override**

Create `apps/web/app/(dashboard)/parcels/[catastro]/occupancy-actions.ts`:

```ts
"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase";

const VALID = ["vacant", "likely_developed", "developed", "unknown"] as const;

export async function setOccupancyOverride(formData: FormData): Promise<void> {
  const catastro = String(formData.get("catastro") ?? "");
  const status = String(formData.get("status") ?? "");
  const note = String(formData.get("note") ?? "").slice(0, 500);
  const by = String(formData.get("by") ?? "").slice(0, 120);
  if (!catastro) throw new Error("catastro required");
  if (!VALID.includes(status as (typeof VALID)[number])) throw new Error("invalid status");

  const supabase = createClient();
  const { error } = await supabase.from("parcel_occupancy").upsert(
    {
      catastro,
      override_status: status,
      override_note: note || null,
      override_by: by || null,
      override_at: new Date().toISOString(),
    },
    { onConflict: "catastro" }
  );
  if (error) throw new Error(error.message);
  revalidatePath(`/parcels/${catastro}`);
  revalidatePath("/parcels");
}
```

- [ ] **Step 2: Occupancy card client component**

Create `apps/web/app/(dashboard)/parcels/[catastro]/occupancy-card.tsx`:

```tsx
"use client";

import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { setOccupancyOverride } from "./occupancy-actions";

interface OccupancyCardProps {
  catastro: string;
  effectiveStatus: string | null;
  confidence: number | null;
  coveragePct: number | null;
  buildingCount: number | null;
  hasNearbyBusiness: boolean | null;
  isOverride: boolean;
}

const STATUSES = ["vacant", "likely_developed", "developed", "unknown"] as const;

export function OccupancyCard(props: OccupancyCardProps) {
  const { catastro, effectiveStatus, confidence, coveragePct, buildingCount, hasNearbyBusiness, isOverride } = props;
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-medium">Occupancy</h2>
        {effectiveStatus ? (
          <Badge variant={effectiveStatus === "developed" ? "destructive" : "secondary"}>
            {effectiveStatus.replace("_", " ")}
            {isOverride ? " (manual)" : ""}
          </Badge>
        ) : (
          <span className="text-sm text-muted-foreground">not analyzed</span>
        )}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Confidence</dt>
        <dd className="text-right">{confidence != null ? `${Math.round(Number(confidence) * 100)}%` : "—"}</dd>
        <dt className="text-muted-foreground">Building coverage</dt>
        <dd className="text-right">{coveragePct != null ? `${coveragePct}%` : "—"}</dd>
        <dt className="text-muted-foreground">Buildings</dt>
        <dd className="text-right">{buildingCount ?? "—"}</dd>
        <dt className="text-muted-foreground">Nearby business</dt>
        <dd className="text-right">{hasNearbyBusiness == null ? "—" : hasNearbyBusiness ? "yes" : "no"}</dd>
      </dl>

      <form action={setOccupancyOverride} className="mt-4 space-y-2 border-t pt-4">
        <input type="hidden" name="catastro" value={catastro} />
        <Label className="text-xs text-muted-foreground">Manual override</Label>
        <div className="flex flex-wrap items-center gap-2">
          <select name="status" defaultValue={effectiveStatus ?? "vacant"} className="rounded-md border px-2 py-1 text-sm">
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s.replace("_", " ")}</option>
            ))}
          </select>
          <input name="by" placeholder="Your name" className="w-28 rounded-md border px-2 py-1 text-sm" />
          <input name="note" placeholder="Note (optional)" className="flex-1 rounded-md border px-2 py-1 text-sm" />
          <Button size="sm" type="submit">Save</Button>
        </div>
      </form>
    </Card>
  );
}
```

- [ ] **Step 3: Render the card on the detail page**

In `apps/web/app/(dashboard)/parcels/[catastro]/page.tsx`: fetch the occupancy row and render the card. Add near the other data fetches:

```ts
  const { data: occ } = await supabase
    .from("parcel_occupancy")
    .select(
      "occupancy_status, override_status, confidence, building_coverage_pct, building_count, has_nearby_business"
    )
    .eq("catastro", catastro)
    .maybeSingle();
```

And render within the page layout (next to the score breakdown):

```tsx
        <OccupancyCard
          catastro={catastro}
          effectiveStatus={occ?.override_status ?? occ?.occupancy_status ?? null}
          confidence={occ?.confidence ?? null}
          coveragePct={occ?.building_coverage_pct ?? null}
          buildingCount={occ?.building_count ?? null}
          hasNearbyBusiness={occ?.has_nearby_business ?? null}
          isOverride={Boolean(occ?.override_status)}
        />
```

Add the import: `import { OccupancyCard } from "./occupancy-card";`

- [ ] **Step 4: Typecheck + build**

Run: `pnpm --filter @cw/web typecheck && pnpm --filter @cw/web build`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add "apps/web/app/(dashboard)/parcels/[catastro]/"
git commit -m "feat(web): parcel occupancy detail card + manual override"
```

---

### Task 13: E2E + full verification

**Files:**
- Create: `apps/web/e2e/parcels-occupancy.spec.ts`

- [ ] **Step 1: Write the E2E spec**

Create `apps/web/e2e/parcels-occupancy.spec.ts`:

```ts
import { test, expect, type Page } from "@playwright/test";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("ExecutiveDashboard");
  await page.getByRole("button", { name: /enter/i }).click();
  await expect(page).toHaveURL("/");
}

test("occupancy legend block and hide-developed filter exist", async ({ page }) => {
  await login(page);
  await page.goto("/parcels");
  await expect(page.getByText("Occupancy")).toBeVisible();
  const sidebar = page.getByRole("complementary", { name: "Parcel filters" });
  await sidebar.getByText("Hide developed parcels").click();
  await sidebar.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/hideDeveloped=1/);
});

test("parcel detail shows an occupancy card", async ({ page }) => {
  await login(page);
  await page.goto("/parcels");
  await page.locator("tbody tr").first().click();
  await expect(page).toHaveURL(/\/parcels\/.+/);
  await expect(page.getByRole("heading", { name: "Occupancy" })).toBeVisible();
});
```

- [ ] **Step 2: Run the new E2E (clear stale dev server first)**

Run: `lsof -ti:3010 | xargs kill -9 2>/dev/null; pnpm --filter @cw/web test:e2e parcels-occupancy`
Expected: PASS (2 tests).

- [ ] **Step 3: Full regression**

Run: `pnpm --filter @cw/pipeline test && pnpm --filter @cw/web test && pnpm --filter @cw/web build`
Expected: all PASS.

- [ ] **Step 4: Commit**

```bash
git add apps/web/e2e/parcels-occupancy.spec.ts
git commit -m "test(web): e2e for occupancy legend, filter, and detail card"
```

---

## Manual verification

- [ ] Trigger `analyze.parcel-occupancy` for DORADO (Trigger.dev dashboard or local dev) and confirm `parcel_occupancy` rows appear with sensible statuses.
- [ ] On `/parcels`, toggle "Hide developed" → developed parcels disappear from map + table.
- [ ] Open a developed parcel → occupancy card shows evidence; set a manual override → badge flips to "(manual)" and persists after a re-run.
- [ ] Confirm `GOOGLE_PLACES_API_KEY` is set in Trigger.dev **Production** before the first scheduled run (else `has_nearby_business` stays null — still functions on OSM only).

## Out of scope (later sub-projects)
- CRIM structure/land value as an additional occupancy signal (sub-project B).
- Drawing OSM building footprints on the map (data is stored and available).
- Relation-based building multipolygons (ways only in v1).
