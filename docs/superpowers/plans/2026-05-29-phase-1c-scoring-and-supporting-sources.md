# Phase 1C — Scoring & Supporting Sources Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Populate Census demographics, traffic, and competitor data, then compute all five dimensional scores + composite for every viable parcel, recomputed daily.

**Architecture:** New source adapters (`CensusAdapter`, `DtopAdapter`, `OsmAdapter`, `PlacesAdapter`) reuse the shipped `ArcGISClient`/`fetch` patterns and constructor-injection style. A new `apps/pipeline/src/scoring/` package holds pure, fully-unit-tested scoring functions. A `score.compute-batch` task gathers per-parcel inputs via PostGIS and writes append-only versioned rows to the existing `scores` table; `score.rollups` aggregates into `municipio_rollups`. Three new schedules drive it.

**Tech Stack:** TypeScript (Node 20 LTS), pnpm 9, Trigger.dev v4, Drizzle ORM + PostGIS, Vitest, Census/Google/OSM/DTOP REST APIs.

**Spec references:**
- Base: [`2026-05-19-parcel-pipeline-and-dashboard-design.md`](../specs/2026-05-19-parcel-pipeline-and-dashboard-design.md) (§9 scoring, §5 sources, §10 orchestration)
- Addendum: [`2026-05-29-phase-1cde-scoring-market-hardening.md`](../specs/2026-05-29-phase-1cde-scoring-market-hardening.md) (§2, decisions D17–D24)

**Predecessor:** Phase 1A+1B complete — see base STATUS.md. All 17 tables already exist (incl. `scores`, `census_blockgroups`, `competitors`, `traffic_segments`, `municipio_rollups`).

**Working directory:** `/Users/foleyfamily/Documents/Projects/Claude OS/Car Wash/car-wash-platform/` (the git repo).

---

## File Structure

This plan creates / modifies:

```
car-wash-platform/
├── packages/
│   ├── config/src/
│   │   └── census-variables.ts        NEW — ACS variable map + curve breakpoints reference
│   └── db/
│       ├── src/schema/traffic-segments.ts   MODIFY — aadt nullable, add road_class
│       └── drizzle/                          NEW migration (0001_*)
└── apps/pipeline/src/
    ├── adapters/
    │   ├── census-adapter.ts          NEW + .test.ts
    │   ├── dtop-adapter.ts            NEW + .test.ts
    │   ├── osm-adapter.ts             NEW + .test.ts
    │   ├── places-adapter.ts         NEW + .test.ts
    │   └── competitor-classifier.ts  NEW + .test.ts
    ├── scoring/
    │   ├── curves.ts                 NEW + .test.ts
    │   ├── lot-score.ts              NEW + .test.ts
    │   ├── traffic-score.ts         NEW + .test.ts
    │   ├── demographics-score.ts    NEW + .test.ts
    │   ├── competition-score.ts     NEW + .test.ts
    │   ├── availability-score.ts    NEW + .test.ts
    │   ├── composite-score.ts       NEW + .test.ts
    │   ├── score-inputs.ts          NEW + .test.ts   (row→ScoreInput mapping)
    │   └── index.ts                  NEW
    └── trigger/
        ├── callable/
        │   ├── scrape-census-dataset.ts   NEW
        │   ├── scrape-dtop-aadt.ts        NEW
        │   ├── scrape-osm-municipio.ts    NEW
        │   ├── scrape-places-municipio.ts NEW
        │   ├── score-compute-batch.ts     NEW
        │   └── score-rollups.ts           NEW
        └── scheduled/
            ├── daily-scoring.ts    NEW
            ├── monthly-data.ts     NEW
            └── weekly-poi.ts       NEW
```

**Conventions** (unchanged from 1A/1B): kebab-case files, camelCase Drizzle vars, dot-namespaced Trigger IDs, adapters are classes taking dependencies via constructor, every adapter/scoring module has a `.test.ts` sibling, child tasks always set an idempotency key.

---

## Pre-Implementation Checklist

- [ ] On a fresh branch: `git checkout -b phase-1c-scoring`
- [ ] `pnpm install` clean, `pnpm -r typecheck` green, `pnpm -r test` green (23 tests)
- [ ] `CENSUS_API_KEY` and `GOOGLE_PLACES_API_KEY` present in `.env` (base STATUS §7)
- [ ] FireCrawl Docker not required for 1C (no FireCrawl sources here)
- [ ] Confirm DB reachable: `pnpm --filter @cw/db studio` opens

---

## Task 36: Migrate `traffic_segments` for dual DTOP/OSM use

Per addendum D20: `traffic_segments` must hold both DTOP AADT segments and OSM road geometry. Make `aadt` nullable and add `road_class`.

**Files:**
- Modify: `packages/db/src/schema/traffic-segments.ts`
- Generate: `packages/db/drizzle/0001_*.sql`

- [ ] **Step 1: Edit the schema**

In `packages/db/src/schema/traffic-segments.ts`, change `aadt` to nullable and add `roadClass`:

```typescript
    geom: geometryLineString("geom").notNull(),
    aadt: integer("aadt"),                       // nullable: NULL for OSM rows
    roadClass: text("road_class"),               // set for OSM rows; NULL for DTOP
    aadtYear: smallint("aadt_year"),             // nullable: NULL for OSM rows
    source: text("source").notNull(),            // 'DTOP' | 'OSM'
```

(Remove `.notNull()` from `aadt` and `aadtYear`; add the `roadClass` line and the `text` import if not already present.)

- [ ] **Step 2: Generate the migration**

Run: `pnpm --filter @cw/db exec drizzle-kit generate`
Expected: a new `drizzle/0001_*.sql` with `ALTER TABLE "traffic_segments" ALTER COLUMN "aadt" DROP NOT NULL`, `ADD COLUMN "road_class" text`, `ALTER COLUMN "aadt_year" DROP NOT NULL`.

- [ ] **Step 3: Apply the migration**

Run: `pnpm --filter @cw/db migrate`
Expected: migration `0001` applied, no error.

- [ ] **Step 4: Verify in DB**

Run: `pnpm --filter @cw/db exec drizzle-kit ... ` — or in Studio confirm `traffic_segments.road_class` exists and `aadt` is nullable.

- [ ] **Step 5: Typecheck + commit**

Run: `pnpm -r typecheck`
Expected: PASS

```bash
git add packages/db/src/schema/traffic-segments.ts packages/db/drizzle/
git commit -m "feat(db): traffic_segments holds DTOP AADT + OSM road class"
```

---

## Task 37: Census variable map config

**Files:**
- Create: `packages/config/src/census-variables.ts`
- Modify: `packages/config/src/index.ts` (re-export)

- [ ] **Step 1: Create the variable map**

```typescript
// packages/config/src/census-variables.ts
// ACS 5-year (2018–2022) variable codes. See addendum §2.1.
// PR is state FIPS 72; county = last 3 digits of municipio FIPS.

export const ACS_VINTAGE = "2022";
export const ACS_BASE_URL = `https://api.census.gov/data/${ACS_VINTAGE}/acs/acs5`;

/** Simple single-variable fields. */
export const ACS_SIMPLE_VARS = {
  population: "B01003_001E",
  households: "B11001_001E",
  vehiclesTotal: "B25046_001E",
  medianHhIncome: "B19013_001E",
} as const;

/** B01001 sex-by-age band suffixes (male / female) for age aggregation. */
const AGE_BANDS_25_74 = [
  "011", "012", "013", "014", "015", "016", // 25–54 male
  "017", "018", "019", "020", "021", "022", // 55–74 male
  "035", "036", "037", "038", "039", "040", // 25–54 female
  "041", "042", "043", "044", "045", "046", // 55–74 female
];

const AGE_BANDS_55_74 = [
  "017", "018", "019", "020", "021", "022", // 55–74 male
  "041", "042", "043", "044", "045", "046", // 55–74 female
];

export const ACS_AGE_VARS_25_74 = AGE_BANDS_25_74.map((s) => `B01001_${s}E`);
export const ACS_AGE_VARS_55_74 = AGE_BANDS_55_74.map((s) => `B01001_${s}E`);

/** All variables to request in one ACS call. */
export const ACS_ALL_VARS: string[] = [
  ...Object.values(ACS_SIMPLE_VARS),
  ...ACS_AGE_VARS_25_74, // superset of 55_74; dedupe below
].filter((v, i, a) => a.indexOf(v) === i);

/** Last 3 digits of a 5-digit municipio FIPS (e.g. "72051" → "051"). */
export function countyFromFips(fips: string): string {
  return fips.slice(-3);
}
```

- [ ] **Step 2: Re-export from config index**

Append to `packages/config/src/index.ts`:

```typescript
export * from "./census-variables";
```

- [ ] **Step 3: Typecheck + commit**

Run: `pnpm --filter @cw/config typecheck`
Expected: PASS

```bash
git add packages/config/src/
git commit -m "feat(config): ACS variable map for Census demographics"
```

---

## Task 38: Census adapter (TDD)

Fetches ACS attributes + TIGERweb geometry, joins on GEOID, returns block-group rows ready to upsert into `census_blockgroups`.

**Files:**
- Create: `apps/pipeline/src/adapters/census-adapter.ts`
- Create: `apps/pipeline/src/adapters/census-adapter.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// apps/pipeline/src/adapters/census-adapter.test.ts
import { describe, it, expect, vi } from "vitest";
import { CensusAdapter, type AcsFetcher, type GeomFetcher } from "./census-adapter";

// ACS API returns a 2D array: first row = headers, rest = data.
function makeAcsResponse(): string[][] {
  const headers = [
    "B01003_001E", "B11001_001E", "B25046_001E", "B19013_001E",
    "B01001_011E", "B01001_035E", "B01001_017E", "B01001_041E",
    "state", "county", "tract", "block group",
  ];
  const row = [
    "10000", "3000", "4500", "35000",
    "500", "520", "300", "310",
    "72", "051", "956300", "1",
  ];
  return [headers, row];
}

describe("CensusAdapter", () => {
  it("joins ACS attributes to TIGERweb geometry on 12-digit GEOID", async () => {
    const acs: AcsFetcher = vi.fn().mockResolvedValue(makeAcsResponse());
    const geom: GeomFetcher = vi.fn().mockResolvedValue([
      {
        type: "Feature",
        geometry: { type: "MultiPolygon", coordinates: [[[[-66, 18], [-66.01, 18], [-66.01, 18.01], [-66, 18]]]] },
        properties: { GEOID: "720519563001" },
      },
    ]);

    const adapter = new CensusAdapter(acs, geom);
    const rows = await adapter.fetchMunicipio({ code: "DORADO", fips: "72051" });

    expect(rows).toHaveLength(1);
    const r = rows[0];
    expect(r.geoid).toBe("720519563001");
    expect(r.municipioCode).toBe("DORADO");
    expect(r.population).toBe(10000);
    expect(r.households).toBe(3000);
    expect(r.vehiclesTotal).toBe(4500);
    expect(r.medianHhIncome).toBe(35000);
    // age 25-74 = sum of the four supplied 25-74 band vars present in fixture
    expect(r.popAge25To74).toBe(500 + 520 + 300 + 310);
    // age 55-74 = sum of the two 55-74 band vars (017 male + 041 female)
    expect(r.popAge55To74).toBe(300 + 310);
    expect(r.geom.type).toBe("MultiPolygon");
    expect(r.acsVintage).toBe("2022");
  });

  it("drops block groups present in ACS but missing geometry", async () => {
    const acs: AcsFetcher = vi.fn().mockResolvedValue(makeAcsResponse());
    const geom: GeomFetcher = vi.fn().mockResolvedValue([]); // no geometry
    const adapter = new CensusAdapter(acs, geom);
    const rows = await adapter.fetchMunicipio({ code: "DORADO", fips: "72051" });
    expect(rows).toHaveLength(0);
  });

  it("treats Census null sentinel (-666666666) as null income", async () => {
    const resp = makeAcsResponse();
    resp[1][3] = "-666666666"; // medianHhIncome sentinel
    const acs: AcsFetcher = vi.fn().mockResolvedValue(resp);
    const geom: GeomFetcher = vi.fn().mockResolvedValue([
      { type: "Feature", geometry: { type: "MultiPolygon", coordinates: [[[[-66, 18], [-66.01, 18], [-66.01, 18.01], [-66, 18]]]] }, properties: { GEOID: "720519563001" } },
    ]);
    const adapter = new CensusAdapter(acs, geom);
    const rows = await adapter.fetchMunicipio({ code: "DORADO", fips: "72051" });
    expect(rows[0].medianHhIncome).toBeNull();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test census-adapter`
Expected: FAIL — `Cannot find module './census-adapter'`.

- [ ] **Step 3: Implement the adapter**

```typescript
// apps/pipeline/src/adapters/census-adapter.ts
import type { ArcGISFeature } from "./arcgis-client";
import type { MultiPolygonGeoJSON } from "@cw/db";
import {
  ACS_VINTAGE,
  ACS_SIMPLE_VARS,
  ACS_AGE_VARS_25_74,
  ACS_AGE_VARS_55_74,
} from "@cw/config";

export type AcsFetcher = (fips: string) => Promise<string[][]>;
export type GeomFetcher = (fips: string) => Promise<ArcGISFeature[]>;

export interface CensusMunicipioInput {
  code: string;
  fips: string;
}

export interface CensusBlockgroupRow {
  geoid: string;
  municipioCode: string;
  geom: MultiPolygonGeoJSON;
  population: number | null;
  households: number | null;
  vehiclesTotal: number | null;
  medianHhIncome: number | null;
  popAge25To74: number | null;
  popAge55To74: number | null;
  acsVintage: string;
}

const NULL_SENTINELS = new Set(["-666666666", "-999999999", "-888888888", null, ""]);

function num(v: string | undefined): number | null {
  if (v === undefined || NULL_SENTINELS.has(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function sumVars(record: Record<string, string>, vars: string[]): number | null {
  let total = 0;
  let any = false;
  for (const v of vars) {
    const n = num(record[v]);
    if (n !== null) {
      total += n;
      any = true;
    }
  }
  return any ? total : null;
}

function normalizeMultiPolygon(g: unknown): MultiPolygonGeoJSON | null {
  if (!g || typeof g !== "object") return null;
  const geom = g as { type?: string; coordinates?: unknown };
  if (geom.type === "MultiPolygon") return geom as MultiPolygonGeoJSON;
  if (geom.type === "Polygon" && Array.isArray(geom.coordinates)) {
    return { type: "MultiPolygon", coordinates: [geom.coordinates as [number, number][][]] };
  }
  return null;
}

export class CensusAdapter {
  constructor(
    private readonly fetchAcs: AcsFetcher,
    private readonly fetchGeom: GeomFetcher
  ) {}

  async fetchMunicipio(input: CensusMunicipioInput): Promise<CensusBlockgroupRow[]> {
    const [acsRaw, features] = await Promise.all([
      this.fetchAcs(input.fips),
      this.fetchGeom(input.fips),
    ]);

    // Build GEOID → geometry map.
    const geomByGeoid = new Map<string, MultiPolygonGeoJSON>();
    for (const f of features) {
      const geoid = String((f.properties as Record<string, unknown>).GEOID ?? "");
      const mp = normalizeMultiPolygon(f.geometry);
      if (geoid && mp) geomByGeoid.set(geoid, mp);
    }

    // ACS response: first row is headers.
    if (!Array.isArray(acsRaw) || acsRaw.length < 2) return [];
    const headers = acsRaw[0];
    const rows: CensusBlockgroupRow[] = [];

    for (let i = 1; i < acsRaw.length; i++) {
      const record: Record<string, string> = {};
      headers.forEach((h, j) => (record[h] = acsRaw[i][j]));

      const geoid =
        `${record.state}${record.county}${record.tract}${record["block group"]}`;
      const geom = geomByGeoid.get(geoid);
      if (!geom) continue; // addendum D22: drop attributes with no geometry

      rows.push({
        geoid,
        municipioCode: input.code,
        geom,
        population: num(record[ACS_SIMPLE_VARS.population]),
        households: num(record[ACS_SIMPLE_VARS.households]),
        vehiclesTotal: num(record[ACS_SIMPLE_VARS.vehiclesTotal]),
        medianHhIncome: num(record[ACS_SIMPLE_VARS.medianHhIncome]),
        popAge25To74: sumVars(record, ACS_AGE_VARS_25_74),
        popAge55To74: sumVars(record, ACS_AGE_VARS_55_74),
        acsVintage: ACS_VINTAGE,
      });
    }
    return rows;
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test census-adapter`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/census-adapter.ts apps/pipeline/src/adapters/census-adapter.test.ts
git commit -m "feat(pipeline): Census ACS + TIGERweb block-group adapter (TDD)"
```

---

## Task 39: `scrape.census-dataset` task

Wires the adapter to the live ACS + TIGERweb endpoints and upserts into `census_blockgroups`.

**Files:**
- Create: `apps/pipeline/src/trigger/callable/scrape-census-dataset.ts`
- Modify: `.env`, `.env.example` (add `CENSUS_TIGERWEB_BG_URL`)
- Modify: `apps/pipeline/src/index.ts` (export the task)

- [ ] **Step 1: Add the env var**

Append to both `.env` and `.env.example`:

```bash
# Census TIGERweb block-group layer (verified during 1C smoke; layer id may change)
CENSUS_TIGERWEB_BG_URL=https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_ACS2022/MapServer/8
```

> The block-group layer id (`8` above) is a starting guess; Task 47 smoke confirms/corrects it.

- [ ] **Step 2: Write the task**

```typescript
// apps/pipeline/src/trigger/callable/scrape-census-dataset.ts
import { task, logger } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { censusBlockgroups } from "@cw/db/schema";
import { getMunicipioByCode, ACS_BASE_URL, ACS_ALL_VARS, countyFromFips } from "@cw/config";
import { ArcGISClient } from "../../adapters/arcgis-client";
import { CensusAdapter } from "../../adapters/census-adapter";
import { censusQueue } from "../queues";
import { standardRetry } from "../retry-policies";

interface Payload {
  municipioCode: string;
}

interface Result {
  recordsIn: number;
  recordsUpserted: number;
}

export const scrapeCensusDataset = task({
  id: "scrape.census-dataset",
  queue: censusQueue,
  retry: standardRetry,
  run: async (payload: Payload): Promise<Result> => {
    const apiKey = process.env.CENSUS_API_KEY;
    const tigerUrl = process.env.CENSUS_TIGERWEB_BG_URL;
    if (!apiKey) throw new Error("CENSUS_API_KEY is not configured");
    if (!tigerUrl) throw new Error("CENSUS_TIGERWEB_BG_URL is not configured");

    const municipio = getMunicipioByCode(payload.municipioCode);
    if (!municipio) throw new Error(`Unknown municipio '${payload.municipioCode}'`);

    const county = countyFromFips(municipio.fips_code);
    const arcgis = new ArcGISClient(tigerUrl);

    const adapter = new CensusAdapter(
      // ACS attribute fetcher
      async () => {
        const url =
          `${ACS_BASE_URL}?get=${ACS_ALL_VARS.join(",")}` +
          `&for=block%20group:*&in=state:72%20county:${county}&key=${apiKey}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`ACS fetch failed: ${res.status} ${res.statusText}`);
        return (await res.json()) as string[][];
      },
      // TIGERweb geometry fetcher
      async () =>
        arcgis.queryAll({
          where: `STATE='72' AND COUNTY='${county}'`,
          outFields: "GEOID",
        })
    );

    const rows = await adapter.fetchMunicipio({
      code: municipio.code,
      fips: municipio.fips_code,
    });
    logger.log(`Census returned ${rows.length} block groups`, {
      municipioCode: payload.municipioCode,
      county,
    });

    let upserted = 0;
    const now = new Date();
    for (const r of rows) {
      await db
        .insert(censusBlockgroups)
        .values({
          geoid: r.geoid,
          municipioCode: r.municipioCode,
          geom: r.geom,
          population: r.population,
          households: r.households,
          vehiclesTotal: r.vehiclesTotal,
          medianHhIncome: r.medianHhIncome?.toString(),
          popAge25To74: r.popAge25To74,
          popAge55To74: r.popAge55To74,
          acsVintage: r.acsVintage,
          lastUpdatedAt: now,
        })
        .onConflictDoUpdate({
          target: censusBlockgroups.geoid,
          set: {
            geom: r.geom,
            population: r.population,
            households: r.households,
            vehiclesTotal: r.vehiclesTotal,
            medianHhIncome: r.medianHhIncome?.toString(),
            popAge25To74: r.popAge25To74,
            popAge55To74: r.popAge55To74,
            acsVintage: r.acsVintage,
            lastUpdatedAt: now,
          },
        });
      upserted++;
    }

    return { recordsIn: rows.length, recordsUpserted: upserted };
  },
});
```

- [ ] **Step 3: Export the task**

Add to `apps/pipeline/src/index.ts`:

```typescript
export { scrapeCensusDataset } from "./trigger/callable/scrape-census-dataset.js";
```

- [ ] **Step 4: Typecheck + commit**

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: PASS

```bash
git add apps/pipeline/src/trigger/callable/scrape-census-dataset.ts apps/pipeline/src/index.ts .env.example
git commit -m "feat(pipeline): scrape.census-dataset task"
```

---

## Task 40: DTOP AADT adapter (TDD)

**Files:**
- Create: `apps/pipeline/src/adapters/dtop-adapter.ts`
- Create: `apps/pipeline/src/adapters/dtop-adapter.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// apps/pipeline/src/adapters/dtop-adapter.test.ts
import { describe, it, expect, vi } from "vitest";
import { DtopAdapter } from "./dtop-adapter";
import type { ArcGISFeature } from "./arcgis-client";

function lineFeature(props: Record<string, unknown>): ArcGISFeature {
  return {
    type: "Feature",
    geometry: { type: "LineString", coordinates: [[-66, 18], [-66.01, 18.01]] },
    properties: props,
  };
}

describe("DtopAdapter", () => {
  it("maps ArcGIS line features to traffic segment rows", async () => {
    const client = {
      queryAll: vi.fn().mockResolvedValue([
        lineFeature({ ROAD_NAME: "PR-22", AADT: 48000, YEAR: 2023 }),
      ]),
    };
    const adapter = new DtopAdapter(client as never, {
      roadName: "ROAD_NAME",
      aadt: "AADT",
      year: "YEAR",
    });
    const rows = await adapter.fetchSegments();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      roadName: "PR-22",
      aadt: 48000,
      aadtYear: 2023,
      source: "DTOP",
    });
    expect(rows[0].geom.type).toBe("LineString");
  });

  it("skips features with no AADT or no line geometry", async () => {
    const client = {
      queryAll: vi.fn().mockResolvedValue([
        lineFeature({ ROAD_NAME: "PR-1", AADT: null, YEAR: 2023 }),
        { type: "Feature", geometry: { type: "Point", coordinates: [-66, 18] }, properties: { ROAD_NAME: "x", AADT: 100, YEAR: 2023 } },
      ]),
    };
    const adapter = new DtopAdapter(client as never, { roadName: "ROAD_NAME", aadt: "AADT", year: "YEAR" });
    const rows = await adapter.fetchSegments();
    expect(rows).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test dtop-adapter`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```typescript
// apps/pipeline/src/adapters/dtop-adapter.ts
import type { ArcGISClient, ArcGISFeature } from "./arcgis-client";
import type { LineStringGeoJSON } from "@cw/db";

export interface DtopFieldMap {
  roadName: string;
  aadt: string;
  year: string;
}

export interface TrafficSegmentRow {
  roadName: string;
  segmentName: string | null;
  geom: LineStringGeoJSON;
  aadt: number;
  aadtYear: number;
  source: "DTOP";
}

function asLineString(g: unknown): LineStringGeoJSON | null {
  if (!g || typeof g !== "object") return null;
  const geom = g as { type?: string; coordinates?: unknown };
  if (geom.type === "LineString" && Array.isArray(geom.coordinates)) {
    return geom as LineStringGeoJSON;
  }
  return null;
}

export class DtopAdapter {
  constructor(
    private readonly client: ArcGISClient,
    private readonly fields: DtopFieldMap
  ) {}

  async fetchSegments(): Promise<TrafficSegmentRow[]> {
    const features = await this.client.queryAll({
      where: "1=1",
      outFields: `${this.fields.roadName},${this.fields.aadt},${this.fields.year}`,
    });
    const rows: TrafficSegmentRow[] = [];
    for (const f of features) {
      const row = this.toRow(f);
      if (row) rows.push(row);
    }
    return rows;
  }

  private toRow(f: ArcGISFeature): TrafficSegmentRow | null {
    const props = f.properties;
    const aadtRaw = props[this.fields.aadt];
    const aadt = typeof aadtRaw === "number" ? aadtRaw : Number(aadtRaw);
    if (!Number.isFinite(aadt) || aadt <= 0) return null;
    const geom = asLineString(f.geometry);
    if (!geom) return null;
    const yearRaw = props[this.fields.year];
    const year = typeof yearRaw === "number" ? yearRaw : Number(yearRaw);
    return {
      roadName: String(props[this.fields.roadName] ?? "unknown"),
      segmentName: null,
      geom,
      aadt: Math.round(aadt),
      aadtYear: Number.isFinite(year) ? Math.round(year) : new Date().getFullYear(),
      source: "DTOP",
    };
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test dtop-adapter`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/dtop-adapter.ts apps/pipeline/src/adapters/dtop-adapter.test.ts
git commit -m "feat(pipeline): DTOP AADT adapter (TDD)"
```

---

## Task 41: `scrape.dtop-aadt` task

Graceful when the layer is unreachable (addendum D19).

**Files:**
- Create: `apps/pipeline/src/trigger/callable/scrape-dtop-aadt.ts`
- Modify: `.env`, `.env.example` (`DTOP_AADT_LAYER_URL`), `apps/pipeline/src/index.ts`

- [ ] **Step 1: Add env var**

Append to `.env` and `.env.example`:

```bash
# DTOP / ACT AADT ArcGIS layer (probe-first; may be empty if no public endpoint)
DTOP_AADT_LAYER_URL=
```

- [ ] **Step 2: Write the task**

```typescript
// apps/pipeline/src/trigger/callable/scrape-dtop-aadt.ts
import { task, logger } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { trafficSegments } from "@cw/db/schema";
import { eq } from "drizzle-orm";
import { ArcGISClient } from "../../adapters/arcgis-client";
import { DtopAdapter } from "../../adapters/dtop-adapter";
import { arcgisQueue } from "../queues";
import { standardRetry } from "../retry-policies";

interface Result {
  recordsIn: number;
  skipped: boolean;
}

export const scrapeDtopAadt = task({
  id: "scrape.dtop-aadt",
  queue: arcgisQueue,
  retry: standardRetry,
  run: async (): Promise<Result> => {
    const url = process.env.DTOP_AADT_LAYER_URL;
    if (!url) {
      logger.warn("DTOP_AADT_LAYER_URL not set — skipping AADT ingest (OSM fallback covers traffic)");
      return { recordsIn: 0, skipped: true };
    }

    const adapter = new DtopAdapter(new ArcGISClient(url), {
      roadName: "ROAD_NAME",
      aadt: "AADT",
      year: "YEAR",
    });

    let rows;
    try {
      rows = await adapter.fetchSegments();
    } catch (err) {
      logger.warn("DTOP layer unreachable — skipping (OSM fallback covers traffic)", { err: String(err) });
      return { recordsIn: 0, skipped: true };
    }

    // Replace all DTOP rows (full refresh) inside a transaction.
    await db.transaction(async (tx) => {
      await tx.delete(trafficSegments).where(eq(trafficSegments.source, "DTOP"));
      if (rows.length > 0) {
        await tx.insert(trafficSegments).values(
          rows.map((r) => ({
            roadName: r.roadName,
            segmentName: r.segmentName,
            geom: r.geom,
            aadt: r.aadt,
            roadClass: null,
            aadtYear: r.aadtYear,
            source: r.source,
          }))
        );
      }
    });

    logger.log(`DTOP ingest complete: ${rows.length} segments`);
    return { recordsIn: rows.length, skipped: false };
  },
});
```

- [ ] **Step 3: Export + typecheck + commit**

Add to `apps/pipeline/src/index.ts`:
```typescript
export { scrapeDtopAadt } from "./trigger/callable/scrape-dtop-aadt.js";
```

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: PASS

```bash
git add apps/pipeline/src/trigger/callable/scrape-dtop-aadt.ts apps/pipeline/src/index.ts .env.example
git commit -m "feat(pipeline): scrape.dtop-aadt task (graceful when no endpoint)"
```

---

## Task 42: Competitor classifier (TDD)

Pure function implementing base-spec §9 classification heuristic. Shared by OSM + Places adapters.

**Files:**
- Create: `apps/pipeline/src/adapters/competitor-classifier.ts`
- Create: `apps/pipeline/src/adapters/competitor-classifier.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// apps/pipeline/src/adapters/competitor-classifier.test.ts
import { describe, it, expect } from "vitest";
import { classifyCompetitor } from "./competitor-classifier";

describe("classifyCompetitor", () => {
  it("classifies modern_express by name keywords", () => {
    expect(classifyCompetitor("Splash Express Wash", 10, [])).toBe("modern_express");
    expect(classifyCompetitor("Tunnel Car Wash", 0, [])).toBe("modern_express");
    expect(classifyCompetitor("Quick Wash PR", 0, [])).toBe("modern_express");
  });

  it("classifies full_service by name keywords", () => {
    expect(classifyCompetitor("Lavado a Mano Bayamón", 0, [])).toBe("full_service");
    expect(classifyCompetitor("Manual Detail Center", 0, [])).toBe("full_service");
  });

  it("classifies self_serve by name keywords", () => {
    expect(classifyCompetitor("Auto-Servicio Car Wash", 0, [])).toBe("self_serve");
    expect(classifyCompetitor("Coin Wash", 0, [])).toBe("self_serve");
  });

  it("classifies modern_express when ratings>300", () => {
    expect(classifyCompetitor("Generic Wash", 350, [])).toBe("modern_express");
  });

  it("defaults to unknown", () => {
    expect(classifyCompetitor("Car Wash", 5, [])).toBe("unknown");
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test competitor-classifier`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```typescript
// apps/pipeline/src/adapters/competitor-classifier.ts
import type { CompetitorType } from "@cw/types";

const EXPRESS = /\b(express|tunnel|quick|drive[- ]?thru)\b/i;
const FULL = /\b(manual|lavado a mano|detail)\b/i;
const SELF = /\b(self[- ]?serve|auto[- ]?servicio|coin)\b/i;

/**
 * Base-spec §9 competitor classification heuristic.
 * Name keywords win first; then a ratings>300 signal implies a high-throughput
 * (modern_express) operation; otherwise unknown.
 */
export function classifyCompetitor(
  name: string,
  ratingCount: number,
  _types: string[]
): CompetitorType {
  if (EXPRESS.test(name)) return "modern_express";
  if (FULL.test(name)) return "full_service";
  if (SELF.test(name)) return "self_serve";
  if (ratingCount > 300) return "modern_express";
  return "unknown";
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test competitor-classifier`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/competitor-classifier.ts apps/pipeline/src/adapters/competitor-classifier.test.ts
git commit -m "feat(pipeline): competitor classifier heuristic (TDD)"
```

---

## Task 43: OSM Overpass adapter (TDD)

Extracts roads → traffic segments and car-wash POIs → competitor rows.

**Files:**
- Create: `apps/pipeline/src/adapters/osm-adapter.ts`
- Create: `apps/pipeline/src/adapters/osm-adapter.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// apps/pipeline/src/adapters/osm-adapter.test.ts
import { describe, it, expect, vi } from "vitest";
import { OsmAdapter } from "./osm-adapter";

// Overpass returns { elements: [...] } with way/node geometry.
function overpassResponse() {
  return {
    elements: [
      {
        type: "way",
        id: 111,
        tags: { highway: "primary", name: "PR-2" },
        geometry: [{ lat: 18, lon: -66 }, { lat: 18.01, lon: -66.01 }],
      },
      {
        type: "node",
        id: 222,
        tags: { amenity: "car_wash", name: "Express Wash" },
        lat: 18.005,
        lon: -66.005,
      },
    ],
  };
}

describe("OsmAdapter", () => {
  it("maps highway ways to OSM traffic segments", async () => {
    const fetcher = vi.fn().mockResolvedValue(overpassResponse());
    const adapter = new OsmAdapter(fetcher);
    const { roads } = await adapter.fetchMunicipio({
      bbox: [[-66.35, 18.42], [-66.18, 18.52]],
    });
    expect(roads).toHaveLength(1);
    expect(roads[0]).toMatchObject({ roadName: "PR-2", roadClass: "primary", source: "OSM" });
    expect(roads[0].geom.type).toBe("LineString");
    expect(roads[0].geom.coordinates[0]).toEqual([-66, 18]); // [lon,lat]
  });

  it("maps car_wash nodes to competitor rows with classification", async () => {
    const fetcher = vi.fn().mockResolvedValue(overpassResponse());
    const adapter = new OsmAdapter(fetcher);
    const { competitors } = await adapter.fetchMunicipio({
      bbox: [[-66.35, 18.42], [-66.18, 18.52]],
    });
    expect(competitors).toHaveLength(1);
    expect(competitors[0]).toMatchObject({
      source: "osm",
      sourceId: "node/222",
      name: "Express Wash",
      type: "modern_express",
    });
    expect(competitors[0].location.coordinates).toEqual([-66.005, 18.005]);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test osm-adapter`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```typescript
// apps/pipeline/src/adapters/osm-adapter.ts
import type { LineStringGeoJSON, PointGeoJSON } from "@cw/db";
import type { CompetitorType } from "@cw/types";
import { classifyCompetitor } from "./competitor-classifier";

export type OverpassFetcher = (query: string) => Promise<{ elements: OverpassElement[] }>;

interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  tags?: Record<string, string>;
  lat?: number;
  lon?: number;
  geometry?: Array<{ lat: number; lon: number }>;
}

export interface OsmRoadRow {
  roadName: string;
  geom: LineStringGeoJSON;
  roadClass: string;
  source: "OSM";
}

export interface OsmCompetitorRow {
  source: "osm";
  sourceId: string;
  name: string;
  type: CompetitorType;
  location: PointGeoJSON;
  raw: unknown;
}

export interface OsmMunicipioInput {
  /** bbox as [[minLon,minLat],[maxLon,maxLat]] (matches config Municipio.bbox) */
  bbox: [[number, number], [number, number]];
}

const ROAD_CLASSES = "motorway|trunk|primary|secondary|tertiary";

export class OsmAdapter {
  constructor(private readonly fetchOverpass: OverpassFetcher) {}

  buildQuery(bbox: OsmMunicipioInput["bbox"]): string {
    const [[minLon, minLat], [maxLon, maxLat]] = bbox;
    // Overpass bbox order is (south,west,north,east) = (minLat,minLon,maxLat,maxLon)
    const b = `(${minLat},${minLon},${maxLat},${maxLon})`;
    return (
      `[out:json][timeout:60];(` +
      `way["highway"~"${ROAD_CLASSES}"]${b};` +
      `nwr["amenity"="car_wash"]${b};` +
      `);out geom;`
    );
  }

  async fetchMunicipio(
    input: OsmMunicipioInput
  ): Promise<{ roads: OsmRoadRow[]; competitors: OsmCompetitorRow[] }> {
    const data = await this.fetchOverpass(this.buildQuery(input.bbox));
    const roads: OsmRoadRow[] = [];
    const competitors: OsmCompetitorRow[] = [];

    for (const el of data.elements ?? []) {
      const tags = el.tags ?? {};
      if (el.type === "way" && tags.highway && Array.isArray(el.geometry)) {
        roads.push({
          roadName: tags.name ?? tags.ref ?? tags.highway,
          geom: { type: "LineString", coordinates: el.geometry.map((p) => [p.lon, p.lat]) },
          roadClass: tags.highway,
          source: "OSM",
        });
      } else if (tags.amenity === "car_wash") {
        const lat = el.lat ?? el.geometry?.[0]?.lat;
        const lon = el.lon ?? el.geometry?.[0]?.lon;
        if (lat === undefined || lon === undefined) continue;
        const name = tags.name ?? "Car wash";
        competitors.push({
          source: "osm",
          sourceId: `${el.type}/${el.id}`,
          name,
          type: classifyCompetitor(name, 0, []),
          location: { type: "Point", coordinates: [lon, lat] },
          raw: el,
        });
      }
    }
    return { roads, competitors };
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test osm-adapter`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/osm-adapter.ts apps/pipeline/src/adapters/osm-adapter.test.ts
git commit -m "feat(pipeline): OSM Overpass adapter — roads + car-wash POIs (TDD)"
```

---

## Task 44: Google Places adapter (TDD)

**Files:**
- Create: `apps/pipeline/src/adapters/places-adapter.ts`
- Create: `apps/pipeline/src/adapters/places-adapter.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// apps/pipeline/src/adapters/places-adapter.test.ts
import { describe, it, expect, vi } from "vitest";
import { PlacesAdapter } from "./places-adapter";

function placesResponse() {
  return {
    places: [
      {
        id: "ChIJexample",
        displayName: { text: "Sparkle Express Car Wash" },
        location: { latitude: 18.46, longitude: -66.27 },
        rating: 4.5,
        userRatingCount: 420,
        types: ["car_wash"],
        formattedAddress: "100 PR-22, Dorado",
      },
    ],
  };
}

describe("PlacesAdapter", () => {
  it("maps Places (New) results to competitor rows", async () => {
    const fetcher = vi.fn().mockResolvedValue(placesResponse());
    const adapter = new PlacesAdapter(fetcher);
    const rows = await adapter.searchNearby({ center: [-66.27, 18.46], radiusM: 7000 });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "google_places",
      sourceId: "ChIJexample",
      name: "Sparkle Express Car Wash",
      type: "modern_express", // "Express" keyword + 420 ratings
      address: "100 PR-22, Dorado",
    });
    expect(rows[0].location.coordinates).toEqual([-66.27, 18.46]);
    expect(rows[0].rating).toBe(4.5);
    expect(rows[0].ratingCount).toBe(420);
  });

  it("returns [] when Places returns no results", async () => {
    const fetcher = vi.fn().mockResolvedValue({});
    const adapter = new PlacesAdapter(fetcher);
    const rows = await adapter.searchNearby({ center: [-66, 18], radiusM: 5000 });
    expect(rows).toEqual([]);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test places-adapter`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```typescript
// apps/pipeline/src/adapters/places-adapter.ts
import type { PointGeoJSON } from "@cw/db";
import type { CompetitorType } from "@cw/types";
import { classifyCompetitor } from "./competitor-classifier";

export type PlacesFetcher = (body: unknown) => Promise<{ places?: PlaceResult[] }>;

interface PlaceResult {
  id: string;
  displayName?: { text?: string };
  location?: { latitude: number; longitude: number };
  rating?: number;
  userRatingCount?: number;
  types?: string[];
  formattedAddress?: string;
}

export interface PlacesCompetitorRow {
  source: "google_places";
  sourceId: string;
  name: string;
  type: CompetitorType;
  location: PointGeoJSON;
  address: string | null;
  rating: number | null;
  ratingCount: number | null;
  raw: unknown;
}

export interface NearbyInput {
  /** center as [lon, lat] (config Municipio.centroid order) */
  center: [number, number];
  radiusM: number;
}

export class PlacesAdapter {
  constructor(private readonly fetchPlaces: PlacesFetcher) {}

  async searchNearby(input: NearbyInput): Promise<PlacesCompetitorRow[]> {
    const [lon, lat] = input.center;
    const data = await this.fetchPlaces({
      includedTypes: ["car_wash"],
      maxResultCount: 20,
      locationRestriction: {
        circle: { center: { latitude: lat, longitude: lon }, radius: input.radiusM },
      },
    });

    const rows: PlacesCompetitorRow[] = [];
    for (const p of data.places ?? []) {
      if (!p.location) continue;
      const name = p.displayName?.text ?? "Car wash";
      rows.push({
        source: "google_places",
        sourceId: p.id,
        name,
        type: classifyCompetitor(name, p.userRatingCount ?? 0, p.types ?? []),
        location: { type: "Point", coordinates: [p.location.longitude, p.location.latitude] },
        address: p.formattedAddress ?? null,
        rating: p.rating ?? null,
        ratingCount: p.userRatingCount ?? null,
        raw: p,
      });
    }
    return rows;
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test places-adapter`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/adapters/places-adapter.ts apps/pipeline/src/adapters/places-adapter.test.ts
git commit -m "feat(pipeline): Google Places (New) competitor adapter (TDD)"
```

---

## Task 45: `scrape.osm-municipio` + `scrape.places-municipio` tasks

Both upsert into `competitors` (unique on `source, source_id`); OSM also upserts roads into `traffic_segments`.

**Files:**
- Create: `apps/pipeline/src/trigger/callable/scrape-osm-municipio.ts`
- Create: `apps/pipeline/src/trigger/callable/scrape-places-municipio.ts`
- Modify: `apps/pipeline/src/index.ts`

- [ ] **Step 1: Write `scrape.osm-municipio`**

```typescript
// apps/pipeline/src/trigger/callable/scrape-osm-municipio.ts
import { task, logger } from "@trigger.dev/sdk";
import { and, eq } from "drizzle-orm";
import { db } from "@cw/db";
import { competitors, trafficSegments } from "@cw/db/schema";
import { getMunicipioByCode } from "@cw/config";
import { OsmAdapter } from "../../adapters/osm-adapter";
import { overpassQueue } from "../queues";
import { standardRetry } from "../retry-policies";

interface Payload {
  municipioCode: string;
}

export const scrapeOsmMunicipio = task({
  id: "scrape.osm-municipio",
  queue: overpassQueue,
  retry: standardRetry,
  run: async (payload: Payload) => {
    const municipio = getMunicipioByCode(payload.municipioCode);
    if (!municipio) throw new Error(`Unknown municipio '${payload.municipioCode}'`);

    const adapter = new OsmAdapter(async (query) => {
      const res = await fetch("https://overpass-api.de/api/interpreter", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) throw new Error(`Overpass failed: ${res.status} ${res.statusText}`);
      return (await res.json()) as { elements: never[] };
    });

    const { roads, competitors: comps } = await adapter.fetchMunicipio({ bbox: municipio.bbox });
    logger.log(`OSM: ${roads.length} roads, ${comps.length} car-wash POIs`, { municipioCode: payload.municipioCode });

    const now = new Date();

    // Replace this municipio's OSM roads (bbox-scoped full refresh by source).
    // OSM roads are not municipio-tagged in traffic_segments, so we refresh all
    // OSM rows once per weekly-poi run; here we just insert (idempotent enough
    // because weekly-poi clears first — see weekly-poi task).
    if (roads.length > 0) {
      await db.insert(trafficSegments).values(
        roads.map((r) => ({
          roadName: r.roadName,
          segmentName: null,
          geom: r.geom,
          aadt: null,
          roadClass: r.roadClass,
          aadtYear: null,
          source: r.source,
        }))
      );
    }

    for (const c of comps) {
      await db
        .insert(competitors)
        .values({
          source: c.source,
          sourceId: c.sourceId,
          name: c.name,
          type: c.type,
          location: c.location,
          raw: c.raw,
          lastSeenAt: now,
        })
        .onConflictDoUpdate({
          target: [competitors.source, competitors.sourceId],
          set: { name: c.name, type: c.type, location: c.location, raw: c.raw, lastSeenAt: now },
        });
    }

    return { roads: roads.length, competitors: comps.length };
  },
});
```

> Note: `weekly-poi` deletes `trafficSegments` where `source='OSM'` before the OSM fan-out so re-runs don't duplicate road rows. See Task 51.

- [ ] **Step 2: Write `scrape.places-municipio`**

```typescript
// apps/pipeline/src/trigger/callable/scrape-places-municipio.ts
import { task, logger } from "@trigger.dev/sdk";
import { db } from "@cw/db";
import { competitors } from "@cw/db/schema";
import { getMunicipioByCode } from "@cw/config";
import { PlacesAdapter } from "../../adapters/places-adapter";
import { placesQueue } from "../queues";
import { standardRetry } from "../retry-policies";

interface Payload {
  municipioCode: string;
}

export const scrapePlacesMunicipio = task({
  id: "scrape.places-municipio",
  queue: placesQueue,
  retry: standardRetry,
  run: async (payload: Payload) => {
    const apiKey = process.env.GOOGLE_PLACES_API_KEY;
    if (!apiKey) throw new Error("GOOGLE_PLACES_API_KEY is not configured");
    const municipio = getMunicipioByCode(payload.municipioCode);
    if (!municipio) throw new Error(`Unknown municipio '${payload.municipioCode}'`);

    const adapter = new PlacesAdapter(async (body) => {
      const res = await fetch("https://places.googleapis.com/v1/places:searchNearby", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask":
            "places.id,places.displayName,places.location,places.rating,places.userRatingCount,places.types,places.formattedAddress",
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`Places failed: ${res.status} ${res.statusText}`);
      return (await res.json()) as { places?: never[] };
    });

    const rows = await adapter.searchNearby({
      center: municipio.centroid,
      radiusM: municipio.search_radius_m,
    });
    logger.log(`Places: ${rows.length} car washes`, { municipioCode: payload.municipioCode });

    const now = new Date();
    for (const c of rows) {
      await db
        .insert(competitors)
        .values({
          source: c.source,
          sourceId: c.sourceId,
          name: c.name,
          type: c.type,
          location: c.location,
          address: c.address,
          rating: c.rating?.toString(),
          ratingCount: c.ratingCount,
          raw: c.raw,
          lastSeenAt: now,
        })
        .onConflictDoUpdate({
          target: [competitors.source, competitors.sourceId],
          set: {
            name: c.name, type: c.type, location: c.location, address: c.address,
            rating: c.rating?.toString(), ratingCount: c.ratingCount, raw: c.raw, lastSeenAt: now,
          },
        });
    }
    return { competitors: rows.length };
  },
});
```

- [ ] **Step 3: Export both**

Add to `apps/pipeline/src/index.ts`:
```typescript
export { scrapeOsmMunicipio } from "./trigger/callable/scrape-osm-municipio.js";
export { scrapePlacesMunicipio } from "./trigger/callable/scrape-places-municipio.js";
```

- [ ] **Step 4: Typecheck + commit**

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: PASS

```bash
git add apps/pipeline/src/trigger/callable/scrape-osm-municipio.ts apps/pipeline/src/trigger/callable/scrape-places-municipio.ts apps/pipeline/src/index.ts
git commit -m "feat(pipeline): scrape.osm-municipio + scrape.places-municipio tasks"
```

---

## Task 46: Scoring — `curves.ts` interpolation helper (TDD)

**Files:**
- Create: `apps/pipeline/src/scoring/curves.ts`
- Create: `apps/pipeline/src/scoring/curves.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// apps/pipeline/src/scoring/curves.test.ts
import { describe, it, expect } from "vitest";
import { stepScore, clamp } from "./curves";

describe("clamp", () => {
  it("bounds values", () => {
    expect(clamp(-5, 0, 100)).toBe(0);
    expect(clamp(150, 0, 100)).toBe(100);
    expect(clamp(50, 0, 100)).toBe(50);
  });
});

describe("stepScore", () => {
  // Descending threshold table: [threshold, score], first match (value >= threshold) wins.
  const table: [number, number][] = [
    [50000, 100],
    [35000, 85],
    [25000, 70],
    [15000, 50],
    [10000, 30],
  ];

  it("returns the score for the highest matching threshold", () => {
    expect(stepScore(60000, table, 10)).toBe(100);
    expect(stepScore(35000, table, 10)).toBe(85);
    expect(stepScore(24999, table, 10)).toBe(50);
  });

  it("returns the floor score when below all thresholds", () => {
    expect(stepScore(5000, table, 10)).toBe(10);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test scoring/curves`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```typescript
// apps/pipeline/src/scoring/curves.ts

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Descending step lookup. `table` is sorted high→low by threshold.
 * Returns the score of the first row whose threshold <= value;
 * `floor` is returned when value is below every threshold.
 */
export function stepScore(
  value: number,
  table: ReadonlyArray<readonly [number, number]>,
  floor: number
): number {
  for (const [threshold, score] of table) {
    if (value >= threshold) return score;
  }
  return floor;
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test scoring/curves`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/scoring/curves.ts apps/pipeline/src/scoring/curves.test.ts
git commit -m "feat(scoring): step-score + clamp curve helpers (TDD)"
```

---

## Task 47: Scoring — lot, traffic, demographics (TDD)

All breakpoints come verbatim from base-spec §9.

**Files:**
- Create: `apps/pipeline/src/scoring/lot-score.ts` + `.test.ts`
- Create: `apps/pipeline/src/scoring/traffic-score.ts` + `.test.ts`
- Create: `apps/pipeline/src/scoring/demographics-score.ts` + `.test.ts`

- [ ] **Step 1: lot-score test**

```typescript
// apps/pipeline/src/scoring/lot-score.test.ts
import { describe, it, expect } from "vitest";
import { lotScore } from "./lot-score";

describe("lotScore", () => {
  it("maps lot tier to score", () => {
    expect(lotScore("tight")).toBe(55);
    expect(lotScore("standard")).toBe(90);
    expect(lotScore("generous")).toBe(100);
    expect(lotScore("oversized")).toBe(75);
  });
});
```

- [ ] **Step 2: lot-score impl**

```typescript
// apps/pipeline/src/scoring/lot-score.ts
import type { LotTier } from "@cw/types";

const LOT_SCORES: Record<LotTier, number> = {
  tight: 55,
  standard: 90,
  generous: 100,
  oversized: 75,
};

export function lotScore(tier: LotTier): number {
  return LOT_SCORES[tier];
}
```

- [ ] **Step 3: traffic-score test**

```typescript
// apps/pipeline/src/scoring/traffic-score.test.ts
import { describe, it, expect } from "vitest";
import { trafficScore } from "./traffic-score";

describe("trafficScore", () => {
  it("combines AADT (0.7) and OSM class (0.3) with distance multiplier", () => {
    // AADT 48000 → score_a 85; class primary → score_b 80; dist 50m → mult 1.0
    // base = 0.7*85 + 0.3*80 = 59.5 + 24 = 83.5 → round 84
    expect(trafficScore({ aadt: 48000, osmClass: "primary", distanceM: 50 })).toBe(84);
  });

  it("uses NULL-AADT neutral (35) when no AADT", () => {
    // score_a 35, class secondary → 55, dist 300 → mult 0.95
    // base = 0.7*35 + 0.3*55 = 24.5 + 16.5 = 41 → *0.95 = 38.95 → 39
    expect(trafficScore({ aadt: null, osmClass: "secondary", distanceM: 300 })).toBe(39);
  });

  it("returns 0 beyond the 1609m frontage cap", () => {
    expect(trafficScore({ aadt: 50000, osmClass: "motorway", distanceM: 2000 })).toBe(0);
  });

  it("handles missing road entirely (no aadt, no class) as neutral far", () => {
    // no road within range → distance Infinity → mult 0 → 0
    expect(trafficScore({ aadt: null, osmClass: null, distanceM: Infinity })).toBe(0);
  });
});
```

- [ ] **Step 4: traffic-score impl**

```typescript
// apps/pipeline/src/scoring/traffic-score.ts
import { stepScore } from "./curves";

const AADT_TABLE: [number, number][] = [
  [50000, 100], [35000, 85], [25000, 70], [15000, 50], [10000, 30],
];
const AADT_FLOOR = 10;
const AADT_NULL_NEUTRAL = 35;

const OSM_CLASS_SCORE: Record<string, number> = {
  motorway: 100, trunk: 100, primary: 80, secondary: 55, tertiary: 30,
};
const OSM_CLASS_FLOOR = 10;

function distanceMultiplier(distanceM: number): number {
  if (distanceM <= 100) return 1.0;
  if (distanceM <= 400) return 0.95;
  if (distanceM <= 800) return 0.85;
  if (distanceM <= 1200) return 0.70;
  if (distanceM <= 1609) return 0.55;
  return 0.0;
}

export interface TrafficInput {
  aadt: number | null;
  osmClass: string | null;
  distanceM: number;
}

export function trafficScore(input: TrafficInput): number {
  const scoreA = input.aadt === null
    ? AADT_NULL_NEUTRAL
    : stepScore(input.aadt, AADT_TABLE, AADT_FLOOR);
  const scoreB = input.osmClass === null
    ? OSM_CLASS_FLOOR
    : OSM_CLASS_SCORE[input.osmClass] ?? OSM_CLASS_FLOOR;
  const base = 0.7 * scoreA + 0.3 * scoreB;
  return Math.round(base * distanceMultiplier(input.distanceM));
}
```

- [ ] **Step 5: demographics-score test**

```typescript
// apps/pipeline/src/scoring/demographics-score.test.ts
import { describe, it, expect } from "vitest";
import { demographicsScore } from "./demographics-score";

describe("demographicsScore", () => {
  it("scores a strong catchment near 100", () => {
    const s = demographicsScore({
      population: 75000,
      medianHhIncome: 50000,
      vehiclesPerHh: 1.8,
      pctAge25To74: 70,
      pctAge55To74: 25,
    });
    expect(s).toBe(100);
  });

  it("scores a weak catchment near 0", () => {
    const s = demographicsScore({
      population: 8000,
      medianHhIncome: 14000,
      vehiclesPerHh: 0.5,
      pctAge25To74: 25,
      pctAge55To74: 4,
    });
    expect(s).toBeLessThan(25);
  });

  it("uses neutral defaults when components are null", () => {
    const s = demographicsScore({
      population: null,
      medianHhIncome: null,
      vehiclesPerHh: null,
      pctAge25To74: null,
      pctAge55To74: null,
    });
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThanOrEqual(100);
  });
});
```

- [ ] **Step 6: demographics-score impl**

```typescript
// apps/pipeline/src/scoring/demographics-score.ts
import { stepScore } from "./curves";

const POP_TABLE: [number, number][] = [[75000, 100], [50000, 75], [30000, 50], [15000, 25]];
const INCOME_TABLE: [number, number][] = [[50000, 100], [40000, 85], [30000, 70], [25000, 50], [20000, 30]];
const VEH_TABLE: [number, number][] = [[1.8, 100], [1.5, 85], [1.2, 70], [1.0, 50], [0.8, 25]];
const AGE_2574_TABLE: [number, number][] = [[70, 100], [60, 80], [50, 60], [40, 40]];
const AGE_5574_TABLE: [number, number][] = [[25, 100], [20, 80], [15, 60], [10, 40]];

// Neutral defaults (~50th-percentile) used when a component is missing.
const NEUTRAL = { pop: 40, income: 50, veh: 50, age2574: 40, age5574: 40 };

export interface DemographicsInput {
  population: number | null;
  medianHhIncome: number | null;
  vehiclesPerHh: number | null;
  pctAge25To74: number | null;
  pctAge55To74: number | null;
}

export function demographicsScore(input: DemographicsInput): number {
  const pop = input.population === null ? NEUTRAL.pop : stepScore(input.population, POP_TABLE, 0);
  const income = input.medianHhIncome === null ? NEUTRAL.income : stepScore(input.medianHhIncome, INCOME_TABLE, 0);
  const veh = input.vehiclesPerHh === null ? NEUTRAL.veh : stepScore(input.vehiclesPerHh, VEH_TABLE, 0);
  const age2574 = input.pctAge25To74 === null ? NEUTRAL.age2574 : stepScore(input.pctAge25To74, AGE_2574_TABLE, 20);
  const age5574 = input.pctAge55To74 === null ? NEUTRAL.age5574 : stepScore(input.pctAge55To74, AGE_5574_TABLE, 20);

  return Math.round(0.3 * pop + 0.3 * income + 0.25 * veh + 0.1 * age2574 + 0.05 * age5574);
}
```

- [ ] **Step 7: Run all three, verify pass**

Run: `pnpm --filter @cw/pipeline test scoring/lot-score scoring/traffic-score scoring/demographics-score`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add apps/pipeline/src/scoring/lot-score.* apps/pipeline/src/scoring/traffic-score.* apps/pipeline/src/scoring/demographics-score.*
git commit -m "feat(scoring): lot, traffic, demographics scores (TDD)"
```

---

## Task 48: Scoring — competition, availability, composite (TDD)

**Files:**
- Create: `apps/pipeline/src/scoring/competition-score.ts` + `.test.ts`
- Create: `apps/pipeline/src/scoring/availability-score.ts` + `.test.ts`
- Create: `apps/pipeline/src/scoring/composite-score.ts` + `.test.ts`

- [ ] **Step 1: competition-score test**

```typescript
// apps/pipeline/src/scoring/competition-score.test.ts
import { describe, it, expect } from "vitest";
import { competitionScore } from "./competition-score";

const M = 1609.34; // metres per mile

describe("competitionScore", () => {
  it("returns 100 when no modern_express within 10mi", () => {
    expect(competitionScore({ nearestExpressM: null, modernExpress2mi: 0, selfServe2mi: 0, fullService2mi: 0 })).toBe(100);
  });

  it("applies density penalty for nearby express washes", () => {
    // nearest 2.5mi → base 70; two express in 2mi → penalty 30 → 40
    expect(competitionScore({ nearestExpressM: 2.5 * M, modernExpress2mi: 2, selfServe2mi: 0, fullService2mi: 0 })).toBe(40);
  });

  it("adds demand boost when old-style washes cluster and no express", () => {
    // no express → base 100, but boost only applies when modernExpress2mi==0; capped at 100
    expect(competitionScore({ nearestExpressM: null, modernExpress2mi: 0, selfServe2mi: 2, fullService2mi: 0 })).toBe(100);
  });

  it("clamps to 0 floor when very close and dense", () => {
    // nearest 0.5mi → base 5; three express → penalty 45 → clamp 0
    expect(competitionScore({ nearestExpressM: 0.5 * M, modernExpress2mi: 3, selfServe2mi: 0, fullService2mi: 0 })).toBe(0);
  });
});
```

- [ ] **Step 2: competition-score impl**

```typescript
// apps/pipeline/src/scoring/competition-score.ts
import { clamp } from "./curves";

const M = 1609.34;

export interface CompetitionInput {
  /** distance in metres to nearest modern_express, or null if none within 10mi */
  nearestExpressM: number | null;
  modernExpress2mi: number;
  selfServe2mi: number;
  fullService2mi: number;
}

function baseScore(nearestExpressM: number | null): number {
  if (nearestExpressM === null || nearestExpressM >= 10 * M) return 100;
  if (nearestExpressM >= 5 * M) return 100;
  if (nearestExpressM >= 3 * M) return 85;
  if (nearestExpressM >= 2 * M) return 70;
  if (nearestExpressM >= 1.5 * M) return 45;
  if (nearestExpressM >= 1 * M) return 25;
  return 5;
}

export function competitionScore(input: CompetitionInput): number {
  const base = baseScore(input.nearestExpressM);
  const penalty = Math.min(input.modernExpress2mi * 15, 45);
  const boost =
    (input.selfServe2mi >= 2 || input.fullService2mi >= 2) && input.modernExpress2mi === 0
      ? 10
      : 0;
  return clamp(base - penalty + boost, 0, 100);
}
```

- [ ] **Step 3: availability-score test**

```typescript
// apps/pipeline/src/scoring/availability-score.test.ts
import { describe, it, expect } from "vitest";
import { availabilityScore } from "./availability-score";

describe("availabilityScore", () => {
  it("sums signals and caps at 100", () => {
    const s = availabilityScore({
      hasActiveListing: true,        // +50
      listingBelowAssessed: true,    // +20
      upcomingAuction90d: true,      // +60
      auctionBelow70Assessed: false,
      isTaxDelinquent: true,         // +25
      ownerDistressType: false,
    });
    expect(s).toBe(100); // 50+20+60+25 = 155 → cap 100
  });

  it("returns 0 with no signals (graceful null tax status)", () => {
    expect(availabilityScore({
      hasActiveListing: false,
      listingBelowAssessed: false,
      upcomingAuction90d: false,
      auctionBelow70Assessed: false,
      isTaxDelinquent: false,
      ownerDistressType: false,
    })).toBe(0);
  });
});
```

- [ ] **Step 4: availability-score impl**

```typescript
// apps/pipeline/src/scoring/availability-score.ts

export interface AvailabilityInput {
  hasActiveListing: boolean;
  listingBelowAssessed: boolean;
  upcomingAuction90d: boolean;
  auctionBelow70Assessed: boolean;
  isTaxDelinquent: boolean;
  ownerDistressType: boolean; // government or corporate_likely_dissolved
}

export function availabilityScore(input: AvailabilityInput): number {
  let sum = 0;
  if (input.hasActiveListing) sum += 50;
  if (input.listingBelowAssessed) sum += 20;
  if (input.upcomingAuction90d) sum += 60;
  if (input.auctionBelow70Assessed) sum += 20;
  if (input.isTaxDelinquent) sum += 25;
  if (input.ownerDistressType) sum += 15;
  return Math.min(sum, 100);
}
```

- [ ] **Step 5: composite-score test**

```typescript
// apps/pipeline/src/scoring/composite-score.test.ts
import { describe, it, expect } from "vitest";
import { compositeScore } from "./composite-score";

describe("compositeScore", () => {
  it("applies default v0.1.0 weights", () => {
    // all 100 → 100
    expect(compositeScore({ lot: 100, traffic: 100, demographics: 100, competition: 100, availability: 100 }))
      .toBe(100);
  });

  it("weights traffic and demographics most heavily", () => {
    // lot100,traffic0,demo0,comp0,avail0 = 0.10*100 = 10
    expect(compositeScore({ lot: 100, traffic: 0, demographics: 0, competition: 0, availability: 0 })).toBe(10);
  });
});
```

- [ ] **Step 6: composite-score impl**

```typescript
// apps/pipeline/src/scoring/composite-score.ts
import { scoringWeights } from "@cw/config";

export interface DimensionScores {
  lot: number;
  traffic: number;
  demographics: number;
  competition: number;
  availability: number;
}

export function compositeScore(d: DimensionScores): number {
  const w = scoringWeights.weights;
  return Math.round(
    w.lot * d.lot +
      w.traffic * d.traffic +
      w.demographics * d.demographics +
      w.competition * d.competition +
      w.availability * d.availability
  );
}
```

- [ ] **Step 7: Run all, verify pass**

Run: `pnpm --filter @cw/pipeline test scoring/competition-score scoring/availability-score scoring/composite-score`
Expected: PASS.

- [ ] **Step 8: Create scoring barrel + commit**

Create `apps/pipeline/src/scoring/index.ts`:

```typescript
export * from "./curves";
export * from "./lot-score";
export * from "./traffic-score";
export * from "./demographics-score";
export * from "./competition-score";
export * from "./availability-score";
export * from "./composite-score";
export * from "./score-inputs";
```

> `score-inputs` is created in Task 49; this barrel forward-references it.

```bash
git add apps/pipeline/src/scoring/
git commit -m "feat(scoring): competition, availability, composite scores + barrel (TDD)"
```

---

## Task 49: Score-input mapping (TDD)

Pure mapping from gathered DB rows → the dimensional scoring inputs. Keeps the SQL-heavy task thin.

**Files:**
- Create: `apps/pipeline/src/scoring/score-inputs.ts`
- Create: `apps/pipeline/src/scoring/score-inputs.test.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// apps/pipeline/src/scoring/score-inputs.test.ts
import { describe, it, expect } from "vitest";
import { aggregateDemographics, buildAvailabilityInput } from "./score-inputs";

describe("aggregateDemographics", () => {
  it("population-weights income and derives vehicles/hh + age percentages", () => {
    const bgs = [
      { population: 10000, households: 3000, vehiclesTotal: 4500, medianHhIncome: 30000, popAge25To74: 6000, popAge55To74: 2000 },
      { population: 5000, households: 1500, vehiclesTotal: 2000, medianHhIncome: 50000, popAge25To74: 3000, popAge55To74: 1500 },
    ];
    const agg = aggregateDemographics(bgs);
    expect(agg.population).toBe(15000);
    // pop-weighted income = (10000*30000 + 5000*50000)/15000 = 36666.67
    expect(Math.round(agg.medianHhIncome!)).toBe(36667);
    // vehicles/hh = total vehicles / total hh = 6500/4500
    expect(agg.vehiclesPerHh!).toBeCloseTo(6500 / 4500, 2);
    // pct 25-74 = (6000+3000)/15000*100 = 60
    expect(agg.pctAge25To74).toBe(60);
  });

  it("returns all-null aggregate for empty catchment", () => {
    const agg = aggregateDemographics([]);
    expect(agg.population).toBeNull();
    expect(agg.medianHhIncome).toBeNull();
  });
});

describe("buildAvailabilityInput", () => {
  it("flags listing below assessed value", () => {
    const inp = buildAvailabilityInput({
      activeListings: [{ askingPrice: 200000 }],
      assessedValue: 300000,
      upcomingAuctions: [],
      taxStatus: null,
      ownerType: "individual",
    });
    expect(inp.hasActiveListing).toBe(true);
    expect(inp.listingBelowAssessed).toBe(true);
    expect(inp.isTaxDelinquent).toBe(false); // null tax status → graceful neutral
  });

  it("flags tax delinquency and distressed owner", () => {
    const inp = buildAvailabilityInput({
      activeListings: [],
      assessedValue: null,
      upcomingAuctions: [],
      taxStatus: "delinquent",
      ownerType: "government",
    });
    expect(inp.isTaxDelinquent).toBe(true);
    expect(inp.ownerDistressType).toBe(true);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `pnpm --filter @cw/pipeline test scoring/score-inputs`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

```typescript
// apps/pipeline/src/scoring/score-inputs.ts
import type { DemographicsInput } from "./demographics-score";
import type { AvailabilityInput } from "./availability-score";

export interface BlockgroupAggInput {
  population: number | null;
  households: number | null;
  vehiclesTotal: number | null;
  medianHhIncome: number | null;
  popAge25To74: number | null;
  popAge55To74: number | null;
}

export function aggregateDemographics(bgs: BlockgroupAggInput[]): DemographicsInput {
  if (bgs.length === 0) {
    return { population: null, medianHhIncome: null, vehiclesPerHh: null, pctAge25To74: null, pctAge55To74: null };
  }
  let pop = 0, hh = 0, veh = 0, age2574 = 0, age5574 = 0;
  let incomeNumer = 0, incomeDenom = 0;
  for (const b of bgs) {
    const p = b.population ?? 0;
    pop += p;
    hh += b.households ?? 0;
    veh += b.vehiclesTotal ?? 0;
    age2574 += b.popAge25To74 ?? 0;
    age5574 += b.popAge55To74 ?? 0;
    if (b.medianHhIncome !== null && p > 0) {
      incomeNumer += b.medianHhIncome * p;
      incomeDenom += p;
    }
  }
  return {
    population: pop > 0 ? pop : null,
    medianHhIncome: incomeDenom > 0 ? incomeNumer / incomeDenom : null,
    vehiclesPerHh: hh > 0 ? veh / hh : null,
    pctAge25To74: pop > 0 ? Math.round((age2574 / pop) * 100) : null,
    pctAge55To74: pop > 0 ? Math.round((age5574 / pop) * 100) : null,
  };
}

export interface AvailabilityRawInput {
  activeListings: Array<{ askingPrice: number | null }>;
  assessedValue: number | null;
  upcomingAuctions: Array<{ minimumBid: number | null; auctionDate: string | null }>;
  taxStatus: string | null;
  ownerType: string | null;
}

export function buildAvailabilityInput(raw: AvailabilityRawInput): AvailabilityInput {
  const hasActiveListing = raw.activeListings.length > 0;
  const lowestAsk = raw.activeListings
    .map((l) => l.askingPrice)
    .filter((p): p is number => p !== null)
    .sort((a, b) => a - b)[0];
  const listingBelowAssessed =
    hasActiveListing && raw.assessedValue !== null && lowestAsk !== undefined && lowestAsk < raw.assessedValue;

  const upcomingAuction90d = raw.upcomingAuctions.length > 0;
  const auctionBelow70Assessed =
    raw.assessedValue !== null &&
    raw.upcomingAuctions.some((a) => a.minimumBid !== null && a.minimumBid < 0.7 * raw.assessedValue!);

  return {
    hasActiveListing,
    listingBelowAssessed: Boolean(listingBelowAssessed),
    upcomingAuction90d,
    auctionBelow70Assessed,
    isTaxDelinquent: raw.taxStatus === "delinquent",
    ownerDistressType: raw.ownerType === "government" || raw.ownerType === "corporate_likely_dissolved",
  };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `pnpm --filter @cw/pipeline test scoring/score-inputs`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/pipeline/src/scoring/score-inputs.ts apps/pipeline/src/scoring/score-inputs.test.ts
git commit -m "feat(scoring): pure score-input aggregation (TDD)"
```

---

## Task 50: `score.compute-batch` task

Gathers inputs per parcel via PostGIS, computes all five scores + composite, inserts append-only rows.

**Files:**
- Create: `apps/pipeline/src/trigger/callable/score-compute-batch.ts`
- Modify: `apps/pipeline/src/index.ts`

- [ ] **Step 1: Write the task**

```typescript
// apps/pipeline/src/trigger/callable/score-compute-batch.ts
import { task, logger } from "@trigger.dev/sdk";
import { sql } from "drizzle-orm";
import { db } from "@cw/db";
import { scores } from "@cw/db/schema";
import { scoringWeights } from "@cw/config";
import {
  lotScore, trafficScore, demographicsScore, competitionScore,
  availabilityScore, compositeScore, aggregateDemographics, buildAvailabilityInput,
} from "../../scoring";
import { standardRetry } from "../retry-policies";

interface Payload {
  municipioCode?: string; // omit → all municipios
}

const M = 1609.34;
const CATCHMENT_M = 3 * M; // 3-mile demographics catchment

export const scoreComputeBatch = task({
  id: "score.compute-batch",
  retry: standardRetry,
  run: async (payload: Payload) => {
    const version = scoringWeights.scoring_version;

    // 1. Load viable parcels (all parcels are already pre-filtered at MIPR ingest).
    const parcelRows = await db.execute<{
      catastro: string; lot_tier: string; assessed_value: string | null;
      tax_status: string | null; owner_type: string | null;
    }>(sql`
      SELECT catastro, lot_tier, assessed_value, tax_status, owner_type
      FROM parcels
      WHERE is_active = true
      ${payload.municipioCode ? sql`AND municipio_code = ${payload.municipioCode}` : sql``}
    `);

    let scored = 0;
    for (const p of parcelRows) {
      // 2a. Demographics — block groups intersecting the 3mi catchment.
      const bgs = await db.execute<{
        population: number | null; households: number | null; vehicles_total: number | null;
        median_hh_income: string | null; pop_age_25_74: number | null; pop_age_55_74: number | null;
      }>(sql`
        SELECT cb.population, cb.households, cb.vehicles_total, cb.median_hh_income,
               cb.pop_age_25_74, cb.pop_age_55_74
        FROM census_blockgroups cb, parcels pa
        WHERE pa.catastro = ${p.catastro}
          AND ST_DWithin(cb.geom::geography, pa.centroid::geography, ${CATCHMENT_M})
      `);
      const demoInput = aggregateDemographics(
        bgs.map((b) => ({
          population: b.population,
          households: b.households,
          vehiclesTotal: b.vehicles_total,
          medianHhIncome: b.median_hh_income === null ? null : Number(b.median_hh_income),
          popAge25To74: b.pop_age_25_74,
          popAge55To74: b.pop_age_55_74,
        }))
      );
      const demographics = demographicsScore(demoInput);

      // 2b. Traffic — nearest segment within 1609m.
      const trafficRow = await db.execute<{
        aadt: number | null; road_class: string | null; road_name: string | null; dist_m: number;
      }>(sql`
        SELECT ts.aadt, ts.road_class, ts.road_name,
               ST_Distance(ts.geom::geography, pa.centroid::geography) AS dist_m
        FROM traffic_segments ts, parcels pa
        WHERE pa.catastro = ${p.catastro}
          AND ST_DWithin(ts.geom::geography, pa.centroid::geography, ${1609})
        ORDER BY dist_m ASC
        LIMIT 1
      `);
      const tr = trafficRow[0];
      const traffic = trafficScore({
        aadt: tr?.aadt ?? null,
        osmClass: tr?.road_class ?? null,
        distanceM: tr ? tr.dist_m : Infinity,
      });

      // 2c. Competition — counts in 2mi + nearest express.
      const compRow = await db.execute<{
        nearest_express_m: number | null; express_2mi: number; self_2mi: number; full_2mi: number;
      }>(sql`
        SELECT
          (SELECT MIN(ST_Distance(c.location::geography, pa.centroid::geography))
             FROM competitors c
             WHERE c.type = 'modern_express'
               AND ST_DWithin(c.location::geography, pa.centroid::geography, ${10 * M})) AS nearest_express_m,
          (SELECT COUNT(*) FROM competitors c WHERE c.type='modern_express'
             AND ST_DWithin(c.location::geography, pa.centroid::geography, ${2 * M}))::int AS express_2mi,
          (SELECT COUNT(*) FROM competitors c WHERE c.type='self_serve'
             AND ST_DWithin(c.location::geography, pa.centroid::geography, ${2 * M}))::int AS self_2mi,
          (SELECT COUNT(*) FROM competitors c WHERE c.type='full_service'
             AND ST_DWithin(c.location::geography, pa.centroid::geography, ${2 * M}))::int AS full_2mi
        FROM parcels pa WHERE pa.catastro = ${p.catastro}
      `);
      const cr = compRow[0];
      const competition = competitionScore({
        nearestExpressM: cr?.nearest_express_m ?? null,
        modernExpress2mi: cr?.express_2mi ?? 0,
        selfServe2mi: cr?.self_2mi ?? 0,
        fullService2mi: cr?.full_2mi ?? 0,
      });

      // 2d. Availability — active listings + upcoming auctions for this parcel.
      const listingRows = await db.execute<{ asking_price: string | null }>(sql`
        SELECT asking_price FROM listings
        WHERE matched_catastro = ${p.catastro} AND listing_status = 'active'
      `);
      const auctionRows = await db.execute<{ minimum_bid: string | null; auction_date: string | null }>(sql`
        SELECT minimum_bid, auction_date FROM auction_events
        WHERE matched_catastro = ${p.catastro} AND status = 'upcoming'
          AND auction_date IS NOT NULL AND auction_date <= (CURRENT_DATE + INTERVAL '90 days')
      `);
      const availInput = buildAvailabilityInput({
        activeListings: listingRows.map((l) => ({ askingPrice: l.asking_price === null ? null : Number(l.asking_price) })),
        assessedValue: p.assessed_value === null ? null : Number(p.assessed_value),
        upcomingAuctions: auctionRows.map((a) => ({
          minimumBid: a.minimum_bid === null ? null : Number(a.minimum_bid),
          auctionDate: a.auction_date,
        })),
        taxStatus: p.tax_status,
        ownerType: p.owner_type,
      });
      const availability = availabilityScore(availInput);

      const lot = lotScore(p.lot_tier as never);
      const composite = compositeScore({ lot, traffic, demographics, competition, availability });

      // 3. Append-only insert.
      await db.insert(scores).values({
        catastro: p.catastro,
        scoringVersion: version,
        lotScore: lot,
        trafficScore: traffic,
        trafficAadtMax: tr?.aadt ?? null,
        nearestHighway: tr?.road_name ?? null,
        distanceToRoadM: tr ? Math.round(tr.dist_m) : null,
        demographicsScore: demographics,
        pop3mi: demoInput.population,
        medianHhIncome: demoInput.medianHhIncome?.toString(),
        vehiclesPerHh: demoInput.vehiclesPerHh?.toFixed(2),
        pctAge25To74: demoInput.pctAge25To74?.toString(),
        pctAge55To74: demoInput.pctAge55To74?.toString(),
        competitionScore: competition,
        nearestWashType: cr?.nearest_express_m != null ? "modern_express" : null,
        nearestWashM: cr?.nearest_express_m != null ? Math.round(cr.nearest_express_m) : null,
        modernExpress2mi: cr?.express_2mi ?? 0,
        availabilityScore: availability,
        hasActiveListing: availInput.hasActiveListing,
        listingCount: listingRows.length,
        isTaxDelinquent: availInput.isTaxDelinquent,
        compositeScore: composite,
      });
      scored++;
    }

    logger.log(`Scored ${scored} parcels`, { municipioCode: payload.municipioCode ?? "ALL", version });
    return { scored, version };
  },
});
```

- [ ] **Step 2: Export + typecheck**

Add to `apps/pipeline/src/index.ts`:
```typescript
export { scoreComputeBatch } from "./trigger/callable/score-compute-batch.js";
```

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: PASS

> If `db.execute` generic typing complains, type the result via `as unknown as Array<...>` consistent with how `@cw/db` exposes the postgres-js driver. Do **not** loosen to `any`.

- [ ] **Step 3: Commit**

```bash
git add apps/pipeline/src/trigger/callable/score-compute-batch.ts apps/pipeline/src/index.ts
git commit -m "feat(pipeline): score.compute-batch — 5-dim + composite scoring task"
```

---

## Task 51: `score.rollups` task

Aggregates the latest scores per municipio into `municipio_rollups`.

**Files:**
- Create: `apps/pipeline/src/trigger/callable/score-rollups.ts`
- Modify: `apps/pipeline/src/index.ts`

- [ ] **Step 1: Write the task**

```typescript
// apps/pipeline/src/trigger/callable/score-rollups.ts
import { task, logger } from "@trigger.dev/sdk";
import { sql } from "drizzle-orm";
import { db } from "@cw/db";
import { municipioRollups } from "@cw/db/schema";
import { municipios, scoringWeights } from "@cw/config";
import { standardRetry } from "../retry-policies";

export const scoreRollups = task({
  id: "score.rollups",
  retry: standardRetry,
  run: async () => {
    const version = scoringWeights.scoring_version;
    const now = new Date();
    let written = 0;

    for (const m of municipios) {
      // Latest score per parcel for this municipio + this version.
      const rows = await db.execute<{
        viable: number; median_per_m2: string | null;
        pct_tight: string | null; pct_standard: string | null; pct_generous: string | null;
        pop_avg: number | null; income_avg: string | null;
        median_composite: number | null; top_composite: number | null;
      }>(sql`
        WITH latest AS (
          SELECT DISTINCT ON (s.catastro) s.*, p.lot_tier, p.assessed_per_m2, p.municipio_code
          FROM scores s
          JOIN parcels p ON p.catastro = s.catastro
          WHERE s.scoring_version = ${version} AND p.municipio_code = ${m.code}
          ORDER BY s.catastro, s.scored_at DESC
        )
        SELECT
          COUNT(*)::int AS viable,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY assessed_per_m2) AS median_per_m2,
          (100.0 * COUNT(*) FILTER (WHERE lot_tier='tight') / NULLIF(COUNT(*),0)) AS pct_tight,
          (100.0 * COUNT(*) FILTER (WHERE lot_tier='standard') / NULLIF(COUNT(*),0)) AS pct_standard,
          (100.0 * COUNT(*) FILTER (WHERE lot_tier='generous') / NULLIF(COUNT(*),0)) AS pct_generous,
          AVG(pop_3mi)::int AS pop_avg,
          AVG(median_hh_income) AS income_avg,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY composite_score)::int AS median_composite,
          MAX(composite_score) AS top_composite
        FROM latest
      `);
      const r = rows[0];
      if (!r || r.viable === 0) continue;

      await db.insert(municipioRollups).values({
        municipioCode: m.code,
        scoringVersion: version,
        computedAt: now,
        viableParcelCount: r.viable,
        medianAssessedPerM2: r.median_per_m2,
        pctLotTierTight: r.pct_tight,
        pctLotTierStandard: r.pct_standard,
        pctLotTierGenerous: r.pct_generous,
        pop3miAvg: r.pop_avg,
        medianHhIncomeAvg: r.income_avg,
        medianCompositeScore: r.median_composite,
        topCompositeScore: r.top_composite,
        attractivenessScore: r.median_composite, // v0.1.0: municipio attractiveness == median composite
      });
      written++;
    }

    logger.log(`Wrote ${written} municipio rollups`, { version });
    return { written, version };
  },
});
```

- [ ] **Step 2: Export + typecheck + commit**

Add to `apps/pipeline/src/index.ts`:
```typescript
export { scoreRollups } from "./trigger/callable/score-rollups.js";
```

Run: `pnpm --filter @cw/pipeline typecheck`
Expected: PASS

```bash
git add apps/pipeline/src/trigger/callable/score-rollups.ts apps/pipeline/src/index.ts
git commit -m "feat(pipeline): score.rollups — municipio aggregation task"
```

---

## Task 52: Three new schedules

**Files:**
- Create: `apps/pipeline/src/trigger/scheduled/daily-scoring.ts`
- Create: `apps/pipeline/src/trigger/scheduled/monthly-data.ts`
- Create: `apps/pipeline/src/trigger/scheduled/weekly-poi.ts`
- Modify: `apps/pipeline/src/index.ts`

- [ ] **Step 1: `cron.daily-scoring`**

```typescript
// apps/pipeline/src/trigger/scheduled/daily-scoring.ts
import { schedules, logger } from "@trigger.dev/sdk";
import { scoreComputeBatch } from "../callable/score-compute-batch.js";
import { scoreRollups } from "../callable/score-rollups.js";

/** cron.daily-scoring — 06:00 AST. Recompute all scores, then rollups. */
export const dailyScoring = schedules.task({
  id: "cron.daily-scoring",
  cron: { pattern: "0 6 * * *", timezone: "America/Puerto_Rico" },
  run: async () => {
    logger.log("Daily scoring: compute-batch (all municipios)");
    await scoreComputeBatch.triggerAndWait({});
    logger.log("Daily scoring: rollups");
    await scoreRollups.triggerAndWait({});
    return { status: "ok" as const };
  },
});
```

- [ ] **Step 2: `cron.monthly-data`**

```typescript
// apps/pipeline/src/trigger/scheduled/monthly-data.ts
import { schedules, logger } from "@trigger.dev/sdk";
import { municipios } from "@cw/config";
import { scrapeCensusDataset } from "../callable/scrape-census-dataset.js";
import { scrapeDtopAadt } from "../callable/scrape-dtop-aadt.js";

/** cron.monthly-data — 03:00 AST on the 1st. Census ACS + DTOP AADT refresh. */
export const monthlyData = schedules.task({
  id: "cron.monthly-data",
  cron: { pattern: "0 3 1 * *", timezone: "America/Puerto_Rico" },
  run: async () => {
    const day = new Date().toISOString().slice(0, 10);
    logger.log("Monthly data: Census fan-out for all 10 municipios");
    await scrapeCensusDataset.batchTriggerAndWait(
      municipios.map((m) => ({
        payload: { municipioCode: m.code },
        options: { idempotencyKey: `census-${m.code}-${day}` },
      }))
    );
    logger.log("Monthly data: DTOP AADT refresh");
    await scrapeDtopAadt.triggerAndWait({}, { idempotencyKey: `dtop-${day}` });
    return { status: "ok" as const };
  },
});
```

- [ ] **Step 3: `cron.weekly-poi`**

```typescript
// apps/pipeline/src/trigger/scheduled/weekly-poi.ts
import { schedules, logger } from "@trigger.dev/sdk";
import { eq } from "drizzle-orm";
import { db } from "@cw/db";
import { trafficSegments } from "@cw/db/schema";
import { municipios } from "@cw/config";
import { scrapeOsmMunicipio } from "../callable/scrape-osm-municipio.js";
import { scrapePlacesMunicipio } from "../callable/scrape-places-municipio.js";

/** cron.weekly-poi — Sundays 05:00 AST. Google Places + OSM (roads + car-wash). */
export const weeklyPoi = schedules.task({
  id: "cron.weekly-poi",
  cron: { pattern: "0 5 * * 0", timezone: "America/Puerto_Rico" },
  run: async () => {
    const day = new Date().toISOString().slice(0, 10);

    // OSM road rows are not municipio-keyed; clear all OSM rows once before refresh.
    await db.delete(trafficSegments).where(eq(trafficSegments.source, "OSM"));

    logger.log("Weekly POI: OSM fan-out");
    await scrapeOsmMunicipio.batchTriggerAndWait(
      municipios.map((m) => ({
        payload: { municipioCode: m.code },
        options: { idempotencyKey: `osm-${m.code}-${day}` },
      }))
    );

    logger.log("Weekly POI: Google Places fan-out");
    await scrapePlacesMunicipio.batchTriggerAndWait(
      municipios.map((m) => ({
        payload: { municipioCode: m.code },
        options: { idempotencyKey: `places-${m.code}-${day}` },
      }))
    );
    return { status: "ok" as const };
  },
});
```

- [ ] **Step 4: Export all three**

Add to `apps/pipeline/src/index.ts`:
```typescript
export { dailyScoring } from "./trigger/scheduled/daily-scoring.js";
export { monthlyData } from "./trigger/scheduled/monthly-data.js";
export { weeklyPoi } from "./trigger/scheduled/weekly-poi.js";
```

- [ ] **Step 5: Typecheck + full test + commit**

Run: `pnpm --filter @cw/pipeline typecheck && pnpm -r test`
Expected: PASS — all prior tests plus the new scoring/adapter tests green.

```bash
git add apps/pipeline/src/trigger/scheduled/ apps/pipeline/src/index.ts
git commit -m "feat(pipeline): cron.daily-scoring + cron.monthly-data + cron.weekly-poi"
```

---

## Task 53: Live smoke test (Census + Places + scoring, Dorado)

Verifies endpoints and the scoring SQL against Dorado's 195 real parcels.

**Files:** none (live verification only)

- [ ] **Step 1: Deploy or dev-run**

Run: `cd apps/pipeline && pnpm trigger:dev`
Expected: all tasks register, including the 6 new callables and 3 new schedules.

- [ ] **Step 2: Run Census for Dorado**

In the Trigger dashboard, run `scrape.census-dataset` with `{ "municipioCode": "DORADO" }`.
Expected: `recordsUpserted > 0`. **If 0 block groups**, the TIGERweb layer id is wrong — open the `MapServer` URL, find the "Census Block Groups" layer id, update `CENSUS_TIGERWEB_BG_URL`, re-run.

- [ ] **Step 3: Run Places for Dorado**

Run `scrape.places-municipio` with `{ "municipioCode": "DORADO" }`.
Expected: `competitors >= 0` (Dorado likely returns a handful). Verify in DB:
```sql
SELECT type, COUNT(*) FROM competitors GROUP BY type;
```

- [ ] **Step 4: Run OSM for Dorado**

Run `scrape.osm-municipio` with `{ "municipioCode": "DORADO" }`.
Expected: roads > 0. Verify:
```sql
SELECT source, COUNT(*), COUNT(aadt) AS with_aadt, COUNT(road_class) AS with_class
FROM traffic_segments GROUP BY source;
```

- [ ] **Step 5: Run scoring for Dorado**

Run `score.compute-batch` with `{ "municipioCode": "DORADO" }`.
Expected: `scored` ≈ 195. Verify:
```sql
SELECT lot_score, traffic_score, demographics_score, competition_score,
       availability_score, composite_score
FROM scores ORDER BY scored_at DESC LIMIT 5;

SELECT MIN(composite_score), ROUND(AVG(composite_score)), MAX(composite_score)
FROM scores WHERE scoring_version = '0.1.0';
```
Sanity: composite in [0,100]; demographics non-zero (Census worked); traffic non-zero (OSM fallback present).

- [ ] **Step 6: Run rollups**

Run `score.rollups` (no payload).
Expected: `written >= 1`. Verify:
```sql
SELECT municipio_code, viable_parcel_count, median_composite_score, top_composite_score
FROM municipio_rollups ORDER BY computed_at DESC;
```

- [ ] **Step 7: Record results**

Note the composite distribution + competitor count for the STATUS update in Task 54.

---

## Task 54: Deploy, update STATUS/ACTIVE_TASK, close Phase 1C

**Files:**
- Modify: `STATUS.md`, `ACTIVE_TASK.md`

- [ ] **Step 1: Deploy**

Run: `cd apps/pipeline && pnpm trigger:deploy`
Expected: new version with all 1C tasks live (verify schedule count = 5: daily-p1, weekly-spine, daily-scoring, monthly-data, weekly-poi).

- [ ] **Step 2: Update STATUS.md**

- Tick a new "Phase 1C" task table (Tasks 36–54) in §8.
- Add the Task 53 smoke result to §10.
- Add to §12 decision log: the D20 traffic_segments dual-use and D21 ACS-only choices.
- Update §3 "Active phase" → Phase 1D, "Last completed task" → Task 54.

- [ ] **Step 3: Update ACTIVE_TASK.md**

Point to the Phase 1D plan as the next session's entry.

- [ ] **Step 4: Final commit**

```bash
git add STATUS.md ACTIVE_TASK.md
git commit -m "docs: Phase 1C complete — scoring + supporting sources live"
```

- [ ] **Step 5: Merge branch**

Use superpowers:finishing-a-development-branch to merge `phase-1c-scoring`.

---

## Self-Review Notes

- **Spec coverage:** base-spec §9 all five algorithms → Tasks 46–48; §5 Tier-2 sources (Census/DTOP/OSM/Places) → Tasks 38–45; rollups → Task 51; addendum §2.8 schedules → Task 52. ✅
- **Graceful-null (D17):** demographics/availability use neutral defaults when data absent; DTOP skips cleanly (D19). ✅
- **Type consistency:** `TrafficInput`, `DemographicsInput`, `CompetitionInput`, `AvailabilityInput`, `DimensionScores`, `CensusBlockgroupRow` defined once and reused by tasks. Adapter constructors take injected fetchers (matches 1A/1B `ArcGISClient` style). ✅
- **Placeholder scan:** every code step shows full code; smoke task gives exact SQL + expected shapes. ✅
- **Known risk:** the TIGERweb block-group layer id and DTOP layer URL are verified live in Task 53; both have explicit fallback handling.
